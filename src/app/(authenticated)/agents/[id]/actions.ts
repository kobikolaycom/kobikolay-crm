"use server";

import { requireMessagingEnabled } from "@/lib/messaging";
import { auth } from "@/auth";
import { AgencyService } from "@/services/AgencyService";
import { ActivityService } from "@/services/ActivityService";
import { ConversationService } from "@/services/ConversationService";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { AgencyStatus, ActivityType, CallStatus, type ChannelType } from "@prisma/client";
import { requireAgencyActor,requireAgencyMembership } from "@/lib/agency-access";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import { istanbulDateOnly } from "@/lib/turkey-date";
import { addWorkspaceNote,attachWorkspaceBusiness } from "@/services/BusinessWorkspaceService";
import { ensureBusinessForAgency,lockBusinessIdentities,writeSharedBusiness } from "@/services/BusinessIdentityService";
import { ownedTasks } from "@/lib/task-scope";
import { categoryAssignees, requireCategoryAssignee } from "@/services/category-assignees";

export async function getAgencyDetailAction(id: string) {
  const actor=await requireAgencyActor();
  await requireAgencyMembership(actor,id);
  return AgencyService.getById(id, actor.taskOwnerId);
}

export async function createActivityAction(data: {
  agencyId: string;
  type: ActivityType;
  content: string;
  dueDate?: string;
  assignedToId?: string;
  callStatus?: CallStatus;
}) {
  const actor=await requireAgencyActor("canEdit");
  const membership=await requireAgencyMembership(actor,data.agencyId);
  await requireCrmWrites();
  if (!Object.hasOwn(ActivityType,data.type) || (data.callStatus && !Object.hasOwn(CallStatus,data.callStatus)) ||
      typeof data.content !== "string" || data.content.length > 8000 || !data.content.trim()) {
    throw new Error("Geçerli işlem türü, sonuç ve açıklama girin.");
  }
  if (!membership.categoryId) throw new Error("Önce kategoriye ekleyin.");
  if (data.type !== "CALL_LOG") await requireCategoryAssignee(membership.categoryId,data.assignedToId||actor.id);

  const result = await ActivityService.createActivity(
    data.agencyId,
    data.type,
    data.content,
    data.dueDate ? istanbulDateOnly(data.dueDate) : undefined,
    actor.id,
    data.type === "CALL_LOG" ? actor.id : data.assignedToId || actor.id,
    data.callStatus
  );

  revalidatePath(`/agents/${data.agencyId}`);
  return result;
}

export async function completeTaskAction(taskId: string, agencyId: string, completionNote?: string) {
  const actor=await requireAgencyActor("canEdit");
  await requireAgencyMembership(actor,agencyId);
  await requireCrmWrites();
  const result=await prisma.activity.updateMany({where:{id:taskId,agencyId,status:"PENDING",type:{in:["TASK_ASSIGNMENT","SELF_REMINDER"]},...ownedTasks(actor.taskOwnerId)},data:{status:"COMPLETED",completionNote:completionNote||null}});
  if (!result.count) throw new Error("Görev bulunamadı.");
  revalidatePath(`/agents/${agencyId}`);
}

export async function addNoteAction(agencyId: string, content: string) {
  const actor=await requireAgencyActor("canEdit");
  const membership=await requireAgencyMembership(actor,agencyId);
  await requireCrmWrites();
  if (!membership.categoryId) throw new Error("Önce kategoriye ekleyin.");
  const conversation=await addWorkspaceNote(actor,agencyId,membership.categoryId,content);
  revalidatePath(`/agents/${agencyId}`);
  return conversation;
}

export async function updateAgencyStatusAction(id: string, status: string) {
  const actor=await requireAgencyActor("canEdit");
  await requireAgencyMembership(actor,id);
  await requireCrmWrites();

  if (!Object.hasOwn(AgencyStatus,status)||status==="DELETED") throw new Error("Geçerli durum seçin.");
  await prisma.agency.update({
    where: { id },
    data: { status: status as AgencyStatus },
  });

  revalidatePath(`/agents/${id}`);
}

export async function updateAgencyAuthorizedPersonAction(id: string, name: string | null) {
  const actor=await requireAgencyActor("canEdit");
  await requireAgencyMembership(actor,id);
  await requireCrmWrites();
  await prisma.$transaction(async tx=>{
    await lockBusinessIdentities(tx);
    const business=await ensureBusinessForAgency(tx,id);
    await writeSharedBusiness(tx,{...business,authorizedPerson:name?.trim()||null});
  });

  revalidatePath(`/agents/${id}`);
}


export async function getActiveUsersForAssignAction(agencyId: string) {
  const actor=await requireAgencyActor("canEdit");
  const membership=await requireAgencyMembership(actor,agencyId);
  if(!membership.categoryId)return [];
  return (await categoryAssignees(membership.categoryId)).map(({id,name})=>({id,name}));
}

