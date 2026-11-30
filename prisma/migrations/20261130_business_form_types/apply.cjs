const { PrismaClient } = require("@prisma/client");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { backup, readBackup } = require("../20261130_smtp_accounts/apply.cjs");
const { privateBackup } = require("../20261130_smtp_accounts/vercel-backup.cjs");

const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const db = new PrismaClient({ datasourceUrl: databaseUrl });

async function schemaState() {
  const [state] = await db.$queryRaw`
    SELECT EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='business_categories' AND column_name='form_type'
    ) AS present, EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='business_categories' AND column_name='form_type'
        AND udt_name='BusinessFormType' AND is_nullable='NO' AND column_default IS NULL
    ) AS required, EXISTS(
      SELECT 1 FROM pg_trigger
      WHERE tgrelid='public.business_categories'::regclass AND tgname='business_category_form_type_immutable'
        AND tgenabled='O' AND tgfoid=to_regprocedure('public.prevent_business_form_type_change()')
    ) AS immutable
  `;
  return state;
}

async function run() {
  if (process.env.VERCEL_ENV !== "production") {
    console.log("Skipping business form migration outside production.");
    return;
  }
  const before = await schemaState();
  if (!before.present) {
    await privateBackup(db, backup, readBackup, "migrations/business-form-types");
    const result = spawnSync("npx", ["--no-install", "prisma", "db", "execute",
      "--schema", "prisma/schema.prisma", "--file", join(__dirname, "migration.sql")], {
      env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "inherit",
    });
    if (result.status !== 0) throw new Error("Business form migration failed");
  }
  const after = await schemaState();
  if (!after.required || !after.immutable) throw new Error("Business form schema verification failed");
  console.log("Required and immutable business form types verified.");
}

run().catch(() => {
  console.error("Business form migration or backup verification failed.");
  process.exitCode = 1;
}).finally(() => db.$disconnect());
