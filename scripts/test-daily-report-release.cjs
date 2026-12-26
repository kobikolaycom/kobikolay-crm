// A release may request one sample for a recently confirmed report plan.
// No recipient, password, real campaign data or task details in the build parameters.
async function releaseTest(env) {
  if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main") return "disabled";
  const match = /\[daily-report-test:(\d{13})\]/.exec(env.VERCEL_GIT_COMMIT_MESSAGE || "");
  if (!match) return "disabled";
  const age = Date.now() - Number(match[1]);
  if (age < 0 || age > 86400000) return "expired";

  const db = require("../src/lib/prisma").default;
  const { getDailyReportPlan } = require("../src/services/daily-report-settings");
  const { sendDailyReportTest } = require("../src/services/daily-report-delivery");
  const { crmResetPaused } = require("../src/lib/crm-reset-maintenance");
  const plan = await getDailyReportPlan();
  if (!plan.email || !plan.revision || Date.parse(plan.revision) !== Number(match[1])) return "changed";
  if (await crmResetPaused()) return "paused";
  // Reserve before calling SMTP. A build retry, concurrent deployment, or
  // ambiguous delivery must not re-send a sample for the same plan revision.
  const claim = await db.systemSetting.createMany({
    data: [{ category: "daily_report_release_test", key: match[1], value: "claimed" }],
    skipDuplicates: true,
  });
  if (!claim.count) return "already-claimed";
  const result = await sendDailyReportTest(plan.email);
  return result.state;
}

module.exports = { releaseTest };

if (require.main === module) {
  releaseTest(process.env)
    .then(state => console.log("Daily report sample:", state))
    .catch(() => { console.warn("Daily report sample failed. Check the delivery journal."); process.exitCode = 1; })
    .finally(async () => require("../src/lib/prisma").default.$disconnect());
}
