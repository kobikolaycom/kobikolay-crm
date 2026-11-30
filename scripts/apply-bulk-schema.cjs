const { PrismaClient } = require("@prisma/client");
const fs = require("node:fs");
const db = new PrismaClient({
  datasourceUrl: process.env.DIRECT_URL || process.env.DATABASE_URL,
});
async function apply() {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`select 1 as locked from pg_advisory_xact_lock(20261130, 7)`;
    const [row] =
      await tx.$queryRaw`select to_regclass('public.bulk_policy') is not null as installed`;
    if (row.installed) return;
    const sql = fs.readFileSync("scripts/bulk-schema.sql", "utf8");
    for (const statement of sql
      .replace(/^--.*$/gm, "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await tx.$executeRawUnsafe(statement);
    // Previously deployed browser-driven workers cannot claim or launch on this database.
    await tx.$executeRawUnsafe(`CREATE FUNCTION prevent_legacy_bulk_send() RETURNS trigger LANGUAGE plpgsql AS $guard$
      BEGIN IF NEW.status='SENDING' THEN RAISE EXCEPTION 'Legacy mailing disabled'; END IF; RETURN NEW; END $guard$`);
    await tx.$executeRawUnsafe(
      "CREATE TRIGGER prevent_legacy_bulk_send BEFORE INSERT OR UPDATE ON campaigns FOR EACH ROW EXECUTE FUNCTION prevent_legacy_bulk_send()",
    );
  });
}
apply()
  .catch(() => {
    console.error("Bulk mailing schema migration failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
