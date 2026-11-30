const { PrismaClient } = require("@prisma/client");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { backup, readBackup } = require("../20261130_smtp_accounts/apply.cjs");
const { privateBackup } = require("../20261130_smtp_accounts/vercel-backup.cjs");

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
const db = new PrismaClient({ datasourceUrl: url });
const indexes = ["agencies_report_scope_idx", "contacts_report_primary_idx", "mail_logs_report_history_idx", "mail_logs_report_status_idx", "campaign_logs_report_history_idx", "campaign_logs_report_status_idx", "activities_report_history_idx", "activities_report_tasks_idx", "conversations_report_history_idx", "conversations_report_recent_idx", "conversation_messages_report_recent_idx", "report_exports_owner_expiry_idx", "report_exports_expiry_idx"];
async function state() {
  const [result] = await db.$queryRaw`SELECT to_regclass('public.report_exports') IS NOT NULL AS present,
    (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='roles' AND column_name IN ('report_all_categories','report_category_ids') AND is_nullable='NO') AS role_columns`;
  const found = await db.$queryRaw`SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND i.indisvalid`;
  return { ...result, indexes: indexes.every(name => found.some(row => row.relname === name)) };
}
async function run() {
  if (process.env.VERCEL_ENV !== "production") { console.log("Skipping category reporting migration outside production."); return; }
  const before = await state();
  if (!before.present || before.role_columns !== 2 || !before.indexes) {
    await privateBackup(db, backup, readBackup, "migrations/category-reports");
    const result = spawnSync("npx", ["--no-install", "prisma", "db", "execute", "--schema", "prisma/schema.prisma", "--file", join(__dirname, "migration.sql")], { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
    if (result.status !== 0) throw new Error("Category reporting migration failed");
  }
  const after = await state();
  if (!after.present || after.role_columns !== 2 || !after.indexes) throw new Error("Category reporting schema verification failed");
  // Verify actual column projection as well as schema/index presence. No CRM records are mutated.
  await db.role.findFirst({ select: { reportAllCategories: true, reportCategoryIds: true } });
  await db.reportExport.count();
  console.log("Category report permissions, export storage and all 13 indexes verified.");
  // Independent, read-only production cross-check for the post-deploy UI acceptance tests.
  const counts = await db.$queryRaw`SELECT c.id, c.name,
    (SELECT count(*)::int FROM public.agencies a WHERE a.category_id=c.id AND a.status<>'DELETED') AS firms,
    (SELECT count(*)::int FROM public.conversations n JOIN public.agencies a ON a.id=n.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND n.status='OPEN' AND n.channel_type<>'MANUAL_NOTE' AND EXISTS (SELECT 1 FROM public.conversation_messages m WHERE m.conversation_id=n.id)) AS conversations,
    (SELECT count(*)::int FROM public.activities v JOIN public.agencies a ON a.id=v.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND v.status='PENDING' AND v.type IN ('SELF_REMINDER','TASK_ASSIGNMENT')) AS tasks,
    ((SELECT count(*)::int FROM public.mail_logs m JOIN public.agencies a ON a.id=m.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND m.status='SENT') + (SELECT count(*)::int FROM public.campaign_logs l JOIN public.agencies a ON a.id=l.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND l.status='SENT')) AS promotions,
    (SELECT count(*)::int FROM public.activities v JOIN public.agencies a ON a.id=v.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND v.type='CALL_LOG') AS calls,
    ((SELECT count(*)::int FROM public.activities v JOIN public.agencies a ON a.id=v.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED') + (SELECT count(*)::int FROM public.conversations n JOIN public.agencies a ON a.id=n.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED' AND n.channel_type='MANUAL_NOTE') + (SELECT count(*)::int FROM public.mail_logs m JOIN public.agencies a ON a.id=m.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED') + (SELECT count(*)::int FROM public.campaign_logs l JOIN public.agencies a ON a.id=l.agency_id WHERE a.category_id=c.id AND a.status<>'DELETED')) AS operations
    FROM public.business_categories c ORDER BY c.sort_order,c.name,c.id`;
  console.log("Category report independent SQL counts: " + JSON.stringify(counts));
}
run().catch(() => { console.error("Category report migration or private backup verification failed."); process.exitCode = 1; }).finally(() => db.$disconnect());
