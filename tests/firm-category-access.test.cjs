const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const roles = load("lib/agency-role.ts", {});

function accessFixture(role) {
  let currentRole = role;
  const access = load("lib/agency-access.ts", {
    "@/auth": { auth: async () => ({ user: { id: "person" } }) },
    "@/lib/prisma": { default: { user: { findFirst: async () => ({
      id: "person", isActive: true, categoryAllCategories: true, categoryIds: [], role: currentRole,
    }) } } },
    "@/lib/agency-role": roles,
    "@/services/BusinessCategoryService": {},
  });
  return { access, setRole: value => { currentRole = value; } };
}

const role = (name, permissions = ["agents:edit"]) => ({
  name, permissions, reportAllCategories: true, reportCategoryIds: [],
});

test("only the exact Super Admin role can change a firm's category, including wildcard managers", async () => {
  for (const candidate of [
    role("Personel"), role("Yönetici", ["*"]), role("Super Admin Yardımcısı", ["*"]),
    { ...role("Yönetici", ["*"]), reportAllCategories: false, reportCategoryIds: ["A"] },
  ]) {
    assert.equal(roles.agencyRolePermissions(candidate).canChangeCategory, false);
    const { access } = accessFixture(candidate);
    await assert.rejects(access.requireAgencyActor("canChangeCategory"), { status: 403 });
    assert.equal((await access.requireAgencyActor("canEdit")).canEdit, true);
  }
  const fixture = accessFixture(role("Super Admin", ["*"]));
  assert.equal((await fixture.access.requireAgencyActor("canChangeCategory")).canChangeCategory, true);
  fixture.setRole(role("Yönetici", ["*"]));
  await assert.rejects(fixture.access.requireAgencyActor("canChangeCategory"), { status: 403 });
});

test("the category attachment service rejects a non-super-admin before reading or writing business records", async () => {
  const { access } = accessFixture(role("Personel"));
  let touched = false;
  const { attachWorkspaceBusiness } = load("services/BusinessWorkspaceService.ts", {
    "@/lib/prisma": { default: { $transaction: async () => { touched = true; } } },
    "@/lib/agency-access": {
      ...access,
      agencyCategory: async () => { touched = true; },
    },
    "@/lib/task-scope": {},
    "@/lib/demo-link": load("lib/demo-link.ts", {}),
    "@/services/discovery/records": {},
    "@/services/BusinessIdentityService": {},
  });
  for (const candidate of [role("Personel"), role("Yönetici", ["*"])]) {
    const actor = { id: "person", ...roles.agencyRolePermissions(candidate) };
    await assert.rejects(attachWorkspaceBusiness(actor, "firm", "B"), { status: 403 });
  }
  assert.equal(touched, false);
});

test("the older customer-card action enforces the same current role permission", async () => {
  const fixture = accessFixture(role("Personel"));
  const changes = [];
  const actions = load("app/(authenticated)/agents/[id]/actions.ts", {
    "@/lib/agency-access": {
      ...fixture.access,
      requireAgencyMembership: async () => ({ id: "firm", businessId: "business" }),
    },
    "@/lib/messaging": {},
    "@/auth": {},
    "@/services/AgencyService": {},
    "@/services/ActivityService": {},
    "@/services/ConversationService": {},
    "@/lib/prisma": {},
    "next/cache": { revalidatePath() {} },
    "@/lib/crm-reset-maintenance": { requireCrmWrites: async () => {} },
    "@/lib/turkey-date": {},
    "@/services/BusinessIdentityService": {},
    "@/services/category-assignees": {},
    "@/services/BusinessWorkspaceService": {
      attachWorkspaceBusiness: async (actor, identityId, categoryId) => { changes.push([actor.id, identityId, categoryId]); },
    },
  });
  await assert.rejects(actions.updateAgencyCategoryAction("firm", "B"), { status: 403 });
  fixture.setRole(role("Yönetici", ["*"]));
  await assert.rejects(actions.updateAgencyCategoryAction("firm", "B"), { status: 403 });
  assert.deepEqual(changes, []);
  fixture.setRole(role("Super Admin", ["*"]));
  await actions.updateAgencyCategoryAction("firm", "B");
  assert.deepEqual(changes, [["person", "business", "B"]]);
});
