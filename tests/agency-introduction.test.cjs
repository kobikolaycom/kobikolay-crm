const assert = require("node:assert/strict");
const test = require("node:test");
const load = require("./helpers/load-module.cjs");
const {introductionWindow, introductionDelay}=load("lib/bulk/agency-hours.ts",{});
const calendar = (date,time) => introductionWindow(new Date(date+"T"+time+":00+03:00"),"2026-12-26","2027-02-10");
test("Istanbul opens staggered weekdays, Saturday 100, closed Sunday, inclusive expiry",()=>{
  assert.equal(calendar("2026-12-25","12:00"),null);
  assert.equal(calendar("2026-12-27","16:00"),null);
  assert.equal(calendar("2026-12-26","17:20").limit,100);
  assert.equal(calendar("2026-12-26","19:59").limit,100);
  assert.equal(calendar("2026-12-26","20:00"),null);
  assert.equal(calendar("2027-02-10","16:59").limit,250);
  assert.equal(calendar("2027-02-10","17:00"),null);
  assert.equal(calendar("2027-02-11","10:30"),null);
  ["10:00","10:10","10:20","10:30","11:00","17:00"].forEach((at,i)=>{
    const day="2027-01-"+String(i+4).padStart(2,"0");
    assert.equal(calendar(day,"08:00").start,+new Date(day+"T"+at+":00+03:00"));
  });
  assert.deepEqual([0,1,49,50,51,100,150,200].map(introductionDelay),[60,60,60,600,60,600,600,600]);
});

test("release recovery only contacts the production CRM for a recent opt-in",async()=>{
  const {recover}=require("../scripts/recover-agency-runtime.cjs");
  const env={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main",CRM_BULK_RELEASE:"approved-v1",
    CRON_SECRET:"fixture-only",VERCEL_GIT_COMMIT_MESSAGE:"[recover-intro:"+Date.now()+"]"};
  const calls=[];
  const request=async (url,options)=>{calls.push({url,options});return {status:204};};
  for(const patch of [{VERCEL_ENV:"preview"},{VERCEL_GIT_COMMIT_REF:"dev"},{VERCEL_GIT_COMMIT_MESSAGE:"release"},
    {VERCEL_GIT_COMMIT_MESSAGE:"[recover-intro:1000000000000]"}]) await recover({...env,...patch},request);
  for(const patch of [{CRON_SECRET:""},{CRM_BULK_RELEASE:""},{VERCEL_PROJECT_PRODUCTION_URL:"example.invalid"}])
    await assert.rejects(recover({...env,...patch},request));
  assert.equal(calls.length,0);
  await recover(env,request);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,"https://kobikolay-crm.vercel.app/api/bulk/recover?scope=intro");
  assert.equal(calls[0].options.redirect,"error");
  assert.equal(calls[0].options.headers.Authorization,"Bearer fixture-only");
  await assert.rejects(recover(env,async()=>({status:403})));
});
