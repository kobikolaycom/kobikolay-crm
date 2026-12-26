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

test("recovery requires explicit recent approval, main and an active queue deployment",async()=>{
  const {recover}=require("../scripts/recover-agency-runtime.cjs");
  const live="dpl_abcdefghijk123456789",stamp=String(Date.now());
  const env={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main",CRM_BULK_RELEASE:"approved-v1",
    VERCEL_GIT_COMMIT_MESSAGE:"[recover-intro:"+stamp+":"+live+"]"};
  const calls=[];
  const start=async (...args)=>calls.push(args);
  for (const patch of [{VERCEL_ENV:"preview"},{VERCEL_GIT_COMMIT_REF:"dev"},{CRM_BULK_RELEASE:""},{VERCEL_GIT_COMMIT_MESSAGE:"release"},
    {VERCEL_GIT_COMMIT_MESSAGE:"[recover-intro:1000000000000:"+live+"]"},
    {VERCEL_GIT_COMMIT_MESSAGE:"[recover-intro:"+stamp+":bad]"}]) await recover({...env,...patch},start);
  assert.equal(calls.length,0);
  await recover(env,start);
  assert.deepEqual(calls,[[stamp,live]]);
});

test("the dedicated timer is bound to one GitHub repository, workflow, event and main branch",()=>{
  const {isIntroductionScheduler: valid}=load("lib/bulk/scheduler-auth.ts",{});
  const claims={repository:"kobikolaycom/kobikolay-crm",repository_id:"1247578400",repository_owner_id:"270930144",
    workflow_ref:"kobikolaycom/kobikolay-crm/.github/workflows/agency-introduction.yml@refs/heads/main",
    ref:"refs/heads/main",event_name:"schedule"};
  assert.equal(valid(claims),true);
  for(const key of Object.keys(claims)) assert.equal(valid({...claims,[key]:"other"}),false);
  assert.equal(valid({...claims,event_name:"pull_request"}),false);
});
