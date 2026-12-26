// Run against a fresh local PostgreSQL database after prisma db push.
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const destination = new URL(process.env.DATABASE_URL || "about:blank");
if (destination.hostname !== "127.0.0.1" || destination.pathname !== "/daily_report_fixture" ||
    process.env.VERCEL_ENV || process.env.CRM_YENI_DATABASE_URL) {
  throw new Error("Bu senaryo yalnızca yerel daily_report_fixture test veritabanında çalışır.");
}
require("tsx/cjs");
const db = require("../src/lib/prisma").default;
const { collectDailyCategories } = require("../src/services/daily-report-data");

async function run() {
  const start = new Date("2026-11-30T21:00:00Z");
  const before = new Date(+start - 1);
  const end = new Date("2026-12-01T21:00:00Z");
  assert.equal(await db.businessCategory.count(), 0, "Yeni test veritabanı kullanılmalı.");
  assert.deepEqual(await collectDailyCategories(start, end), []);
  const categories = ["acente", "otel", "bos"];
  await db.businessCategory.createMany({ data: categories.map((id, sortOrder) => ({
    id, name: id, slug: id, formType: "SHORT", sortOrder,
  })) });
  await db.role.createMany({ data: [
    {id: "manager", name: "Super Admin", permissions: [], reportAllCategories: false},
    {id: "otel-role", name: "Otel rolü", permissions: [], reportAllCategories: false, reportCategoryIds: ["otel"]},
    {id: "inactive-role", name: "Ayrılan", permissions: []},
  ] });
  await db.user.createMany({ data: [
    ["ada","Ada","manager",true], ["can","Can","otel-role",true], ["eski","Eski","inactive-role",false],
  ].map(([id, name, roleId, isActive]) => ({id, name, roleId, isActive, email: id + "@fixture.invalid", password: "fixture"})) });
  await db.business.create({data:{id:"shared",companyName:"Ortak firma",createdAt:before}});
  await db.agency.createMany({data:[
    ["a","Ortak firma","acente",start,"shared"], ["b","Ortak firma","otel",before,"shared"],
    ["x","Eski kayıt","acente",before,null], ["y","Yarın","acente",end,null],
    ["orphan","Kategorisiz",null,start,null],
  ].map(([id,companyName,categoryId,createdAt,businessId]) => ({id,companyName,categoryId,createdAt,businessId,documentNo:id}))});
  const calls = Array.from({length:12}, (_, i) => ({
    id:"daycall"+i, agencyId:i===11 ? "x":"a", type:"CALL_LOG", creatorId:"ada", assignedToId:"ada",
    content:"Not "+i, createdAt:new Date(+start+i*1000), callStatus:["GOOD","GOOD","REACHED"][i] || (i===11 ? "NORMAL":"NO_ANSWER"),
  }));
  await db.activity.createMany({data:[
    ...calls, ...[["before","a","ada",before],["end","a","ada",end],["bcall","b","eski",start],
      ["orphan-call","orphan","ada",start]].map(([id,agencyId,creatorId,createdAt])=>({
      id,agencyId,creatorId,createdAt,assignedToId:creatorId,type:"CALL_LOG",callStatus:"BAD",content:"",
    })),
    {id:"reminder",agencyId:"x",creatorId:"ada",assignedToId:"ada",type:"SELF_REMINDER",content:"Teklifi takip et",createdAt:before,dueDate:new Date(+start+15000)},
    {id:"complete",agencyId:"a",creatorId:"ada",assignedToId:"ada",type:"SELF_REMINDER",status:"COMPLETED",content:"Tamamlandı",createdAt:before,updatedAt:start,dueDate:start},
  ]});
  await db.mailLog.createMany({ data:[
    ["accepted","a","ada","SENT",start],["future","a","ada","SENT",end],["not-sent","a","ada","FAILED",null],
    ["unattributed","b",null,"SENT",start],
  ].map(([id,agencyId,sentById,status,sentAt]) => ({id,agencyId,sentById,status,sentAt,subject:"Konu",content:"İçerik",createdAt:before})) });
  await db.smtpDelivery.create({data:{accountId:"smtp",accountName:"Deneme",fromName:"Gönderici",fromEmail:"from@fixture.invalid",recipient:"a@fixture.invalid",subject:"Konu",status:"SENT",mailLogId:"accepted",createdAt:start}});
  await db.campaign.create({data:{id:"campaign",ownerId:"ada",name:"Önceki kampanya",subject:"Konu",content:"İçerik"}});
  await db.campaignLog.create({data:{campaignId:"campaign",agencyId:"a",status:"SENT",sentAt:null,createdAt:start}});
  await db.smtpAccount.create({data:{id:"smtp",name:"Deneme hesabı",fromName:"Deneme",fromEmail:"from@fixture.invalid",
    host:"fixture.invalid",port:465,security:"SSL_TLS",username:"fixture",password:"test",dailyLimit:150,warmStarted:before,lastBulkAt:start}});
  await db.bulkPolicy.create({data:{id:1,dailyLimit:150}});
  await db.bulkRun.createMany({data:["acente","otel"].map(categoryId=>({
    id:"run-"+categoryId,categoryId,categoryName:categoryId,ownerId:"ada",templateId:"t",templateName:"T",content:"T",subject:"T",accountIds:["smtp"],createdAt:start,
  }))});
  const jobs = Array.from({length:150}, (_, i)=>({
    id:"j"+i,agencyId:"a",companyName:"Ortak firma",accountId:"smtp",runId:"run-acente",categoryId:"acente",templateId:"t"+i,
    email:(i===0?" YES@fixture.invalid ":i+"@fixture.invalid"),state:i===0 ? "BOUNCED" : i===1 ? "SENT":"ERROR",attemptedAt:start,finishedAt:start,
  }));
  await db.bulkJob.createMany({data:[...jobs, {id:"queued",agencyId:"b",categoryId:"otel",companyName:"Ortak firma",runId:"run-otel",
    email:"b@fixture.invalid",templateId:"t",state:"QUEUED"}]});
  await db.bulkAudit.createMany({data:[
    {actor:"test",action:"BOUNCED",detail:{jobId:"j0"},createdAt:start},
    {actor:"test",action:"REJECTED",detail:{email:"unknown@fixture.invalid"},createdAt:start},
    {actor:"test",action:"REJECTED",detail:{jobId:"j2"},createdAt:end},
  ]});
  const at = performance.now();
  const result = await collectDailyCategories(start,end);
  const [agency,hotel,empty] = result;
  assert.deepEqual(result.map(c=>c.name),categories);
  for (const [c,calls,newBusinesses,sent,positive] of [[agency,12,1,2,2],[hotel,1,0,1,0],[empty,0,0,0,0]]) {
    assert.deepEqual([c.calls,c.newBusinesses,c.sent,c.positive],[calls,newBusinesses,sent,positive]);
  }
  assert.equal(agency.staff.length,1);
  const [actor] = agency.staff;
  assert.deepEqual([actor.name, actor.calls, actor.sent, actor.contacts.length],["Ada",12,2,10]);
  assert.deepEqual(actor.contacts[0],{company:"Eski kayıt",result:"Tekrar aranacak",note:"Not 11"});
  assert.deepEqual(hotel.staff.map(s=>[s.name,s.calls,s.sent]),[
    ["Ada",0,0],["Can",0,0],["Eski",1,0],["Personel kaydedilmemiş",0,1],
  ]);
  assert.deepEqual(empty.staff.map(s=>s.name),["Ada"]);
  assert.deepEqual(agency.attention.waiting,["Eski kayıt — Teklifi takip et"]);
  assert.deepEqual(agency.attention.bounced,["yes@fixture.invalid"]);
  assert.deepEqual(hotel.attention.bounced,[]);
  assert.deepEqual(empty.attention,{waiting:[],bounced:[],limits:[]});
  assert.deepEqual(agency.attention.limits,["Kategori günlük limiti doldu (150).","Deneme hesabı gönderici hesabının günlük limiti doldu (20)."]);
  assert.deepEqual(hotel.attention.limits,["Bu kategorideki gönderimler genel günlük limit nedeniyle bekliyor.","Deneme hesabı gönderici hesabının günlük limiti doldu (20)."]);
  await db.bulkAudit.createMany({data:Array.from({length:8},(_,i)=>({
    actor:"test",action:"REJECTED",detail:{jobId:"j"+i},createdAt:new Date(+start+(i+1)*10000),
  }))});
  await db.agency.create({data:{id:"open",companyName:"Önceki görüşme",categoryId:"otel",documentNo:"open",createdAt:before}});
  await db.activity.create({data:{agencyId:"open",creatorId:"ada",assignedToId:"ada",type:"CALL_LOG",
    callStatus:"NORMAL",content:"Önceki günden bekliyor",createdAt:before}});
  await db.activity.update({where:{id:"reminder"},data:{content:"Uzun not ".repeat(30)}});
  const again = await collectDailyCategories(start,end);
  assert.deepEqual(again[1].attention.waiting,["Önceki görüşme — Önceki günden bekliyor"]);
  assert.equal(again[1].calls,1);
  assert.deepEqual(again[0].attention.bounced,["7","6","5","4","3"].map(s=>s+"@fixture.invalid"));
  const [compact] = again[0].attention.waiting;
  const [,note] = compact.split(" — ");
  assert.equal(Array.from(note).length,75);
  assert.ok(note.endsWith("…"));
  // Periodic reports preserve the category boundary for both the current and the preceding period.
  const weekStart = new Date(+start - 86400000);
  const lastWeek = new Date(+weekStart - 7 * 86400000);
  await db.mailLog.update({where:{id:"accepted"},data:{openedAt:start,clickedAt:start}});
  await db.activity.createMany({data:[
    {id:"overdue-task",agencyId:"a",creatorId:"ada",assignedToId:"ada",type:"TASK_ASSIGNMENT",content:"Teklif bekliyor",createdAt:before,dueDate:start},
    {id:"completed-task",agencyId:"b",creatorId:"ada",assignedToId:"ada",type:"TASK_ASSIGNMENT",content:"Tamamlandı",status:"COMPLETED",createdAt:before,updatedAt:start,dueDate:start},
    {id:"previous-call",agencyId:"b",creatorId:"can",assignedToId:"can",type:"CALL_LOG",content:"Önceki hafta",createdAt:lastWeek},
  ]});
  const [weekAgency,weekHotel,weekEmpty] = await collectDailyCategories(weekStart,end,lastWeek);
  assert.deepEqual([weekAgency.periodic.opened,weekAgency.periodic.clicked,weekAgency.periodic.tasksCreated,weekAgency.periodic.tasksCompleted],[1,1,1,0]);
  assert.deepEqual([weekHotel.periodic.opened,weekHotel.periodic.clicked,weekHotel.periodic.tasksCreated,weekHotel.periodic.tasksCompleted],[0,0,1,1]);
  assert.deepEqual(weekAgency.periodic.hotLeads,["Ortak firma"]);
  assert.deepEqual(weekHotel.periodic.hotLeads,[]);
  assert.match(weekAgency.periodic.overdue[0],/Teklif bekliyor/);
  assert.deepEqual(weekHotel.periodic.overdue,[]);
  assert.deepEqual(weekAgency.attention.limits,["01.12.2026"]);
  assert.deepEqual(weekHotel.attention.limits,[]);
  assert.equal(weekHotel.periodic.previous.calls,1);
  assert.equal(weekAgency.periodic.previous.calls,0);
  assert.equal(weekEmpty.periodic.previous.calls,0);
  const { collectManagerBrief } = require("../src/services/manager-brief-data");
  const { demoDestination } = require("../src/lib/demo-link");
  const initial=await collectManagerBrief(start,end);
  assert.equal(initial.mail.attempted,0);
  assert.equal(initial.total,0);
  assert.deepEqual(initial.backlog,[]);
  await db.agency.createMany({data:[
    {id:"example",documentNo:"TEST-AM-20300101",categoryId:"acente",companyName:"Example"},
    {id:"removed",documentNo:"removed",categoryId:"acente",companyName:"Deleted",status:"DELETED"},
  ]});
  await db.bulkRun.create({data:{id:"demo",ownerId:"ada",categoryId:"acente",categoryName:"acente",
    templateId:"demo",templateName:"Demo",subject:"Mail",content:'<a href="'+demoDestination+'">Demo</a>',accountIds:["smtp"]}});
  const demoJobs=[
    ["sent1","a","SENT"],["sent2","a","SENT"],["sent3","b","SENT"],["return","x","BOUNCED"],
    ["reject","y","REJECTED"],["err","x","ERROR"],["skip","a","SKIPPED"],["untracked","orphan","SENT"],
    ["test","example","SENT"],["del","removed","SENT"],["later","x","SENT",end],
  ];
  await db.bulkJob.createMany({data:demoJobs.map(([id,agencyId,state,attemptedAt=start])=>({
    id,agencyId,state,attemptedAt,accountId:"smtp",runId:"demo",categoryId:"acente",companyName:"Fixture",
    email:"fixture@example.invalid",templateId:"demo-"+id,finishedAt:attemptedAt,
  }))});
  await db.mailLog.createMany({data:demoJobs.filter(([id])=>id!=="untracked").map(([id,agencyId])=>({
    id:"bulk-"+id,agencyId,trackingId:"amdemo_"+id,subject:"Demo",content:demoDestination,status:"SENT",
    openedAt:start,clickedAt:id==="sent3"?end:start,sentAt:start,
  }))});
  const task=(id,agencyId,createdAt,status="PENDING",dueDate=null)=>({
    id,agencyId,createdAt,creatorId:"ada",assignedToId:"can",type:"TASK_ASSIGNMENT",content:"Takip\n  et",status,dueDate,
  });
  await db.activity.createMany({data:[
    task("today","a",start),task("done","a",start,"COMPLETED"),task("cancel","a",start,"CANCELLED"),
    task("next-day","a",end),task("hidden","removed",start),task("test-task","example",before),
    task("late","b",before,"PENDING",start),task("future","b",before,"PENDING",end),
    task("no-date","a",before),task("closed","a",before,"COMPLETED",start),
  ]});
  const brief=await collectManagerBrief(start,end);
  assert.deepEqual(brief.mail,{attempted:5,accepted:3,opened:2,clicked:1,bounced:1,rejected:1,uncertain:1,untracked:1});
  assert.deepEqual([brief.total,brief.completed,brief.cancelled],[3,1,1]);
  const first=brief.assignments[0];
  assert.deepEqual([first.creator,first.assignee,first.status,first.content],["Ada","Can","PENDING","Takip et"]);
  assert.deepEqual(brief.backlog,[{assignee:"Can",pending:3,overdue:1}]);
  await db.activity.createMany({data:Array.from({length:9},(_,i)=>task("added-"+i,"a",start))});
  const busy=await collectManagerBrief(start,end);
  assert.equal(busy.total,12);
  assert.equal(busy.assignments.length,8);
  console.log("Manager brief, unique demo clicks, delivery states and team task boundaries PASS");
  console.log("PostgreSQL: 3 kategori, 150 deneme, İstanbul gün sınırları, izinli personel, tekrar sayımı ve uyarılar doğrulandı ("+Math.round(performance.now()-at)+" ms).");
}

run().catch(error => { console.error(error); process.exitCode=1; }).finally(()=>db.$disconnect());
