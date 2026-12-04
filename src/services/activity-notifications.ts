import { send } from "@vercel/queue";
import type { Activity, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { agencyRolePermissions } from "@/lib/agency-role";
import { notificationEmail, notificationKinds, renderActivityNotification, type NotificationKind } from "@/lib/activity-notification";
import { MailDeliveryError, MailService, type SendEmailArgs } from "./MailService";

const topic="crm-activity-notification";
const leaseMs=180000;
const retryMs=60000;
const enabled=()=>process.env.VERCEL_ENV==="production";
const personSelect={id:true,name:true,email:true,isActive:true,categoryAllCategories:true,categoryIds:true,role:{select:{name:true,permissions:true,reportAllCategories:true,reportCategoryIds:true}}} as const;
type Person=Prisma.UserGetPayload<{select:typeof personSelect}>;
function visibleAddress(person:Person|null,categoryId:string) {
  if(!person?.isActive)return null;
  const permission=agencyRolePermissions(person.role,person);
  if(!permission.canView || (permission.allowedCategoryIds!==undefined&&!permission.allowedCategoryIds.includes(categoryId)))return null;
  return notificationEmail(person.email);
}
const personName=(person:{name:string|null;email:string}|null)=>person?.name?.trim()||person?.email||"Personel";

export function activityNotificationKind(activity:Pick<Activity,"type"|"creatorId"|"assignedToId">): NotificationKind|null {
  if(activity.type==="CALL_LOG")return "CALL_RECORDED";
  return activity.creatorId!==activity.assignedToId?"TASK_ASSIGNED":null;
}

// Write in the same transaction as the activity. Never send for old or self-assigned records.
export async function recordActivityNotification(tx:Prisma.TransactionClient,activity:Activity,kind:NotificationKind,actorId:string) {
  if(!enabled())return null;
  if(kind!=="CALL_RECORDED" && (activity.creatorId===activity.assignedToId || (kind==="TASK_COMPLETED"&&actorId===activity.creatorId)))return null;
  const agency=await tx.agency.findUnique({where:{id:activity.agencyId},select:{categoryId:true,status:true,category:{select:{notificationEmail:true}}}});
  if(!agency?.categoryId || agency.status==="DELETED")return null;
  const recipient=kind==="CALL_RECORDED" ? notificationEmail(agency.category?.notificationEmail) : visibleAddress(
    await tx.user.findUnique({where:{id:kind==="TASK_ASSIGNED"?activity.assignedToId:activity.creatorId},select:personSelect}),agency.categoryId);
  const row=await tx.activityNotification.upsert({where:{activityId_kind:{activityId:activity.id,kind}},
    create:{activityId:activity.id,categoryId:agency.categoryId,actorId,kind,recipient,state:recipient?"QUEUED":"SKIPPED",lastError:recipient?null:"Bildirim için geçerli ve yetkili alıcı tanımlanmamış."},update:{},select:{id:true,state:true}});
  return row.state==="QUEUED"?row.id:null;
}

export async function queueActivityNotification(id:string|null,delay=0) {
  if(!id||!enabled())return;
  // The queue contains an opaque ID, never names, addresses or notes.
  try { await send(topic,{id},{delaySeconds:Math.max(0,Math.ceil(delay)),retentionSeconds:604800}); }
  catch { console.warn("CRM işlem bildirimi kuyruk çağrısı başarısız; kayıt kurtarma için saklandı."); }
}

// The daily maintenance job also recovers queue publishing failures. An expired
// in-flight SMTP claim is never retried without evidence of non-delivery.
export async function recoverActivityNotifications(now=new Date()) {
  if(!enabled()||await crmResetPaused())return;
  await prisma.activityNotification.updateMany({where:{state:"SENDING",claimedAt:{lt:new Date(+now-leaseMs)}},data:{state:"UNCERTAIN",lastError:"SMTP teslimi doğrulanamadı; otomatik tekrar yapılmadı."}});
  const pending=await prisma.activityNotification.findMany({where:{state:"QUEUED",nextAttemptAt:{lte:now}},orderBy:{nextAttemptAt:"asc"},take:200,select:{id:true}});
  for(let i=0;i<pending.length;i+=10)await Promise.all(pending.slice(i,i+10).map(row=>queueActivityNotification(row.id)));
}

export async function processActivityNotification(id:string,clock=()=>new Date(),deliver=(args:SendEmailArgs)=>MailService.sendEmail(args)) : Promise<number|null> {
  if(!enabled())return null;
  if(await crmResetPaused())return 600;
  const now=clock();
  const initial=await prisma.activityNotification.findUnique({where:{id}});
  if(!initial)return null;
  if(initial.state==="SENDING") {
    if(initial.claimedAt && +initial.claimedAt+leaseMs>+now)return Math.ceil((+initial.claimedAt+leaseMs-+now)/1000);
    await prisma.activityNotification.updateMany({where:{id,state:"SENDING",claimedAt:initial.claimedAt},data:{state:"UNCERTAIN",lastError:"SMTP teslimi doğrulanamadı; otomatik tekrar yapılmadı."}});
    return null;
  }
  if(initial.state!=="QUEUED")return null;
  if(+initial.nextAttemptAt>+now)return Math.ceil((+initial.nextAttemptAt-+now)/1000);
  const claimed=await prisma.activityNotification.updateMany({where:{id,state:"QUEUED",attempts:initial.attempts,nextAttemptAt:{lte:now}},data:{state:"SENDING",attempts:{increment:1},claimedAt:now}});
  if(!claimed.count)return null;
  const finish=async(state:string,error:string|null=null,nextAttemptAt?:Date)=>prisma.activityNotification.updateMany({where:{id,state:"SENDING",attempts:initial.attempts+1,claimedAt:now},data:{state,lastError:error,...(nextAttemptAt?{nextAttemptAt}:{})}});
  let deliveryStarted=false;
  try {
    const activity=await prisma.activity.findUnique({where:{id:initial.activityId},include:{agency:{select:{id:true,companyName:true,status:true,categoryId:true,category:{select:{name:true,notificationEmail:true}}}},creator:{select:personSelect},assignedTo:{select:personSelect}}});
    if(!activity || activity.agency.status==="DELETED" || activity.agency.categoryId!==initial.categoryId || !activity.agency.category || !notificationKinds.includes(initial.kind as NotificationKind)) {
      await finish("SKIPPED","İşlem veya kategori artık geçerli değil.");return null;
    }
    const kind=initial.kind as NotificationKind;
    const recipient=kind==="CALL_RECORDED" ? notificationEmail(activity.agency.category.notificationEmail) : visibleAddress(kind==="TASK_ASSIGNED"?activity.assignedTo:activity.creator,initial.categoryId);
    if(!recipient || recipient.toLowerCase()!==initial.recipient?.toLowerCase() || (kind!=="CALL_RECORDED"&&activity.status==="CANCELLED") || (kind==="TASK_COMPLETED"&&activity.status!=="COMPLETED")) {
      await finish("SKIPPED","Alıcı, yetki veya işlem durumu değişti.");return null;
    }
    const actor=initial.actorId===activity.creatorId?activity.creator:initial.actorId===activity.assignedToId?activity.assignedTo:await prisma.user.findUnique({where:{id:initial.actorId},select:{name:true,email:true}});
    const content=renderActivityNotification({kind,agencyId:activity.agency.id,companyName:activity.agency.companyName,categoryName:activity.agency.category.name,creatorName:personName(activity.creator),assigneeName:personName(activity.assignedTo),actorName:personName(actor),content:activity.content,completionNote:activity.completionNote,callStatus:activity.callStatus,dueDate:activity.dueDate,occurredAt:initial.createdAt});
    // Omit categoryId on purpose: only the dedicated reports/system SMTP may send.
    deliveryStarted=true;
    await deliver({to:recipient,...content,messageId:`<crm-activity-${id}@vitelygo.com>`});
    await finish("SENT");
    return null;
  } catch(error) {
    const knownNotDelivered=!deliveryStarted || (error instanceof MailDeliveryError && error.retrySafe);
    const retrySafe=knownNotDelivered && !(error instanceof MailDeliveryError && (error.spam||error.rejected));
    if(retrySafe && initial.attempts===0) {
      await finish("QUEUED","Bildirim teslim edilemedi; bir kez yeniden denenecek.",new Date(+clock()+retryMs));
      return retryMs/1000;
    }
    await finish(knownNotDelivered?"FAILED":"UNCERTAIN",knownNotDelivered?"Bildirim teslim edilemedi.":"SMTP teslimi doğrulanamadı; otomatik tekrar yapılmadı.");
    return null;
  }
}
