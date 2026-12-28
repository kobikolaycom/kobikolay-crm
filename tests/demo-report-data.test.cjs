const assert = require("node:assert/strict");
const test = require("node:test");
const { Prisma } = require("@prisma/client");
const load = require("./helpers/load-module.cjs");
const demoLink = load("lib/demo-link.ts", {});
const firstClicks = load("services/demo-report-data.ts", {"@/lib/demo-link":demoLink});

test("first demo query uses historical minimum and only parameterized tracked SENT logs", () => {
  const cutoff = new Date("2026-12-01T21:00:00Z");
  const sql = firstClicks.firstDemoClicks(Prisma.sql`(${cutoff}::timestamptz AT TIME ZONE 'UTC')`);
  assert.match(sql.text, /min\(m\.clicked_at\) AS first_clicked_at/);
  assert.match(sql.text, /m\.status = 'SENT'/);
  assert.match(sql.text, /m\.tracking_id ~/);
  assert.match(sql.text, /m\.clicked_at </);
  assert.doesNotMatch(sql.text, /m\.clicked_at\s*>=|m\.sent_at|attemptedAt|bulk_jobs|business_id/);
  assert.match(sql.text, /GROUP BY a\.id, a\.category_id/);
  assert.match(sql.text, /a\.status <> 'DELETED'/);
  assert.match(sql.text, /TEST-AM/);
  assert.deepEqual(sql.values, [demoLink.demoTrackingIdPattern.source,cutoff]);
});

test("manager collector independently queries zero-send and historical demo engagement in one snapshot", async () => {
  const queries=[];
  const delivery={attempted:0,accepted:0,bounced:0,rejected:0,uncertain:0,untracked:0,opened:0};
  const resultSets=[[delivery],[{newAgencies:2}],[],[]];
  const collect = load("services/manager-brief-data.ts", {
    "@/lib/prisma":{default:{$transaction:async(fn,options)=>{
      assert.equal(options.isolationLevel,"RepeatableRead");
      return fn({$queryRaw:async(strings,...values)=>{
        queries.push(Prisma.sql(strings,...values)); return resultSets.shift();
      }});
    }}},
    "@/lib/demo-link":demoLink, "./demo-report-data":firstClicks,
  }).collectManagerBrief;
  const start=new Date("2026-12-27T21:00:00Z"), end=new Date("2026-12-28T21:00:00Z");
  const report=await collect(start,end);
  assert.deepEqual(report.mail,delivery);
  assert.deepEqual(report.demo,{newAgencies:2});
  assert.equal(queries.length,4);
  assert.match(queries[0].text,/j\."attemptedAt" >=/);
  assert.doesNotMatch(queries[0].text,/AS clicked\s*FROM sends/);
  assert.match(queries[1].text,/WITH first_demo AS/);
  assert.match(queries[1].text,/FROM first_demo WHERE first_clicked_at >=/);
  assert.doesNotMatch(queries[1].text,/attemptedAt|bulk_jobs|m\.sent_at/);
  assert.deepEqual(queries[1].values,[demoLink.demoTrackingIdPattern.source,end,start,end]);
});
