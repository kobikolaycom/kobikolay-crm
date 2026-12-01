// Run on a new local seed_test database after prisma db push.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const url = new URL(process.env.DATABASE_URL || "http://invalid");
if (url.hostname !== "127.0.0.1" || url.pathname !== "/seed_test" ||
    process.env.VERCEL_ENV || process.env.CRM_YENI_DATABASE_URL) {
  throw new Error("A disposable local seed_test database is required");
}
const db = new PrismaClient();

function seed(email, password) {
  const env = { ...process.env };
  delete env.CRM_INITIAL_ADMIN_EMAIL;
  delete env.CRM_INITIAL_ADMIN_PASSWORD;
  if (email) env.CRM_INITIAL_ADMIN_EMAIL = email;
  if (password) env.CRM_INITIAL_ADMIN_PASSWORD = password;
  const result = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"],
    { env, encoding: "utf8" });
  if (result.error) throw result.error;
  if (password) assert.ok(!(result.stdout + result.stderr).includes(password));
  return result.status;
}

async function main() {
  assert.equal(await db.user.count(), 0);
  const email = "bootstrap@example.invalid";
  const password = randomBytes(24).toString("hex");
  assert.notEqual(seed(email), 0);
  assert.notEqual(seed(undefined, password), 0);
  assert.notEqual(seed(email, "x".repeat(73)), 0);
  assert.equal(await db.role.count(), 0);
  assert.equal(await db.user.count(), 0);
  assert.equal(seed(email, password), 0);
  const user = await db.user.findUniqueOrThrow({ where: { email }, include: { role: true } });
  assert.equal(user.role.name, "Super Admin");
  assert.equal(user.isActive, true);
  assert.ok(await bcrypt.compare(password, user.password));
  const role = await db.role.findUniqueOrThrow({ where: { name: "Satış Temsilcisi" } });
  await db.user.update({ where: { id: user.id }, data: { isActive: false, roleId: role.id } });
  assert.equal(seed(), 0);
  assert.equal(seed("other@example.invalid", randomBytes(24).toString("hex")), 0);
  const preserved = await db.user.findUniqueOrThrow({ where: { email } });
  assert.equal(await db.user.count(), 1);
  assert.equal(preserved.password, user.password);
  assert.equal(preserved.roleId, role.id);
  assert.equal(preserved.isActive, false);
  console.log("PASS initial credentials required; password hashed; repeat seed preserves users and privileges");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
