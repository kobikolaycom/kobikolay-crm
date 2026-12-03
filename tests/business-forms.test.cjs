const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

function loadTypeScript(filename, dependencies = {}) {
  const absolute = path.resolve(__dirname, "../src/lib", filename);
  const source = fs.readFileSync(absolute, "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const localRequire = createRequire(absolute);
  new Function("module", "exports", "require", code)(module, module.exports,
    name => dependencies[name] || localRequire(name));
  return module.exports;
}
const forms = loadTypeScript("business-forms.ts");
const excel = loadTypeScript("business-excel.ts", { "./business-forms": forms });

const expected = {
  TRAVEL_AGENCY: ["Firma Adı *", "TÜRSAB / Belge No *", "Yetkili Kişi", "Telefon *", "E-posta *", "Adres", "İl", "İlçe", "Web Sitesi", "BTK Bölgesi"],
  SHORT: ["İşletme adı *", "Adres", "Telefon *", "E-posta *", "Yetkili kişi adı", "Sektör", "İl", "Instagram adresi"],
};

function fromRows(rows) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Veri");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" });
}

test("only explicit category form types are valid and short form strips full-form fields", () => {
  assert.equal(forms.isBusinessFormType(""), false);
  assert.equal(forms.isBusinessFormType("Seyahat"), false);
  assert.equal(forms.isBusinessFormType("SHORT"), true);
  assert.equal(forms.isBusinessFormType("TRAVEL_AGENCY"), true);
  assert.deepEqual(forms.formValues("SHORT", {
    companyName: "Şeker ", documentNo: "1234", phone: "0212", email: "x@example.test",
  }), { companyName: "Şeker", address: "", phone: "0212", email: "x@example.test", authorizedPerson: "", sector: "", province: "", instagramUrl: "" });
  assert.equal(forms.formValues("SHORT", { sector: "  Sağlık " }).sector, "Sağlık");
  assert.equal(forms.formValues("TRAVEL_AGENCY", { sector: "Sağlık" }).sector, undefined);
  assert.deepEqual(forms.missingRequiredFields("SHORT", { companyName: "Şeker", phone: "0", email: "x@example.test" }), []);
  assert.deepEqual(forms.missingRequiredFields("TRAVEL_AGENCY", { companyName: "Şeker", phone: "0", email: "x@example.test" }), ["TÜRSAB / Belge No"]);
});

test("both business cards use the category form's exact labels, order and permitted shared values", () => {
  const contact={phone:"02125550123",email:"info@example.test",address:"Gül Sokağı",province:"İstanbul",district:"Şişli"};
  const company={companyName:"Şeker İşletmesi",documentNo:"0012345",btkZone:"İstanbul BTK",website:"https://example.test",sector:"Turizm",
    instagramUrl:"https://www.instagram.com/seker/",authorizedPerson:"Ada Şeker",contacts:[contact,{phone:"02125550124",district:"Kadıköy"}]};
  for (const type of forms.businessFormTypes) {
    const fields=forms.businessCardFields(type,company);
    assert.deepEqual(fields.map(field=>field.label),expected[type].map(label=>label.replace(/ \*$/,"")));
    assert.deepEqual(fields.map(({key,value})=>[key,value]),Object.entries(forms.formValues(type,forms.businessRecordValues(company))));
    assert.equal(forms.businessCardFields(type,{...company,contacts:[]}).find(field=>field.key==="phone").value,"");
  }
  const shortKeys=forms.businessCardFields("SHORT",company).map(field=>field.key);
  for(const forbidden of ["documentNo","btkZone","district","website"]) assert.ok(!shortKeys.includes(forbidden));
  const travelKeys=forms.businessCardFields("TRAVEL_AGENCY",company).map(field=>field.key);
  assert.ok(!travelKeys.includes("sector")&&!travelKeys.includes("instagramUrl"));
  assert.deepEqual(forms.businessCardFields("SHORT",company,1).map(field=>field.key),["address","phone","email","province"]);
  assert.deepEqual(forms.businessCardFields("TRAVEL_AGENCY",company,1).map(field=>field.key),["phone","email","address","province","district"]);
});

