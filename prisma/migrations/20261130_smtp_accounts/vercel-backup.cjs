const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { get, put } = require("@vercel/blob");

function compatibleClients(serverMajor) {
  const versions = ["pg_dump", "pg_restore"].map(tool => {
    const version = spawnSync(tool, ["--version"], { encoding: "utf8" });
    return Number(version.stdout?.match(/PostgreSQL\) (\d+)/)?.[1]);
  });
  return versions[0] >= serverMajor && versions[1] === versions[0];
}
async function archiveDigest(path) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
async function privateBackup(client, createBackup, verifyBackup, folder = "migrations/smtp-accounts") {
  const token = process.env.CRM_BACKUP_READ_WRITE_TOKEN;
  const storeId = process.env.CRM_BACKUP_STORE_ID;
  if (process.env.VERCEL_ENV !== "production" || !token || !storeId) {
    throw new Error("Production private backup store is missing");
  }
  const options = { token, storeId, access: "private" };
  const [{ version }] = await client.$queryRaw`SELECT current_setting('server_version_num')::integer AS version`;
  const major = Math.floor(version / 10000);
  if (!compatibleClients(major)) {
    // Vercel's Amazon Linux 2023 build image provides the matching PostgreSQL clients via dnf.
    const pkg = "postgresql" + major;
    console.log("Installing PostgreSQL " + major + " client tools for the full database backup.");
    const installation = spawnSync("dnf", ["install", "-y", "--quiet", pkg], { stdio: "inherit" });
    if (installation.status !== 0 || !compatibleClients(major)) throw new Error("Compatible PostgreSQL clients unavailable");
  }
  const directory = await fs.promises.mkdtemp(join(tmpdir(), "crm-pg-archive-"));
  const local = join(directory, "backup.enc");
  const roundTrip = join(directory, "readback.enc");
  const pathname = folder + "/" + new Date().toISOString().replace(/:/g, "-") + "-" + randomUUID() + ".dump.enc";
  try {
    console.log("Preparing encrypted full PostgreSQL backup.");
    await createBackup(local);
    const saved = await put(pathname, fs.createReadStream(local), {
      ...options, multipart: true, allowOverwrite: false, addRandomSuffix: false, contentType: "application/octet-stream",
    });
    if (saved.pathname !== pathname || !new URL(saved.url).hostname.endsWith(".private.blob.vercel-storage.com")) {
      throw new Error("Private backup verification failed");
    }
    const fetched = await get(saved.url, { ...options, useCache: false });
    if (!fetched?.stream || fetched.statusCode !== 200) throw new Error("Private backup verification failed");
    await pipeline(fetched.stream, fs.createWriteStream(roundTrip, { flags: "wx", mode: 0o600 }));
    const [original, restored] = await Promise.all([archiveDigest(local), archiveDigest(roundTrip)]);
    if (original !== restored) throw new Error("Private backup verification failed");
    await verifyBackup(roundTrip, ["--file=/dev/null"]);
    console.log("Private full database backup verified: " + pathname);
    return pathname;
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}

module.exports = { privateBackup };
