const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("report scheduling runs only with a configured and matching secret", async () => {
  let checks = 0;
  const { GET } = load("app/api/cron/report/route.ts", {
    "next/server": { NextResponse: Response },
    "@/services/ReportService": { ReportService: {} },
    "@/services/report-export": {},
    "@/services/activity-notifications": {},
    "@/services/daily-report-delivery": {},
    "@/lib/crm-reset-maintenance": { crmResetPaused: async () => { checks++; return true; } },
  });
  const request = headers => ({ headers: new Headers(headers), nextUrl: new URL("http://localhost/?type=daily") });
  const previous = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal((await GET(request({}))).status, 503);
    process.env.CRON_SECRET = "local-fixture-only";
    assert.equal((await GET(request({}))).status, 401);
    assert.equal((await GET(request({authorization:"Bearer wrong-local-value"}))).status, 401);
    assert.equal(checks, 0);
    assert.equal((await GET(request({authorization:"Bearer local-fixture-only"}))).status, 200);
    assert.equal(checks, 1);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("a demo request cannot turn into a normal periodic distribution", async t => {
  const previous=process.env.CRON_SECRET;
  t.after(()=>{if(previous===undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET=previous;});
  process.env.CRON_SECRET="isolated-explicit-test";
  const calls=[];
  const { GET }=load("app/api/cron/report/route.ts",{
    "next/server":{NextResponse:Response},
    "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>false},
    "@/services/report-export":{removeExpiredReportExports:async()=>{}},
    "@/services/activity-notifications":{recoverActivityNotifications:async()=>calls.push(["recover-notifications"])},
    "@/services/daily-report-delivery":{
      sendDailyReportTest:async email=>{calls.push(["daily-test",email]);return {success:true};},
      scheduleDailyReports:async(_,source)=>calls.push(["schedule",source]),
    },
    "@/services/ReportService":{ReportService:{
      sendDemoReport:async(type,email)=>{calls.push([type,email]);return {success:true};},
      sendWeeklyReport:async()=>{calls.push(["weekly-real"]);return {success:true};},
    }},
  });
  const run=query=>GET({headers:new Headers({authorization:"Bearer "+process.env.CRON_SECRET}),nextUrl:new URL("http://localhost/?"+query)});
  assert.equal((await run("type=weekly&test=true")).status,400);
  assert.equal((await run("type=monthly&test=true")).status,400);
  assert.equal((await run("type=daily&test=true")).status,200);
  assert.equal((await run("type=weekly&test=true&email=admin@example.invalid")).status,200);
  assert.equal((await run("type=daily")).status,200);
  assert.equal((await run("type=daily&check=revision")).status,204);
  assert.equal((await run("type=weekly")).status,200);
  assert.deepEqual(calls,[["daily-test",undefined],["weekly","admin@example.invalid"],["schedule","cron"],["recover-notifications"],["schedule","revision"],["weekly-real"]]);
});
