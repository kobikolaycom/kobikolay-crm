const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const { agencyRolePermissions, mayDispatchToCategory } = load("lib/agency-role.ts", {});

test("all module permissions preserve the category assignment in mailing", () => {
  const role = { name: "Ekip yöneticisi", permissions: ["*"], reportAllCategories: false, reportCategoryIds: ["A"] };
  assert.equal(mayDispatchToCategory(role, "A"), true);
  assert.equal(mayDispatchToCategory(role, "B"), false);
  assert.equal(agencyRolePermissions(role).canManageBulkSettings, false);
  assert.equal(mayDispatchToCategory({ ...role, reportAllCategories: true }, "B"), true);
  assert.equal(mayDispatchToCategory({ ...role, name: "Super Admin" }, "B"), true);
  assert.equal(mayDispatchToCategory({ ...role, permissions: ["campaigns:manage"] }, "A"), false);
});
