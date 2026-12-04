// Only a fresh, local PostgreSQL fixture; never a production connection.
const assert = require("node:assert/strict");
const url = new URL(process.env.DATABASE_URL || "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/staff_scope_test");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && !process.env.VERCEL_ENV);
require("tsx/cjs");
const db = require("../src/lib/prisma").default;
const { agencyRolePermissions, activityOwnerScope } = require("../src/lib/agency-role");
const { getCalendarDay, getCalendarMonth } = require("../src/services/calendar");
const { getOperationPage, getDashboardReport } = require("../src/services/category-report");
const { getDashboardOperations } = require("../src/services/dashboard-operations");
const { exportCategoryAgencies } = require("../src/services/agency-list");
const { AgencyService } = require("../src/services/AgencyService");
const { createReportWorkbook } = require("../src/services/report-workbook");
const { emptyReportFilters } = require("../src/lib/report-params");
const XLSX = require("xlsx");

async function run() {
  assert.equal(await db.user.count(), 0, "Requires empty test database");
  const A = "staff-fixture-a", B = "staff-fixture-b", alice = "staff-alice", bob = "staff-bob";
  const now = new Date("2026-12-04T10:00:00Z");
  const due = new Date("2026-12-04T08:00:00Z");
  const role = await db.role.create({ data: { name: "Fixture staff", permissions: ["agents:view","agents:edit","agents:export"] } });
  await db.businessCategory.createMany({ data: [{ id: A, name: "Test A", slug: A, formType: "SHORT" }, { id: B, name: "Test B", slug: B, formType: "SHORT" }] });
  await db.user.createMany({ data: [
    { id: alice, name: "Alice", email: "alice@example.test", password: "fixture-only", roleId: role.id, categoryAllCategories: false, categoryIds: [A] },
    { id: bob, name: "Bob", email: "bob@example.test", password: "fixture-only", roleId: role.id, categoryAllCategories: true },
  ] });
  await db.agency.createMany({ data: [
    { id: "firm-a1", documentNo: "1", companyName: "Firma A1", categoryId: A, status: "ACTIVE" },
    { id: "firm-a2", documentNo: "2", companyName: "Firma A2", categoryId: A, status: "ACTIVE" },
    { id: "firm-b", documentNo: "1", companyName: "Firma B", categoryId: B, status: "ACTIVE" },
  ] });
  const task = { agencyId: "firm-a1", type: "TASK_ASSIGNMENT", content: "Fixture own task", creatorId: bob, assignedToId: alice, status: "PENDING", createdAt: now, dueDate: due };
  await db.activity.createMany({ data: [
    { ...task, id: "alice-task" },
    { ...task, id: "bob-task", content: "Fixture other task", assignedToId: bob, dueDate: new Date("2026-12-04T07:00:00Z") },
    { ...task, id: "bob-reminder", content: "Fixture other reminder", type: "SELF_REMINDER", assignedToId: bob, agencyId: "firm-a2" },
    { ...task, id: "bob-completed", content: "Fixture other completed", status: "COMPLETED", assignedToId: bob },
    { ...task, id: "outside", agencyId: "firm-b", assignedToId: bob },
    { ...task, id: "call", type: "CALL_LOG", content: "Shared call", assignedToId: bob, status: "COMPLETED", dueDate: null, callStatus: "NORMAL" },
  ] });
  const users = await db.user.findMany({ include: { role: true }, orderBy: { id: "asc" } });
  assert.deepEqual(agencyRolePermissions(users[0].role, users[0]).allowedCategoryIds, [A]);
  assert.equal(agencyRolePermissions(users[1].role, users[1]).allowedCategoryIds, undefined);
  assert.equal(activityOwnerScope(role, bob, users[1]), bob, "All categories does not grant other staff's tasks");
  for (const [owner, expected, pending, taskId] of [[alice, ["alice-task","call"], 1, "alice-task"], [bob, ["bob-task","bob-reminder","bob-completed","call"], 2, "bob-task"], [undefined, ["alice-task","bob-task","bob-reminder","bob-completed","call"], 3, "bob-task"]]) {
    const history = await getOperationPage(A, { ...emptyReportFilters, page: 1 }, db, 50, now, owner);
    assert.deepEqual(history.rows.map(x=>x.id).sort(), expected.slice().sort());
    const day = await getCalendarDay(A, "2026-12-04", "all", 1, db, owner);
    assert.deepEqual(day.entries.map(x=>x.id).sort(), expected.slice().sort());
    const month = await getCalendarMonth(A, "2026-12-01", "2027-01-01", "all", db, owner);
    assert.equal(month.counts.reduce((n,d)=>n+d.total,0), expected.length);
    const report = await getDashboardReport(A, db, owner);
    assert.equal(report.stats.pendingTasks, pending);
    assert.equal(report.totalOperations, expected.length);
    assert.equal(report.tasks.length, pending);
    const dashboard = await getDashboardOperations(A, db, now, owner);
    assert.equal(dashboard.summary.pendingTasks, pending);
    assert.equal(dashboard.summary.dueToday, pending);
    assert.ok(dashboard.agenda.every(x=>expected.includes(x.id)));
    if(owner) assert.deepEqual(dashboard.staff.map(x=>x.id), [owner]);
    const rows=await exportCategoryAgencies({ categoryId:A, taskOwnerId:owner },db);
    assert.equal(rows.length, 2);
    assert.equal(rows.find(x=>x.agencyId==="firm-a1").taskId, taskId);
    const prioritized=await exportCategoryAgencies({categoryId:A,taskOwnerId:owner,focus:"openTasks"},db);
    assert.equal(prioritized.length,owner===alice?1:2);
    const card=await AgencyService.getById("firm-a1",owner);
    assert.deepEqual(card.activities.map(x=>x.id).sort(),expected.filter(id=>id!=="bob-reminder").sort());
    const book=await createReportWorkbook(db,{id:A,name:"Test A"},"dashboard",emptyReportFilters,expected.length,now,owner);
    assert.equal(book.rowCount,expected.length);
    const wb=XLSX.read(book.bytes,{type:"array"});
    const contents=XLSX.utils.sheet_to_json(wb.Sheets["İşlemler"],{header:1}).map(row=>row[2]);
    if(owner===alice)assert.ok(!contents.includes("Fixture other task"));
    if(owner===bob)assert.ok(!contents.includes("Fixture own task"));
  }
  // Unrestricted administrator's personal dashboard stays personal, while the
  // category totals and manager history keep their existing scope.
  const personal=await getDashboardOperations(A,db,now,undefined,alice);
  assert.equal(personal.summary.pendingTasks,1);
  assert.equal(personal.summary.priority.openTasks,1);
  assert.equal(personal.summary.dueToday,1);
  assert.deepEqual(personal.agenda.map(x=>x.id),["alice-task"]);
  assert.deepEqual(personal.teamTasks.map(x=>x.id).sort(),["bob-completed","bob-reminder","bob-task"]);
  assert.ok(personal.teamTasks.every(x=>x.assignedName==="Bob"&&x.creatorName==="Bob"));
  assert.equal((await getDashboardOperations(A,db,now,alice,alice)).teamTasks,undefined);
  assert.equal(personal.summary.totalAgencies,2);
  assert.equal(personal.summary.worked,2);
  const personalRows=await exportCategoryAgencies({categoryId:A,personalTaskOwnerId:alice,focus:"openTasks"},db);
  assert.deepEqual(personalRows.map(x=>x.taskId),["alice-task"]);
  const personalList=await exportCategoryAgencies({categoryId:A,personalTaskOwnerId:alice},db);
  assert.equal(personalList.find(x=>x.agencyId==="firm-a2").taskId,null);
  const personalReport=await getDashboardReport(A,db,undefined,alice);
  assert.equal(personalReport.stats.pendingTasks,1);
  assert.deepEqual(personalReport.tasks.map(x=>x.id),["alice-task"]);
  assert.equal(personalReport.totalOperations,5);
  const taskRow=personalReport.recentOperations.find(x=>x.id==="alice-task");
  assert.equal(taskRow.actorName,"Bob");
  assert.equal(taskRow.assignedName,"Alice");
  const personalBook=await createReportWorkbook(db,{id:A,name:"Test A"},"dashboard",emptyReportFilters,5,now,undefined,alice);
  const personalWb=XLSX.read(personalBook.bytes,{type:"array"});
  const summary=XLSX.utils.sheet_to_json(personalWb.Sheets["Özet"],{header:1});
  assert.equal(summary.find(row=>row[0]==="Bekleyen Görev")[1],1);
  assert.deepEqual(await exportCategoryAgencies({categoryId:B,allowedCategoryIds:[A],taskOwnerId:alice},db),[]);
  if(process.env.STAFF_SCOPE_UI_FIXTURE==="1"){
    const password=await require("bcryptjs").hash("local-test-password",10);
    const admin=await db.role.create({data:{name:"Super Admin",permissions:["*"],reportAllCategories:true}});
    await db.user.update({where:{id:alice},data:{password,roleId:admin.id}});
    await db.user.update({where:{id:bob},data:{password}});
  }
  console.log("PASS 2 personnel + administrator: individual categories, own tasks/reminders, shared calls, calendar day/month, dashboard counters, history, list priorities, company card and Excel.");
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
