const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const { renderDailyReport, exampleDailyReport } = load("lib/daily-report.ts", { "./utils": load("lib/utils.ts", {}) });

test("the subject contains the Turkish date and totals; both bodies show separate categories and staff", () => {
  const source = exampleDailyReport("1 Aralık 2026");
  const report = renderDailyReport(source);
  assert.equal(report.subject, "Günlük Rapor – 1 Aralık 2026 | 2 görüşme, 4 mail");
  for (const value of [report.text, report.html]) {
    for (const phrase of ["Örnek Seyahat Acenteleri", "Örnek Oteller", "Örnek Temsilci B", "Bugün işlem yok", "Geri dönen adresler", "Günlük mail limiti dolanlar", "Dikkat gerekenler"]) assert.ok(value.includes(phrase));
    assert.ok(value.includes("2 görüşme · 1 yeni kayıt · 4 mail · 1 olumlu"));
    assert.ok(value.includes("0 görüşme · 0 yeni kayıt · 0 mail · 0 olumlu"));
    assert.ok(!value.includes(report.subject));
  }
  assert.doesNotMatch(report.html, /<(?:a|img|script|form|link|style)\b|\b(?:src|href|action)=/i);
});

test("empty day still has both message bodies, and empty attention lists each say Yok", () => {
  const report = renderDailyReport({ dateLabel: "2 Aralık", categories: [] });
  assert.equal(report.subject, "Günlük Rapor – 2 Aralık | 0 görüşme, 0 mail");
  assert.match(report.text, /Bugün işlem yok/);
  assert.match(report.html, /Bugün işlem yok/);
  const empty = exampleDailyReport("2 Aralık").categories[1];
  const onlyInactive = renderDailyReport({ dateLabel: "2 Aralık", categories: [empty] });
  for (const body of [onlyInactive.html, onlyInactive.text]) assert.equal(body.match(/\bYok\b/g).length, 3);
});

test("both bodies have at most 10 contacts per person, count omitted contacts and limit each attention list to five", () => {
  const source = exampleDailyReport("1 Aralık");
  const category = source.categories[0];
  const contacts = Array.from({ length: 12 }, (_, i) => ({ company: "Kayıt-" + (101+i), result: "İyi", note: "Not\n" + "a".repeat(100) }));
  category.staff = [{ name: "Temsilci", calls: 18, sent: 4, contacts }];
  const labels = Array.from({ length: 7 }, (_, i) => "Konu-" + (10+i));
  category.attention = { waiting: labels, bounced: labels, limits: labels };
  const report = renderDailyReport(source);
  for (const value of [report.html, report.text]) {
    assert.ok(value.includes("Kayıt-110") && !value.includes("Kayıt-111"));
    assert.ok(value.includes("+8 diğer"));
    assert.ok(value.includes("Konu-14") && !value.includes("Konu-15"));
    assert.ok(!value.includes("Not\n") && !value.includes("a".repeat(80)));
  }
});

test("dynamic fields are plain text in subjects and escaped in every HTML section", () => {
  const dangerous = '<em title="x">A & B</em>';
  const report = renderDailyReport({ dateLabel: "9 Eylül\r\n2026", categories: [{
    name: dangerous, calls: 1, sent: 1, newBusinesses: 0, positive: 1,
    staff: [{ name: dangerous, calls: 1, sent: 1, contacts: [{ company: dangerous, result: dangerous, note: dangerous }] }],
    attention: { waiting: [dangerous], bounced: [dangerous], limits: [dangerous] },
  }] });
  assert.ok(!report.html.includes(dangerous));
  assert.equal(report.html.match(/&lt;em title=&quot;x&quot;&gt;/g).length, 8);
  assert.doesNotMatch(report.subject, /[\r\n]/);
  assert.equal(report.text.match(/<em title="x">/g).length, 8);
});
