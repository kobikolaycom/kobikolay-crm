const assert = require("node:assert/strict");
const test = require("node:test");
const load = require("./helpers/load-module.cjs");

function collector(transaction) {
  return load("services/daily-report-data.ts", {
    "@/lib/prisma": { default: { $transaction: transaction } },
    "./demo-report-data": {}, "@/lib/agency-labels": {}, "@/lib/bulk/policy": {}, "./BusinessCategoryService": {},
  }).collectDailyCategories;
}

test("geçersiz ve ters tarih aralığı veritabanını okumadan reddedilir", async () => {
  const collect = collector(() => assert.fail("Veritabanı sorgusu çalışmamalı."));
  const day = new Date("2026-12-01");
  for (const [from, until] of [[day, day], [day,new Date(0)], [new Date(NaN),day], [day,new Date(NaN)]]) {
    await assert.rejects(collect(from,until), /tarih aralığı geçersiz/);
  }
});

test("hiç kategori yoksa işlem ve e-posta geçmişi sorgulanmaz", async () => {
  const collect = collector(async callback => callback({
    $executeRaw: async () => {},
    businessCategory: { findMany: async () => [] },
  }));
  assert.deepEqual(await collect(new Date(0),new Date(86400000)),[]);
});
