const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./helpers/load-module.cjs");

test("the unified settings are not available to category-restricted administrators", async () => {
  for (const access of [null, { isAdmin: true, allCategories: false }, { isAdmin: false, allCategories: true }]) {
    const deny = () => assert.fail("Global report data or recipient must not be accessed.");
    const actions = load("app/(authenticated)/settings/daily-report-actions.ts", {
      "next/cache": { revalidatePath: deny },
      "@/lib/report-access": { getReportAccess: async () => access },
      "@/services/daily-report-settings": { getDailyReportSettings: deny, storeDailyReportSettings: deny, dailyReportSettingsSchema: {safeParse:deny} },
      "@/services/daily-report-delivery": { scheduleDailyReports: deny, sendDailyReportTest: deny },
    });
    assert.equal(await actions.getDailyReportSettingsForAdmin(), null);
    assert.ok((await actions.saveDailyReportSettingsAction({})).error);
    assert.equal((await actions.sendDailyReportTestAction()).success, false);
  }
});

test("settings and personnel pages no longer contain obsolete category and per-user recipient controls", () => {
  const root = path.join(__dirname, "../src/app/(authenticated)/settings");
  const read = file => fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(read("page.tsx"), /ReportCategorySettings|getReportCategorySettings/);
  assert.doesNotMatch(read("users/UsersClient.tsx"), /receivesReports|toggleReportRecipientAction|Haftalık \/ aylık rapor/);
  assert.match(read("DailyReportSettings.tsx"), /Sistem SMTP hesabından/);
  assert.match(read("DailyReportSettings.tsx"), /tüm kategorileri ayrı ayrı/);
});
