const { test } = require("node:test");
const assert = require("node:assert/strict");
require("tsx/cjs");
const { prepareBusiness } = require("../src/services/BusinessIdentityService.ts");
const input = { companyName: "Işık", documentNo: "00012", email: "ofis@example.test", phone: "+90 212 555 00 00" };

test("both form types validate every supplied phone and email, including rows with a real document", () => {
  for (const type of ["SHORT", "TRAVEL_AGENCY"]) {
    assert.throws(() => prepareBusiness(type, { ...input, email: "bozuk" }), /e-posta/);
    assert.throws(() => prepareBusiness(type, { ...input, email: input.email + "\nbozuk" }), /e-posta/);
    assert.throws(() => prepareBusiness(type, { ...input, phone: "yanlış 123456789" }), /telefon/);
    assert.throws(() => prepareBusiness(type, { ...input, phone: input.phone + "\nhatalı" }), /telefon/);
    assert.equal(prepareBusiness(type, input).contacts[0].phone, input.phone);
  }
});

test("conflicting companies cannot share a document just because both legacy identities lack contacts", () => {
  const { identityMatches, identityKey } = require("../src/services/BusinessIdentityService.ts");
  const partial = { companyName: "Bir", documentNo: "003", matchKey: null };
  assert.throws(() => identityMatches(partial, [{ ...partial, companyName: "İki" }]), /çelişiyor/);
  const local = { email: "info@example.test", phone: "02125550123" };
  assert.equal(identityKey("ŞEKER İŞLETMESİ", local), identityKey("Şeker İşletmesi", { ...local, phone: "+90 212 555 01 23" }));
});

test("short forms accept an optional Instagram profile and reject post or unrelated URLs", () => {
  assert.equal(prepareBusiness("SHORT", { ...input, instagramUrl: "@ornek.firma" }).instagramUrl, "https://www.instagram.com/ornek.firma/");
  assert.throws(() => prepareBusiness("SHORT", { ...input, instagramUrl: "https://example.com/sahte/" }), /Instagram/);
  assert.throws(() => prepareBusiness("SHORT", { ...input, instagramUrl: "https://instagram.com/p/abc/" }), /Instagram/);
  assert.equal(prepareBusiness("TRAVEL_AGENCY", { ...input, instagramUrl: "@ornek" }).instagramUrl, null);
});

test("preview reports the name and row number of every skipped example, even after row 25", () => {
  const { importSummary } = require("../src/services/BusinessImportService.ts");
  const plans = Array.from({length: 27}, (_,i) => ({rowNumber:i+2, name:"Firma "+i, result:"new"}));
  plans[26] = {rowNumber:28, name:"ÖRNEK Lojistik", result:"example"};
  const summary = importSummary({plans, mapping:[], counts:{new:26,linked:0,existing:0,error:0,example:1}});
  assert.equal(summary.sample.length,25);
  assert.deepEqual(summary.examples,[{rowNumber:28, name:"ÖRNEK Lojistik"}]);
});