for (const type of forms.businessFormTypes) {
  test(type + " sample, field description, import and export share the exact headers", () => {
    const book = XLSX.read(excel.exampleBusinessWorkbook(type), { type: "buffer" });
    assert.deepEqual(book.SheetNames, ["Veri", "Açıklama"]);
    const data = XLSX.utils.sheet_to_json(book.Sheets.Veri, { header: 1, raw: false });
    const descriptions = XLSX.utils.sheet_to_json(book.Sheets["Açıklama"], { header: 1 });
    assert.deepEqual(data[0], expected[type]);
    assert.deepEqual(data[0], excel.businessHeaders(type));
    assert.equal(data.length, 2);
    assert.ok(data[1][0].startsWith("ÖRNEK"));
    assert.equal(descriptions.length, forms.businessForms[type].fields.length + 1);
    for (const [index, field] of forms.businessForms[type].fields.entries()) {
      assert.deepEqual(descriptions[index + 1], [field.label, field.required ? "Zorunlu" : "Opsiyonel", field.format, field.example]);
    }
    const filled = [...data[1]];
    filled[0] = "Işıl Çığ Özgür";
    const rows = excel.parseBusinessWorkbook(fromRows([...data, filled]), type);
    assert.equal(rows[0].example, true);
    assert.equal(rows[1].example, false);
    assert.equal(rows[1].values.companyName, filled[0]);
    if (type === "TRAVEL_AGENCY") assert.equal(rows[1].values.documentNo, "0012345");
    if (type === "SHORT") {assert.equal(rows[1].values.sector, "Sağlık"); assert.equal(rows[1].values.province,"İstanbul");}

    const saved = excel.exportBusinessWorkbook(type, [rows[1].values]);
    assert.deepEqual(excel.parseBusinessWorkbook(saved, type)[0].values, rows[1].values);
  });
}

test("missing, extra, changed, duplicate and out-of-order columns are rejected before import", () => {
  const headers = expected.SHORT;
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([headers.slice(0, 5)]), "SHORT"), /Eksik sütunlar: Sektör/);
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([[...headers, "Belge No"]]), "SHORT"), /Fazla veya geçersiz sütunlar: Belge No/);
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([[...headers.slice(0, 3), "Mail", ...headers.slice(4)]]), "SHORT"), /E-posta \*/);
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([[...headers, headers[0]]]), "SHORT"), /Tekrarlanan sütunlar/);
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([[headers[1], headers[0], ...headers.slice(2)]]), "SHORT"), /Sütun sırası/);
  assert.throws(() => excel.parseBusinessWorkbook(fromRows([headers, ["Şeker", "Adres", "0", "x@example.test", "", "Sağlık", "", "", "Beklenmeyen değer"]]), "SHORT"), /Sütun 9 \(boş başlık\)/);
});

test("previous short form template remains importable without the optional city",()=>{
  const result=excel.readBusinessWorkbook(fromRows([expected.SHORT.slice(0,6),["Şeker","Adres","02121111111","x@example.test","","Sağlık"]]),"SHORT");
  assert.equal(result.rows[0].values.province,"");
  assert.equal(result.mapping.at(-1).source,null);
  assert.equal(result.mapping.at(-1).required,false);
});

test("seven-column short workbook predating Instagram remains importable", () => {
  const rows = excel.parseBusinessWorkbook(fromRows([expected.SHORT.slice(0,7),["İşletme", "", "02121111111","a@example.test","","Sağlık","İzmir"]]),"SHORT");
  assert.equal(rows[0].values.instagramUrl, "");
  assert.equal(rows[0].values.province, "İzmir");
});
