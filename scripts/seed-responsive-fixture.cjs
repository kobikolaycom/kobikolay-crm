// Synthetic, loopback-only data for the responsive browser checks.
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");
const { encryptSecret } = require("../src/lib/integrations/crypto.cjs");

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/responsive_ui_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && !process.env.VERCEL_ENV && !process.env.CRM_BULK_RELEASE);
const db = new PrismaClient({ datasourceUrl: url.href });

async function main() {
  assert.equal(await db.user.count(), 0, "A fresh fixture database is required.");
  const password = bcrypt.hashSync("responsive-fixture-only-password", 4);
  await db.user.create({
    data: {
      id: "responsive-admin",
      name: "Test Yönetici",
      email: "admin@example.test",
      password,
      role: { create: { name: "Super Admin", permissions: ["*"] } },
    },
  });
  await db.user.create({
    data: {
      id: "responsive-rep",
      name: "Şule Temsilci",
      email: "rep@example.test",
      password,
      role: { create: { name: "Temsilci", permissions: ["agents:view", "agents:edit"] } },
    },
  });
  await db.businessCategory.createMany({
    data: [
      { id: "responsive-a", name: "Acente Yazılım", slug: "responsive-a", formType: "SHORT", sortOrder: 1 },
      { id: "responsive-b", name: "Türkiye Seyahat ve Turizm Acenteleri", slug: "responsive-b", formType: "TRAVEL_AGENCY", sortOrder: 2 },
      { id: "responsive-empty", name: "Boş Sektör", slug: "responsive-empty", formType: "SHORT", sortOrder: 3 },
    ],
  });
  for (let index = 1; index <= 65; index++) {
    const id = "responsive-firm-" + index;
    const categoryId = index <= 60 ? "responsive-a" : "responsive-b";
    const companyName = index === 1 ? "Şeker Çağrı Uluslararası Yazılım ve Danışmanlık Limited Şirketi" : "Test İşletme " + String(index).padStart(3, "0");
    const contact = {
      phone: "0212123" + String(index).padStart(4, "0"),
      email: (index === 1 ? "uzun-kurumsal-iletisim-adresi" : "firma" + index) + "@example.test",
      address: "Test Mahallesi Örnek Caddesi 12",
      province: index % 2 === 0 ? "Ankara" : "İstanbul",
      district: index % 2 === 0 ? "Çankaya" : "Ümraniye",
    };
    const common = { companyName, documentNo: "FIX-" + index, sector: "Turizm", authorizedPerson: index === 1 ? "Işıl Şeker" : "Test Yetkili" };
    await db.business.create({
      data: {
        id: "business-" + id,
        ...common,
        contacts: [contact],
        memberships: {
          create: {
            id, ...common, categoryId, representativeId: "responsive-rep", salesStage: "INTERESTED",
            status: "ACTIVE", btkZone: "Marmara", contacts: { create: contact },
          },
        },
      },
    });
  }
  for (let index = 1; index <= 55; index++) {
    await db.activity.create({
      data: {
        agencyId: "responsive-firm-" + index,
        type: "CALL_LOG",
        content: "Örnek telefon görüşmesi. Personel tanıtım yaptı ve firma bilgi istedi.",
        creatorId: "responsive-admin",
        assignedToId: "responsive-rep",
        status: "COMPLETED",
        callStatus: "GOOD",
      },
    });
  }
  await db.activity.create({ data: {
    agencyId: "responsive-firm-1", type: "TASK_ASSIGNMENT", content: "Teklif sonrası tekrar görüşülecek.",
    creatorId: "responsive-admin", assignedToId: "responsive-rep", dueDate: new Date(), status: "PENDING",
  } });
  await db.mailLog.create({ data: {
    agencyId: "responsive-firm-1", subject: "Örnek tanıtım", content: "Tamamen kurgusal test iletisi",
    status: "SENT", sentAt: new Date(), sentById: "responsive-admin",
  } });
  await db.emailTemplate.createMany({ data: [
    { id: "responsive-template", name: "Kurumsal tanıtım", category: "promotion_intro", categoryId: "responsive-a", subject: "Merhaba", content: "Sayın {{companyName}}, örnek tanıtım." },
    { id: "responsive-template-b", name: "Seyahat acentesi tanıtımı", category: "promotion_intro", categoryId: "responsive-b", subject: "Merhaba", content: "Sayın {{companyName}}, örnek tanıtım." },
  ] });
  await db.smtpAccount.create({ data: {
    id: "responsive-smtp", name: "Test SMTP", fromName: "Örnek Gönderici", fromEmail: "smtp@example.test",
    host: "127.0.0.1", port: 65530, security: "NONE", username: "fixture",
    password: encryptSecret("fixture-only", "smtp.responsive-smtp"), active: true, testStatus: "connected",
  } });
  await db.smtpAccount.create({ data: {
    id: "responsive-smtp-2", name: "Test Destek", fromName: "Örnek Destek", fromEmail: "support@example.test",
    host: "127.0.0.1", port: 65530, security: "NONE", username: "fixture",
    password: encryptSecret("fixture-only", "smtp.responsive-smtp-2"), active: true, testStatus: "connected",
  } });
  await db.businessCategory.update({where:{id:"responsive-a"},data:{smtpAccountId:"responsive-smtp"}});
  await db.businessCategory.update({where:{id:"responsive-b"},data:{smtpAccountId:"responsive-smtp-2"}});
  await db.bulkPolicy.create({ data: { id: 1, paused: true, reason: "Test ortamında gönderim kapalı" } });
  console.log("Responsive fixture ready: 65 firms, two form types, an empty category, synthetic history, mail paused.");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
