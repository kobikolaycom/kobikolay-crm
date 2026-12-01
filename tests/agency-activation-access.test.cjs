const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("maintenance activation is authorized against current scope and stops during reset", async () => {
  let access, paused = false;
  const reads = [], writes = [];
  const api = load("app/api/migrate/activate-agencies/route.ts", {
    "@/lib/report-access": { getReportAccess: async () => access },
    "@/lib/crm-reset-maintenance": { crmResetPaused:async()=>paused, crmResetResponse:()=>new Response(null,{status:503}) },
    "@/lib/prisma": {default: {$transaction: fn => fn({agency:{
      count: async ({where}) => { reads.push(where); return 0; },
      updateMany: async query => { writes.push(query); return {count:0}; },
    }})}},
  });
  assert.equal((await api.POST()).status,401);
  access={isAdmin:false}; assert.equal((await api.POST()).status,403);
  access={isAdmin:true,allCategories:false,categoryIds:["A"]};paused=true;
  assert.equal((await api.POST()).status,503);
  assert.equal(writes.length+reads.length,0);
  paused=false;assert.equal((await api.POST()).status,200);
  assert.equal(reads.length,5);assert.equal(writes.length,1);
  for(const where of [...reads,writes[0].where]) assert.deepEqual(where.categoryId,{in:["A"]});
  assert.equal(writes[0].where.status,"PASSIVE");
  assert.equal(writes[0].where.OR.length,4);
});
