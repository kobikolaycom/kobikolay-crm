const backupFolder = "migrations/business-identity-instagram-and-smtp-assignment";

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
      ), 'missing') AS instagram_column,
      COALESCE((SELECT CASE WHEN atttypid='text'::regtype AND NOT attnotnull THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute WHERE attrelid='public.business_categories'::regclass AND attname='smtp_account_id' AND attnum>0 AND NOT attisdropped),'missing') AS category_sender,
      COALESCE((SELECT CASE WHEN atttypid='text'::regtype AND NOT attnotnull THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute WHERE attrelid='public.smtp_accounts'::regclass AND attname='system_role' AND attnum>0 AND NOT attisdropped),'missing') AS system_sender,
      CASE WHEN to_regclass('public.business_categories_smtp_account_id_idx') IS NULL THEN 'missing'
        WHEN EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attname='smtp_account_id'
          WHERE i.indexrelid=to_regclass('public.business_categories_smtp_account_id_idx') AND i.indrelid='public.business_categories'::regclass
          AND i.indisvalid AND i.indisready AND NOT i.indisunique AND i.indpred IS NULL AND i.indnatts=1 AND i.indkey[0]=a.attnum)
          THEN CASE WHEN to_regclass('public.business_categories_smtp_account_id_key') IS NULL THEN 'ready' ELSE 'missing' END
          ELSE 'unexpected' END AS category_sender_index,
      CASE WHEN to_regclass('public.smtp_accounts_system_role_key') IS NULL THEN 'missing'
        WHEN EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attname='system_role'
          WHERE i.indexrelid=to_regclass('public.smtp_accounts_system_role_key') AND i.indrelid='public.smtp_accounts'::regclass
          AND i.indisvalid AND i.indisready AND i.indisunique AND i.indpred IS NULL AND i.indnatts=1 AND i.indkey[0]=a.attnum)
          THEN 'ready' ELSE 'unexpected' END AS system_sender_unique,
      COALESCE((SELECT CASE WHEN k.contype='f' AND k.confrelid='public.smtp_accounts'::regclass AND k.confdeltype='n' AND k.confupdtype='c'
          AND k.convalidated AND k.conkey=ARRAY[a.attnum] AND k.confkey=ARRAY[b.attnum] THEN 'ready' ELSE 'unexpected' END
        FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attname='smtp_account_id'
          JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attname='id'
        WHERE k.conrelid='public.business_categories'::regclass AND k.conname='business_categories_smtp_account_id_fkey'),'missing') AS sender_fk,
      COALESCE((SELECT CASE WHEN contype='c' AND convalidated AND pg_get_constraintdef(oid) LIKE '%NOTIFICATIONS%' THEN 'ready' ELSE 'unexpected' END
        FROM pg_constraint WHERE conrelid='public.smtp_accounts'::regclass AND conname='smtp_accounts_system_role_check'),'missing') AS system_role_check,
      COALESCE((SELECT CASE WHEN a.atttypid='integer'::regtype AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid)='0' THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=to_regclass('public.bulk_policy') AND a.attname='startMinute' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS start_minute,
      COALESCE((SELECT CASE WHEN a.atttypid='integer'::regtype AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid)='0' THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=to_regclass('public.bulk_policy') AND a.attname='endMinute' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS end_minute,
      COALESCE((SELECT CASE WHEN contype='c' AND convalidated AND pg_get_constraintdef(oid) LIKE '%startMinute%' AND pg_get_constraintdef(oid) LIKE '%endMinute%' THEN 'ready' ELSE 'unexpected' END
        FROM pg_constraint WHERE conrelid=to_regclass('public.bulk_policy') AND conname='bulk_policy_mailing_window_check'),'missing') AS mailing_window,
      COALESCE((SELECT CASE WHEN a.atttypid='boolean'::regtype AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid)='true' THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=to_regclass('public.users') AND a.attname='category_all_categories' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS staff_all_categories,
      COALESCE((SELECT CASE WHEN a.atttypid='text[]'::regtype AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid) IN ('ARRAY[]::text[]','''{}''::text[]') THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=to_regclass('public.users') AND a.attname='category_ids' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS staff_category_ids,
      COALESCE((SELECT CASE WHEN a.atttypid='text'::regtype AND NOT a.attnotnull THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a WHERE a.attrelid=to_regclass('public.business_categories') AND a.attname='notification_email' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS notification_email,
      CASE WHEN to_regclass('public.activity_notifications') IS NULL THEN 'missing'
        WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='activity_notifications'
          AND column_name IN ('id','activity_id','category_id','actor_id','kind','recipient','state','attempts','next_attempt_at','claimed_at','last_error','created_at','updated_at'))<>13 THEN 'unexpected'
        WHEN EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public.activity_notifications_event_key') AND i.indrelid=to_regclass('public.activity_notifications') AND i.indisunique AND i.indisvalid)
          AND EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public.activity_notifications_pending_idx') AND i.indrelid=to_regclass('public.activity_notifications') AND i.indisvalid)
          AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid=to_regclass('public.activity_notifications') AND k.confrelid=to_regclass('public.activities') AND k.contype='f' AND k.confdeltype='c' AND k.convalidated)
          THEN 'ready' ELSE 'missing' END AS notification_table,
      COALESCE((SELECT CASE WHEN a.atttypid='text'::regtype AND NOT a.attnotnull THEN 'ready' ELSE 'unexpected' END
        FROM pg_attribute a WHERE a.attrelid=to_regclass('public.business_categories') AND a.attname='mail_brand' AND a.attnum>0 AND NOT a.attisdropped),'missing') AS mail_brand`;
  const states = [row?.identity_index, row?.instagram_column, row?.category_sender, row?.system_sender,
    row?.category_sender_index, row?.system_sender_unique, row?.sender_fk, row?.system_role_check,
    row?.start_minute, row?.end_minute, row?.mailing_window, row?.staff_all_categories, row?.staff_category_ids, row?.notification_email,row?.notification_table,row?.mail_brand];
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
