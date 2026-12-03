const {test} = require("node:test");
const assert = require("node:assert/strict");
require("tsx/cjs");
const dates = require("../src/lib/turkey-date");
const cal = require("../src/lib/calendar-params");
const {turkeyDate} = require("../src/lib/agency-labels");
const now = new Date("2026-12-02T21:10:00Z");

test("Istanbul day starts at 21:00 UTC, legacy and new date-only tasks show the same date", () => {
  assert.equal(dates.istanbulDayKey(now), "2026-12-03");
  assert.equal(dates.istanbulDateOnly("2026-12-03").toISOString(), "2026-12-02T21:00:00.000Z");
  assert.equal(turkeyDate(dates.istanbulDateOnly("2026-12-03")), "03.12.2026");
  assert.equal(turkeyDate("2026-12-03T00:00:00Z"), "03.12.2026");
  assert.equal(dates.shiftDay("2026-12-31",1), "2027-01-01");
  assert.equal(dates.nextMonday("2026-12-03"),"2026-12-07");
  assert.equal(dates.nextMonday("2026-12-07"),"2026-12-14");
  assert.throws(() => dates.istanbulDateOnly("2026-02-30"));
});

test("month grid covers 42 days starting Monday, including leap days and year changes", () => {
  const grid = cal.calendarGrid("2024-02");
  assert.equal(grid.days.length,42);
  assert.equal(grid.start,"2024-01-29");
  assert.equal(grid.until,"2024-03-11");
  assert.ok(grid.days.includes("2024-02-29"));
  assert.equal(cal.shiftMonth("2026-12",1),"2027-01");
  assert.equal(cal.shiftMonth("2026-01",-1),"2025-12");
});

test("calendar defaults to Istanbul today and rejects invalid dates, kind and page", () => {
  assert.deepEqual(cal.parseCalendarParams({},now), {month:"2026-12",day:"2026-12-03",kind:"all",page:1});
  assert.deepEqual(cal.parseCalendarParams({ay:"2026-02",gun:"2026-02-30",tur:"bad",sayfa:"-1"},now), {month:"2026-02",day:"2026-02-01",kind:"all",page:1});
  assert.deepEqual(cal.parseCalendarParams({ay:"2027-01",gun:"2027-01-05",tur:"MANUAL_NOTE",sayfa:"2"},now), {month:"2027-01",day:"2027-01-05",kind:"MANUAL_NOTE",page:2});
  assert.equal(cal.calendarHref("category A", {month:"2027-01",day:"2027-01-05",kind:"MANUAL_NOTE",page:2}),"/calendar?kategori=category+A&ay=2027-01&gun=2027-01-05&tur=MANUAL_NOTE&sayfa=2");
});
