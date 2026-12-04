const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Prisma } = require("@prisma/client");
const { tables, protectedTables, resetDatabaseUrl, storeOptions } = require("../scripts/reset-crm-data.cjs");

test("every Prisma table has exactly one reset disposition; identities and dispatch settings are retained", () => {
  const covered = [...tables, ...protectedTables].sort();
  assert.deepEqual(covered, Prisma.dmmf.datamodel.models.map(model => model.dbName).sort());
  for (const table of ["users", "roles", "system_settings", "smtp_accounts", "bulk_suppression", "bulk_policy"])
    assert.ok(protectedTables.includes(table));
  for (const [parent, child] of [["activities", "activity_notifications"], ["bulk_runs", "bulk_jobs"], ["businesses", "business_discovery_sources"], ["businesses", "agencies"], ["business_categories", "report_exports"]])
    assert.ok(tables.indexOf(child) < tables.indexOf(parent));
});

test("reset and backup require the active CRM target and distinct stores", () => {
  const env = { CRM_YENI_DATABASE_URL: "postgres://crm-pooler.example/active", CRM_YENI_DATABASE_URL_UNPOOLED: "postgres://crm.example/active" };
  assert.equal(resetDatabaseUrl(env), env.CRM_YENI_DATABASE_URL_UNPOOLED);
  assert.throws(() => resetDatabaseUrl({ DATABASE_URL: env.CRM_YENI_DATABASE_URL }));
  assert.throws(() => resetDatabaseUrl({ ...env, CRM_YENI_DATABASE_URL_UNPOOLED: "postgres://old.example/active" }));
  const storage = { CRM_YENI_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_test_fixture", CRM_BACKUP_STORE_ID: "store_backup", CRM_BACKUP_READ_WRITE_TOKEN: "vercel_blob_rw_backup_fixture" };
  assert.equal(storeOptions(storage).storeId, "store_test");
  assert.throws(() => storeOptions({ ...storage, CRM_YENI_BLOB_READ_WRITE_TOKEN: storage.CRM_BACKUP_READ_WRITE_TOKEN }));
});
