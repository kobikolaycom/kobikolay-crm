// Run only with a disposable local database and local application server.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");
const XLSX = require("xlsx");
const bcrypt = require("bcryptjs");

const database = new URL(process.env.DATABASE_URL);
const base = new URL(process.env.IMPORT_TEST_BASE);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.pathname, "/category_import_fixture");
assert.equal(base.hostname, "127.0.0.1");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && process.env.VERCEL_ENV !== "production");
const db = new PrismaClient({ datasourceUrl: database.href });

async function run() {
  assert.equal(await db.agency.count(), 0);
  assert.equal(await db.user.count(), 0);
  const user = await db.user.create({ data: {
    name: "Fixture", email: "admin@example.test", password: bcrypt.hashSync("local-test-password", 10),
    role: { create: { name: "Super Admin", permissions: ["*"] } },
  } });
  const categories = ["Fixture A", "Fixture B", "Fixture C"].map((name, i) => ({
    id: "fixture-" + i, name, slug: "fixture-" + i, formType: "TRAVEL_AGENCY",
  }));
  await db.businessCategory.createMany({ data: categories });
  await db.businessCategory.create({ data: { id: "fixture-short", name: "Fixture Short", slug: "fixture-short", formType: "SHORT" } });
  await db.$executeRaw`INSERT INTO agencies(id, company_name, document_no, category_id, updated_at)
    VALUES ('legacy-short', 'Legacy Short', 'OLD-SHORT', 'fixture-short', now())`;
  await db.contact.create({ data: { agencyId: "legacy-short", phone: "02123333333", email: "legacy@example.test" } });
  for (let i = 0; i < 2; i++) {
    execFileSync("node_modules/.bin/prisma", ["db", "execute", "--schema", "prisma/schema.prisma",
      "--file", "prisma/migrations/20261130_agency_sector/migration.sql"], { stdio: "inherit" });
  }
  assert.equal((await db.agency.findUniqueOrThrow({ where: { id: "legacy-short" } })).sector, null);

  const cookies = new Map();
  async function request(path, options = {}) {
    const response = await fetch(new URL(path, base), {
      ...options, redirect: "manual",
      headers: { ...options.headers, cookie: [...cookies].map(([key, value]) => key + "=" + value).join("; ") },
    });
    for (const cookie of response.headers.getSetCookie()) {
      const first = cookie.split(";")[0];
      const separator = first.indexOf("=");
      cookies.set(first.slice(0, separator), first.slice(separator + 1));
    }
    return response;
  }
  const csrf = await (await request("/api/auth/csrf")).json();
  await request("/api/auth/callback/credentials", {
    method: "POST",
    body: new URLSearchParams({ csrfToken: csrf.csrfToken, email: user.email,
      password: "local-test-password", callbackUrl: new URL("/dashboard", base).href }),
  });
  assert.equal((await (await request("/api/auth/session")).json()).user.id, user.id);

  // Same workbook, independent category histories, one common identity.
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Firma Adı *", "TÜRSAB / Belge No *", "Yetkili Kişi", "Telefon *", "E-posta *", "Adres", "İl", "İlçe", "Web Sitesi", "BTK Bölgesi"],
    ["ÖRNEK Acente", "00012345", "", "02120000000", "sample@example.test", "", "", "", "", ""],
    ["Şeker Turizm", "0012345", "Çağrı Şeker", "02121111111", "firm@example.test", "Adres 1", "İstanbul", "Şişli", "", ""],
    ["Çığ Turizm", "0012346", "", "02122222222", "second@example.test", "", "İzmir", "", "", ""],
  ]), "Veri");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  async function upload(id, fileBytes = bytes) {
    async function send(action,signature) {
      const body=new FormData();
      body.set("categoryId",id);body.set("action",action);
      body.set("file",new Blob([fileBytes]),"fixture.xlsx");
      if(signature)body.set("signature",signature);
      const response=await request("/api/agencies/import",{method:"POST",body});
      const result=await response.json();
      assert.equal(response.status,200,JSON.stringify(result));
      return result;
    }
    const preview=await send("preview");
    const result=await send("commit",preview.signature);
    assert.equal(result.examplesSkipped, 1);
    return result;
  }
  const first = await upload(categories[0].id);
  assert.equal(first.created, 2);
  const original = await db.agency.findFirstOrThrow({
    where: { categoryId: categories[0].id, documentNo: "0012345" },
    include: { contacts: true },
  });
  await db.agency.update({ where: { id: original.id }, data: { representativeId: user.id } });
  await db.activity.create({ data: {
    agencyId: original.id, creatorId: user.id, assignedToId: user.id, type: "CALL_LOG",
    content: "Existing fixture activity",
  } });
  for (const category of categories.slice(1)) {
    const result = await upload(category.id);
    assert.equal(result.created, 2);
    assert.equal(result.createdBusinesses,0);
    assert.equal(result.linkedBusinesses,2);
    assert.equal(result.success, true);
    const duplicate = await upload(category.id);
    assert.equal(duplicate.created, 0);
    assert.equal(duplicate.success, true);
    assert.equal(duplicate.existingBusinesses,2);
    const rows = await db.agency.findMany({
      where: { categoryId: category.id },
      include: { contacts: true, activities: true, mailLogs: true },
    });
    assert.equal(rows.length, 2);
    assert.equal(rows.find(row => row.documentNo === "0012345").contacts[0].email, original.contacts[0].email);
    assert.equal(rows.find(row => row.documentNo === "0012345").businessId,original.businessId);
    assert.ok(rows.every(row => row.representativeId === null && !row.activities.length && !row.mailLogs.length));
    const html = await (await request("/agents?categoryId=" + category.id)).text();
    assert.ok(html.includes("Şeker Turizm") && html.includes("Çığ Turizm"));
  }
  assert.equal(await db.agency.count({ where: { categoryId: { in: categories.map(c => c.id) } } }), 6);
  assert.equal(await db.agency.count({ where: { documentNo: "0012345" } }), 3);
  assert.equal(await db.business.count({where:{documentNo:{in:["0012345","0012346"]}}}),2);
  const preserved = await db.agency.findUniqueOrThrow({
    where: { id: original.id }, include: { contacts: true, activities: true },
  });
  assert.equal(preserved.representativeId, user.id);
  assert.equal(preserved.contacts[0].id, original.contacts[0].id);
  assert.equal(preserved.activities.length, 1);
  assert.equal(new Set((await db.agency.findMany({ where: { categoryId: { in: categories.map(c => c.id) } } })).map(row => row.unsubscribeToken)).size, 6);
  console.log("PASS: exact workbook imported separately to three categories; repeat imports create zero duplicates; original contact, representative and history preserved.");

  const shortTemplate = await request("/api/agencies/import/template?categoryId=fixture-short");
  assert.equal(shortTemplate.status, 200);
  const shortBook = XLSX.read(Buffer.from(await shortTemplate.arrayBuffer()));
  const shortRows = XLSX.utils.sheet_to_json(shortBook.Sheets.Veri, { header: 1 });
  assert.deepEqual(shortRows[0], ["İşletme adı *", "Adres", "Telefon *", "E-posta *", "Yetkili kişi adı", "Sektör", "İl"]);
  shortBook.Sheets.Veri = XLSX.utils.aoa_to_sheet([
    ...shortRows,
    ["Sağlık Firması 1", "", "02121111111", "health@example.test", "", " Sağlık "],
    ["Sağlık Firması 2", "", "02121111112", "health2@example.test", "", "saglik"],
    ["Lojistik Firması", "", "02121111113", "logistics@example.test", "", "Lojistik"],
    ["Sektörsüz Firma", "", "02121111114", "unknown@example.test", "", ""],
  ]);
  const shortResult = await upload("fixture-short", XLSX.write(shortBook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(shortResult.created, 4);
  assert.equal((await db.agency.findFirstOrThrow({ where: { companyName: "Sağlık Firması 1" } })).sector, "Sağlık");
  assert.equal((await db.agency.findFirstOrThrow({ where: { companyName: "Sektörsüz Firma" } })).sector, null);

  async function exportRows(categoryId, sector) {
    const params = new URLSearchParams({ categoryId, ...(sector && { sector }) });
    const response = await request("/api/agencies/export?" + params);
    assert.equal(response.status, 200);
    const book = XLSX.read(Buffer.from(await response.arrayBuffer()));
    return XLSX.utils.sheet_to_json(book.Sheets.Veri, { header: 1, defval: "" });
  }
  const filtered = await exportRows("fixture-short", "SAĞLIK");
  assert.deepEqual(filtered[0], shortRows[0]);
  assert.deepEqual(filtered.slice(1).map(row => row[0]).sort(), ["Sağlık Firması 1", "Sağlık Firması 2"]);
  assert.equal((await exportRows("fixture-short")).length, 6);
  const travel = await exportRows(categories[0].id);
  assert.equal(travel.length, 3);
  assert.ok(!travel[0].includes("Sektör"));
  const filteredResponse = await request("/agents?categoryId=fixture-short&sector=SA%C4%9ELIK");
  assert.equal(filteredResponse.status, 200);
  const filteredHtml = await filteredResponse.text();
  assert.ok(filteredHtml.includes("Sağlık Firması 1") && filteredHtml.includes("Sağlık Firması 2"));
  assert.ok(!filteredHtml.includes("Lojistik Firması") && !filteredHtml.includes("Legacy Short"));
  console.log("PASS: short-form sector template/import, legacy record, Turkish-insensitive filter, filtered Excel export and unchanged travel Excel format.");
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
