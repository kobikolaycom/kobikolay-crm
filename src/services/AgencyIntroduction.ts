import type { Prisma, BulkPolicy, BulkJob, BulkRun } from "@prisma/client";
import { z } from "zod";
import { accountLimit, dayStart } from "@/lib/bulk/policy";
import { introductionDelay, introductionWindow } from "@/lib/bulk/agency-hours";
import { mayDispatchToCategory } from "@/lib/agency-role";
import { mailingTemplateTypes } from "./EmailTemplateService";
import { earliestAfterLastAttempt, senderCooldowns } from "./BulkMailing";

type Tx = Prisma.TransactionClient;
const planSchema = z.object({
  daily1020: z.boolean().optional(),
  enabled: z.literal(true), first: z.iso.date(), last: z.iso.date(),
  categoryId: z.string().min(1), accountId: z.string().min(1), templateId: z.string().min(1),
  ownerId: z.string().min(1), templateRevision: z.number().int(),
  sender: z.email(), replyTo: z.email(),
});
export async function introductionPlan(tx: Pick<Tx,"systemSetting">) {
  const row = await tx.systemSetting.findUnique({
    where: {category_key:{category:"bulk_automation",key:"agency_intro_v2"}},select:{value:true},
  });
  if (!row) return null;
  try { return planSchema.safeParse(JSON.parse(row.value)).data ?? null; }
  catch { return null; }
}

// Pick one at the time of dispatch, under the same global lock as manual mail.
// Never materialize a list of unsent jobs that a different campaign could release.
export async function nextAgency(tx: Tx, categoryId: string, templateId: string, ignore = "", only = "") {
  const rows = await tx.$queryRaw<{id:string;number:string;name:string;email:string}[]>`
    WITH past AS (
      -- Delivery history is scoped to the product/category, not the whole CRM.
      SELECT j."agencyId" AS agency_id, lower(trim(j.email)) AS email
      FROM bulk_jobs j
      WHERE j.quota_attempt='' AND j."categoryId"=${categoryId} AND j.id<>${ignore} AND j.state NOT IN ('CANCELLED','SKIPPED')
      UNION ALL
      SELECT l.agency_id,NULL FROM mail_logs l JOIN agencies a ON a.id=l.agency_id
      WHERE (a.category_id=${categoryId} OR a.category_id IS NULL) AND l.status IN ('SENT','PENDING')
      UNION ALL
      SELECT l.agency_id,NULL
      FROM campaign_logs l JOIN campaigns ca ON ca.id=l.campaign_id
      JOIN agencies a ON a.id=l.agency_id
      WHERE (coalesce(ca.category_id,a.category_id)=${categoryId} OR coalesce(ca.category_id,a.category_id) IS NULL)
        AND l.status IN ('SENT','PENDING')
      UNION ALL
      SELECT NULL,lower(trim(d.recipient))
      FROM smtp_deliveries d LEFT JOIN mail_logs l ON l.id=d.mail_log_id
      LEFT JOIN agencies a ON a.id=l.agency_id
      -- Legacy unlinked SMTP records have no reliable historical category;
      -- keep them conservatively excluded instead of guessing from the current sender assignment.
      WHERE d.status IN ('SENT','PENDING') AND (a.category_id=${categoryId} OR a.category_id IS NULL)
      -- Opt-out, blocked/rejected businesses and provider suppression are global safety rules.
      UNION ALL SELECT NULL,lower(trim(email)) FROM bulk_suppression
      UNION ALL SELECT id,NULL FROM agencies WHERE is_unsubscribed OR status IN ('BLOCKED','REJECTED')
    ), prior AS (
      SELECT DISTINCT a.id, a.business_id, lower(trim(a.company_name)) AS company
      FROM past p JOIN agencies a ON a.id=p.agency_id
    ), excluded AS (
      SELECT email FROM past WHERE email IS NOT NULL
      UNION SELECT lower(trim(c.email)) FROM contacts c JOIN prior ON prior.id=c.agency_id WHERE c.email IS NOT NULL
    )
    SELECT a.id, a.company_name AS name, a.document_no AS number, lower(trim(c.email)) AS email
    FROM agencies a JOIN contacts c ON c.agency_id=a.id
    WHERE a.category_id=${categoryId} AND (${only}::text='' OR a.id=${only}) AND a.status IN ('ACTIVE','LEAD','PASSIVE')
      AND NOT a.is_unsubscribed AND nullif(trim(a.unsubscribe_token),'') IS NOT NULL
      AND coalesce(a.sales_stage::text,'') NOT IN ('DEMO_PLANNED','CUSTOMER','NEGATIVE')
      AND trim(a.document_no) ~ '^[1-9][0-9]{0,4}$'
      AND trim(a.company_name)<>'' AND a.company_name !~* '\\m(test|deneme)\\M'
      AND length(trim(c.email))<=254
      AND trim(c.email) ~ '^[^[:space:]@,;<>]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$'
      AND trim(c.email) !~* '@(kobikolay|acenteyazilim|acentemuhasebe)\\.com$'
      AND lower(trim(c.email)) NOT IN (SELECT email FROM excluded)
      AND NOT EXISTS (SELECT 1 FROM prior p WHERE p.id=a.id)
      AND NOT EXISTS (SELECT 1 FROM prior p WHERE p.business_id=a.business_id)
      AND NOT EXISTS (SELECT 1 FROM prior p WHERE p.company=lower(trim(a.company_name)))
      AND NOT EXISTS (SELECT 1 FROM bulk_jobs j WHERE j.quota_attempt='' AND j."templateId"=${templateId} AND j."agencyId"=a.id AND j.id<>${ignore})
    ORDER BY CASE WHEN trim(a.document_no) ~ '^[1-9][0-9]{0,4}$' THEN trim(a.document_no)::int END DESC,
      a.id,c.created_at,c.id LIMIT 1`;
  return rows[0];
}

