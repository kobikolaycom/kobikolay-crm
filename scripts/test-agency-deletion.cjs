// Disposable local PostgreSQL regression; never target the CRM database.
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/agency_delete_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && process.env.VERCEL_ENV !== "production");
const db = require("../src/lib/prisma").default;
const { deleteUnworkedAgencies } = require("../src/services/AgencyDeletionService");

async function main() {
  assert.equal(await db.agency.count(), 0);
  await db.bulkPolicy.create({ data: { id: 1 } });
  const admin = await db.user.create({ data: {
    name: "Fixture Admin", email: "admin@example.test", password: bcrypt.hashSync("local-test-password", 10),
    role: { create: { name: "Super Admin", permissions: ["*"] } },
  } });
  await db.businessCategory.createMany({ data: [
    { id: "clean-category", name: "Clean Fixture", slug: "clean-fixture", formType: "SHORT" },
    { id: "other-category", name: "Other Fixture", slug: "other-fixture", formType: "SHORT" },
  ] });
  async function agency(id, categoryId = "clean-category", data = {}) {
    return db.agency.create({ data: {
      id, categoryId, companyName: id, documentNo: id, ...data,
      contacts: { create: { email: id + "@example.test", phone: "02120000000" } },
      taxInfo: { create: { taxNumber: "12345" } },
    } });
  }
  const ordinary = await agency("Imported Clean");
  const manual = await agency("Manual Clean", "clean-category", { status: "ACTIVE" });
  await agency("Single Clean");
  await agency("Other Category", "other-category", { documentNo: ordinary.documentNo });
  await agency("With Call");
  await db.activity.create({ data: {
    agencyId: "With Call", creatorId: admin.id, assignedToId: admin.id, type: "CALL_LOG", content: "Fixture",
  } });
  await agency("With Note");
  await db.conversation.create({ data: {
    channelType: "MANUAL_NOTE", agencyId: "With Note", messages: { create: { content: "Fixture note" } },
  } });
  await agency("With Mail");
  await db.mailLog.create({ data: { agencyId: "With Mail", subject: "Fixture", content: "Fixture", status: "SENT" } });
  await agency("With Offer");
  await db.offer.create({ data: { agencyIds: ["With Offer"], moduleIds: [], isMassOperation: true } });
  await agency("With Direct Offer");
  await db.offer.create({ data: { agencyId: "With Direct Offer", agencyIds: [], moduleIds: [] } });
  await agency("With Legacy Campaign");
  const campaign = await db.campaign.create({ data: {
    name: "Fixture campaign", subject: "Fixture", content: "Fixture",
    recipients: [{ id: "With Legacy Campaign", email: "legacy@example.test" }],
  } });
  await agency("With Campaign Log");
  await db.campaignLog.create({ data: { campaignId: campaign.id, agencyId: "With Campaign Log", status: "SENT" } });
  await agency("With Queued Mailing");
  await db.bulkRun.create({ data: {
    id: "fixture-run", ownerId: admin.id, categoryId: "clean-category", categoryName: "Clean Fixture",
    templateId: "fixture-template", templateName: "Fixture", subject: "Fixture", content: "Fixture", accountIds: [],
    jobs: { create: { agencyId: "With Queued Mailing", categoryId: "clean-category", templateId: "fixture-template",
      email: "queued@example.test", companyName: "With Queued Mailing" } },
  } });
  await agency("With Interaction Date", "clean-category", { lastInteractionAt: new Date() });
  await agency("Unsubscribed", "clean-category", { isUnsubscribed: true });
  const result = await deleteUnworkedAgencies("clean-category", [
    ordinary.id, ordinary.id, "Other Category", "With Queued Mailing",
  ]);
  assert.deepEqual(result, { deletedCount: 1, protectedCount: 1, missingCount: 1 });
  assert.equal(await db.contact.count({ where: { agencyId: ordinary.id } }), 0);
  assert.equal(await db.taxInfo.count({ where: { agencyId: ordinary.id } }), 0);
  assert.equal(await db.agency.count({ where: { id: "Other Category" } }), 1);
  assert.equal(await db.bulkJob.count({ where: { agencyId: "With Queued Mailing" } }), 1);
  // Retry and a completely absent selection must be safe.
  assert.deepEqual(await deleteUnworkedAgencies("clean-category", [ordinary.id]),
    { deletedCount: 0, protectedCount: 0, missingCount: 1 });
  await agency("Imported Clean 2");
  assert.equal(await db.agency.count({ where: { id: manual.id } }), 1);
  console.log("PASS: category isolation, harmless retry, cascade contact cleanup and queued mailing protection.");
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
