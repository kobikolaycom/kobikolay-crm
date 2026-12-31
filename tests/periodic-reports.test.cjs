const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const { renderDailyReport, exampleDailyReport } = load("lib/daily-report.ts", { "./utils": load("lib/utils.ts", {}) });

test("all report entry points share the same delivery service", async () => {
  const calls = [];
  const { ReportService } = load("services/ReportService.ts", {
    "./daily-report-delivery": {
      processDailyReport: async () => calls.push(["daily"]),
      schedulePeriodicReport: async kind => calls.push([kind]),
      sendDailyReportTest: async (email, kind) => calls.push(["test", kind, email]),
    },
  });
  await ReportService.sendDailyReport();
  await ReportService.sendWeeklyReport();
  await ReportService.sendMonthlyReport();
  await ReportService.sendDemoReport("weekly", "manager@example.invalid");
  assert.deepEqual(calls, [["daily"], ["weekly"], ["monthly"], ["test", "weekly", "manager@example.invalid"]]);
});

for (const [period, title] of [["weekly", "Haftalık"], ["monthly", "Aylık"]]) {
  test(title + " rapor: all category blocks including inactive categories and per-category comparisons", () => {
    const example = exampleDailyReport("1–30 Kasım 2026", period);
    const report = renderDailyReport(example);
    assert.match(report.subject, new RegExp("^" + title + " Rapor"));
    for (const body of [report.html, report.text]) {
      for (const value of ["Örnek Seyahat Acenteleri", "Örnek Oteller", "2 görüşme · 1 yeni kayıt · 4 mail · 1 olumlu",
        "0 görüşme · 0 yeni kayıt · 0 mail · 0 olumlu", "Bu dönemde işlem yok", "Bağlantı tıklaması kaydedilen işletmeler (doğrulanmamış)", "Geciken görevler", "Önceki dönem → Bu dönem", "İlk demo tıklaması (acente)", "doğrulanmış demo talebi değildir"]) {
        assert.ok(body.includes(value), value);
      }
      assert.equal(body.match(/Görüşme: /g).length,2);
      assert.doesNotMatch(body, /Bugün işlem yok|puan|sıralama|en iyi personel/i);
    }
    assert.match(renderDailyReport({ period, dateLabel:"Kasım", categories:[] }).text, /Bu dönemde işlem yok/);
    const clickOnly = exampleDailyReport("Örnek", period).categories[1];
    clickOnly.staff = []; // no employee activity
    clickOnly.periodic.demoClicked = 2;
    clickOnly.periodic.clicked = 2;
    const only = renderDailyReport({period,dateLabel:"Örnek",categories:[clickOnly]});
    for (const body of [only.text,only.html]) {
      assert.match(body,/2 yeni demo tıklaması/);
      assert.match(body,/doğrulanmış demo talebi değildir/);
    }
    assert.ok(!only.text.startsWith(title + " Rapor\n\nÖrnek\n\nBu dönemde işlem yok"));
    assert.doesNotMatch(only.html,/<tr><td style="padding:16px 20px;font-size:15px">Bu dönemde işlem yok/);
  });
}
