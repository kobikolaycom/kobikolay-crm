const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const roles = load("lib/agency-role.ts", {});
const tasks = load("lib/task-scope.ts", {});
const role = { name: "Temsilci", permissions: ["agents:edit", "agents:export", "campaigns:manage"], reportAllCategories: true, reportCategoryIds: [] };
const specific = (...categoryIds) => ({ categoryAllCategories: false, categoryIds });
const all = { categoryAllCategories: true, categoryIds: [] };

test("individual category scope intersects role scope, including all, none and future categories", () => {
  assert.equal(roles.effectiveCategoryIds(role, all), undefined);
  assert.deepEqual(roles.effectiveCategoryIds(role, specific("A", "B")), ["A", "B"]);
  assert.deepEqual(roles.effectiveCategoryIds(role, specific()), []);
  const limited = { ...role, reportAllCategories: false, reportCategoryIds: ["A"] };
  assert.deepEqual(roles.effectiveCategoryIds(limited, all), ["A"]);
  assert.deepEqual(roles.effectiveCategoryIds(limited, specific("A", "B")), ["A"]);
  assert.equal(roles.mayDispatchToCategory(role, "B", specific("A")), false);
  assert.equal(roles.mayDispatchToCategory(role, "A", specific("A")), true);
  assert.equal(roles.activityOwnerScope(role, "staff", all), "staff");
  assert.equal(roles.activityOwnerScope({ ...role, name: "Super Admin" }, "admin", specific()), undefined);
  assert.equal(roles.activityOwnerScope({ ...role, permissions: ["*"] }, "staff", specific("A")), "staff");
});

test("task ownership is separate from shared call history and administrator access", () => {
  assert.deepEqual(tasks.visibleActivities("staff"), { OR: [{ type: "CALL_LOG" }, { assignedToId: "staff" }] });
  assert.deepEqual(tasks.ownedTasks("staff"), { assignedToId: "staff" });
  assert.deepEqual(tasks.visibleActivities(), {});
  assert.deepEqual(tasks.ownedTasks(), {});
  assert.deepEqual(tasks.visibleActivitySql("staff").values, ["staff"]);
  assert.deepEqual(tasks.ownedTaskSql("staff").values, ["staff"]);
});

test("personnel creation and editing save explicit selections; invalid category selections do not write", async () => {
  const writes = [];
  const scopeByRole = { role, limited: { ...role, reportAllCategories: false, reportCategoryIds: ["A"] } };
  const db = {
    role: { findUnique: async ({ where }) => scopeByRole[where.id] },
    businessCategory: { count: async ({ where }) => where.id.in.filter(id => ["A", "B"].includes(id)).length },
    user: {
      findUnique: async ({ where }) => where.id ? { id: where.id, roleId: "role" } : null,
      create: async ({ data }) => writes.push(data),
      update: async ({ data }) => writes.push(data),
    },
  };
  const actions = load("app/(authenticated)/settings/users/actions.ts", {
    "@/lib/prisma": { default: db }, "next/cache": { revalidatePath() {} },
    "@/lib/report-access": { requireUserManager: async () => ({ isAdmin: true, userId: "admin" }) },
    "@/lib/validations": { staffPasswordSchema: { safeParse: () => ({ success: true }) } },
    bcryptjs: { default: { hash: async () => "fixture-hash" } },
  });
  const input = { name: "Test personel", email: "staff@example.test", password: "fixture-only-password", roleId: "role" };
  await actions.createUserAction({ ...input, ...specific("A", "A") });
  await actions.updateUserAction("staff", { ...input, ...all });
  await assert.rejects(actions.createUserAction({ ...input, ...specific("missing") }), /mevcut değil/);
  await assert.rejects(actions.updateUserAction("staff", { ...input, roleId: "limited", ...specific("B") }), /rolün erişimi dışında/);
  assert.equal(writes.length, 2);
  assert.deepEqual({ categoryAllCategories: writes[0].categoryAllCategories, categoryIds: writes[0].categoryIds }, specific("A"));
  assert.deepEqual({ categoryAllCategories: writes[1].categoryAllCategories, categoryIds: writes[1].categoryIds }, all);
});

test("task assignee options reflect category and active editable personnel", async () => {
  const users = [
    { id: "a", role, ...specific("A") },
    { id: "b", role, ...specific("B") },
    { id: "all", role, ...all },
    { id: "viewer", role: { ...role, permissions: ["agents:view"] }, ...all },
  ];
  class AgencyAccessError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const assignees = load("services/category-assignees.ts", {
    "@/lib/agency-role": roles, "@/lib/agency-access": { AgencyAccessError },
    "@/lib/prisma": { default: { user: {
      findMany: async ({ where }) => { assert.equal(where.isActive, true); return users; },
      findFirst: async ({ where }) => { assert.equal(where.isActive, true); return users.find(u => u.id === where.id); },
    } } },
  });
  assert.deepEqual((await assignees.categoryAssignees("A")).map(u => u.id), ["a", "all"]);
  await assignees.requireCategoryAssignee("A", "a");
  await assert.rejects(assignees.requireCategoryAssignee("A", "b"), { status: 400 });
  await assert.rejects(assignees.requireCategoryAssignee("A", "inactive"), { status: 400 });
});
