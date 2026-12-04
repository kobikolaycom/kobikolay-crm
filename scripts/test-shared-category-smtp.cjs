// Isolated schema/assignment/limit regression. Never reaches a real SMTP provider.
const assert = require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const url=new URL(process.env.DATABASE_URL||"http://invalid");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/shared_smtp_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && !process.env.VERCEL_ENV);
process.env.AUTH_SECRET=randomUUID();
process.env.CRM_BULK_RELEASE="approved-v1";
require("tsx/cjs");
const db=require("../src/lib/prisma").default;
const {BusinessCategoryService}=require("../src/services/BusinessCategoryService");
const {activeSenders,assignCategorySender}=require("../src/services/SmtpService");
const {inspectSelection}=require("../src/services/BulkMailing");
const {workOne}=require("../src/services/BulkWorker");
const {categoryMailingStatus}=require("../src/services/category-mailing-status");
const actor="fixture-admin", accountId="shared-mail", sourceId="existing-category";
const now=new Date("2026-12-04T10:00:00+03:00");
const account={id:accountId,name:"Fixture sender",fromName:"Fixture",fromEmail:"sender@example.invalid",host:"127.0.0.1",port:1,security:"STARTTLS",username:"fixture-sender",password:"fixture-only",dailyLimit:1};

async function seed() {
  assert.equal(await db.smtpAccount.count(),0);
  await db.smtpAccount.create({data:account});
  await db.businessCategory.create({data:{id:sourceId,name:"Existing",slug:"existing",formType:"SHORT",smtpAccountId:accountId}});
  await db.bulkPolicy.create({data:{id:1,paused:false,dailyLimit:150,startHour:9,endHour:18,weekends:true}});
  // The seed runs against the preceding one-to-one schema.
}
async function verify() {
  const original=await db.businessCategory.findUniqueOrThrow({where:{id:sourceId}});
  assert.equal(original.smtpAccountId,accountId);
  assert.equal((await db.smtpAccount.findUniqueOrThrow({where:{id:accountId}})).password,account.password);
  const system=await db.smtpAccount.create({data:{...account,id:"system",fromEmail:"system@example.invalid",username:"fixture-system",systemRole:"NOTIFICATIONS"}});
  const duplicate=await db.smtpAccount.create({data:{...account,id:"duplicate"}});
  const created=await BusinessCategoryService.create({name:"Shared",slug:"shared",formType:"SHORT"},{accountId,actor});
  assert.equal(created.smtpAccountId,accountId);
  assert.equal((await activeSenders(sourceId))[0].id,accountId);
  assert.equal((await activeSenders(created.id))[0].id,accountId);
  assert.equal(await db.smtpAccount.count(),3);
  await assert.rejects(BusinessCategoryService.create({name:"Invalid",slug:"invalid",formType:"SHORT"},{accountId:system.id,actor}),/Sistem hesabı/);
  assert.equal(await db.businessCategory.count(),2);
  await assert.rejects(db.$transaction(tx=>assignCategorySender(tx,created.id,duplicate.id,actor)),/başka bir kullanım/);
  await BusinessCategoryService.update(created.id,{name:"Shared updated"},{accountId:null,actor});
  assert.equal((await activeSenders(created.id)).length,0);
  assert.equal((await activeSenders(sourceId))[0].id,accountId);
  await BusinessCategoryService.update(created.id,{name:"Shared updated"},{accountId,actor});
  assert.equal((await db.smtpAccount.findUniqueOrThrow({where:{id:accountId},include:{categories:true}})).categories.length,2);
  const templateA=await db.emailTemplate.create({data:{name:"Fixture A",subject:"Test A",content:"Fixture",categoryId:sourceId}});
  const templateB=await db.emailTemplate.create({data:{name:"Fixture B",subject:"Test B",content:"Fixture",categoryId:created.id}});
  const a=await db.agency.create({data:{companyName:"A",documentNo:"A",categoryId:sourceId,status:"ACTIVE",contacts:{create:{email:"a@example.invalid"}}}});
  const b=await db.agency.create({data:{companyName:"B",documentNo:"B",categoryId:created.id,status:"ACTIVE",contacts:{create:{email:"b@example.invalid"}}}});
  const input={categoryId:created.id,templateId:templateB.id,ids:[b.id],accountIds:[accountId]};
  const preview=await inspectSelection(db,input,actor,now);
  assert.equal(preview.today,1);
  const run=await db.bulkRun.create({data:{id:"run-a",ownerId:actor,categoryId:sourceId,categoryName:"Existing",templateId:templateA.id,templateName:"Fixture A",subject:"Fixture",content:"Fixture",accountIds:[accountId],createdAt:new Date(+now-600000)}});
  const job=await db.bulkJob.create({data:{runId:run.id,agencyId:a.id,categoryId:sourceId,templateId:templateA.id,email:"a@example.invalid",companyName:"A",state:"QUEUED"}});
  const queuedPreview=await inspectSelection(db,input,actor,now);
  assert.equal(queuedPreview.backlog,1);
  assert.equal(queuedPreview.today,0,"Earlier queue consumes the same account quota across categories");
  await assert.rejects(db.$transaction(tx=>assignCategorySender(tx,created.id,null,actor)),/mailing/);
  await db.bulkJob.update({where:{id:job.id},data:{state:"SENT",accountId,attemptedAt:new Date(+now-300000),finishedAt:new Date(+now-290000)}});
  const exhausted=await inspectSelection(db,input,actor,now);
  assert.equal(exhausted.today,0);
  assert.equal(exhausted.limitReached,true);
  const runB=await db.bulkRun.create({data:{id:"run-b",ownerId:actor,categoryId:created.id,categoryName:"Shared",templateId:templateB.id,templateName:"Fixture B",subject:"Fixture",content:"Fixture",accountIds:[accountId]}});
  const jobB=await db.bulkJob.create({data:{runId:runB.id,agencyId:b.id,categoryId:created.id,templateId:templateB.id,email:"b@example.invalid",companyName:"B",state:"QUEUED"}});
  const status=await categoryMailingStatus(created.id,now);
  assert.equal(status.state,"closed");
  assert.match(status.reason,/hesabın günlük limiti/);
  await workOne(()=>now,async()=>{assert.fail("No SMTP or DNS attempt may occur when shared quota is exhausted");});
  assert.equal((await db.bulkJob.findUniqueOrThrow({where:{id:jobB.id}})).state,"QUEUED");
  assert.equal(await db.smtpDelivery.count(),0);
  console.log("PASS original data preserved, shared sender, detach preserves other category, separate system account, duplicate identity rejection, active queue guard, shared preview/worker quota.");
}
(process.argv[2]==="seed"?seed():verify()).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
