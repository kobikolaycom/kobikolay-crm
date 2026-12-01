const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("report scheduling runs only with a configured and matching secret", async () => {
  let checks = 0;
  const { GET } = load("app/api/cron/report/route.ts", {
    "next/server": { NextResponse: Response },
    "@/services/ReportService": { ReportService: {} },
    "@/services/report-export": {},
    "@/lib/crm-reset-maintenance": { crmResetPaused: async () => { checks++; return true; } },
  });
  const request = headers => ({ headers: new Headers(headers), nextUrl: new URL("http://localhost/?type=daily") });
  const previous = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal((await GET(request({}))).status, 503);
    process.env.CRON_SECRET = "local-fixture-only";
    assert.equal((await GET(request({}))).status, 401);
    assert.equal((await GET(request({authorization:"Bearer wrong-local-value"}))).status, 401);
    assert.equal(checks, 0);
    assert.equal((await GET(request({authorization:"Bearer local-fixture-only"}))).status, 200);
    assert.equal(checks, 1);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
