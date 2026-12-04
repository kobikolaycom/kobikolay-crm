import prisma from "@/lib/prisma";
import { ActivityType, ActivityStatus, CallStatus } from "@prisma/client";
import { AgencyService } from "@/services/AgencyService";
import { ownedTasks } from "@/lib/task-scope";
import { completionNoteSchema, completionNoteRequired } from "@/lib/task-completion";
import { activityNotificationKind, recordActivityNotification, queueActivityNotification } from "./activity-notifications";

export class ActivityService {
  /**
   * Zeka Eklentisi (Auto-Resolution): 
   * Yeni bir CALL_LOG girildiğinde, o acentenin 
   * geçmiş PENDING durumundaki görev/hatırlatıcılarını otomatik COMPLETED yapar.
   */
  static async createActivity(
    agencyId: string, 
    type: ActivityType, 
    content: string, 
    dueDate?: Date,
    creatorId?: string,
    assignedToId?: string,
    callStatus?: CallStatus
  ) {
    // Never attribute a CRM activity to an unrelated account if a user is deleted or deactivated.
    const finalCreatorId = creatorId;
    const finalAssignedToId = assignedToId || creatorId;
    if (!finalCreatorId || !finalAssignedToId) throw new Error("İşlemi yapan kullanıcı belirlenemedi.");
    if(typeof content!=="string"||!content.trim()||content.length>8000)throw new Error("İşlem açıklaması zorunludur.");
    const active = await prisma.user.count({where:{isActive:true,id:{in:[...new Set([finalCreatorId,finalAssignedToId])]}}});
    if (active !== new Set([finalCreatorId,finalAssignedToId]).size)
      throw new Error("İşlemi yapan kullanıcı veya temsilci etkin değil.");

    // 2. Transaction to ensure Atomicity
    const {activity:result,notificationId} = await prisma.$transaction(async (tx) => {
      // Create new activity
      const activity = await tx.activity.create({
        data: {
          agencyId,
          type,
          content:content.trim(),
          dueDate, // UTC directly stored in DB
          status: (type === "TASK_ASSIGNMENT" || type === "SELF_REMINDER") ? ActivityStatus.PENDING : ActivityStatus.COMPLETED,
          creatorId: finalCreatorId!,
          assignedToId: finalAssignedToId!,
          callStatus: callStatus || null
        }
      });

      // 2. Auto-Resolution logic: Only auto-close other calls/reminders when call is REACHED
      // TASK_ASSIGNMENT should never be auto-closed (they require manual completion)
      if (type === "CALL_LOG" && callStatus === "REACHED") {
        await tx.activity.updateMany({
          where: {
            agencyId,
            assignedToId: finalCreatorId,
            creatorId: finalCreatorId,
            status: ActivityStatus.PENDING,
            id: { not: activity.id },
            type: { in: ["CALL_LOG", "SELF_REMINDER"] },  // Don't touch TASK_ASSIGNMENT
          },
          data: {
            status: ActivityStatus.COMPLETED,
            completionNote: "Otomatik Kapatıldı: Yeni Çağrı (Ulaşıldı) gerçekleştirildi."
          }
        });
      }

      const kind=activityNotificationKind(activity);
      const notificationId=kind?await recordActivityNotification(tx,activity,kind,finalCreatorId):null;
      return {activity,notificationId};
    });
    await queueActivityNotification(notificationId);

    // Auto-assign representative if first interaction
    if (finalCreatorId) {
      await AgencyService.assignRepresentativeIfEmpty(agencyId, finalCreatorId);
    }

    // Update last interaction timestamps
    if (type === "CALL_LOG") {
      await AgencyService.updateLastCall(agencyId);
    } else {
      await AgencyService.updateLastInteraction(agencyId);
    }

    // Meta Conversions API — lead event'i gönder (fire-and-forget)
    if (
      (type === "CALL_LOG" && callStatus === "REACHED") ||
      type === "TASK_ASSIGNMENT"
    ) {
      ActivityService.sendMetaConversionEvent(agencyId, type, callStatus).catch((err) => {
        console.error("[ActivityService] Meta CAPI olay gönderilemedi:", err?.message || err);
      });
    }

    return result;
  }

  /**
   * Meta Conversions API'ye lead olayı gönder
   */
  private static async sendMetaConversionEvent(
    agencyId: string,
    type: ActivityType,
    callStatus?: CallStatus | null
  ) {
    const { MetaConversionsService } = await import("@/services/MetaConversionsService");
    
    const agency = await prisma.agency.findUnique({
      where: { id: agencyId },
      select: { companyName: true, contacts: { take: 1, select: { email: true, phone: true } } },
    });
    
    if (!agency) return;
    
    const email = agency.contacts?.[0]?.email;
    const phone = agency.contacts?.[0]?.phone;
    
    if (type === "CALL_LOG" && callStatus === "REACHED") {
      await MetaConversionsService.sendContactedEvent(agency.companyName, email, phone);
    } else if (type === "TASK_ASSIGNMENT") {
      await MetaConversionsService.sendQualifiedEvent(agency.companyName, email, phone);
    }
  }

  static async getUpcomingTasks(agencyId: string) {
    return prisma.activity.findMany({
      where: {
        agencyId,
        status: ActivityStatus.PENDING,
      },
      orderBy: {
        dueDate: 'asc',
      }
    });
  }

  static async completeTask(taskId:string,agencyId:string,actorId:string,ownerId?:string,completionNote?:string) {
    const parsed=completionNoteSchema.safeParse(completionNote);
    if(!parsed.success)throw new Error(completionNoteRequired);
    const result=await prisma.$transaction(async tx=>{
      const [activity]=await tx.activity.updateManyAndReturn({where:{id:taskId,agencyId,status:"PENDING",type:{in:["TASK_ASSIGNMENT","SELF_REMINDER"]},...ownedTasks(ownerId)},data:{status:"COMPLETED",completionNote:parsed.data}});
      if(!activity)return null;
      const notificationId=await recordActivityNotification(tx,activity,"TASK_COMPLETED",actorId);
      return {activity,notificationId};
    });
    if(!result)return false;
    await queueActivityNotification(result.notificationId);
    return true;
  }

  static async cancelTask(taskId: string) {
    return prisma.activity.update({
      where: { id: taskId },
      data: { status: ActivityStatus.CANCELLED },
    });
  }
}
