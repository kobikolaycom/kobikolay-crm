const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(file, deps) {
  const source = fs.readFileSync(path.join(__dirname, "../src", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, id => deps[id] ?? require(id));
  return mod.exports;
}

function fixture(permissions, allCategories = false, active = true, name = "Sınırlı rol") {
  const writes = [];
  const role = { name, permissions, reportAllCategories: allCategories, reportCategoryIds: ["A"] };
  const db = {
    user: { findFirst: async ({ where }) => active && where.isActive && where.id === "user" ? { id: "user", role } : null },
    businessCategory: { findUnique: async ({ where }) => ["A", "B"].includes(where.id) ? { id: where.id } : null },
    agency: { updateMany: async query => { writes.push(["migrate", query]); return { count: 2 }; } },
  };
  const access = load("lib/agency-access.ts", {
    "@/lib/agency-role": load("lib/agency-role.ts", {}),
    "@/auth": { auth: async () => ({ user: { id: "user" } }) }, "@/lib/prisma": { default: db },
    "@/services/BusinessCategoryService": {},
  });
  const actions = load("app/(authenticated)/categories/actions.ts", {
    "@/lib/agency-access": access, "@/lib/prisma": { default: db }, "@/lib/business-forms": { isBusinessFormType: () => true },
    "@/lib/activity-notification":load("lib/activity-notification.ts",{"./agency-labels":load("lib/agency-labels.ts",{}),"./utils":load("lib/utils.ts",{})}),
    "@/lib/category-mail-brand":load("lib/category-mail-brand.ts",{}),
    "@/lib/crm-reset-maintenance": { requireCrmWrites: async () => {} }, "next/cache": { revalidatePath() {} },
    "@/services/BusinessCategoryService": { BusinessCategoryService: {
      create: async (values,sender) => { writes.push(["create", values, sender]); return {id:"new-category"}; }, update: async (id,values,sender) => writes.push(sender?["edit",id,sender]:Object.hasOwn(values,"notificationEmail")?["edit",id,values.notificationEmail]:["edit",id]),
      delete: async () => { assert.fail("Bu senaryo silme yetkisi vermemeli"); },
    } },
  });
  return { actions, writes, access };
}

test("inactive users and view-only roles cannot modify any category", async () => {
  for (const active of [false, true]) {
    const { actions, writes } = fixture(["agents:view"], true, active);
    const denied = { status: active ? 403 : 401 };
    await assert.rejects(actions.createCategoryAction("Firma", "SHORT"), denied);
    await assert.rejects(actions.updateCategoryAction("A", "Firma"), denied);
    await assert.rejects(actions.deleteCategoryAction("A"), denied);
    await assert.rejects(actions.migrateAgenciesAction("A"), denied);
    assert.deepEqual(writes, []);
  }
});

test("only integration managers may configure a valid category brand domain",async()=>{
  const ordinary=fixture(["agents:edit"],true);
  await assert.rejects(ordinary.actions.updateCategoryAction("A","Firma",undefined,undefined,undefined,"marka.com"),{status:403});
  const admin=fixture(["*"],true,true,"Super Admin");
  await assert.rejects(admin.actions.createCategoryAction("Firma","SHORT",undefined,undefined,undefined,"https://marka.com/yol"),/Geçerli bir alan adı/);
  assert.deepEqual(admin.writes,[]);
  await admin.actions.createCategoryAction("Firma","SHORT",undefined,undefined,undefined," MARKA.COM ");
  assert.equal(admin.writes[0][1].mailBrand,"marka.com");
});

test("category editors can edit only their assigned categories, with no global migration or creation", async () => {
  const { actions, writes } = fixture(["agents:edit"]);
  await assert.rejects(actions.updateCategoryAction("B", "Firma"), { status: 403 });
  await assert.rejects(actions.createCategoryAction("Firma", "SHORT"), { status: 403 });
  await assert.rejects(actions.migrateAgenciesAction("A"), { status: 403 });
  await assert.rejects(actions.deleteCategoryAction("A"), { status: 403 });
  await actions.updateCategoryAction("A", "Firma");
  assert.deepEqual(writes, [["edit", "A"]]);
});

test("a scoped wildcard role cannot claim uncategorized records or create inaccessible categories", async () => {
  const { actions, writes } = fixture(["*"]);
  await assert.rejects(actions.migrateAgenciesAction("A"), { status: 403 });
  await assert.rejects(actions.createCategoryAction("Firma", "SHORT"), { status: 403 });
  assert.deepEqual(writes, []);
});

test("a current Super Admin can create and migrate to a real category; the removal control remains available", async () => {
  const { actions, writes, access } = fixture(["*"], true, true, "Super Admin");
  assert.equal(access.categoryManagementPermissions(await access.agencyActor()).remove, true);
  await actions.createCategoryAction("Firma", "SHORT");
  await assert.rejects(actions.migrateAgenciesAction("missing"), { status: 404 });
  assert.equal(await actions.migrateAgenciesAction("A"), 2);
  assert.equal(writes[0][1].name, "Firma");
  assert.deepEqual(writes[1], ["migrate", { where: { categoryId: null }, data: { categoryId: "A" } }]);
});

test("only global integration managers may choose or change the SMTP sender on a category", async () => {
  const ordinary=fixture(["agents:edit"],true);
  await assert.rejects(ordinary.actions.createCategoryAction("Firma","SHORT",undefined,"sender"),{status:403});
  await assert.rejects(ordinary.actions.updateCategoryAction("A","Firma",undefined,null),{status:403});
  assert.deepEqual(ordinary.writes,[]);
  const admin=fixture(["*"],true,true,"Super Admin");
  assert.deepEqual(await admin.actions.createCategoryAction("Firma","SHORT",undefined,"sender"),{id:"new-category"});
  assert.deepEqual(admin.writes[0][2],{accountId:"sender",actor:"user"});
  await admin.actions.updateCategoryAction("A","Firma",undefined,null);
  assert.deepEqual(admin.writes[1],["edit","A",{accountId:null,actor:"user"}]);
});

test("only authorized administrators may set a single manager notification address", async () => {
  const ordinary=fixture(["agents:edit"],true);
  await assert.rejects(ordinary.actions.updateCategoryAction("A","Firma",undefined,undefined,"manager@example.invalid"),{status:403});
  const admin=fixture(["*"],true,true,"Super Admin");
  await assert.rejects(admin.actions.createCategoryAction("Firma","SHORT",undefined,undefined,"a@example.invalid,b@example.invalid"),/Geçerli tek/);
  assert.deepEqual(admin.writes,[]);
  await admin.actions.createCategoryAction("Firma","SHORT",undefined,undefined," manager@example.invalid ");
  assert.equal(admin.writes[0][1].notificationEmail,"manager@example.invalid");
  await admin.actions.updateCategoryAction("A","Firma",undefined,undefined,null);
  assert.deepEqual(admin.writes[1],["edit","A",null]);
});
