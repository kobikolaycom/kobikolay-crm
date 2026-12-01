/* Destructive integration tests, constrained to the explicitly created loopback fixture. */
const assert = require("node:assert/strict");
const { mkdtemp, readFile } = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { PrismaClient } = require("@prisma/client");
const { backup, readBackup } = require("../prisma/migrations/20261130_smtp_accounts/apply.cjs");
const { prepare, backupPrepared, execute, verify, abort, journal, counts, tables, protectedTables } = require("./reset-crm-data.cjs");

const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/crm_reset_fixture");
assert.notEqual(process.env.VERCEL_ENV, "production");
assert.ok(!process.env.DIRECT_URL || process.env.DIRECT_URL === process.env.DATABASE_URL);
const db = new PrismaClient({ datasourceUrl: url.href });

async function run() {
  const folder = await mkdtemp(join(tmpdir(), "crm-reset-test-"));
  const archivePath = join(folder, "before.enc");
  const role = await db.role.create({ data: { name: "Fixture Role", permissions: ["*"] } });
  const user = await db.user.create({ data: { name: "Fixture", email: "fixture@example.invalid", password: "fixture-only", roleId: role.id } });
  const sender = await db.smtpAccount.create({ data: { name: "Fixture SMTP", fromName: "Fixture", fromEmail: "sender@example.invalid", host: "smtp.example.invalid", port: 587, security: "STARTTLS", username: "fixture", password: "fixture-only" } });
  const module = await db.systemModule.create({ data: { name: "Fixture module", description: "Preserve", price: 10 } });
  const cat = await db.businessCategory.create({ data: { name: "Fixture travel", slug: "fixture-travel", formType: "TRAVEL_AGENCY" } });
  const short = await db.businessCategory.create({ data: { name: "Fixture short", slug: "fixture-short", formType: "SHORT" } });
  const agency = await db.agency.create({ data: { companyName: "Fixture agency", documentNo: "FIX-01", categoryId: cat.id, representativeId: user.id } });
  await db.agency.create({ data: { companyName: "Fixture unassigned", documentNo: "FIX-02" } });
  await db.contact.create({ data: { agencyId: agency.id, email: "recipient@example.invalid", phone: "123456", address: "Fixture" } });
  await db.taxInfo.create({ data: { agencyId: agency.id, taxNumber: "1" } });
  const template = await db.emailTemplate.create({ data: { name: "Fixture template", categoryId: cat.id, content: "Fixture message", category: "offer_intro" } });
  await db.emailTemplate.create({ data: { name: "Fixture short template", categoryId: short.id, content: "Fixture short message", category: "promotion_intro" } });
  await db.offer.create({ data: { agencyId: agency.id, agencyIds: [agency.id], moduleIds: [module.id], metadata: { templateId: template.id }, subject: "Fixture offer" } });
  await db.activity.create({ data: { agencyId: agency.id, creatorId: user.id, assignedToId: user.id, type: "CALL_LOG", content: "Fixture call" } });
  const convo = await db.conversation.create({ data: { agencyId: agency.id, channelType: "INSTAGRAM", createdByUserId: user.id, assignedUserId: user.id } });
  await db.conversationMessage.create({ data: { conversationId: convo.id, content: "Fixture inbound", senderType: "customer" } });
  await db.conversationMessage.create({ data: { conversationId: convo.id, content: "Fixture outbound", senderType: "agent" } });
  const mail = await db.mailLog.create({ data: { agencyId: agency.id, subject: "Pending", content: "Fixture email", sentById: user.id } });
  await db.smtpDelivery.create({ data: { accountId: sender.id, accountName: sender.name, fromEmail: sender.fromEmail, fromName: sender.fromName, mailLogId: mail.id, recipient: "recipient@example.invalid", subject: "Pending" } });
  await db.smtpDelivery.create({ data: { accountId: sender.id, accountName: sender.name, fromEmail: sender.fromEmail, fromName: sender.fromName, recipient: "recipient@example.invalid", subject: "Sent", status: "SENT" } });
  const campaign = await db.campaign.create({ data: { name: "Fixture campaign", subject: "Subject", content: "Body", status: "SENDING", claimToken: "fixture", claimedAt: new Date(), smtpAccountId: sender.id, categoryId: cat.id, templateId: template.id, ownerId: user.id, targetCount: 1 } });
  await db.campaign.create({ data: { name: "Fixture draft", subject: "Subject", content: "Body" } });
  await db.campaignLog.create({ data: { campaignId: campaign.id, agencyId: agency.id } });
  await db.systemSetting.createMany({ data: [
    { category: "meta", key: "igAccountId", value: "fixture-only" },
    { category: "meta_capi", key: "datasetId", value: "fixture-only" },
    { category: "whatsapp", key: "phoneNumberId", value: "fixture-only" },
    { category: "reports", key: "businessCategoryId", value: cat.id },
    { category: "corporate", key: "name", value: "Fixture company" },
    { category: "quick_replies", key: "list", value: "[]" },
  ] });
  const master = await db.business.create({ data: { companyName: "Fixture identity" } });
  await db.businessDiscoverySource.create({ data: { id: "fixture", businessId: master.id, data: {}, observedAt: new Date() } });
  await db.reportExport.create({ data: { ownerId: user.id, categoryId: cat.id, kind: "ACTIVITIES", filters: {}, expectedRows: 1, expiresAt: new Date() } });
  const run = await db.bulkRun.create({ data: { id: "fixture-run", ownerId: user.id, categoryId: cat.id, categoryName: cat.name,
    templateId: template.id, templateName: template.name, subject: "Fixture", content: "Fixture", accountIds: [sender.id] } });
  await db.bulkJob.create({ data: { runId: run.id, agencyId: agency.id, categoryId: cat.id, templateId: template.id,
    email: "recipient@example.invalid", companyName: agency.companyName } });
  await db.bulkAudit.create({ data: { actor: user.id, action: "FIXTURE", detail: {} } });
  await db.bulkSuppression.create({ data: { email: "optout@example.invalid", reason: "UNSUBSCRIBED" } });
  await db.$executeRawUnsafe("CREATE SEQUENCE public.fixture_contact_seq OWNED BY public.contacts.id");
  await db.$executeRawUnsafe("CREATE SEQUENCE public.fixture_user_seq OWNED BY public.users.id");
  await db.$queryRaw`SELECT nextval('public.fixture_contact_seq'), nextval('public.fixture_user_seq')`;
  const before = await counts(db);
  assert.ok(tables.every(name => before[name] > 0));
  const settingsBefore = await db.systemSetting.findMany({ where: { NOT: { category: "reports" } }, orderBy: { id: "asc" } });
  const protectedBefore = await counts(db, protectedTables.filter(name => name !== "system_settings"));
  const files = new Map([ ["fixture/a.xlsx", { url: "fixture/a.xlsx", pathname: "a.xlsx", size: 12, etag: "1" }], ["fixture/b.pdf", { url: "fixture/b.pdf", pathname: "b.pdf", size: 123, etag: "2" }] ]);
  const archives = [];
  const storage = {
    list: async () => Array.from(files.values()),
    archive: async file => { archives.push(file.pathname); return { ...file, archive: "fixture-backup/" + file.pathname }; },
    remove: async file => { assert.ok(Object.values(await counts(db)).every(n => n === 0)); assert.equal(files.get(file.url).etag, file.etag); files.delete(file.url); },
    databaseBackup: async () => { await backup(archivePath); await readBackup(archivePath, ["--file=/dev/null"]); return archivePath; },
    verifyDatabase: async (_db, path) => { await readBackup(path, ["--file=/dev/null"]); return createHash("sha256").update(await readFile(path)).digest("hex"); },
    verifyFile: async file => assert.ok(archives.includes(file.pathname)),
    revision: "fixture-backup-release",
    drainMs: 0,
  };

  await db.$executeRawUnsafe("CREATE TABLE public.fixture_unknown (id text)");
  await assert.rejects(prepare(db, storage), /Unreviewed schema/);
  assert.equal(await journal(db), null);
  await db.$executeRawUnsafe("DROP TABLE public.fixture_unknown");
  console.log("PASS: unexpected schema fails before mutation");
  await prepare(db, storage);
  await assert.rejects(db.agency.updateMany({ data: { status: "ACTIVE" } }));
  await assert.rejects(db.smtpDelivery.create({ data: { accountId: sender.id, accountName: sender.name, fromEmail: sender.fromEmail, fromName: sender.fromName, recipient: "fixture@example.invalid", subject: "Blocked" } }));
  await assert.rejects(db.businessCategory.deleteMany({}));
  await assert.rejects(db.user.updateMany({ data: { isActive: false } }));
  await assert.rejects(db.systemSetting.updateMany({ data: { value: "blocked" } }));
  assert.deepEqual(await counts(db), before);
  await abort(db);
  assert.equal(await journal(db), null);
  assert.deepEqual(await counts(db), before);
  console.log("PASS: persistent maintenance gate blocks writes and can be safely aborted");
  await prepare(db, storage);

  await db.$executeRawUnsafe("CREATE FUNCTION public.fixture_delete_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$");
  await db.$executeRawUnsafe("CREATE TRIGGER fixture_delete_failure BEFORE DELETE ON public.offers FOR EACH STATEMENT EXECUTE FUNCTION public.fixture_delete_failure()");
  await assert.rejects(execute(db, storage), /separate non-destructive backup/);
  await backupPrepared(db, storage);
  assert.deepEqual(await counts(db), before);
  assert.equal(files.size, 2);
  await assert.rejects(execute(db, storage), /separate release/);
  storage.revision = "fixture-reset-release";
  console.log("PASS: independent verified backup release is required before any deletion");
  await assert.rejects(execute(db, storage));
  assert.equal((await journal(db)).phase, "backedUp");
  assert.deepEqual(await counts(db), before);
  assert.equal((await db.mailLog.findUnique({ where: { id: mail.id } })).status, "PENDING");
  assert.equal((await db.campaign.findUnique({ where: { id: campaign.id } })).status, "SENDING");
  assert.equal(files.size, 2);
  await db.$executeRawUnsafe("DROP TRIGGER fixture_delete_failure ON public.offers");
  await db.$executeRawUnsafe("DROP FUNCTION public.fixture_delete_failure()");
  console.log("PASS: failure rolls back all CRM rows, cancellation and file deletion");

  const result = await execute(db, storage);
  assert.equal(result.phase, "completed");
  assert.equal(archives.length, 2);
  assert.equal(files.size, 0);
  assert.deepEqual(await counts(db, protectedTables.filter(name => name !== "system_settings")), protectedBefore);
  assert.deepEqual(await db.systemSetting.findMany({ where: { NOT: { OR: [{ category: "reports" }, { category: "migration", key: "crmDataReset20261130" }] } }, orderBy: { id: "asc" } }), settingsBefore);
  assert.equal((await db.systemSetting.findUnique({ where: { category_key: { category: "reports", key: "businessCategoryId" } } })).value, "");
  assert.deepEqual(await db.$queryRaw`SELECT is_called FROM public.fixture_contact_seq`, [{ is_called: false }]);
  assert.deepEqual(await db.$queryRaw`SELECT is_called FROM public.fixture_user_seq`, [{ is_called: true }]);
  await verify(db, storage);
  console.log("PASS: all targeted CRM tables empty, protected rows unchanged, files cleared last, only targeted sequence reset");
  const newCategory = await db.businessCategory.create({ data: { name: "After reset", slug: "after-reset", formType: "SHORT" } });
  await execute(db, storage);
  await prepare(db, storage);
  assert.ok(await db.businessCategory.findUnique({ where: { id: newCategory.id } }));
  console.log("PASS: no repeat reset after completion; new data is preserved");

  const restoreUrl = new URL(url.href);
  restoreUrl.pathname = "/crm_restore_fixture";
  const restore = new PrismaClient({ datasourceUrl: restoreUrl.href });
  try {
    const [{ count }] = await restore.$queryRaw`SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public'`;
    assert.equal(count, 0);
    await readBackup(archivePath, ["--exit-on-error", "--single-transaction", "--dbname=crm_restore_fixture", "--no-owner", "--no-acl"], { ...process.env, PGHOST: url.hostname, PGPORT: url.port, PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: "crm_restore_fixture" });
    assert.deepEqual(await counts(restore), before);
    assert.deepEqual(await counts(restore, protectedTables.filter(name => name !== "system_settings")), protectedBefore);
    await abort(restore);
    assert.equal(await journal(restore), null);
    console.log("PASS: encrypted full database backup restored to an independent database; maintenance locks removed");
  } finally { await restore.$disconnect(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
