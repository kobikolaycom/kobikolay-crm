// Private, single-use operations request. No endpoint, general mailing wake-up,
// relabelling of messages, or change to the weekday schedule.
const db = require("../src/lib/prisma").default;
const { randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { inspectSelection, productionReleased, lockPolicy, earliestAfterLastAttempt } = require("../src/services/BulkMailing");
const { MailService } = require("../src/services/MailService");
const { EmailTemplateService } = require("../src/services/EmailTemplateService");
const { getDailyReportPlan } = require("../src/services/daily-report-settings");
const { scheduleDailyReports } = require("../src/services/daily-report-delivery");
const { crmResetPaused } = require("../src/lib/crm-reset-maintenance");
const { checkDomain } = require("../src/lib/bulk/dns");
const { getBaseUrl } = require("../src/lib/utils");
const { renderBulkEmail, renderBulkText, unsubscribeLinks } = require("../src/lib/bulk/email");
const { categoryMailBrand } = require("../src/lib/category-mail-brand");
const { trackDemoLink } = require("../src/lib/demo-link");
const { bulkMessageId } = require("../src/lib/bulk/message-id");
const { mayDispatchToCategory } = require("../src/lib/agency-role");

function ensure(ok) { if (!ok) throw Error("Preview conditions changed"); }
const category = "approved_mail_previews";
async function validate(tx, p, targets) {
  const { categoryId, templateId, accountId, ownerId } = p;
  const account = await tx.smtpAccount.findFirstOrThrow({
    where: { id: accountId, active: true, systemRole: null, categories: { some: { id: categoryId } } },
    select: { fromName:true, fromEmail:true, replyTo:true, security:true, dkimSelector:true },
  });
  ensure(account.fromEmail===p.sender && account.replyTo===p.replyTo && account.fromName===p.fromName);
  const owner = await tx.user.findUniqueOrThrow({where:{id:ownerId},include:{role:true}});
  ensure(owner.isActive && mayDispatchToCategory(owner.role,categoryId,owner));
  const template = await tx.emailTemplate.findUniqueOrThrow({where:{id:templateId}});
  ensure(template.updatedAt.getTime()===p.templateRevision && template.subject===p.subject);
  ensure(!((await tx.bulkPolicy.findUniqueOrThrow({where:{id:1}})).paused));
  ensure(!await tx.bulkJob.count({where:{state:{in:["QUEUED","DISPATCHING"]}}}));
  const selection = await inspectSelection(tx, {categoryId,templateId,accountIds:[accountId],ids:targets.map(t=>t.id)}, ownerId);
  ensure(selection.recipients.length===targets.length && !selection.limitReached);
  const agencies = await tx.agency.findMany({where:{id:{in:targets.map(t=>t.id)},categoryId,status:"ACTIVE"},
    include:{category:{select:{name:true,mailBrand:true}}}});
  for (const target of targets) {
    const business = agencies.find(a=>a.id===target.id);
    ensure(business && /^TEST-AM-[0-9]{8}-[A-Z]{2}$/.test(business.documentNo) && business.documentNo===target.documentNo);
    ensure(selection.recipients.some(r=>r.id===target.id && r.companyName===target.name && r.email===target.email));
    ensure(!await tx.smtpDelivery.count({where:{recipient:target.email,subject:p.subject}}));
  }
  return {account,selection,agencies};
}

async function deliver(p,target,verified) {
  ensure(Date.now()<p.expires && !(await crmResetPaused()) && productionReleased());
  const { ownerId, categoryId, templateId, accountId } = p;
  const {job,account,agency,subject,body,demo,log} = await db.$transaction(async tx=>{
    await lockPolicy(tx);
    const {account,selection,agencies} = await validate(tx,p,[target]);
    ensure(account.dkimSelector===verified.dkimSelector && account.security===verified.security);
    ensure(await earliestAfterLastAttempt(tx)<=Date.now());
    const agency=agencies[0];
    const subject=EmailTemplateService.parseTemplate(selection.subject,agency);
    const body=EmailTemplateService.parseTemplate(selection.content,agency);
    const demo=trackDemoLink(body,getBaseUrl());
    ensure(demo.trackingId && subject===p.subject && body.includes(agency.companyName));
    ensure(!/\bTEST\b|\{\{[^}]+\}\}/i.test([subject,body,account.fromName].join(" ")));
    const run=await tx.bulkRun.create({data:{id:randomUUID(),ownerId,categoryId,templateId,
      categoryName:selection.categoryName,templateName:selection.templateName,accountIds:[accountId],
      subject:selection.subject,content:selection.content}});
    // Direct test delivery. No other job is claimed and no scheduled recipient is created.
    const job=await tx.bulkJob.create({data:{runId:run.id,categoryId,templateId,agencyId:target.id,
      email:target.email,companyName:agency.companyName,accountId,attemptedAt:new Date(),state:"DISPATCHING",
      sender:account.fromName+" <"+account.fromEmail+">"}});
    const log=await tx.mailLog.create({data:{id:"bulk-"+job.id,agencyId:agency.id,sentById:ownerId,
      subject,content:body,status:"PENDING",trackingId:demo.trackingId}});
    await tx.bulkAudit.create({data:{actor:"system",action:"APPROVED_PREVIEW",detail:{jobId:job.id,runId:run.id}}});
    return {job,account,agency,subject,body,demo,log};
  }, {timeout:18000});
  const links=unsubscribeLinks(getBaseUrl(),agency.unsubscribeToken,job.id);
  let accepted=false;
  try {
    await MailService.sendEmail({
      to:job.email, accountId, categoryId, mailLogId:log.id, subject,
      messageId:bulkMessageId(job.id,account.fromEmail),unsubscribeUrl:links.oneClick,
      text:renderBulkText(body+"\n\nDemo formu "+demo.textUrl,account.fromName,account.fromEmail,links.visible),
      html:renderBulkEmail(demo.html,account.fromName,account.fromEmail,links.visible,categoryMailBrand(agency.category))+
        '<img alt="" width="1" height="1" src="'+getBaseUrl()+'/api/track?type=open&amp;tid='+encodeURIComponent(log.trackingId)+'">',
    });
    accepted=true;
  } finally {
    const at=new Date();
    await db.$transaction([
      db.mailLog.update({where:{id:log.id},data:{status:accepted?"SENT":"FAILED",sentAt:accepted?at:null}}),
      db.bulkJob.updateMany({where:{id:job.id,state:"DISPATCHING"},data:{state:accepted?"SENT":"ERROR",finishedAt:at}}),
    ]);
  }
}

