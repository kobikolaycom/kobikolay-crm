// Isolated local fixture. No production credentials or messages are used.
const assert = require("node:assert/strict");
const url = new URL(process.env.DATABASE_URL || "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/firm_category_access_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && process.env.VERCEL_ENV !== "production");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const db = new PrismaClient();

async function run() {
  if (process.argv[2] === "verify") {
    const source = await db.agency.findUniqueOrThrow({ where: { id: "firm-source" } });
    assert.equal(source.categoryId, "category-a");
    assert.equal(source.companyName, "Kategori Test Firması");
    assert.equal(source.authorizedPerson, "Yeni Yetkili");
    assert.equal(await db.activity.count({ where: { id: "original-call", agencyId: source.id, content: "Mevcut arama açıklaması" } }), 1);
    const memberships = await db.agency.findMany({ where: { businessId: source.businessId }, select: { categoryId: true } });
    assert.deepEqual(memberships.map(row => row.categoryId).sort(), ["category-a", "category-b"]);
    assert.equal(await db.agency.count({ where: { companyName: "Yeni Personel Firması", categoryId: "category-b" } }), 1);
    console.log("PASS source category and call history retained, ordinary edits/new records work, only the admin attachment added membership.");
    return;
  }
  assert.equal(await db.user.count(), 0, "Fixture requires a fresh local database");
  const password = await bcrypt.hash("local-category-test-password", 10);
  await db.businessCategory.createMany({ data: [
    { id: "category-a", name: "Kategori A", slug: "category-a", formType: "SHORT" },
    { id: "category-b", name: "Kategori B", slug: "category-b", formType: "SHORT" },
  ] });
  for (const [id, name, permissions] of [
    ["admin", "Super Admin", ["*"]],
    ["manager", "Yönetici", ["*"]],
    ["employee", "Personel", ["agents:view", "agents:edit"]],
  ]) {
    const role = await db.role.create({ data: { name, permissions, reportAllCategories: true } });
    await db.user.create({ data: { id, name, email: id + "@example.invalid", password, roleId: role.id, categoryAllCategories: true } });
  }
  await db.agency.create({ data: {
    id: "firm-source", companyName: "Kategori Test Firması", documentNo: "fixture-only",
    categoryId: "category-a", status: "ACTIVE", authorizedPerson: "Eski Yetkili",
    contacts: { create: { phone: "02125550123", email: "contact@example.invalid", address: "Test adresi" } },
    activities: { create: { id: "original-call", type: "CALL_LOG", callStatus: "NORMAL", status: "COMPLETED", content: "Mevcut arama açıklaması", creatorId: "admin", assignedToId: "admin" } },
  } });
  console.log("PASS isolated fixture seeded.");
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
