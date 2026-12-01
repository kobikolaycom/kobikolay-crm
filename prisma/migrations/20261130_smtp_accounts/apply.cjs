// Run on a host with a durable, private backup directory and PostgreSQL client tools.
const fs = require("node:fs");
const { resolve } = require("node:path");
const { spawn } = require("node:child_process");
const { createCipheriv, createDecipheriv, randomBytes, randomUUID, hkdfSync } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { PrismaClient } = require("@prisma/client");
const { isSecret, encryptionKey, decryptSecret, encryptSecret } = require("../../../src/lib/integrations/crypto.cjs");

const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const db = new PrismaClient({ datasourceUrl: dbUrl });
const marker = { category: "migration", key: "smtpAccountsV1" };
const cwd = __dirname;
const header = Buffer.from("KKPG01");
function backupKey() {
  return hkdfSync("sha256", encryptionKey(), Buffer.from("KobiKolay CRM"), Buffer.from("pg_dump backup v1"), 32);
}
function pgEnv(target = dbUrl) {
  const uri = new URL(target);
  if (!["postgres:", "postgresql:"].includes(uri.protocol)) throw new Error("Direct PostgreSQL connection required for pg_dump");
  const env = { ...process.env, PGDATABASE: decodeURIComponent(uri.pathname.slice(1)),
    PGHOST: uri.hostname, PGPORT: uri.port || "5432", PGUSER: decodeURIComponent(uri.username), PGPASSWORD: decodeURIComponent(uri.password) };
  for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey", "channel_binding", "options"]) {
    if (uri.searchParams.has(key)) env["PG" + key.replace("_", "").toUpperCase()] = uri.searchParams.get(key);
  }
  return env;
}
function pg(cmd, args, env = pgEnv()) {
  const child = spawn(cmd, args, { env, stdio: ["pipe", "pipe", "ignore"] });
  const done = new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("close", code => code === 0 ? ok() : fail(new Error(cmd + " failed")));
  });
  return { child, done };
}
async function readBackup(path, args, env) {
  const fh = await fs.promises.open(path, "r");
  let prefix, tag, size;
  try {
    size = (await fh.stat()).size;
    if (size <= header.length + 28) throw new Error("Incomplete archive");
    prefix = Buffer.alloc(header.length + 12);
    tag = Buffer.alloc(16);
    await fh.read(prefix, 0, prefix.length, 0);
    await fh.read(tag, 0, tag.length, size - 16);
  } finally { await fh.close(); }
  if (!prefix.subarray(0, header.length).equals(header)) throw new Error("Invalid archive");
  const decipher = createDecipheriv("aes-256-gcm", backupKey(), prefix.subarray(header.length));
  decipher.setAuthTag(tag);
  const { child, done } = pg("pg_restore", args, env);
  child.stdout.resume();
  await Promise.all([done, pipeline(fs.createReadStream(path, { start: prefix.length, end: size - 17 }), decipher, child.stdin)]);
}
async function backup(path, target = dbUrl) {
  // The caller holds a private handle created with O_EXCL. Never overwrite a backup on retry.
  const fh = await fs.promises.open(path, "wx", 0o600);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", backupKey(), iv);
    await fh.write(Buffer.concat([header, iv]));
    const { child, done } = pg("pg_dump", ["--format=custom"], pgEnv(target));
    child.stdin.end();
    const output = fs.createWriteStream(path, { flags: "r+", start: header.length + iv.length });
    await Promise.all([done, pipeline(child.stdout, cipher, output)]);
    await fs.promises.appendFile(path, cipher.getAuthTag());
    await fh.sync();
    await readBackup(path, ["--file=/dev/null"], pgEnv(target));
  } catch (error) {
    await fs.promises.unlink(path).catch(() => {});
    throw error;
  } finally { await fh.close(); }
}
async function installed(client) {
  const row = await client.systemSetting.findUnique({ where: { category_key: marker } });
  if (!row) return false;
  return decryptSecret(row.value, "migration.smtpAccountsV1") === "verified";
}
async function check(client) {
  if (!(await installed(client))) throw new Error("Migration missing");
  if (await client.systemSetting.count({ where: { category: "smtp" } })) throw new Error("Legacy SMTP values remain");
  for (const a of await client.smtpAccount.findMany({ select: { id: true, password: true } })) {
    if (a.password) decryptSecret(a.password, "smtp." + a.id);
  }
  for (const setting of await client.systemSetting.findMany({ where: { category: { in: ["whatsapp","meta","meta_capi"] } } })) {
    if (setting.value && isSecret(setting.category, setting.key)) decryptSecret(setting.value, setting.category + "." + setting.key);
  }
  await client.smtpDelivery.count();
  await client.campaign.findFirst({ select: { smtpAccountId: true, claimToken: true } });
}
async function run() {
  encryptionKey();
  const [mode, filename] = process.argv.slice(2);
  if (mode === "--verify-backup" && filename) { await readBackup(filename, ["--file=/dev/null"]); return; }
  if (mode === "--restore-to-empty" && filename) {
    const [{ n }] = await db.$queryRaw`SELECT count(*)::int n FROM pg_catalog.pg_tables
      WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_toast%'`;
    if (n) throw new Error("Restore target must be empty");
    await readBackup(filename, ["--file=/dev/null"]);
    await readBackup(filename, ["--exit-on-error", "--single-transaction", "--dbname=" + pgEnv().PGDATABASE, "--no-owner", "--no-acl"]);
    console.log("Archive restored to empty target."); return;
  }
  if (mode === "--check" || await installed(db)) { await check(db); console.log("SMTP schema and encryption key verified."); return; }
  if (mode === "--apply-vercel") {
    pgEnv();
    const { privateBackup } = require("./vercel-backup.cjs");
    await privateBackup(db, backup, readBackup);
  } else {
    if (mode !== "--apply" || !filename) throw new Error("Pass --apply and a new durable backup path");
    const backupPath = resolve(filename);
    if (backupPath.startsWith(resolve(cwd, "../../..") + "/")) throw new Error("Store backups outside the repository");
    await backup(backupPath);
    console.log("Full encrypted database backup verified.");
  }
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(461903820)`;
    if (await installed(tx)) return;
    await tx.$executeRawUnsafe("LOCK TABLE system_settings IN SHARE ROW EXCLUSIVE MODE");
    const sql = fs.readFileSync(resolve(cwd, "migration.sql"), "utf8");
    for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
    const rows = await tx.systemSetting.findMany({ where: { category: { in: ["smtp", "whatsapp", "meta", "meta_capi"] } } });
    const old = Object.fromEntries(rows.filter(r => r.category === "smtp").map(r => [r.key, r.value]));
    if (Object.keys(old).some(k => !["host","port","from","fromName","user","pass","encryption","testEmail"].includes(k))) throw new Error("Unknown legacy SMTP key");
    if (Object.keys(old).length) {
      const id = randomUUID();
      const port = Number(old.port) || 587;
      const fromEmail = (old.from || old.user || "").trim();
      const security = old.encryption === "SSL" || port === 465 ? "TLS" : "STARTTLS";
      await tx.smtpAccount.create({ data: { id, name: old.fromName || fromEmail || "Mevcut SMTP", fromName: old.fromName || "KobiKolay CRM",
        fromEmail, host: (old.host || "").trim(), port, security, username: (old.user || "").trim(),
        password: old.pass ? encryptSecret(old.pass, "smtp." + id) : "",
        active: !!(old.host && old.user && old.pass && fromEmail),
      } });
      await tx.systemSetting.deleteMany({ where: { category: "smtp" } });
    }
    for (const row of rows) {
      if (isSecret(row.category, row.key) && row.value) {
        await tx.systemSetting.update({ where: { id: row.id }, data: { value: encryptSecret(row.value, row.category + "." + row.key) } });
      }
    }
    const whatsapp = rows.filter(r => r.category === "whatsapp");
    const shared = rows.find(r => r.category === "meta" && r.key === "webhookVerifyToken")?.value;
    if (whatsapp.length && !whatsapp.some(r => r.key === "webhookSecret" && r.value) && shared && !process.env.META_WEBHOOK_VERIFY_TOKEN) {
      const value = encryptSecret(shared, "whatsapp.webhookSecret");
      await tx.systemSetting.upsert({ where: { category_key: { category: "whatsapp", key: "webhookSecret" } },
        create: { category: "whatsapp", key: "webhookSecret", value }, update: { value } });
    }
    await tx.$executeRawUnsafe("ALTER TABLE system_settings VALIDATE CONSTRAINT integration_secrets_enveloped");
    await tx.systemSetting.create({ data: { ...marker, value: encryptSecret("verified", "migration.smtpAccountsV1") } });
    await check(tx);
  }, { timeout: 120000 });
  console.log("SMTP migration completed.");
}
if (require.main === module) run().catch(error => {
  // Never print Prisma query arguments, database URLs or secrets.
  const known = ["Migration missing", "Restore target must be empty", "Unknown legacy SMTP key", "Store backups outside the repository",
    "Direct PostgreSQL connection required for pg_dump", "Production private backup store is missing",
    "Compatible PostgreSQL clients unavailable", "Private backup verification failed", "pg_dump failed", "pg_restore failed"];
  const code = /^P[0-9]{4}$/.test(error.code || "") ? " (Prisma " + error.code + ")" : "";
  const service = /^Blob[A-Za-z]+Error$/.test(error.name || "") ? " (" + error.name + ")" : "";
  console.error(known.includes(error.message) ? error.message : "Backup, encryption key or migration verification failed." + code + service);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
module.exports = { backup, readBackup };
