// Use an empty, isolated local database. SMTP, queues and Meta are all stubbed.
const assert=require("node:assert/strict");
const url=new URL(process.env.DATABASE_URL||"http://invalid");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/activity_notification_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL&&!process.env.VERCEL_ENV);
require("tsx/cjs");
const db=require("../src/lib/prisma").default;
const load=require("../tests/helpers/load-module.cjs");
const {AgencyService}=require("../src/services/AgencyService");
const role=require("../src/lib/agency-role");
const tasks=require("../src/lib/task-scope");
const renderer=require("../src/lib/activity-notification");
const A="category-a",B="category-b",C="category-no-manager",alice="staff-a",bob="staff-b";
const queued=[], delivered=[];
class MailDeliveryError extends Error {constructor(message,rejected=false,spam=false,retrySafe=false){super(message);Object.assign(this,{rejected,spam,retrySafe});}}
let maintenance=false;
const notifications=load("services/activity-notifications.ts",{
  "@vercel/queue":{send:async(topic,payload,options)=>queued.push({topic,payload,options})},
  "@/lib/prisma":{default:db},"@/lib/crm-reset-maintenance":{crmResetPaused:async()=>maintenance},
  "@/lib/agency-role":role,"@/lib/activity-notification":renderer,
  "./MailService":{MailDeliveryError,MailService:{sendEmail:async()=>assert.fail("Real email dispatch is forbidden in this fixture")}},
});
const {ActivityService}=load("services/ActivityService.ts",{
  "@/lib/prisma":{default:db},"@/services/AgencyService":{AgencyService},"@/lib/task-scope":tasks,
  "@/lib/task-completion":require("../src/lib/task-completion"),
  "./activity-notifications":notifications,
  "@/services/MetaConversionsService":{MetaConversionsService:{sendContactedEvent:async()=>{},sendQualifiedEvent:async()=>{}}},
});
const time=()=>new Date(Date.now()+10000);
const fakeSend=async args=>{assert.ok(args.to.endsWith("@example.invalid"));assert.equal(args.categoryId,undefined);assert.equal(args.accountId,undefined);delivered.push(args);return true;};

