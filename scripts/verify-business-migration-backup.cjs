const backupFolder = "migrations/business-identity-and-instagram";

async function inspectSchema(db) {
  const [row] = await db.$queryRaw`
    SELECT CASE
      WHEN to_regclass('public.businesses_identity_email_idx') IS NULL THEN 'missing'
      WHEN EXISTS (
        SELECT 1 FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
        JOIN pg_catalog.pg_am a ON a.oid = c.relam
        WHERE i.indexrelid = to_regclass('public.businesses_identity_email_idx')
          AND i.indrelid = to_regclass('public.businesses')
          AND i.indisvalid AND i.indisready AND NOT i.indisunique AND i.indpred IS NULL
          AND i.indnatts = 1 AND a.amname = 'btree'
          AND pg_get_expr(i.indexprs, i.indrelid) = 'split_part(match_key, chr(31), 2)'
      ) THEN 'ready' ELSE 'unexpected' END AS identity_index,
      COALESCE((
        SELECT CASE WHEN a.atttypid = 'text'::regtype AND NOT a.attnotnull
          THEN 'ready' ELSE 'unexpected' END
        FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = to_regclass('public.businesses') AND a.attname = 'instagram_url'
          AND a.attnum > 0 AND NOT a.attisdropped
      ), 'missing') AS instagram_column`;
  const states = [row?.identity_index, row?.instagram_column];
  if (states.some(state => state !== "ready" && state !== "missing")) {
    throw new Error("Unexpected CRM migration schema");
  }
  return states.every(state => state === "ready");
}

async function guardBusinessMigrations(env, verifyOnly = false, dependencies) {
  if (env.VERCEL_ENV !== "production") return;
  const url = env.CRM_YENI_DATABASE_URL_UNPOOLED;
  if (!url || url !== env.DIRECT_URL || url !== env.DATABASE_URL) {
    throw new Error("CRM migration target is not the configured direct connection");
  }
  const { PrismaClient } = dependencies || require("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    if (await inspectSchema(db)) return;
    if (verifyOnly) throw new Error("CRM migration schema is incomplete");
    const { privateBackup } = dependencies || require("../prisma/migrations/20261130_smtp_accounts/vercel-backup.cjs");
    const { backup, readBackup } = dependencies || require("../prisma/migrations/20261130_smtp_accounts/apply.cjs");
    await privateBackup(db, file => backup(file, url), readBackup, backupFolder);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  guardBusinessMigrations(process.env, process.argv[2] === "--verify-schema").catch(() => {
    // DB errors and provider responses can contain credentials or query details.
    console.error("CRM database backup or schema verification failed. Deployment stopped.");
    process.exitCode = 1;
  });
}
module.exports = { guardBusinessMigrations, inspectSchema };