async function run(key) {
  const where={ category_key:{category,key} };
  const ticket=await db.systemSetting.findUniqueOrThrow({where});
  const p=JSON.parse(ticket.value);
  const plan=await getDailyReportPlan();
  ensure(p.state==="approved" && p.expires>Date.now() && Date.now()-ticket.createdAt.getTime()<3600000);
  ensure(p.targets.length===2 && p.targets[0].email!==p.targets[1].email);
  ensure(plan.email===p.replyTo && Date.parse(plan.revision)===p.reportRevision && !(await crmResetPaused()));
  const claimed=await db.systemSetting.updateMany({where:{category,key,value:ticket.value},data:{value:JSON.stringify({state:"claimed"})}});
  ensure(claimed.count===1);
  let scheduled=false;
  const record=(state)=>db.systemSetting.update({where,data:{value:JSON.stringify({state,scheduled})}});
  try {
    if (process.env.VERCEL_ENV==="production") {
      try { await scheduleDailyReports(); scheduled=true; }
      catch { console.warn("Check daily report scheduling separately."); }
    }
    await record("validated-plan");
    ensure(productionReleased());
    const {account}=await validate(db,p,p.targets);
    if(process.env.VERCEL_ENV==="production")
      ensure(["TLS","STARTTLS"].includes(account.security) && await checkDomain(account.fromEmail,account.dkimSelector));
    await record("sending");
    await deliver(p,p.targets[0],account);
    await record("first-sent");
    await wait(61000);
    await deliver(p,p.targets[1],account);
    await record("sent");
  } catch {
    await record("check-delivery-log");
    throw Error("Check delivery log");
  }
}

module.exports={run,validate};
if (require.main===module) {
  const key=/\[approved-previews:([0-9a-f-]{36})\]/.exec(process.env.VERCEL_GIT_COMMIT_MESSAGE||"")?.[1];
  if(key && process.env.VERCEL_ENV==="production" && process.env.VERCEL_GIT_COMMIT_REF==="main") {
    run(key).catch(()=>{console.warn("Review sample delivery records before any further action.");process.exitCode=1;})
      .finally(()=>db.$disconnect());
  }
}