async function seed(){
  assert.equal(await db.user.count(),0);
  const r=await db.role.create({data:{name:"Fixture staff",permissions:["agents:view","agents:edit"],reportAllCategories:true}});
  await db.user.createMany({data:[{id:alice,email:"alice@example.invalid",name:"Alice",password:"fixture",roleId:r.id},{id:bob,email:"bob@example.invalid",name:"Bob",password:"fixture",roleId:r.id}]});
  await db.businessCategory.createMany({data:[{id:A,name:"A",slug:"a",formType:"SHORT"},{id:B,name:"B",slug:"b",formType:"SHORT"},{id:C,name:"No manager",slug:"c",formType:"SHORT"}]});
  await db.agency.createMany({data:[{id:"firm-a",companyName:"Fixture A",documentNo:"1",categoryId:A},{id:"firm-b",companyName:"Fixture B",documentNo:"1",categoryId:B},{id:"firm-c",companyName:"Fixture C",documentNo:"1",categoryId:C}]});
  await db.activity.createMany({data:[{id:"historical-call",agencyId:"firm-a",type:"CALL_LOG",status:"COMPLETED",creatorId:alice,assignedToId:alice,content:"Existing record",callStatus:"REACHED"}]});
}
async function verify(){
  assert.equal(await db.activity.count(),1);
  assert.equal(await db.activityNotification.count(),0,"No historical mail replay");
  assert.equal((await db.businessCategory.findUniqueOrThrow({where:{id:A}})).notificationEmail,null);
  await db.businessCategory.update({where:{id:A},data:{notificationEmail:"manager-a@example.invalid"}});
  await db.businessCategory.update({where:{id:B},data:{notificationEmail:"manager-b@example.invalid"}});
  process.env.VERCEL_ENV="production"; // only mock queue + mail, on the loopback fixture
  const task=await ActivityService.createActivity("firm-a","TASK_ASSIGNMENT","Örnek görev, <bilgi>",new Date("2026-12-05T00:00:00Z"),alice,bob);
  const assignment=await db.activityNotification.findFirstOrThrow({where:{activityId:task.id,kind:"TASK_ASSIGNED"}});
  assert.equal(assignment.recipient,"bob@example.invalid");
  assert.deepEqual(queued.at(-1).payload,{id:assignment.id});
  for(const blank of [undefined,"","   \n \t","a".repeat(8001)]) {
    await assert.rejects(()=>ActivityService.completeTask(task.id,"firm-a",bob,bob,blank),/açıklama yazın/);
    assert.equal((await db.activity.findUniqueOrThrow({where:{id:task.id}})).status,"PENDING");
    assert.equal(await db.activityNotification.count({where:{activityId:task.id}}),1);
  }
  assert.equal(await ActivityService.completeTask(task.id,"firm-a",alice,alice,"Açıklama"),false,"Only the assignee can complete the task as an ordinary staff member");
  assert.equal(await ActivityService.completeTask(task.id,"firm-a",bob,bob,"  Kontrol tamamlandı  "),true);
  assert.equal((await db.activity.findUniqueOrThrow({where:{id:task.id}})).completionNote,"Kontrol tamamlandı");
  assert.equal(await ActivityService.completeTask(task.id,"firm-a",bob,bob,"duplicate"),false);
  const completed=await db.activityNotification.findFirstOrThrow({where:{activityId:task.id,kind:"TASK_COMPLETED"}});
  assert.equal(completed.recipient,"alice@example.invalid");
  assert.equal(await db.activityNotification.count({where:{activityId:task.id}}),2);
  await Promise.all([notifications.processActivityNotification(assignment.id,time,fakeSend),notifications.processActivityNotification(assignment.id,time,fakeSend)]);
  await notifications.processActivityNotification(completed.id,time,fakeSend);
  assert.equal(delivered.length,2);
  assert.equal(delivered[0].to,"bob@example.invalid");
  assert.equal(delivered[1].to,"alice@example.invalid");
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:assignment.id}})).state,"SENT");
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:completed.id}})).state,"SENT");
  assert.ok(delivered[0].text.includes("Örnek görev, <bilgi>"));
  assert.ok(delivered[0].html.includes("&lt;bilgi&gt;"));
  assert.ok(delivered[1].text.includes("Kontrol tamamlandı"));
  const self=await ActivityService.createActivity("firm-a","SELF_REMINDER","Kendi takibi",undefined,alice,alice);
  assert.equal(await ActivityService.completeTask(self.id,"firm-a",alice,alice,"Kendi takip sonucum"),true);
  assert.equal(await db.activityNotification.count({where:{activityId:self.id}}),0);
  const other=await ActivityService.createActivity("firm-a","SELF_REMINDER","Önceki başka kişiye atanmış takip",undefined,alice,bob);
  const results=["NO_ANSWER","BUSY","WRONG_NUMBER","GOOD","NORMAL","BAD","REACHED"];
  for(const [i,outcome] of results.entries()){
    const activity=await ActivityService.createActivity(i%2?"firm-b":"firm-a","CALL_LOG","Açıklama: "+outcome,undefined,bob,bob,outcome);
    const job=await db.activityNotification.findFirstOrThrow({where:{activityId:activity.id}});
    assert.equal(job.recipient,i%2?"manager-b@example.invalid":"manager-a@example.invalid");
    await notifications.processActivityNotification(job.id,time,fakeSend);
    assert.ok(delivered.at(-1).text.includes("Açıklama: "+outcome));
  }
  assert.equal((await db.activity.findUniqueOrThrow({where:{id:other.id}})).status,"PENDING","Call does not auto-complete a colleague's assigned reminder");
  const unconfigured=await ActivityService.createActivity("firm-c","CALL_LOG","No recipient",undefined,alice,alice,"BUSY");
  assert.equal((await db.activityNotification.findFirstOrThrow({where:{activityId:unconfigured.id}})).state,"SKIPPED");
  const changed=await ActivityService.createActivity("firm-b","CALL_LOG","Changed manager",undefined,alice,alice,"NORMAL");
  const changedJob=await db.activityNotification.findFirstOrThrow({where:{activityId:changed.id}});
  await db.businessCategory.update({where:{id:B},data:{notificationEmail:"new-manager@example.invalid"}});
  const count=delivered.length;
  await notifications.processActivityNotification(changedJob.id,time,fakeSend);
  assert.equal(delivered.length,count);
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:changedJob.id}})).state,"SKIPPED");
  const safe=await ActivityService.createActivity("firm-a","CALL_LOG","Safe failure",undefined,alice,alice,"BUSY");
  const safeJob=await db.activityNotification.findFirstOrThrow({where:{activityId:safe.id}});
  const later=()=>new Date(Date.now()+120000);
  assert.equal(await notifications.processActivityNotification(safeJob.id,time,async()=>{throw new MailDeliveryError("fixture temporary",false,false,true);}),60);
  assert.equal(await notifications.processActivityNotification(safeJob.id,later,fakeSend),null);
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:safeJob.id}})).attempts,2);
  const uncertain=await ActivityService.createActivity("firm-a","CALL_LOG","Uncertain",undefined,alice,alice,"BUSY");
  const uncertainJob=await db.activityNotification.findFirstOrThrow({where:{activityId:uncertain.id}});
  await notifications.processActivityNotification(uncertainJob.id,time,async()=>{throw new Error("fixture delivery ambiguity");});
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:uncertainJob.id}})).state,"UNCERTAIN");
  await notifications.processActivityNotification(uncertainJob.id,later,async()=>assert.fail("Ambiguous deliveries must not repeat"));
  const revoke=await db.activityNotification.findFirstOrThrow({where:{activityId:other.id}});
  await db.user.update({where:{id:bob},data:{categoryAllCategories:false,categoryIds:[B]}});
  await notifications.processActivityNotification(revoke.id,time,async()=>assert.fail("Revoked category must not receive notification"));
  assert.equal((await db.activityNotification.findUniqueOrThrow({where:{id:revoke.id}})).state,"SKIPPED");
  maintenance=true;
  assert.equal(await notifications.processActivityNotification("any-id",time,fakeSend),600);
  assert.equal(await db.smtpDelivery.count(),0);
  console.log("PASS historical records unchanged; assignment/completion recipients; seven call outcomes; category-specific manager; own tasks; duplicate callbacks; permission revocation; safe retry; uncertainty; maintenance; no real mail.");
}
(process.argv[2]==="seed"?seed():verify()).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
