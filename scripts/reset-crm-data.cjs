// One-time, explicitly authorized CRM data reset. Never use a web endpoint or TRUNCATE CASCADE.
// Production: prepare -> (maintenance deployment Ready) -> backup -> (verified backup Ready) -> execute -> verify.
const { PrismaClient } = require("@prisma/client");
const { randomUUID, randomBytes, hkdfSync, createCipheriv, createDecipheriv, createHash } = require("node:crypto");
const { list, get, put, del } = require("@vercel/blob");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pipeline } = require("node:stream/promises");
const { spawnSync } = require("node:child_process");
const { backup, readBackup } = require("../prisma/migrations/20261130_smtp_accounts/apply.cjs");
const { privateBackup } = require("../prisma/migrations/20261130_smtp_accounts/vercel-backup.cjs");
const { encryptionKey } = require("../src/lib/integrations/crypto.cjs");

const marker = { category: "migration", key: "crmDataReset20261130" };
const operation = "crm-reset-20261130";
const guard = "crm_reset_20261130_guard";
const reportSetting = { category: "reports", key: "businessCategoryId" };
const logoSetting = { category: "corporate", key: "logo_url" };
const tables = [
  "report_exports", "bulk_jobs", "bulk_runs", "bulk_audit", "business_discovery_sources",
  "conversation_messages", "smtp_deliveries", "mail_logs", "campaign_logs",
  "activity_notifications", "activities", "conversations", "offers", "contacts", "tax_infos",
  "campaigns", "agencies", "businesses", "email_templates", "business_categories",
];
const protectedTables = ["roles", "users", "smtp_accounts", "system_modules", "system_settings", "bulk_policy", "bulk_suppression"];
const guardedTables = [...tables, ...protectedTables].sort();
const jobs = ["bulk dispatch queue", "activity notification queue", "daily report cron", "weekly report cron", "monthly report cron", "mailing start/step", "SMTP send", "Excel import", "Instagram webhook", "Messenger webhook", "WhatsApp webhook", "Instagram send", "Meta CAPI", "file uploads"];
const q = name => '"' + name.replace(/"/g, '""') + '"';
const table = name => "public." + q(name);
class ResetError extends Error {}
const fail = message => { throw new ResetError(message); };
const check = (condition, message) => { if (!condition) fail(message); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const log = (title, object) => console.log(title + ": " + JSON.stringify(object));
const digest = value => createHash("sha256").update(value).digest("hex");
function resetDatabaseUrl(env) {
  const target = env.CRM_YENI_DATABASE_URL_UNPOOLED;
  check(env.CRM_YENI_DATABASE_URL && target, "Explicit fresh CRM database and direct connection are required");
  const live = new URL(env.CRM_YENI_DATABASE_URL);
  const direct = new URL(target);
  const endpoint = host => host.replace(/-pooler(?=\.)/, "");
  check(["postgres:", "postgresql:"].includes(direct.protocol) && ["postgres:", "postgresql:"].includes(live.protocol) &&
    direct.pathname === live.pathname && endpoint(live.hostname) === endpoint(direct.hostname),
    "Runtime and direct database targets do not match");
  return target;
}

async function scalar(db, sql) {
  const [row] = await db.$queryRawUnsafe(sql);
  return row.n;
}
async function counts(db, names = tables) {
  const result = {};
  for (const name of names) result[name] = await scalar(db, `SELECT count(*)::int AS n FROM ${table(name)}`);
  return result;
}
async function inventory(db) {
  const rows = await db.$queryRaw`SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public' ORDER BY tablename`;
  const actual = rows.map(row => row.tablename);
  const expected = guardedTables;
  const unknown = actual.filter(name => !expected.includes(name) && name !== "_prisma_migrations");
  const missing = expected.filter(name => !actual.includes(name));
  if (unknown.length || missing.length) {
    log("Schema inventory mismatch", { unknown, missing });
    fail("Unreviewed schema; no reset applied");
  }
  const fks = await db.$queryRaw`SELECT n.nspname AS source_schema, c.relname AS source, d.relname AS destination
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_class d ON d.oid=k.confrelid JOIN pg_namespace dn ON dn.oid=d.relnamespace
    WHERE k.contype='f' AND dn.nspname='public'`;
  check(!fks.some(fk => tables.includes(fk.destination) && (fk.source_schema !== "public" || !tables.includes(fk.source))), "A retained table references data selected for reset");
  const [{ cron }] = await db.$queryRaw`SELECT to_regclass('cron.job')::text AS cron`;
  if (cron) check(await scalar(db, "SELECT count(*)::int AS n FROM cron.job WHERE active AND database=current_database()") === 0, "Unreviewed database cron jobs");
  return actual.includes("_prisma_migrations");
}
async function retained(db, hasMigrations, clearLogo) {
  const rows = {};
  for (const name of [...protectedTables.filter(t => t !== "system_settings"), ...(hasMigrations ? ["_prisma_migrations"] : [])]) {
    const key = name === "bulk_suppression" ? "email" : "id";
    const [row] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n, md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY ${q(key)}),'')) AS fingerprint FROM ${table(name)} t`);
    rows[name] = row;
  }
  const [settings] = await db.$queryRaw`
    SELECT count(*)::int AS n, md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY id),'')) AS fingerprint
    FROM public.system_settings t WHERE NOT (category=${marker.category} AND key=${marker.key})
      AND NOT (category=${reportSetting.category} AND key=${reportSetting.key})
      AND NOT (${clearLogo} AND category=${logoSetting.category} AND key=${logoSetting.key})`;
  rows.system_settings_unchanged = settings;
  const api = await db.$queryRaw`SELECT category, count(*)::int AS n FROM public.system_settings
    WHERE category IN ('smtp','whatsapp','meta','meta_capi','google_places') GROUP BY category ORDER BY category`;
  rows.api_settings = Object.fromEntries(api.map(r => [r.category, r.n]));
  return rows;
}
function retainedCounts(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).map(([name, value]) => [name, name === "api_settings" ? value : value.n]));
}
async function queue(db) {
  const [row] = await db.$queryRaw`SELECT
    (SELECT count(*)::int FROM public.bulk_jobs WHERE state='QUEUED') AS bulk_pending,
    (SELECT count(*)::int FROM public.bulk_jobs WHERE state='DISPATCHING') AS bulk_inflight,
    (SELECT count(*)::int FROM public.campaigns WHERE status='SENDING') AS sending,
    (SELECT count(*)::int FROM public.campaigns WHERE status='DRAFT') AS draft,
    (SELECT count(*)::int FROM public.campaigns WHERE claim_token IS NOT NULL) AS claims,
    (SELECT count(*)::int FROM public.mail_logs WHERE status='PENDING') AS mail_pending,
    (SELECT count(*)::int FROM public.campaign_logs WHERE status='PENDING') AS campaign_pending,
    (SELECT count(*)::int FROM public.smtp_deliveries WHERE status='PENDING') AS smtp_pending,
    (SELECT count(*)::int FROM public.smtp_deliveries WHERE status='SENT') AS smtp_sent`;
  return row;
}
function emptyQueue(row) { return Object.entries(row).every(([name, n]) => name === "smtp_sent" || n === 0); }
async function journal(db) {
  const row = await db.systemSetting.findUnique({ where: { category_key: marker }, select: { value: true } });
  return row ? JSON.parse(row.value) : null;
}
async function saveJournal(db, data) {
  const value = JSON.stringify(data);
  await db.systemSetting.upsert({ where: { category_key: marker }, create: { ...marker, value }, update: { value } });
}
async function tx(db, operationFn) {
  return db.$transaction(async client => {
    await client.$executeRawUnsafe("SET LOCAL lock_timeout = '15s'");
    await client.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(20261130, 33)`;
    await client.$queryRaw`SELECT set_config('kobikolay.crm_reset_operation', ${operation}, true)`;
    return operationFn(client);
  }, { maxWait: 20000, timeout: 180000 });
}
async function lockTables(db) {
  await db.$executeRawUnsafe(`LOCK TABLE ${guardedTables.map(table).join(", ")} IN ACCESS EXCLUSIVE MODE`);
}
async function guardCount(db) {
  const [row] = await db.$queryRaw`SELECT count(*)::int AS n FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND t.tgname=${guard} AND t.tgenabled='O' AND t.tgfoid=to_regprocedure('public.crm_reset_20261130_guard()')`;
  return row.n;
}
async function installGuards(db) {
  check(await guardCount(db) === 0, "Unexpected preexisting reset guards");
  await db.$executeRawUnsafe(`CREATE FUNCTION public.${q(guard)}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF current_setting('kobikolay.crm_reset_operation', true) IS DISTINCT FROM '${operation}' THEN
        RAISE EXCEPTION 'CRM data reset in progress' USING ERRCODE='55000';
      END IF;
      RETURN NULL;
    END $$`);
  for (const name of guardedTables) await db.$executeRawUnsafe(`CREATE TRIGGER ${q(guard)} BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON ${table(name)} FOR EACH STATEMENT EXECUTE FUNCTION public.${q(guard)}()`);
  check(await guardCount(db) === guardedTables.length, "Write guard verification failed");
}
async function removeGuards(db) {
  for (const name of guardedTables) await db.$executeRawUnsafe(`DROP TRIGGER ${q(guard)} ON ${table(name)}`);
  await db.$executeRawUnsafe(`DROP FUNCTION public.${q(guard)}()`);
  check(await guardCount(db) === 0, "Write guards remain");
}
async function frozen(db, state) {
  check(await inventory(db) === state.hasMigrations, "Schema changed during reset");
  check(await guardCount(db) === guardedTables.length, "Write guards are not active");
  check(equal(await retained(db, state.hasMigrations, state.clearLogo), state.retained), "Retained account or settings data changed");
}
function storeOptions(env = process.env) {
  const token = env.CRM_YENI_BLOB_READ_WRITE_TOKEN;
  const storeFromToken = value => /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(value || "")?.[1];
  const id = storeFromToken(token);
  const backupId = storeFromToken(env.CRM_BACKUP_READ_WRITE_TOKEN);
  check(id && backupId && id.toLowerCase() !== backupId.toLowerCase() &&
    env.CRM_BACKUP_STORE_ID?.toLowerCase() === "store_" + backupId.toLowerCase(), "Operational and private backup stores must be distinct and verified");
  return { token, storeId: "store_" + id };
}
function operationalURL(url) {
  try { return new URL(url).hostname === storeOptions().storeId.slice(6).toLowerCase() + ".public.blob.vercel-storage.com"; }
  catch { return false; }
}
async function listFiles() {
  const options = storeOptions();
  const files = [];
  let cursor;
  do {
    const page = await list({ ...options, limit: 1000, cursor });
    for (const blob of page.blobs) {
      check(operationalURL(blob.url) && !!blob.etag, "Unexpected operational Blob listing");
      files.push({ url: blob.url, pathname: blob.pathname, size: blob.size, etag: blob.etag });
    }
    check(!page.hasMore || (page.cursor && cursor !== page.cursor), "Blob pagination failed");
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files.sort((a, b) => a.url.localeCompare(b.url));
}
async function readBlob(url, options) {
  const result = await get(url, options);
  check(result?.statusCode === 200 && result.stream, "Blob backup read failed");
  // Application upload limits are 10 MB for PDFs and 2 MB for logos.
  check(result.blob.size <= 64 * 1024 * 1024, "Unexpected file exceeds backup size limit");
  return { result, bytes: Buffer.from(await new Response(result.stream).arrayBuffer()) };
}
async function archiveFile(file) {
  const { result, bytes } = await readBlob(file.url, { ...storeOptions(), access: "public" });
  check(bytes.length === file.size && result.blob.etag === file.etag, "Operational file changed before backup");
  const key = hkdfSync("sha256", encryptionKey(), Buffer.from(operation), Buffer.from("blob backup v1"), 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const metadata = Buffer.from(JSON.stringify({ pathname: file.pathname, contentType: result.blob.contentType }) + "\n");
  const plain = Buffer.concat([metadata, bytes]);
  const encrypted = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const options = { access: "private", storeId: process.env.CRM_BACKUP_STORE_ID, token: process.env.CRM_BACKUP_READ_WRITE_TOKEN };
  const name = "resets/" + operation + "/files/" + randomUUID() + ".enc";
  const saved = await put(name, encrypted, { ...options, allowOverwrite: false, addRandomSuffix: false, contentType: "application/octet-stream" });
  check(saved.pathname === name && new URL(saved.url).hostname.endsWith(".private.blob.vercel-storage.com"), "File archive is not private");
  const copy = (await readBlob(saved.url, { ...options, useCache: false })).bytes;
  check(digest(copy) === digest(encrypted), "Private file archive digest mismatch");
  const decipher = createDecipheriv("aes-256-gcm", key, copy.subarray(0, 12));
  decipher.setAuthTag(copy.subarray(-16));
  check(digest(Buffer.concat([decipher.update(copy.subarray(12, -16)), decipher.final()])) === digest(plain), "Private file archive cannot be restored");
  return { ...file, archive: name, archiveDigest: digest(encrypted) };
}
function privateOptions() {
  return { access: "private", storeId: process.env.CRM_BACKUP_STORE_ID, token: process.env.CRM_BACKUP_READ_WRITE_TOKEN, useCache: false };
}
async function verifyFileArchive(file) {
  check(file.archive.startsWith("resets/" + operation + "/files/"), "Unexpected file archive location");
  const bytes = (await readBlob(file.archive, privateOptions())).bytes;
  check(digest(bytes) === file.archiveDigest, "Private file archive no longer matches verified backup");
  const key = hkdfSync("sha256", encryptionKey(), Buffer.from(operation), Buffer.from("blob backup v1"), 32);
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(-16));
  const plain = Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
  const newline = plain.indexOf(10);
  check(newline > 0 && JSON.parse(plain.subarray(0, newline).toString()).pathname === file.pathname && plain.length - newline - 1 === file.size, "File archive is not recoverable");
}
async function verifyDatabaseArchive(db, pathname) {
  check(pathname.startsWith("resets/" + operation + "/database/"), "Unexpected database archive location");
  // Each Vercel build has a fresh filesystem; obtain a matching restore client if needed.
  const [{ version }] = await db.$queryRaw`SELECT current_setting('server_version_num')::integer AS version`;
  const major = Math.floor(version / 10000);
  const restoreMajor = () => Number(spawnSync("pg_restore", ["--version"], { encoding: "utf8" }).stdout?.match(/PostgreSQL\) (\d+)/)?.[1]);
  if (!(restoreMajor() >= major)) {
    const installation = spawnSync("dnf", ["install", "-y", "--quiet", "postgresql" + major], { stdio: "inherit" });
    check(installation.status === 0 && restoreMajor() >= major, "Compatible PostgreSQL clients unavailable");
  }
  const directory = await fs.promises.mkdtemp(join(tmpdir(), "crm-verified-reset-"));
  const local = join(directory, "verified.enc");
  try {
    const blob = await get(pathname, privateOptions());
    check(blob?.statusCode === 200 && blob.stream, "Private database backup no longer available");
    await pipeline(blob.stream, fs.createWriteStream(local, { flags: "wx", mode: 0o600 }));
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(local)) hash.update(chunk);
    await readBackup(local, ["--file=/dev/null"], process.env);
    return hash.digest("hex");
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}
const productionStorage = {
  list: listFiles,
  archive: archiveFile,
  remove: file => del(file.url, { ...storeOptions(), ifMatch: file.etag }),
  databaseBackup: db => privateBackup(db, path => backup(path, resetDatabaseUrl(process.env)), (path, args) => readBackup(path, args, process.env), "resets/" + operation + "/database"),
  verifyDatabase: verifyDatabaseArchive,
  verifyFile: verifyFileArchive,
  revision: process.env.VERCEL_GIT_COMMIT_SHA,
  drainMs: 330000,
};
function manifestMatches(files, manifest, allowMissing = false) {
  const old = new Map(manifest.map(file => [file.url, file]));
  return (allowMissing || files.length === manifest.length) && files.every(file => old.has(file.url) && old.get(file.url).etag === file.etag && old.get(file.url).size === file.size);
}
async function prepare(db, storage) {
  if ((await journal(db))?.phase === "completed") { console.log("Reset already completed; prepare skipped."); return; }
  const files = await storage.list();
  const state = await tx(db, async client => {
    const existing = await journal(client);
    if (existing) { await frozen(client, existing); return existing; }
    const hasMigrations = await inventory(client);
    await lockTables(client);
    const pending = await queue(client);
    check(!pending.bulk_inflight, "A bulk mail delivery is in progress; wait for its recorded outcome");
    const legacy = await legacyOptOuts(client);
    check(!legacy.unidentified, "Some existing opt-outs have no usable address; review them before resetting");
    const logo = await client.systemSetting.findUnique({ where: { category_key: logoSetting }, select: { value: true } });
    const clearLogo = !!logo?.value && operationalURL(logo.value);
    const state = {
      phase: "paused", pausedAt: new Date().toISOString(), hasMigrations, clearLogo,
      before: await counts(client), retained: await retained(client, hasMigrations, clearLogo),
      queueBefore: pending, filesAtPause: files.length,
      recentPendingDeliveries: await scalar(client, "SELECT count(*)::int AS n FROM public.smtp_deliveries WHERE status='PENDING' AND created_at >= now() - interval '330 seconds'"),
    };
    await installGuards(client);
    await saveJournal(client, state);
    return state;
  });
  log("Reset table inventory before deletion", state.before);
  log("Retained account and configuration counts", retainedCounts(state.retained));
  log("Mail queue at pause", state.queueBefore);
  log("Potential pre-pause SMTP requests", { pendingWithin330Seconds: state.recentPendingDeliveries });
  log("Operational file inventory", { files: state.filesAtPause, corporateFileReference: state.clearLogo });
  log("Paused work", jobs);
  console.log("Database write guards active; deletion has not started.");
}
async function resetSequences(db) {
  const sequences = await db.$queryRaw`SELECT ns.nspname AS schema, seq.relname AS name, t.relname AS owner
    FROM pg_class seq JOIN pg_namespace ns ON ns.oid=seq.relnamespace JOIN pg_depend d ON d.objid=seq.oid
    JOIN pg_class t ON t.oid=d.refobjid JOIN pg_namespace tn ON tn.oid=t.relnamespace
    WHERE seq.relkind='S' AND d.deptype IN ('a','i') AND tn.nspname='public'`;
  const selected = sequences.filter(row => tables.includes(row.owner));
  for (const seq of selected) await db.$executeRawUnsafe(`ALTER SEQUENCE ${q(seq.schema)}.${q(seq.name)} RESTART`);
  return selected.map(row => row.schema + "." + row.name);
}
async function legacyOptOuts(db) {
  const [result] = await db.$queryRaw`WITH notices AS (
    SELECT a.id, lower(trim(c.email)) AS email FROM public.agencies a LEFT JOIN public.contacts c ON c.agency_id=a.id
    WHERE a.is_unsubscribed
  ) SELECT (SELECT count(*)::int FROM (SELECT id FROM notices GROUP BY id
       HAVING NOT bool_or(coalesce(email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$',false))) missing) AS unidentified,
    (SELECT count(DISTINCT email)::int FROM notices WHERE email IS NOT NULL AND email<>''
       AND NOT EXISTS (SELECT 1 FROM public.bulk_suppression s WHERE s.email=notices.email)) AS missing`;
  return result;
}
async function plan(db) {
  return db.$transaction(async client => {
    await client.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const migrations = await inventory(client);
    return { before: await counts(client), kept: retainedCounts(await retained(client, migrations, false)),
      queue: await queue(client), optOuts: await legacyOptOuts(client) };
  }, { isolationLevel: "RepeatableRead" });
}
async function clearDatabase(db) {
  return tx(db, async client => {
    const state = await journal(client);
    if (state.phase === "dbCleared" || state.phase === "completed") return state;
    check(state.phase === "backedUp", "Verified reset backup is missing");
    await lockTables(client);
    await frozen(client, state);
    check(equal(state.before, await counts(client)), "CRM row counts changed after pause");
    check(equal(state.queueBefore, await queue(client)), "Mailing or delivery state changed after pause");
    const optOuts = await legacyOptOuts(client);
    check(!optOuts.unidentified, "Some existing opt-outs have no usable address");
    const added = await client.$executeRawUnsafe(`INSERT INTO public.bulk_suppression(email, reason)
      SELECT DISTINCT lower(trim(c.email)), 'UNSUBSCRIBED' FROM public.agencies a JOIN public.contacts c ON a.id=c.agency_id
      WHERE a.is_unsubscribed AND nullif(trim(c.email),'') IS NOT NULL ON CONFLICT (email) DO NOTHING`);
    check(added === optOuts.missing && (await legacyOptOuts(client)).missing === 0, "Historical opt-outs were not preserved");
    if (added) state.retained.bulk_suppression = (await retained(client, state.hasMigrations, state.clearLogo)).bulk_suppression;
    check(!state.queueBefore.bulk_inflight, "An in-flight bulk delivery cannot be cancelled");
    await client.$executeRawUnsafe("UPDATE public.bulk_jobs SET state='SKIPPED', detail='CRM data reset', \"finishedAt\"=CURRENT_TIMESTAMP WHERE state='QUEUED'");
    await client.$executeRawUnsafe("UPDATE public.campaigns SET status='CANCELLED', claim_token=NULL, claimed_at=NULL WHERE status IN ('DRAFT','SENDING') OR claim_token IS NOT NULL");
    await client.$executeRawUnsafe("UPDATE public.mail_logs SET status='FAILED', error_message='CRM data reset' WHERE status='PENDING'");
    await client.$executeRawUnsafe("UPDATE public.campaign_logs SET status='FAILED', error_message='CRM data reset' WHERE status='PENDING'");
    await client.$executeRawUnsafe("UPDATE public.smtp_deliveries SET status='FAILED' WHERE status='PENDING'");
    const queueBeforeDeletion = await queue(client);
    check(emptyQueue(queueBeforeDeletion) && queueBeforeDeletion.smtp_sent === state.queueBefore.smtp_sent, "Pending mail remains or delivery count changed");
    log("Mail queue cancelled and empty before deletion", queueBeforeDeletion);
    for (const name of tables) {
      try {
        const removed = await client.$executeRawUnsafe(`DELETE FROM ${table(name)}`);
        check(removed === state.before[name], "Unexpected count while deleting " + name);
        console.log("Deleted " + name + ": " + removed);
      } catch (error) {
        // Don't log query content or rows. The surrounding transaction rolls back all deletions.
        console.error("Deletion failed at " + name + "; the database transaction will roll back.");
        throw error;
      }
    }
    await client.systemSetting.updateMany({ where: reportSetting, data: { value: "" } });
    if (state.clearLogo) await client.systemSetting.updateMany({ where: logoSetting, data: { value: "" } });
    const sequences = await resetSequences(client);
    const after = await counts(client);
    check(Object.values(after).every(n => n === 0), "Database tables are not empty");
    await frozen(client, state);
    const next = { ...state, phase: "dbCleared", after, queueBeforeDeletion, queueAfterDeletion: await queue(client), sequences };
    await saveJournal(client, next);
    return next;
  });
}
async function backupPrepared(db, storage) {
  let state = await journal(db);
  check(state, "Prepare the reset and activate the maintenance deployment first");
  if (state.phase === "completed") { console.log("Reset already completed; backup skipped."); return state; }
  await frozen(db, state);
  if (state.phase === "paused") {
    // All pre-pause application invocations (including SMTP and 300s imports) must expire.
    const wait = Math.max(0, storage.drainMs - (Date.now() - Date.parse(state.pausedAt)));
    if (wait) { console.log("Waiting for pre-maintenance requests to drain (seconds): " + Math.ceil(wait / 1000)); await new Promise(resolve => setTimeout(resolve, wait)); }
    const files = await storage.list();
    const databaseBackup = await storage.databaseBackup(db);
    check(!!databaseBackup, "Verified database backup is missing");
    const databaseDigest = await storage.verifyDatabase(db, databaseBackup);
    check(!!databaseDigest, "Database backup cannot be restored");
    const manifest = [];
    for (const file of files) {
      const archive = await storage.archive(file);
      await storage.verifyFile(archive);
      manifest.push(archive);
    }
    check(manifestMatches(await storage.list(), manifest), "Operational files changed during backup");
    state = await tx(db, async client => {
      const current = await journal(client);
      if (current.phase !== "paused") return current;
      await frozen(client, current);
      const next = { ...current, phase: "backedUp", databaseBackup, databaseDigest, manifest,
        backupRevision: storage.revision, backupCompletedAt: new Date().toISOString() };
      await saveJournal(client, next);
      return next;
    });
  }
  check(state.phase === "backedUp", "Backup phase is not available");
  log("Verified private backups; no CRM deletion performed", { database: state.databaseBackup, files: state.manifest.length, completedAt: state.backupCompletedAt });
  check(equal(state.before, await counts(db)), "CRM row counts unexpectedly changed during backup");
  check(equal(state.queueBefore, await queue(db)), "Mail queue changed during backup");
  await frozen(db, state);
  return state;
}
async function execute(db, storage) {
  let state = await journal(db);
  check(state, "Prepare the reset and activate the maintenance deployment first");
  if (state.phase === "completed") { console.log("Reset already completed; destructive step skipped."); return state; }
  await frozen(db, state);
  check(["backedUp", "dbCleared"].includes(state.phase) && !!state.backupCompletedAt && !!state.databaseDigest, "Run and verify the separate non-destructive backup phase before applying reset");
  check(state.backupRevision && storage.revision && storage.revision !== state.backupRevision, "Reset must be executed in a separate release after backup verification");
  // Re-download and authenticate the archived database and each private file before any deletion.
  check(await storage.verifyDatabase(db, state.databaseBackup) === state.databaseDigest, "Verified private database archive changed");
  for (const file of state.manifest) await storage.verifyFile(file);
  if (state.phase === "backedUp") {
    check(manifestMatches(await storage.list(), state.manifest), "Operational files changed before database reset");
    state = await clearDatabase(db);
  }
  if (state.phase === "completed") return state;
  check(state.phase === "dbCleared", "Database reset phase incomplete");
  const remaining = await storage.list();
  check(manifestMatches(remaining, state.manifest, true), "An unbacked operational file appeared during maintenance");
  for (const file of remaining) await storage.remove(file);
  check((await storage.list()).length === 0, "Operational file store is not empty");
  state = await tx(db, async client => {
    const current = await journal(client);
    if (current.phase === "completed") return current;
    await lockTables(client);
    await frozen(client, current);
    check(Object.values(await counts(client)).every(n => n === 0), "CRM data reappeared during reset");
    const queueAfter = await queue(client);
    check(emptyQueue(queueAfter) && queueAfter.smtp_sent === 0, "Mailing queue is not empty");
    const finalState = { ...current, phase: "completed", completedAt: new Date().toISOString(), filesBefore: current.manifest.length, filesAfter: 0 };
    // Keep only counts and backup locations in the journal; remove operational file URLs.
    delete finalState.manifest;
    await saveJournal(client, finalState);
    await removeGuards(client);
    return finalState;
  });
  printReport(state);
  return state;
}
function printReport(state) {
  log("Reset complete table counts", { before: state.before, after: state.after });
  log("Preserved account and integration counts; contents unchanged", retainedCounts(state.retained));
  log("Queue result", { before: state.queueBefore, cancelled: state.queueBeforeDeletion, after: state.queueAfterDeletion, recordedSentDuringDeletion: 0 });
  log("File store counts", { before: state.filesBefore, after: state.filesAfter });
  log("Reset sequences", state.sequences);
  log("Resumed work", jobs);
}
async function verify(db, storage) {
  const state = await journal(db);
  check(state?.phase === "completed", "Reset not completed");
  check(await guardCount(db) === 0, "Temporary write guards remain");
  check(await inventory(db) === state.hasMigrations, "Schema changed");
  const after = await counts(db);
  const kept = equal(await retained(db, state.hasMigrations, state.clearLogo), state.retained);
  const pending = await queue(db);
  const files = (await storage.list()).length;
  printReport(state);
  log("Live post-reset read-only verification", { after, preservedContentsUnchanged: kept, queue: pending, files, temporaryWriteGuards: 0 });
  check(Object.values(after).every(n => n === 0) && kept && emptyQueue(pending) && files === 0, "Post-reset data or settings differ from empty-state snapshot");
}
async function abort(db) {
  const result = await tx(db, async client => {
    const state = await journal(client);
    if (!state) {
      check(await guardCount(client) === 0, "Reset journal missing while write guards remain");
      return { alreadyOpen: true, data: await counts(client), queue: await queue(client) };
    }
    check(state && ["paused", "backedUp"].includes(state.phase), "Abort is allowed only before database deletion");
    await lockTables(client);
    await frozen(client, state);
    const before = await counts(client);
    const beforeQueue = await queue(client);
    check(equal(before, state.before) && equal(beforeQueue, state.queueBefore), "CRM data or queue differs from the pre-reset snapshot");
    await removeGuards(client);
    await client.systemSetting.delete({ where: { category_key: marker } });
    const after = await counts(client);
    check(equal(before, after) && equal(beforeQueue, await queue(client)), "Data changed while releasing maintenance");
    check(equal(await retained(client, state.hasMigrations, state.clearLogo), state.retained), "Retained users or settings changed while releasing maintenance");
    return { before, after, queue: beforeQueue, preserved: retainedCounts(state.retained), temporaryWriteGuards: 0, deletionPerformed: false };
  });
  console.log("Reset aborted without deleting CRM data; write guards removed.");
  log("Maintenance release verification", result);
  return result;
}
async function run() {
  if (process.env.VERCEL_ENV !== "production") { console.log("Production CRM reset skipped outside production."); return; }
  const dbUrl = resetDatabaseUrl(process.env);
  check(process.env.VERCEL_GIT_REPO_SLUG === "kobikolay-crm" && process.env.VERCEL_GIT_REPO_OWNER === "kobikolaycom" && process.env.VERCEL_GIT_COMMIT_REF === "main", "Unexpected production reset target");
  const db = new PrismaClient({ datasourceUrl: dbUrl });
  try {
    switch (process.argv[2]) {
      case "--plan": return log("Read-only reset plan", await plan(db));
      case "--prepare": return await prepare(db, productionStorage);
      case "--backup": return await backupPrepared(db, productionStorage);
      case "--execute": return await execute(db, productionStorage);
      case "--verify": return await verify(db, productionStorage);
      case "--abort": {
        const result = await abort(db);
        // Read-only audit of the still-preserved operational file store.
        log("Operational storage retained during aborted reset", { files: (await productionStorage.list()).length });
        return result;
      }
      default: fail("Explicit reset phase is required");
    }
  } finally { await db.$disconnect(); }
}
if (require.main === module) run().catch(error => {
  // Only known guard errors and error codes; do not print database arguments, URLs, secrets or file contents.
  const safe = error instanceof ResetError || (typeof error.message === "string" && ["Production private backup store is missing", "Compatible PostgreSQL clients unavailable", "Private backup verification failed", "pg_dump failed", "pg_restore failed"].includes(error.message));
  console.error("CRM reset failed: " + (safe ? error.message : (error.code || error.name || "verification error")));
  process.exitCode = 1;
});
module.exports = { plan, resetDatabaseUrl, storeOptions, tables, protectedTables, prepare, backupPrepared, execute, verify, abort, journal, counts };