type Reservation = {delay:number|null;job?:never} | {job:BulkJob & {run:BulkRun};accountId:string;messageSender:string;delay?:never};
export async function reserveIntroduction(tx:Tx, now:Date, policy:BulkPolicy):Promise<Reservation> {
  const stop = {delay:null};
  const plan = await introductionPlan(tx);
  if (!plan || policy.paused) return stop;
  const window = introductionWindow(now,plan.first,plan.last,plan.daily1020);
  if (!window) return stop;
  const { categoryId,accountId,templateId,ownerId }=plan;
  const { runId,limit }=window;
  const since={gte:dayStart(now)};
  const [total,category,used,count,latest,earliest] = await Promise.all([
    tx.bulkJob.count({where:{attemptedAt:since}}),
    tx.bulkJob.count({where:{categoryId,attemptedAt:since}}),
    tx.bulkJob.count({where:{accountId,attemptedAt:since}}),
    tx.bulkJob.count({where:{runId,attemptedAt:since}}),
    tx.bulkJob.findFirst({where:{runId,attemptedAt:since},orderBy:{attemptedAt:"desc"},select:{finishedAt:true,attemptedAt:true}}),
    earliestAfterLastAttempt(tx),
  ]);
  if (count>=limit || total>=policy.dailyLimit || category>=250) return stop;
  const last=latest?.finishedAt ?? latest?.attemptedAt;
  const cooldown=(await senderCooldowns(tx,now,accountId)).get(accountId) ?? 0;
  const due=Math.max(window.start,earliest,cooldown,+(policy.nextAt ?? 0),
    last ? +last + Math.max(policy.minSeconds,introductionDelay(count))*1000 : 0);
  if (due>=window.end) return stop;
  if (due>+now) return {delay:Math.ceil((due-Number(now))/1000)};
  const account=await tx.smtpAccount.findFirst({where:{id:accountId,active:true,systemRole:null,
    categories:{some:{id:categoryId}},fromEmail:plan.sender,replyTo:plan.replyTo},
    select:{name:true,fromEmail:true,dailyLimit:true,lastBulkAt:true,warmStarted:true}});
  if (!account || used>=accountLimit(account,now,true)) return stop;
  const owner=await tx.user.findUnique({where:{id:ownerId},include:{role:true}});
  if (!owner?.isActive || !mayDispatchToCategory(owner.role,categoryId,owner)) return stop;
  const template=await tx.emailTemplate.findFirst({where:{id:templateId,categoryId,
    category:{in:mailingTemplateTypes}},include:{businessCategory:{select:{name:true}}}});
  if (!template?.businessCategory || !template.subject || +template.updatedAt!==plan.templateRevision) return stop;
  const target=await nextAgency(tx,categoryId,templateId);
  if (!target) return stop;
  const run=await tx.bulkRun.upsert({where:{id:runId},update:{},create:{
    id:runId,ownerId,categoryId,categoryName:template.businessCategory.name,templateId,templateName:template.name,
    accountIds:[accountId],subject:template.subject,content:template.content,createdAt:now,
  }});
  if (run.templateId!==templateId || run.ownerId!==ownerId || run.categoryId!==categoryId ||
      run.accountIds.length!==1 || run.accountIds[0]!==accountId || run.subject!==template.subject || run.content!==template.content) return stop;
  const job=await tx.bulkJob.create({data:{runId,categoryId,accountId,templateId,agencyId:target.id,
    email:target.email,companyName:target.name,state:"DISPATCHING",attemptedAt:now,
    sender:account.name+" <"+account.fromEmail+">"},include:{run:true}});
  const restart=!account.warmStarted || !account.lastBulkAt || +now-Number(account.lastBulkAt)>=30*86400000;
  await tx.smtpAccount.update({where:{id:accountId},data:{lastBulkAt:now,...(restart?{warmStarted:now}:{})}});
  await tx.bulkPolicy.update({where:{id:1},data:{nextAt:new Date(+now+Math.max(60,policy.minSeconds)*1000)}});
  return {job,accountId,messageSender:account.fromEmail};
}

export async function recheckIntroduction(tx:Tx, now:Date, job:BulkJob, revision?:Date, from?:string, replyTo?:string|null) {
  const plan=await introductionPlan(tx);
  if (!plan || !revision || +revision!==plan.templateRevision || from!==plan.sender || replyTo!==plan.replyTo ||
      job.categoryId!==plan.categoryId || job.templateId!==plan.templateId || job.accountId!==plan.accountId) return false;
  const window=introductionWindow(now,plan.first,plan.last,plan.daily1020);
  if (!window || +now<window.start || window.runId!==job.runId) return false;
  const current=await nextAgency(tx,plan.categoryId,plan.templateId,job.id,job.agencyId);
  return current?.id===job.agencyId && current.email===job.email;
}
