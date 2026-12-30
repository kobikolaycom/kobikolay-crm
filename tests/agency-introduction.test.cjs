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

test("approved daily plan starts at 10:20 Istanbul on all seven days and expires",()=>{
  const daily=day=>introductionWindow(new Date(day+"T09:00:00+03:00"),"2027-01-01","2027-02-10",true);
  assert.equal(daily("2026-12-31"),null);
  for (let i=1;i<=7;i++) {
    const day="2027-01-0"+i;
    assert.equal(daily(day).limit,250);
    assert.equal(daily(day).start,+new Date(day+"T10:20:00+03:00"));
    assert.equal(daily(day).end,+new Date(day+"T17:00:00+03:00"));
  }
  assert.equal(daily("2027-02-10").limit,250);
  assert.equal(daily("2027-02-11"),null);
});
