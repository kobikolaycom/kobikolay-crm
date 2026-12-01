// Measure the real report service queries with synthetic data, without printing SQL or personal records.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { PrismaClient } = require("@prisma/client");
const ts = require("typescript");
const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/category_report_fixture");
const db = new PrismaClient({ datasourceUrl: url.href, log: [{ level: "query", emit: "event" }] });
let durations = [];
db.$on("query", event => durations.push(event.duration));

function load(filename, dependencies = {}) {
  const absolute = path.resolve(__dirname, "..", filename);
  const code = ts.transpileModule(fs.readFileSync(absolute, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const localRequire = createRequire(absolute);
  new Function("module", "exports", "require", code)(module, module.exports, name => dependencies[name] || localRequire(name));
  return module.exports;
}
const params = load("src/lib/report-params.ts");
const reports = load("src/services/category-report.ts", {
  "@/lib/messaging": load("src/lib/messaging.ts"),
  "@/lib/prisma": { default: db },
  "@/lib/report-params": params,
});

async function verifyIstanbulReportDays() {
  const now = new Date();
  for (const period of ["today", "week", "month"]) {
    const from = params.reportPeriodStart(period, now).toISOString();
    const until = new Date(params.istanbulToday(now).getTime() + 86400000).toISOString();
    const [expected] = await db.$queryRaw`SELECT count(*)::int AS n FROM public.activities v
      JOIN public.agencies a ON a.id=v.agency_id WHERE a.category_id='report-a' AND a.status<>'DELETED'
      AND v.type='TASK_ASSIGNMENT' AND v.created_at>=${from}::timestamp AND v.created_at<${until}::timestamp`;
    assert.ok(expected.n > 0);
    for (const zone of ["UTC", "Europe/Istanbul"]) {
      const page = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('TimeZone',${zone},true)`;
        return reports.getOperationPage("report-a", { ...params.emptyReportFilters, period, type:"TASK_ASSIGNMENT", page:1 }, tx, 50, now);
      });
      assert.equal(page.total, expected.n, `${period} in database session ${zone}`);
    }
  }
  console.log("PASS Istanbul day, week, and month agree with independent UTC bounds in both database time zones.");
}

async function run() {
  await verifyIstanbulReportDays();
  await db.$queryRaw`SELECT 1`;
  durations = [];
  const observations = [];
  for (const category of ["report-a", "report-b"]) {
    for (let i = 0; i < 3; i++) {
      let start = performance.now();
      const dashboard = await reports.getDashboardReport(category, db);
      assert.ok(dashboard.stats.totalAgencies > 4000);
      const dashboardMs = performance.now() - start;
      start = performance.now();
      const history = await reports.getOperationPage(category, { ...params.emptyReportFilters, page: 2 }, db);
      assert.equal(history.rows.length, 50);
      assert.equal(history.page, 2);
      const historyMs = performance.now() - start;
      assert.ok(dashboardMs < 2000 && historyMs < 2000);
      observations.push({ category, dashboardMs: Math.round(dashboardMs * 10) / 10, historyMs: Math.round(historyMs * 10) / 10 });
    }
  }
  const statistics = { observations, maxDatabaseQueryMs: Math.max(...durations), count: durations.length };
  console.log(JSON.stringify(statistics));
  if (process.env.REPORT_TEST_OUTPUT) fs.writeFileSync(path.join(process.env.REPORT_TEST_OUTPUT, "sql-times.json"), JSON.stringify(statistics, null, 2));
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
