const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture(access, current) {
  const writes = [];
  const db = {
    systemSetting: { findUnique: async () => ({value:current}), upsert: async data => writes.push(data.update.value) },
    businessCategory: {
      findUnique: async ({where}) => where.id === "A" ? {id:"A"} : null,
      findMany: async ({where}) => [{id:"A"},{id:"B"}].filter(c => !where.id || where.id.in.includes(c.id)),
    },
  };
  db.$transaction = fn => fn(db);
  const api = load("app/(authenticated)/settings/report-category-actions.ts", {
    "next/cache":{revalidatePath(){}}, "@/lib/prisma":{default:db},
    "@/lib/report-access":{getReportAccess:async()=>access}, "@/services/BusinessCategoryService":{},
    "@/services/SystemSettingService":{REPORT_BUSINESS_CATEGORY_SETTING:{category:"reports",key:"businessCategoryId"},SystemSettingService:{get:async()=>current}},
  });
  return {...api,writes};
}
test("report settings use current admin access and scope for both old and new categories", async () => {
  const access={isAdmin:true,allCategories:false,categoryIds:["A"]};
  const denied=fixture(null,"A");
  assert.equal(await denied.getReportCategorySettings(),null);
  assert.ok((await denied.saveReportCategoryAction("A")).error);
  const restricted=fixture(access,"B");
  assert.equal(await restricted.getReportCategorySettings(),null);
  assert.ok((await restricted.saveReportCategoryAction("")).error);
  assert.ok((await restricted.saveReportCategoryAction("A")).error);
  assert.deepEqual(restricted.writes,[]);
  const granted=fixture(access,"A");
  assert.deepEqual(await granted.getReportCategorySettings(),{categories:[{id:"A"}],selectedId:"A"});
  assert.ok((await granted.saveReportCategoryAction("B")).error);
  assert.ok((await granted.saveReportCategoryAction("A")).success);
  assert.deepEqual(granted.writes,["A"]);
});