// ─── Omnichannel Hub Actions ───

export async function createAgencyConversationAction(data: {
  agencyId: string;
  channelType: ChannelType;
  contactName?: string;
  contactPhone?: string;
}) {
  requireMessagingEnabled();
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  // Instagram API politikası: Yeni konuşma başlatılamaz
  // Sadece müşteri tarafından başlatılan konuşmalara yanıt verilebilir
  if (data.channelType === "INSTAGRAM") {
    return {
      success: false,
      error: "Instagram API Kısıtlaması: Instagram'da yeni konuşma başlatamazsınız. Instagram DM politikası gereği, yalnızca müşterinin size önce mesaj göndermesi halinde yanıt verebilirsiniz. Müşterinizin size Instagram üzerinden mesaj göndermesini bekleyin, ardından Gelen Kutusu'ndan yanıtlayın.",
    };
  }

  try {
    const conversation = await ConversationService.createConversation({
      channelType: data.channelType,
      agencyId: data.agencyId,
      contactName: data.contactName || undefined,
      contactPhone: data.contactPhone || undefined,
      createdByUserId: session.user.id,
    });

    revalidatePath(`/agents/${data.agencyId}`);
    return { success: true, conversation };
  } catch (err) {
    console.error("[AgencyDetail] createAgencyConversationAction error:", err);
    return { success: false, error: err instanceof Error ? err.message : "Konuşma oluşturulamadı" };
  }
}

export async function addAgencyMessageAction(
  conversationId: string,
  content: string,
  senderType: string = "agent",
  isInternalNote: boolean = false
) {
  try {
    requireMessagingEnabled();
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Yetkisiz erişim" };
    }

    // Konuşma kanalını kontrol et - Instagram ise API üzerinden de gönder
    if (!isInternalNote && senderType === "agent") {
      const conversation = await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { channelType: true, contactPhone: true, agencyId: true },
      });

      if (conversation?.channelType === "INSTAGRAM" && conversation.contactPhone) {
        try {
          const { InstagramService } = await import("@/services/InstagramService");
          await InstagramService.sendMessage(conversation.contactPhone, content);
        } catch (error) {
          console.error("[AgencyDetail] Instagram send failed:", error);
          // Instagram API hata mesajını aynen göster
          const apiError = error instanceof Error ? error.message : "Bilinmeyen Instagram API hatası";
          return {
            success: false,
            error: `Instagram API Hatası: ${apiError}`,
          };
        }
      }

      // WhatsApp kanalı için gelecekte burada WA API entegrasyonu yapılacak
      if (conversation?.channelType === "WHATSAPP" && conversation.contactPhone) {
        // TODO: WhatsApp Business API entegrasyonu
      }
    }

    const message = await ConversationService.createMessage(conversationId, {
      content,
      isInternalNote,
      senderType,
      senderName: session.user.name || "Personel",
    });

    // Find agencyId for revalidation
    const convo = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { agencyId: true },
    });
    if (convo?.agencyId) {
      revalidatePath(`/agents/${convo.agencyId}`);
    }
    revalidatePath("/inbox");

    return { success: true, message };
  } catch (err) {
    console.error("[AgencyDetail] addAgencyMessageAction error:", err);
    return { success: false, error: err instanceof Error ? err.message : "Mesaj gönderilemedi" };
  }
}

export async function resolveAgencyConversationAction(conversationId: string, agencyId: string) {
  requireMessagingEnabled();
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await ConversationService.resolve(conversationId);
  revalidatePath(`/agents/${agencyId}`);
  revalidatePath("/inbox");
}

export async function reopenAgencyConversationAction(conversationId: string, agencyId: string) {
  requireMessagingEnabled();
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await ConversationService.reopen(conversationId);
  revalidatePath(`/agents/${agencyId}`);
  revalidatePath("/inbox");
}

export async function getAgencyConversationsAction(agencyId: string) {
  requireMessagingEnabled();
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  return prisma.conversation.findMany({
    where: { agencyId },
    include: {
      createdByUser: { select: { id: true, name: true } },
      assignedUser: { select: { id: true, name: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

// ─── Kategori Tanıtım Gönderim Aksiyonları ───

export async function updateAgencyCategoryAction(id: string, categoryId: string | null) {
  const actor=await requireAgencyActor("canEdit");
  const membership=await requireAgencyMembership(actor,id);
  await requireCrmWrites();
  if (!categoryId || categoryId==="none") throw new Error("Kategoriden çıkarmak için listedeki ilgili işlemi kullanın.");
  await attachWorkspaceBusiness(actor,membership.businessId||id,categoryId);
  revalidatePath(`/agents/${id}`);
  revalidatePath("/agents");
}
