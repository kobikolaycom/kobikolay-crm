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

  // Start from the old database constraint. It must reject the second upload.
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Firma Adı *", "TÜRSAB / Belge No *", "Yetkili Kişi", "Telefon *", "E-posta *", "Adres", "İl", "İlçe", "Web Sitesi", "BTK Bölgesi"],
    ["ÖRNEK Acente", "00012345", "", "02120000000", "sample@example.test", "", "", "", "", ""],
    ["Şeker Turizm", "0012345", "Çağrı Şeker", "02121111111", "firm@example.test", "Adres 1", "İstanbul", "Şişli", "", ""],
    ["Çığ Turizm", "0012346", "", "02122222222", "second@example.test", "", "İzmir", "", "", ""],
  ]), "Veri");
  const bytes = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  async function upload(id) {
    const body = new FormData();
    body.append("categoryId", id);
    body.append("file", new Blob([bytes]), "fixture.xlsx");
    const response = await request("/api/agencies/import", { method: "POST", body });
    assert.equal(response.status, 200);
    const lines = (await response.text()).trim().split("\n").map(JSON.parse);
    const result = lines.at(-1);
    assert.equal(result.type, "done", JSON.stringify(result));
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
  const blocked = await upload(categories[1].id);
  assert.equal(blocked.created, 0);
  assert.equal(blocked.success, false);
  assert.equal(await db.agency.count({ where: { categoryId: categories[1].id } }), 0);
  console.log("Old global uniqueness reproduces the reported failure.");

  for (let i = 0; i < 2; i++) {
    execFileSync("node_modules/.bin/prisma", ["db", "execute", "--schema", "prisma/schema.prisma",
      "--file", "prisma/migrations/20261130_category_document_numbers/migration.sql"], { stdio: "inherit" });
  }

  for (const category of categories.slice(1)) {
    const result = await upload(category.id);
    assert.equal(result.created, 2);
    assert.equal(result.success, true);
    const duplicate = await upload(category.id);
    assert.equal(duplicate.created, 0);
    assert.equal(duplicate.success, false);
    assert.ok(duplicate.errors.every(error => error.includes("seçili kategoride")));
    const rows = await db.agency.findMany({
      where: { categoryId: category.id },
      include: { contacts: true, activities: true, mailLogs: true },
    });
    assert.equal(rows.length, 2);
    assert.equal(rows.find(row => row.documentNo === "0012345").contacts[0].email, original.contacts[0].email);
    assert.ok(rows.every(row => row.representativeId === null && !row.activities.length && !row.mailLogs.length));
    const html = await (await request("/agents?categoryId=" + category.id)).text();
    assert.ok(html.includes("Şeker Turizm") && html.includes("Çığ Turizm"));
  }
  assert.equal(await db.agency.count(), 6);
  assert.equal(await db.agency.count({ where: { documentNo: "0012345" } }), 3);
  const preserved = await db.agency.findUniqueOrThrow({
    where: { id: original.id }, include: { contacts: true, activities: true },
  });
  assert.equal(preserved.representativeId, user.id);
  assert.equal(preserved.contacts[0].id, original.contacts[0].id);
  assert.equal(preserved.activities.length, 1);
  assert.equal(new Set((await db.agency.findMany()).map(row => row.unsubscribeToken)).size, 6);
  console.log("PASS: exact workbook imported separately to three categories; repeat imports create zero duplicates; original contact, representative and history preserved.");
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
