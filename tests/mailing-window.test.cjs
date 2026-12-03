const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const window = load("lib/bulk/window.ts", {});
const {dayStart, windowStart, windowEnd} = load("lib/bulk/policy.ts", {"./window":window});
const setting = {startHour:9,startMinute:15,endHour:18,endMinute:30,weekends:false};
const tr = value => new Date(value + "+03:00");
const iso = date => date.toISOString();

test("mailing windows use exact Istanbul minutes, include the start and exclude the end", () => {
  const before = tr("2026-12-03T09:14:59");
  const start = tr("2026-12-03T09:15:00");
  const inside = tr("2026-12-03T18:29:59");
  const end = tr("2026-12-03T18:30:00");
  assert.equal(iso(dayStart(start)), "2026-12-02T21:00:00.000Z");
  assert.equal(+windowStart(before,setting),+start);
  assert.equal(+windowStart(start,setting),+start);
  assert.equal(+windowStart(inside,setting),+inside);
  assert.equal(+windowEnd(inside,setting),+end);
  assert.equal(+windowStart(end,setting),+tr("2026-12-04T09:15:00"));
});

test("weekends are excluded unless enabled, and midnight works for a full 24-hour day", () => {
  const fridayEnd = tr("2026-12-04T18:30:00");
  assert.equal(+windowStart(fridayEnd,setting),+tr("2026-12-07T09:15:00"));
  assert.equal(+windowStart(fridayEnd,{...setting,weekends:true}),+tr("2026-12-05T09:15:00"));
  const full = {startHour:0,startMinute:0,endHour:24,endMinute:0,weekends:true};
  const lastMinute = tr("2026-12-05T23:59:59");
  assert.equal(+windowStart(lastMinute,full),+lastMinute);
  assert.equal(+windowEnd(lastMinute,full),+tr("2026-12-06T00:00:00"));
  assert.equal(+windowStart(tr("2026-12-06T00:00:00"),full),+tr("2026-12-06T00:00:00"));
});

test("a same-hour minute window is accepted; reversed, equal and invalid values are rejected", () => {
  assert.ok(window.validMailingWindow({startHour:10,startMinute:1,endHour:10,endMinute:2}));
  assert.ok(window.validMailingWindow({startHour:0,startMinute:0,endHour:0,endMinute:1}));
  for (const value of [
    {...setting,startMinute:60}, {...setting,startMinute:-1}, {...setting,endMinute:1.5},
    {...setting,startHour:24}, {...setting,endHour:24,endMinute:1}, {...setting,endHour:9,endMinute:15},
    {...setting,endHour:9,endMinute:14}, {...setting,endHour:0,endMinute:0}, {...setting,startMinute:"15"},
  ]) {
    assert.equal(window.validMailingWindow(value),false);
    assert.throws(()=>windowStart(new Date(),value),/Gönderim saatleri geçersiz/);
  }
});
