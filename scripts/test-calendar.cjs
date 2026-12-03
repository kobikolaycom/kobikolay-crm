// Test the actual calendar SQL with synthetic records, then roll back all additions.
const assert = require("node:assert/strict");
const url = new URL(process.env.DATABASE_URL || "http://invalid");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/demo_workflow_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && !process.env.VERCEL_ENV);
require("tsx/cjs");
const db = require("../src/lib/prisma").default;
const {getCalendarDay,getCalendarMonth} = require("../src/services/calendar");
const {calendarGrid} = require("../src/lib/calendar-params");

async function run() {
  const categoryId = "demo-workflow-fixture";
  const category = await db.businessCategory.findUnique({where:{id:categoryId}});
  assert.equal(category?.name,"DEMO CRM TEST");
  const grid = calendarGrid("2026-12");
  const month = await getCalendarMonth(categoryId,grid.start,grid.until,"all");
  assert.equal(month.counts.reduce((n,d)=>n+d.total,0),21);
  const day = await getCalendarDay(categoryId,"2026-12-03","MANUAL_NOTE",1);
  assert.equal(day.total,2);
  assert.ok(day.entries.every(entry=>entry.kind==="MANUAL_NOTE"&&entry.companyName.startsWith("DEMO")));
  assert.equal((await getCalendarDay(categoryId,"2026-12-03","EMAIL",1)).total,5);
  assert.equal((await getCalendarDay(categoryId,"2026-12-03","CALL_LOG",1)).total,9);
  assert.ok(month.entries.every(entry=>entry.companyName.startsWith("DEMO")));
  assert.ok(month.counts.every(c=>month.entries.filter(e=>e.day===c.day).length===Math.min(3,c.total)));
  console.log("PASS existing demo: 21 events; 9 calls, 2 notes, 5 mails, 5 tasks/reminders; max 3 previews per date");

  const rollback = new Error("intentional fixture rollback");
  await assert.rejects(db.$transaction(async tx=>{
    const agency = await tx.agency.findFirstOrThrow({where:{categoryId,status:{not:"DELETED"}}});
    const actor = await tx.user.findUniqueOrThrow({where:{id:"demo-a"}});
    const other = await tx.businessCategory.create({data:{name:"Calendar scope QA",slug:"calendar-scope-qa",formType:"SHORT"}});
    const outside = await tx.agency.create({data:{categoryId:other.id,companyName:"Out of scope",documentNo:"CAL-OUT"}});
    const deleted = await tx.agency.create({data:{categoryId,companyName:"Deleted QA",documentNo:"CAL-DELETED",status:"DELETED"}});
    const task = {agencyId:agency.id,creatorId:actor.id,assignedToId:actor.id,type:"TASK_ASSIGNMENT",status:"PENDING",content:"Calendar QA",createdAt:new Date("2027-02-01T12:00:00Z")};
    const due = new Date("2027-02-02T21:00:00Z");
    const legacy = new Date("2027-02-03T00:00:00Z");
    const call = {...task,type:"CALL_LOG",status:"COMPLETED",callStatus:"NORMAL",dueDate:null};
    await tx.activity.createMany({data:[
      ...Array.from({length:60},(_,i)=>({...task,id:"cal-test-task-"+i,dueDate:i===0?legacy:due})),
      {...task,id:"cal-test-deleted",agencyId:deleted.id,dueDate:due},
      {...task,id:"cal-test-outside",agencyId:outside.id,dueDate:due},
      {...call,id:"cal-test-before",createdAt:new Date("2027-02-02T20:59:59Z")},
      {...call,id:"cal-test-start",createdAt:due},
      {...call,id:"cal-test-end",createdAt:new Date("2027-02-03T20:59:59Z")},
      {...call,id:"cal-test-after",createdAt:new Date("2027-02-03T21:00:00Z")},
    ]});
    const range = calendarGrid("2027-02");
    const result = await getCalendarMonth(categoryId,range.start,range.until,"all",tx);
    assert.equal(result.counts.find(c=>c.day==="2027-02-03").total,62);
    assert.equal(result.entries.filter(e=>e.day==="2027-02-03").length,3);
    const first = await getCalendarDay(categoryId,"2027-02-03","all",1,tx);
    const second = await getCalendarDay(categoryId,"2027-02-03","all",2,tx);
    assert.equal(first.total,62);
    assert.equal(first.entries.length,50);
    assert.equal(second.entries.length,12);
    const combined = [...first.entries,...second.entries];
    assert.equal(new Set(combined.map(e=>e.id)).size,62);
    assert.equal(combined.filter(e=>e.allDay && e.kind==="TASK_ASSIGNMENT").length,60);
    assert.ok(combined.some(e=>e.id==="cal-test-task-0" && e.day==="2027-02-03"));
    assert.ok(combined.some(e=>e.id==="cal-test-start")&&combined.some(e=>e.id==="cal-test-end"));
    assert.ok(!combined.some(e=>["cal-test-before","cal-test-after","cal-test-deleted","cal-test-outside"].includes(e.id)));
    assert.equal((await getCalendarDay(categoryId,"2027-02-03","TASK_ASSIGNMENT",1,tx)).total,60);
    assert.equal((await getCalendarDay(categoryId,"2027-02-03","CALL_LOG",1,tx)).total,2);
    assert.equal((await getCalendarDay(categoryId,"2027-02-03","all",99,tx)).page,1);
    assert.equal((await getCalendarDay(categoryId,"2027-02-08","all",1,tx)).total,0);
    console.log("PASS 62 same-day records including both Turkish midnight boundaries, pagination, filters and isolation");
    throw rollback;
  },{timeout:20000}),error=>error===rollback);
  assert.equal(await db.activity.count({where:{id:{startsWith:"cal-test-"}}}),0);
  console.log("PASS synthetic additions rolled back; no persistent record changes");
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
