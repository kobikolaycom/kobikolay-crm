const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("branding checks the current manager and both category and global scope before blob operations", async () => {
  let access, reads=0;
  const api=load("app/(authenticated)/settings/corporate/actions.ts",{
    "@/lib/utils": load("lib/utils.ts", {}),
    "@/lib/prisma":{default:{systemSetting:{findUnique:async()=>{ reads++;return {value:"fixture-logo"}; }}}},
    "@/lib/report-access":{getReportAccess:async()=>access}, "@/lib/crm-blob":{},
    "@vercel/blob": {put(){assert.fail("upload not expected")},del(){assert.fail("delete not expected")}},
    "next/cache":{}, "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>true,crmResetMessage:"Bakım"},
  });
  assert.equal(await api.getLogoAction(),null);
  access={isAdmin:false}; assert.equal((await api.uploadLogoAction(new FormData(),"A")).success,false);
  access={isAdmin:true,allCategories:false,categoryIds:["A"]};
  assert.equal(await api.getLogoAction(),null);
  for (const category of [undefined,"","B"]) {
    assert.match((await api.deleteLogoAction(category)).error,/yetkiniz/);
    assert.match((await api.uploadLogoAction(new FormData(),category)).error,/yetkiniz/);
  }
  assert.equal((await api.uploadLogoAction(new FormData(),"A")).error,"Bakım");
  assert.equal(reads,0);
  access={isAdmin:true,allCategories:true,categoryIds:[]};
  assert.equal(await api.getLogoAction(),"fixture-logo");
  assert.equal(reads,1);
});
