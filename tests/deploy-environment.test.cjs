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
  assert.ok(calls[checks.length].startsWith("npx "));
  assert.ok(calls.at(-1).includes("20261202_short_business_instagram/migration.sql"));
  assert.ok(!calls.some(call => call.includes("reset-crm-data")));
});

test("a failed release check stops the production build before any migration", () => {
  for (const [index, check] of checks.entries()) {
    const { code, calls } = captureDeployment("production", check);
    assert.notEqual(code, 0);
    assert.deepEqual(calls, expectedCommands.slice(0, index + 1));
  }
});
