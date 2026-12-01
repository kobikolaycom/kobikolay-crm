const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture(messagingEnabled = false) {
  const sent = [], daily = [], dbReads = [];
  const recipients = [{ email: "staff@example.invalid" }];
  const managers = [{ id: "u", name: "Yetkili <Test>" }];
  const db = {
    user: { findMany: async ({ where }) => {
      dbReads.push(where);
      return where.receivesReports ? recipients : managers;
    } },
    agency: { count: async () => 3 }, activity: { findMany: async () => [], count: async () => 1 },
    conversation: { count: async () => 1 }, conversationMessage: { findMany: async () => [] },
    mailLog: { findMany: async () => [{ openedAt: null, clickedAt: null }], count: async () => 1 },
  };
  const { ReportService } = load("services/ReportService.ts", {
    "@/lib/prisma": { default: db }, "@/lib/messaging": { messagingEnabled },
    "@/lib/utils": { escapeHtml: value => value.replaceAll("<", "&lt;").replaceAll(">", "&gt;"), errorMessage: e => e.message },
    "./daily-report-delivery": {
      processDailyReport: async () => { daily.push("scheduled"); return { success: true }; },
      sendDailyReportTest: async email => { daily.push(email); return { success: false, error: "Örnek sonuç" }; },
    },
    "./MailService": { MailService: { sendEmail: async message => sent.push(message) } },
    "./SystemSettingService": {
      REPORT_BUSINESS_CATEGORY_SETTING: { category: "reports", key: "businessCategoryId" },
      SystemSettingService: { get: async () => null },
    },
  });
  return { report: ReportService, sent, daily, dbReads };
}

test("günlük gönderim ve test tek yönetici raporu servisine devredilir", async () => {
  const { report, daily, sent, dbReads } = fixture();
  assert.deepEqual(await report.sendDailyReport(), { success: true });
  assert.deepEqual(await report.sendDemoReport("daily", "manager@example.invalid"), { success: false, error: "Örnek sonuç" });
  assert.deepEqual(daily, ["scheduled", "manager@example.invalid"]);
  assert.deepEqual(sent, []);
  assert.deepEqual(dbReads, []);
});

function sections(html) {
  return [...html.matchAll(/<h2 [^>]*>([^<]+)<\/h2>/g)].map(match => match[1]);
}

for (const [period, method, title, previous] of [
  ["weekly", "sendWeeklyReport", "Haftalık", "Geçen Hafta"],
  ["monthly", "sendMonthlyReport", "Aylık", "Geçen Ay"],
]) {
  test(title + " rapor gerçek özetleri ve önceki dönem karşılaştırmasını korur", async () => {
    const { report, sent, daily, dbReads } = fixture();
    assert.deepEqual(await report[method](), { success: true });
    assert.equal(daily.length, 0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "staff@example.invalid");
    assert.deepEqual(dbReads[0], { receivesReports: true, isActive: true });
    assert.ok(sent[0].subject.includes(title));
    assert.match(sent[0].html, /Yetkili &lt;Test&gt;/);
    assert.deepEqual(sections(sent[0].html), [
      "📧 Mail Gönderim Detayı", "📞 Arama Detayı", "✅ Görev & Not Detayı", "📈 Dönem Karşılaştırması (vs " + previous + ")",
    ]);
  });
  test(title + " örnek rapor aynı bölümleri ve etkin mesajlaşma ayrımını korur", async () => {
    const { report, sent, daily } = fixture(true);
    assert.deepEqual(await report.sendDemoReport(period, "test@example.invalid"), { success: true });
    assert.equal(daily.length, 0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "test@example.invalid");
    assert.match(sent[0].subject, /^\[TEST\]/);
    assert.deepEqual(sections(sent[0].html), [
      "📧 Mail Gönderim Detayı", "📞 Arama Detayı", "💬 Mesajlaşma Detayı", "✅ Görev & Not Detayı",
      "📈 Dönem Karşılaştırması (vs " + previous + ")",
    ]);
  });
}
