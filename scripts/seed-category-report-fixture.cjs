// Isolated performance and permission fixtures. Never execute against CRM data.
const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/category_report_fixture");
assert.notEqual(process.env.VERCEL_ENV, "production");
const db = new PrismaClient({ datasourceUrl: url.href });

async function run() {
  assert.equal(await db.user.count(), 0);
  const password = bcrypt.hashSync("local-test-password", 10);
  const manager = await db.role.create({ data: { id: "role-admin", name: "Super Admin", permissions: ["*"], reportAllCategories: true } });
  const restricted = await db.role.create({ data: { id: "role-limited", name: "Kategori Test", permissions: ["agents:view", "agents:export"], reportAllCategories: false, reportCategoryIds: ["report-a"] } });
  const noExport = await db.role.create({ data: { id: "role-no-export", name: "Sadece Görüntüleme", permissions: ["agents:view"], reportAllCategories: false, reportCategoryIds: ["report-b"] } });
  const disabled = await db.role.create({ data: { id: "role-none", name: "Erişim Yok", permissions: ["agents:view"], reportAllCategories: false, reportCategoryIds: [] } });
  await db.user.createMany({ data: [
    { id: "admin", name: "Fixture Admin", email: "admin@example.test", password, roleId: manager.id },
    { id: "limited", name: "Şule Temsilci", email: "limited@example.test", password, roleId: restricted.id },
    { id: "limited2", name: "İbrahim Temsilci", email: "limited2@example.test", password, roleId: restricted.id },
    { id: "read-only", name: "Görüntüleme", email: "readonly@example.test", password, roleId: noExport.id },
    { id: "none", name: "Erişim Yok", email: "none@example.test", password, roleId: disabled.id },
    { id: "inactive", name: "Pasif Kullanıcı", email: "inactive@example.test", password, roleId: manager.id, isActive: false },
  ] });
  await db.businessCategory.createMany({ data: [
    { id: "report-a", name: "Şehir İçi Seyahat Acenteleri", slug: "report-a", formType: "TRAVEL_AGENCY" },
    { id: "report-b", name: "Çığ Otelleri", slug: "report-b", formType: "SHORT" },
    { id: "report-empty", name: "Boş Kategori", slug: "report-empty", formType: "SHORT" },
    { id: "report-removed", name: "Silinecek Boş Kategori", slug: "report-removed", formType: "SHORT" },
  ] });
  for (const [suffix, count, category] of [["a", 6200, "report-a"], ["b", 4200, "report-b"]]) {
    await db.$executeRaw`INSERT INTO public.agencies(id,company_name,document_no,status,category_id,representative_id,updated_at)
      SELECT ${suffix}||'-'||i, upper(${suffix})||' İŞLETME '||i, 'FIX-'||${suffix}||'-'||i,
        CASE WHEN i%2000=0 THEN 'DELETED'::"AgencyStatus" ELSE 'ACTIVE'::"AgencyStatus" END,
        ${category}, CASE WHEN i%3=0 THEN NULL WHEN i%3=1 THEN 'limited' ELSE 'limited2' END, now()
      FROM generate_series(1,${count}::int) i`;
    await db.$executeRaw`INSERT INTO public.contacts(id,agency_id,phone,email,province,updated_at)
      SELECT 'contact-'||${suffix}||'-'||i,${suffix}||'-'||i,'01234567890',${suffix}||i||'@example.test', 'İstanbul',now() FROM generate_series(1,${count}::int) i`;
    // 10k+ date-mixed activity/mail events and a much smaller browser payload.
    await db.$executeRaw`INSERT INTO public.activities(id,agency_id,type,content,status,creator_id,assigned_to_id,created_at,updated_at,due_date,call_status)
      SELECT 'activity-'||${suffix}||'-'||i, ${suffix}||'-'||i,
        CASE WHEN i%4=0 THEN 'TASK_ASSIGNMENT'::"ActivityType" WHEN i%4=1 THEN 'SELF_REMINDER'::"ActivityType" ELSE 'CALL_LOG'::"ActivityType" END,
        'Fixture işlem '||${suffix}||' '||i,
        CASE WHEN i%4<2 AND i%7<>0 THEN 'PENDING'::"ActivityStatus" ELSE 'COMPLETED'::"ActivityStatus" END,
        'admin','limited', (date_trunc('day',now() AT TIME ZONE 'Europe/Istanbul')-interval '3 hours')-(i%45)*interval '1 day'+interval '2 hours', now(),
        CASE WHEN i%4<2 THEN CASE WHEN i%10=0 THEN NULL ELSE now()+(i%3-1)*interval '1 day' END ELSE NULL END,
        CASE WHEN i%4>=2 THEN 'REACHED'::"CallStatus" ELSE NULL END
      FROM generate_series(1,${count}::int) i`;
    // Varied real-shaped text makes large XLSX preparation representative, including formula-looking text.
    await db.$executeRaw`INSERT INTO public.mail_logs(id,agency_id,subject,content,status,sent_at,sent_by_id,created_at)
      SELECT 'mail-'||${suffix}||'-'||i,${suffix}||'-'||i, CASE WHEN i=1 THEN '=ÖRNEK' ELSE 'Şirket tanıtımı '||${suffix}||' '||i||' '||md5(i::text) END,
        'Fixture mail', CASE WHEN i%11=0 THEN 'FAILED'::"MailStatus" WHEN i%13=0 THEN 'PENDING'::"MailStatus" ELSE 'SENT'::"MailStatus" END,
        now()-(i%45)*interval '1 day', 'admin', (date_trunc('day',now() AT TIME ZONE 'Europe/Istanbul')-interval '3 hours')-(i%45)*interval '1 day'+interval '3 hours'
        FROM generate_series(1,${count}::int) i`;
    await db.$executeRaw`INSERT INTO public.conversations(id,agency_id,channel_type,status,created_by_user_id,created_at,updated_at)
      SELECT 'note-'||${suffix}||'-'||i,${suffix}||'-'||i,'MANUAL_NOTE','RESOLVED','admin',now()-(i%12)*interval '1 day',now()-(i%12)*interval '1 day'
      FROM generate_series(1,180) i`;
    await db.$executeRaw`INSERT INTO public.conversation_messages(id,conversation_id,content)
      SELECT 'note-message-'||${suffix}||'-'||i,'note-'||${suffix}||'-'||i,'Fixture Not '||${suffix}||' '||i FROM generate_series(1,180) i`;
    await db.$executeRaw`INSERT INTO public.conversations(id,agency_id,channel_type,status,contact_name,updated_at)
      SELECT 'chat-'||${suffix}||'-'||i, ${suffix}||'-'||i,'INSTAGRAM', CASE WHEN i%2=0 THEN 'OPEN'::"ConversationStatus" ELSE 'RESOLVED'::"ConversationStatus" END, 'Fixture sohbet '||${suffix}||i, now() FROM generate_series(1,20) i`;
    await db.$executeRaw`INSERT INTO public.conversation_messages(id,conversation_id,content) SELECT 'chat-message-'||${suffix}||'-'||i,'chat-'||${suffix}||'-'||i,'Fixture Mesaj '||${suffix} FROM generate_series(1,20) i`;
    await db.campaign.create({ data: { id: `campaign-${suffix}`, name: "Fixture kampanya", subject: `Fixture kampanya ${suffix}`, content: "Test", categoryId: category, status: "COMPLETED", senderLabel: "Fixture Sender", ownerId: "admin" } });
    await db.$executeRaw`INSERT INTO public.campaign_logs(id,campaign_id,agency_id,status,sent_at) SELECT 'campaign-log-'||${suffix}||'-'||i,'campaign-'||${suffix},${suffix}||'-'||i,'SENT',now() FROM generate_series(1,200) i`;
  }
  await db.agency.create({ data: { id: "without-category", documentNo: "NO-CAT", companyName: "KATEGORİSİZ İŞLETME" } });
  await db.activity.create({ data: { agencyId: "without-category", type: "CALL_LOG", content: "KATEGORİSİZ İŞLEM", creatorId: "admin", assignedToId: "admin" } });
  await db.conversation.create({ data: { id: "orphan-chat", channelType: "WHATSAPP", contactName: "Bağlantısız görüşme", messages: { create: { content: "KATEGORİSİZ MESAJ" } } } });
  await db.smtpDelivery.create({ data: { id: "delivery-a", accountId: "fixture-smtp", accountName: "A Gönderici", fromEmail: "from@example.test", fromName: "Fixture", recipient: "a1@example.test", subject: "Linked", status: "SENT", mailLogId: "mail-a-1" } });
  await db.smtpDelivery.create({ data: { id: "delivery-global", accountId: "fixture-smtp", accountName: "SYSTEM", fromEmail: "system@example.test", fromName: "Fixture", recipient: "staff@example.test", subject: "SİSTEM GENELİ RAPOR", status: "SENT" } });
  await db.$executeRawUnsafe("ANALYZE");
  console.log("Isolated report fixture ready: " + await db.agency.count() + " businesses, " + await db.activity.count() + " activities, " + await db.mailLog.count() + " email logs.");
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
