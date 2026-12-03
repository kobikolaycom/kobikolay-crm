const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../src/lib/report-params.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
const labels = { exports: {} };
new Function("module", "exports", "require", ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../src/lib/agency-labels.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(labels, labels.exports, require);
new Function("module", "exports", "require", code)(loaded, loaded.exports, name => name === "./agency-labels" ? labels.exports : require(name));
const p = loaded.exports;

test("category is required and the all pseudo-category is rejected", () => {
  for (const invalid of [null, undefined, "", "all", " all ", ["a", "b"], "x".repeat(201)]) assert.throws(() => p.requireCategoryParameter(invalid), p.ReportInputError);
  assert.equal(p.requireCategoryParameter("my-category"), "my-category");
  assert.throws(() => p.apiCategoryParameter(new URLSearchParams("category_id=a&category_id=b")), p.ReportInputError);
  assert.throws(() => p.apiCategoryParameter(new URLSearchParams()), p.ReportInputError);
});

test("report links share category in URL and keep pagination scoped to activity history", () => {
  assert.equal(p.reportHref("/dashboard", "a", { type: "CALL_LOG", page: 3 }), "/dashboard?kategori=a");
  assert.equal(p.reportHref("/activities", "a", { period: "today", type: "EMAIL", representativeId: "rep", page: 3 }), "/activities?kategori=a&filter=today&type=EMAIL&representativeId=rep&page=3");
  assert.equal(p.reportHref("/activities", ""), "/activities");
  assert.equal(p.reportHref("/calendar", "a"), "/calendar?kategori=a");
});

test("every call outcome uses exactly the same label in CRM cards, filters and reports", () => {
  assert.equal(p.callStatusLabels, labels.exports.callLabels);
  assert.equal(labels.exports.callOutcomeOptions.length, 7);
  assert.equal(p.callStatusLabels.NORMAL, "Tekrar aranacak");
  assert.equal(p.callStatusLabels.BAD, "Olumsuz");
});

test("Turkish character folding includes dotless and dotted I", () => {
  assert.equal(p.foldTurkish("İŞIL ÇIĞ ŞEKER ÖZÜ"), "isil cig seker ozu");
  assert.equal(p.foldTurkish("ışıl çığ şeker özü"), "isil cig seker ozu");
});

test("history validates filters and safe page numbers", () => {
  assert.deepEqual(p.parseHistoryParams({ filter: "week", type: "EMAIL", representativeId: "unassigned", page: "2" }, true), { period: "week", type: "EMAIL", representativeId: "unassigned", page: 2 });
  for (const value of [{ filter: "bad" }, { type: "*" }, { representativeId: ["a", "b"] }, { page: "-1" }, { page: "1.5" }]) assert.throws(() => p.parseHistoryParams(value, true), p.ReportInputError);
  assert.equal(p.parseHistoryParams({ page: "-1" }).page, 1);
});

test("date presets use Istanbul-local day boundaries inclusive of today", () => {
  const now = new Date("2026-11-30T22:30:00Z");
  assert.equal(p.reportPeriodStart("today", now).toISOString(), "2026-11-30T21:00:00.000Z");
  assert.equal(p.reportPeriodStart("week", now).toISOString(), "2026-11-24T21:00:00.000Z");
  assert.equal(p.reportPeriodStart("month", now).toISOString(), "2026-11-01T21:00:00.000Z");
  assert.equal(p.reportPeriodStart("all", now), undefined);
});
