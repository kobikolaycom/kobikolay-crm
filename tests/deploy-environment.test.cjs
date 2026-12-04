const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function captureDeployment(environment, failure = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-build-policy-"));
  const log = path.join(dir, "commands");
  try {
    for (const name of ["node", "npm", "npx"]) {
      fs.writeFileSync(path.join(dir, name),
        `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> "$COMMANDS"\n[ "$*" != "$FAIL_STEP" ]\n`,
        { mode: 0o700 });
    }
    const result = spawnSync("sh", ["prisma/deploy.sh"], { encoding: "utf8", env: {
      PATH: dir + path.delimiter + process.env.PATH, COMMANDS: log, FAIL_STEP: failure, VERCEL_ENV: environment,
      CRM_YENI_DATABASE_URL: "mock-pooled", CRM_YENI_DATABASE_URL_UNPOOLED: "mock-direct",
    } });
    return { code: result.status, calls: fs.readFileSync(log, "utf8").trim().split("\n") };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const checks = ["test", "run lint -- --max-warnings=0 .", "run typecheck", "run build"];
const expectedCommands = checks.map(check => "npm " + check);
const backupCommand = "node scripts/verify-business-migration-backup.cjs";

test("preview and unrecognized environments run all release checks without database operations", () => {
  for (const environment of ["preview", "development", ""]) {
    const { code, calls } = captureDeployment(environment);
    assert.equal(code, 0);
    assert.deepEqual(calls, expectedCommands);
  }
});

test("production migrations follow successful release checks, including current short-form schema", () => {
  const { code, calls } = captureDeployment("production");
  assert.equal(code, 0);
  assert.deepEqual(calls.slice(0, checks.length), expectedCommands);
  assert.equal(calls[checks.length], backupCommand);
  assert.ok(calls[checks.length + 1].startsWith("npx "));
  assert.ok(calls.at(-8).includes("20261202_short_business_instagram/migration.sql"));
  assert.ok(calls.at(-7).includes("20261203_category_smtp_assignment/migration.sql"));
  assert.ok(calls.at(-6).includes("20261203_mailing_minute_window/migration.sql"));
  assert.ok(calls.at(-5).includes("20261204_staff_category_scope/migration.sql"));
  assert.ok(calls.at(-4).includes("20261204_shared_category_smtp/migration.sql"));
  assert.ok(calls.at(-3).includes("20261204_activity_notifications/migration.sql"));
  assert.ok(calls.at(-2).includes("20261204_category_mail_brand/migration.sql"));
  assert.equal(calls.at(-1), backupCommand + " --verify-schema");
  assert.ok(!calls.some(call => call.includes("reset-crm-data")));
});

test("a failed release check stops the production build before any migration", () => {
  for (const [index, check] of checks.entries()) {
    const { code, calls } = captureDeployment("production", check);
    assert.notEqual(code, 0);
    assert.deepEqual(calls, expectedCommands.slice(0, index + 1));
  }
});

test("failed production backup prevents even the first migration from running", () => {
  const { code, calls } = captureDeployment("production", backupCommand.slice("node ".length));
  assert.notEqual(code, 0);
  assert.deepEqual(calls, [...expectedCommands, backupCommand]);
});

const { guardBusinessMigrations } = require("../scripts/verify-business-migration-backup.cjs");
const direct = "postgresql://fixture@127.0.0.1/example";
const production = { VERCEL_ENV: "production", DIRECT_URL: direct, DATABASE_URL: direct, CRM_YENI_DATABASE_URL_UNPOOLED: direct };

function simulatedSchema(index, column, smtp="ready", window="ready", staff="ready", shared="ready",notifications="ready",brand="ready") {
  const calls = [];
  const dependencies = {
    PrismaClient: class {
      constructor({ datasourceUrl }) { calls.push(["connect", datasourceUrl]); }
      async $queryRaw(parts) {
        assert.match(parts[0], /^\s*SELECT /);
        calls.push(["inspect"]);
        return [{ identity_index:index, instagram_column:column,category_sender:smtp,system_sender:smtp,
          category_sender_index:shared,system_sender_unique:smtp,sender_fk:smtp,system_role_check:smtp,
          start_minute:window,end_minute:window,mailing_window:window,staff_all_categories:staff,staff_category_ids:staff,notification_email:notifications,notification_table:notifications,mail_brand:brand }];
      }
      async $disconnect() { calls.push(["disconnect"]); }
    },
    async privateBackup(db, save, verify, folder) {
      assert.ok(db instanceof dependencies.PrismaClient);
      assert.equal(verify, dependencies.readBackup);
      calls.push(["private", folder]);
      await save("test-dump");
      await verify("test-readback", ["--file=/dev/null"]);
    },
    async backup(file, target) { calls.push(["dump", file, target]); },
    async readBackup(file, flags) { calls.push(["verify", file, flags]); },
  };
  return { calls, dependencies };
}

test("no backup on a local or preview deployment or when both production objects already exist", async () => {
  for (const VERCEL_ENV of [undefined, "development", "preview"]) {
    const f = simulatedSchema("missing", "missing");
    await guardBusinessMigrations({ VERCEL_ENV }, false, f.dependencies);
    assert.deepEqual(f.calls, []);
  }
  const f = simulatedSchema("ready", "ready");
  await guardBusinessMigrations(production, false, f.dependencies);
  assert.deepEqual(f.calls, [["connect", direct], ["inspect"], ["disconnect"]]);
});

test("preflight never backs up a different target, and archives each first-install combination", async () => {
  const rejected = simulatedSchema("missing", "missing");
  await assert.rejects(guardBusinessMigrations({ ...production, DATABASE_URL: "different" }, false, rejected.dependencies));
  assert.deepEqual(rejected.calls, []);
  for (const [index, column] of [["missing", "missing"], ["missing", "ready"], ["ready", "missing"]]) {
    const f = simulatedSchema(index, column);
    await guardBusinessMigrations(production, false, f.dependencies);
    assert.deepEqual(f.calls, [
      ["connect", direct], ["inspect"], ["private", "migrations/business-identity-instagram-and-smtp-assignment"],
      ["dump", "test-dump", direct], ["verify", "test-readback", ["--file=/dev/null"]], ["disconnect"],
    ]);
  }
  const smtp = simulatedSchema("ready","ready","missing");
  await guardBusinessMigrations(production,false,smtp.dependencies);
  assert.ok(smtp.calls.some(call=>call[0]==="private"));
  const time = simulatedSchema("ready","ready","ready","missing");
  await guardBusinessMigrations(production,false,time.dependencies);
  assert.ok(time.calls.some(call=>call[0]==="private"));
  const staff = simulatedSchema("ready","ready","ready","ready","missing");
  await guardBusinessMigrations(production,false,staff.dependencies);
  assert.ok(staff.calls.some(call=>call[0]==="private"));
  const shared = simulatedSchema("ready","ready","ready","ready","ready","missing");
  await guardBusinessMigrations(production,false,shared.dependencies);
  assert.ok(shared.calls.some(call=>call[0]==="private"));
  const notifications = simulatedSchema("ready","ready","ready","ready","ready","ready","missing");
  await guardBusinessMigrations(production,false,notifications.dependencies);
  assert.ok(notifications.calls.some(call=>call[0]==="private"));
  const brand = simulatedSchema("ready","ready","ready","ready","ready","ready","ready","missing");
  await guardBusinessMigrations(production,false,brand.dependencies);
  assert.ok(brand.calls.some(call=>call[0]==="private"));
  const incomplete = simulatedSchema("ready","ready","ready","missing");
  await assert.rejects(guardBusinessMigrations(production,true,incomplete.dependencies));
  assert.ok(!incomplete.calls.some(call=>call[0]==="private"));
});

test("a failed private readback, unexpected schema or incomplete installation fails the release", async () => {
  const damaged = simulatedSchema("missing", "missing");
  damaged.dependencies.readBackup = async () => { throw Error("fixture archive verification failure"); };
  await assert.rejects(guardBusinessMigrations(production, false, damaged.dependencies), /verification failure/);
  assert.deepEqual(damaged.calls.at(-1), ["disconnect"]);
  for (const [index, mode] of [["unexpected", false], ["missing", true]]) {
    const f = simulatedSchema(index, "ready");
    await assert.rejects(guardBusinessMigrations(production, mode, f.dependencies));
    assert.deepEqual(f.calls, [["connect", direct], ["inspect"], ["disconnect"]]);
  }
});
