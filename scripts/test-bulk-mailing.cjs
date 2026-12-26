// Run with tsx after applying the Prisma schema to a disposable local bulk_test database.
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const url = new URL(process.env.DATABASE_URL || "http://invalid");
if (
  url.hostname !== "127.0.0.1" ||
  url.pathname !== "/bulk_test" ||
  process.env.CRM_YENI_DATABASE_URL ||
  process.env.VERCEL_ENV
)
  throw Error("Local bulk_test database required");
process.env.CRM_BULK_RELEASE = "approved-v1";
process.env.AUTH_SECRET = randomUUID();
process.env.INTEGRATIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const { SMTPServer } = require("smtp-server");
const prisma = require("../src/lib/prisma").default;
const { encryptSecret } = require("../src/lib/integrations/crypto.cjs");
const { inspectSelection, confirmRun, releaseBlockReason } = require("../src/services/BulkMailing");
const {
  changePause,
  workOne,
  recordFeedback,
} = require("../src/services/BulkWorker");
const { dayStart, accountLimit } = require("../src/lib/bulk/policy");
const { MailService }=require("../src/services/MailService");
const { editAccount, assignCategorySender, activeSenders }=require("../src/services/SmtpService");
const { SYSTEM_SMTP_ROLE }=require("../src/lib/integrations/smtp-assignment");
let received = 0,
  spam = false,
  recipientAttempts = 0;
const wireMessageIds = [];
const wireMessages = [];
const smtp = new SMTPServer({
  disabledCommands: ["STARTTLS"],
  onAuth: (a, s, cb) => cb(null, { user: "local" }),
  onRcptTo: (a, s, cb) => {
    recipientAttempts++;
    if (!a.address.endsWith("@example.invalid"))
      return cb(Error("Unexpected address"));
    if (spam)
      return cb(Object.assign(Error("5.7.1 spam"), { responseCode: 550 }));
    cb();
  },
  onData: (stream, s, cb) => {
    const chunks = [];
    stream.on("data", chunk => chunks.push(chunk));
    stream.on("end", () => {
      const wire = Buffer.concat(chunks).toString("utf8");
      wireMessages.push(wire);
      const headers = wire.split("\r\n\r\n", 1)[0];
      wireMessageIds.push(/^Message-ID:\s*(<[^<>\s]+>)/im.exec(headers)?.[1]);
      received++;
      cb();
    });
  },
});
const { bulkHistory } = require("../src/services/MailingService");
const uuid = randomUUID;
let now = new Date("2026-11-30T10:00:00+03:00");
const tick = () =>
  workOne(
    () => new Date(now),
    async () => true,
  );
const next = async () => {
  const p = await prisma.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } });
  now = new Date(p.nextAt || now);
};
async function main() {
  await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
  if (await prisma.user.count()) throw Error("Use an empty test database");
  const actor = await prisma.user.create({
    data: {
      email: "admin@example.invalid",
      password: "unused",
      role: { create: { name: "Super Admin", permissions: ["*"] } },
    },
  });
  await prisma.bulkPolicy.create({
    data: {
      id: 1,
      paused: false,
      dailyLimit: 500,
      minSeconds: 60,
      maxSeconds: 180,
    },
  });
  const category = await prisma.businessCategory.create({
    data: { name: "Acente Muhasebe TR", slug: "test", formType: "SHORT" },
  });
  const template = await prisma.emailTemplate.create({
    data: {
      categoryId: category.id,
      name: "Test",
      content: 'Merhaba {{authorizedPerson}} <a href="https://www.acentemuhasebe.com/#am-demo-1804">Demo</a>',
      subject: "{{companyName}}",
    },
  });
  const accounts = [];
  for (const name of ["A", "B"]) {
    const id = uuid();
    await prisma.smtpAccount.create({
      data: {
        id,
        name,
        fromName: name,
        fromEmail: name + "@example.invalid",
        username: "fixture-"+name,
        password: encryptSecret(randomUUID(), "smtp." + id),
        host: "127.0.0.1",
        port: smtp.server.address().port,
        security: "NONE",
        dailyLimit: name === "A" ? 1 : 150,
      },
    });
    accounts.push(id);
  }
  await prisma.businessCategory.update({where:{id:category.id},data:{smtpAccountId:accounts[1]}});
  const otherCategory=await prisma.businessCategory.create({data:{name:"Fixture B",slug:"fixture-b",formType:"SHORT",smtpAccountId:accounts[0]}});
  await prisma.$transaction(tx=>assignCategorySender(tx,otherCategory.id,accounts[1],actor.id));
  assert.equal((await activeSenders(category.id))[0].id,accounts[1]);
  assert.equal((await activeSenders(otherCategory.id))[0].id,accounts[1]);
  await prisma.$transaction(tx=>assignCategorySender(tx,otherCategory.id,accounts[0],actor.id));
  assert.equal((await activeSenders(category.id))[0].id,accounts[1]);
  const vacant=await prisma.businessCategory.create({data:{name:"Fixture C",slug:"fixture-c",formType:"SHORT"}});
  const entered={assignment:category.id,name:"Fixture",fromName:"Fixture",fromEmail:"new@example.invalid",
    host:"127.0.0.1",port:String(smtp.server.address().port),security:"NONE",username:"fixture-new",password:randomUUID(),dailyLimit:"20",dkimSelector:"",replyTo:""};
  const conflict=await editAccount({active:true,values:entered},false,actor.id);
  assert.match(conflict.errors.assignment,/zaten/);
  const duplicate=await editAccount({active:true,values:{...entered,assignment:vacant.id,fromEmail:"B@example.invalid"}},false,actor.id);
  assert.match(duplicate.errors.assignment,/başka bir kullanım/);
  const created=await editAccount({active:true,values:{...entered,assignment:vacant.id}},false,actor.id);
  assert.equal(created.saved,true);
  assert.equal((await prisma.businessCategory.findUniqueOrThrow({where:{id:vacant.id}})).smtpAccountId,created.id);
  const savedAccount=await prisma.smtpAccount.findUniqueOrThrow({where:{id:created.id}});
  const released=await editAccount({id:created.id,version:savedAccount.updatedAt.toISOString(),active:true,
    values:{...entered,assignment:"__unassigned__",password:""}},false,actor.id);
  assert.equal(released.saved,true);
  assert.equal((await prisma.businessCategory.findUniqueOrThrow({where:{id:vacant.id}})).smtpAccountId,null);
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const a = await prisma.agency.create({
      data: {
        categoryId: category.id,
        companyName: "Firma " + i,
        authorizedPerson: i === 6 ? null : "Ada",
        documentNo: String(i),
        contacts: {
          create: { email: i === 7 ? "invalid" : "f" + i + "@example.invalid" },
        },
      },
    });
    ids.push(a.id);
  }
  const input = {
    categoryId: category.id,
    templateId: template.id,
    ids,
    accountIds: [accounts[1]],
  };
  await assert.rejects(inspectSelection(prisma,{...input,accountIds:[accounts[0]]},actor.id),/bu kategoriye/);
  await assert.rejects(inspectSelection(prisma,{...input,accountIds:accounts},actor.id));
  await assert.rejects(inspectSelection(prisma,{...input,accountIds:[]},actor.id));
  const blocked = await prisma.agency.create({
    data: {
      categoryId: category.id, companyName: "Engelli Firma", status: "BLOCKED",
      documentNo: "blocked-fixture", authorizedPerson: "Ada",
      contacts: { create: { email: "blocked@example.invalid" } },
    },
  });
  const blockedSelection = { ...input, ids: [blocked.id] };
  const blockedPreview = await inspectSelection(prisma, blockedSelection, actor.id);
  assert.equal(blockedPreview.validEmailCount, 1);
  assert.equal(blockedPreview.recipients.length, 0);
  assert.match(blockedPreview.warnings[0].reason, /engelli/i);
  await assert.rejects(confirmRun(blockedSelection, actor.id, uuid(), blockedPreview.signature));
  assert.equal(await prisma.bulkJob.count({ where: { agencyId: blocked.id } }), 0);
  console.log("Engelli işletme önizlemesi ve onay engeli PASS");
  let preview = await inspectSelection(prisma, input, actor.id);
  assert.equal(preview.warnings.length, 2);
  assert.equal(preview.recipients.length, 6);
  assert.equal(preview.selectedCount,8);
  assert.equal(preview.validEmailCount,7);
  console.log("T-9 PASS");
  await assert.rejects(confirmRun(input, actor.id, uuid(), "f".repeat(64)));
  assert.equal(await prisma.bulkJob.count(), 0);
  console.log("T-10 PASS");
  const id = uuid();
  await confirmRun(input, actor.id, id, preview.signature);
  const assigned=await prisma.smtpAccount.findUniqueOrThrow({where:{id:accounts[1]}});
  const editLocked=await editAccount({id:assigned.id,version:assigned.updatedAt.toISOString(),active:true,values:{
    assignment:vacant.id,name:assigned.name,fromName:assigned.fromName,fromEmail:assigned.fromEmail,
    host:assigned.host,port:String(assigned.port),security:assigned.security,username:assigned.username,password:"",
    dailyLimit:String(assigned.dailyLimit),dkimSelector:assigned.dkimSelector,replyTo:assigned.replyTo||"",
  }},false,actor.id);
  assert.match(editLocked.error,/bekleyen|devam eden/);
  assert.equal((await prisma.businessCategory.findUniqueOrThrow({where:{id:category.id}})).smtpAccountId,accounts[1]);
  assert.equal(
    (await inspectSelection(prisma, input, actor.id)).recipients.length,
    0,
  );
  assert.equal(await prisma.bulkJob.count(), 6);
  console.log("T-8 PASS");
  const attemptsBeforeRelease = recipientAttempts;
  for (const [environment, flag] of [["production", ""], ["production","typo"], ["preview","approved-v1"]]) {
    process.env.VERCEL_ENV = environment;
    if (flag) process.env.CRM_BULK_RELEASE = flag;
    else delete process.env.CRM_BULK_RELEASE;
    assert.ok(releaseBlockReason());
    await assert.rejects(confirmRun(input, actor.id, uuid(), preview.signature), /kapalı|yayın onayı/);
    await assert.rejects(changePause(actor.id, false), /kapalı|yayın onayı/);
    assert.equal(await tick(), null);
    assert.equal(await prisma.bulkJob.count({ where: {state:"QUEUED"} }), 6);
    assert.equal(recipientAttempts, attemptsBeforeRelease);
  }
  process.env.VERCEL_ENV = "production";
  process.env.CRM_BULK_RELEASE = "approved-v1";
  assert.equal(releaseBlockReason(), null);
  delete process.env.VERCEL_ENV;
  console.log("Yayın onayı kilidi: eksik/hatalı onay ve Vercel önizlemesinde kuyruk korunuyor PASS");
  const seed = (n, state, date, cat = category.id) =>
    prisma.bulkJob.createMany({
      data: Array.from({ length: n }, () => ({
        runId: id,
        agencyId: uuid(),
        categoryId: cat,
        templateId: template.id,
        companyName: "Fixture",
        email: "past@example.invalid",
        state,
        attemptedAt: date,
        finishedAt: date,
      })),
    });
  await seed(149, "SENT", new Date(+now - 61000));
  await tick();
  assert.equal(received, 1);
  assert.match(wireMessages[0].replace(/=\r\n/g,""),/acentemuhasebe\.com/);
  const demoLog = await prisma.mailLog.findFirstOrThrow({ where: { status:"SENT",trackingId:{startsWith:"amdemo_"} } });
  assert.ok(demoLog.id.startsWith("bulk-"));
  const sentJob = await prisma.bulkJob.findUniqueOrThrow({where:{id:demoLog.id.slice(5)}});
  assert.equal(sentJob.agencyId,demoLog.agencyId);
  assert.match(wireMessages[0].replace(/=\r\n/g,"").replace(/=3D/g,"="),/type=demo&(amp;)?tid=amdemo_/);
  assert.doesNotMatch(wireMessages[0],/KobiKolay B2B|Dijital Altyapı Çözümleri/);
  await next();
  await tick();
  assert.equal(received, 1);
  assert.equal(await prisma.bulkJob.count({ where: { state: "QUEUED" } }), 5);
  console.log("T-1 PASS");
  const tomorrow = new Date("2026-12-01T00:00:00+03:00");
  assert.equal(
    await prisma.bulkJob.count({
      where: { attemptedAt: { gte: dayStart(tomorrow) } },
    }),
    0,
  );
  now = tomorrow;
  await tick();
  assert.equal(received, 1);
  now = new Date("2026-12-01T09:00:00+03:00");
  await tick();
  assert.equal(received, 2);
  console.log("T-2 PASS");
  const before = now;
  await tick();
  assert.equal(received, 2);
  await next();
  assert.ok(+now - +before >= 60000 && +now - +before <= 180000);
  await Promise.all([tick(), tick()]);
  assert.equal(received, 3);
  console.log("T-3 PASS");
  const today = await prisma.bulkJob.findMany({
    where: { attemptedAt: { gte: dayStart(now) }, state: "SENT" },
  });
  assert.equal(today.length, 2);
  assert.ok(today.every(j=>j.accountId===accounts[1]),"A category always uses its single assigned sender");
  assert.equal(
    accountLimit({ dailyLimit: 150, warmStarted: null, lastBulkAt: null }, now),
    20,
  );
  console.log("T-4 PASS");
  const saved = now;
  for (const d of ["2026-12-01T18:00:00+03:00", "2026-12-05T12:00:00+03:00"]) {
    now = new Date(d);
    await tick();
    assert.equal(received, 3);
  }
  now = saved;
  console.log("T-5 PASS");
  await changePause(actor.id, true);
  await next();
  await tick();
  assert.equal(received, 3);
  await changePause(actor.id, false);
  await tick();
  assert.equal(received, 4);
  console.log("T-6 PASS");
  await next();
  await seed(47, "SENT", new Date(+now - 62000), "history");
  await seed(3, "REJECTED", new Date(+now - 61000), "history");
  await tick();
  assert.ok((await prisma.bulkPolicy.findUnique({ where: { id: 1 } })).paused);
  await changePause(actor.id, false);
  await next();
  spam = true;
  await tick();
  const rejected = await prisma.bulkJob.findFirstOrThrow({
    where: { categoryId: category.id, state: "REJECTED" },
  });
  assert.ok(
    await prisma.bulkSuppression.findUnique({
      where: { email: rejected.email },
    }),
  );
  assert.ok((await prisma.bulkPolicy.findUnique({ where: { id: 1 } })).paused);
  console.log("T-7 PASS");
  const job = await prisma.bulkJob.findFirstOrThrow({
    where: { accountId: { not: null }, state: "SENT" },
    include: { run: true },
  });
  assert.equal(job.run.ownerId, actor.id);
  assert.ok(job.attemptedAt && job.finishedAt && job.sender && job.email);
  assert.equal(job.run.templateId, template.id);
  await recordFeedback(actor.id, job.email, "BOUNCED");
  assert.equal((await prisma.bulkJob.findUniqueOrThrow({ where: { id: job.id } })).state, "BOUNCED");
  assert.equal((await bulkHistory([])).length, 0);
  const history = await bulkHistory([category.id]);
  assert.equal(history[0].id, id);
  assert.equal(history[0].total, await prisma.bulkJob.count({ where: { runId: id } }));
  assert.ok(history[0].senders.includes("@example.invalid"));
  assert.ok(
    await prisma.bulkSuppression.count({ where: { email: job.email } }),
  );
  console.log("T-11 PASS");
  assert.equal(received, 5);
  assert.equal(
    await prisma.smtpDelivery.count({ where: { status: "SENT" } }),
    5,
  );
  console.log("T-12 PASS: loopback SMTP, .invalid recipients");
  // Project two weeks from a cold start without transmitting test recipients.
  const businesses = Array.from({ length: 140 }, () => {
    const id = uuid();
    return { id, categoryId: category.id, companyName: "Test", authorizedPerson: "Ada", documentNo: id };
  });
  await prisma.agency.createMany({ data: businesses });
  await prisma.contact.createMany({ data: businesses.map(r => ({ agencyId: r.id, email: r.id + "@example.invalid" })) });
  const forecast = await inspectSelection(prisma, { ...input, ids: businesses.map(r => r.id), accountIds: [accounts[1]] },
    actor.id, new Date("2027-02-01T09:00:00+03:00"));
  assert.deepEqual(forecast.schedule.map(d => d.count), [20, 20, 20, 20, 20, 40]);
  assert.equal(received, 5);
  console.log("Isınma dönemi önizlemesi PASS");
  await changePause(actor.id, false);
  await prisma.agency.update({ where: { id: blocked.id }, data: { status: "ACTIVE" } });
  const activePreview = await inspectSelection(prisma, blockedSelection, actor.id);
  assert.equal(activePreview.recipients.length, 1);
  await confirmRun(blockedSelection, actor.id, uuid(), activePreview.signature);
  await prisma.agency.update({ where: { id: blocked.id }, data: { status: "BLOCKED" } });
  now = new Date("2027-02-02T10:00:00+03:00");
  spam = false;
  const attemptsBeforeBlock = recipientAttempts;
  await tick();
  const skipped = await prisma.bulkJob.findFirstOrThrow({ where: { agencyId: blocked.id } });
  assert.equal(skipped.state, "SKIPPED");
  assert.match(skipped.detail, /engelli/i);
  assert.equal(skipped.attemptedAt, null);
  assert.equal(recipientAttempts, attemptsBeforeBlock);
  assert.equal(await prisma.mailLog.count({ where: { agencyId: blocked.id } }), 0);
  console.log("Onay sonrası engellenen işletme SMTP'ye ulaşmadan atlandı PASS");
  const eligible = { ...input, ids: [businesses[0].id], accountIds: [accounts[1]] };
  const templatePreview = await inspectSelection(prisma, eligible, actor.id);
  await confirmRun(eligible, actor.id, uuid(), templatePreview.signature);
  await prisma.emailTemplate.update({ where: { id: template.id }, data: { category: "unsupported-fixture" } });
  await assert.rejects(inspectSelection(prisma, eligible, actor.id), /uygun şablon/);
  now = new Date("2027-02-03T10:00:00+03:00");
  const beforeTypeCheck = recipientAttempts;
  await tick();
  const outdated = await prisma.bulkJob.findFirstOrThrow({ where: { agencyId: businesses[0].id } });
  assert.equal(outdated.state, "SKIPPED");
  assert.equal(recipientAttempts, beforeTypeCheck);
  console.log("Desteklenmeyen şablon türü önizleme ve kuyrukta reddedildi PASS");

  const sharedTemplate = await prisma.emailTemplate.create({
    data: { categoryId: category.id, category: "promotion_intro", name: "Aynı adres", content: "Merhaba" },
  });
  const firms = businesses.slice(1, 5);
  const address = "ortak@example.invalid";
  for (const [index,firm] of firms.entries()) {
    await prisma.contact.updateMany({ where: { agencyId: firm.id }, data: { email: index ? address : " ORTAK@EXAMPLE.INVALID " } });
  }
  const sharedSelection = { ...eligible, templateId: sharedTemplate.id, ids: firms.slice(0,2).map(f => f.id) };
  const sharedPreview = await inspectSelection(prisma, sharedSelection, actor.id);
  assert.equal(sharedPreview.validEmailCount, 2);
  assert.equal(sharedPreview.recipients.length, 1);
  assert.match(sharedPreview.warnings[0].reason, /aynı e-posta adresi/);
  const confirmations = await Promise.all(firms.slice(0,2).map(async firm => {
    const selection = { ...sharedSelection, ids: [firm.id] };
    const snapshot = await inspectSelection(prisma, selection, actor.id);
    return () => confirmRun(selection, actor.id, uuid(), snapshot.signature);
  }));
  const concurrent = await Promise.allSettled(confirmations.map(confirm => confirm()));
  assert.equal(concurrent.filter(result => result.status === "fulfilled").length, 1);
  const claimed = await prisma.bulkJob.findFirstOrThrow({ where: { templateId: sharedTemplate.id } });
  // A duplicate from an older deployment is already queued, with mixed-case spacing.
  await prisma.bulkJob.create({ data: {
    runId: claimed.runId, categoryId: category.id, templateId: sharedTemplate.id, agencyId: firms[2].id,
    companyName: firms[2].companyName, email: " ORTAK@EXAMPLE.INVALID ",
  } });
  now = new Date("2027-02-04T10:00:00+03:00");
  const sharedAttempts = recipientAttempts;
  await tick();
  await changePause(actor.id, false);
  await next();
  await tick();
  assert.equal(recipientAttempts, sharedAttempts + 1);
  const jobs = await prisma.bulkJob.findMany({ where: { templateId: sharedTemplate.id } });
  assert.deepEqual(jobs.map(j => j.state).sort(), ["SENT","SKIPPED"]);
  assert.match(jobs.find(j => j.state === "SKIPPED").detail, /aynı e-posta adresi/);
  const historyPreview = await inspectSelection(prisma, {...sharedSelection, ids:[firms[3].id]}, actor.id);
  assert.equal(historyPreview.recipients.length, 0);

  const legacyAddress = "old@example.invalid";
  const legacy = await prisma.campaign.create({ data: {
    name:"Eski gönderim", subject:"Geçmiş", content:"Geçmiş", templateId:sharedTemplate.id,
    recipients:[{id:firms[0].id,email:" OLD@EXAMPLE.INVALID "}],
  }});
  await prisma.contact.updateMany({ where:{ agencyId:firms[3].id }, data:{ email:legacyAddress } });
  const historyInput = { ...sharedSelection, ids:[firms[3].id] };
  assert.equal((await inspectSelection(prisma, historyInput, actor.id)).recipients.length, 1);
  await prisma.campaignLog.create({ data:{
    campaignId:legacy.id, agencyId:firms[0].id, status:"SENT", sentAt:now,
  }});
  assert.equal((await inspectSelection(prisma, historyInput, actor.id)).recipients.length, 0);
  console.log("Tek seçim, eşzamanlı onay, eski kuyruk ve eski kampanyada şablon/adres tekrarı engellendi PASS");
  const previous = await prisma.bulkJob.findFirstOrThrow({
    where:{ templateId:sharedTemplate.id,state:"SENT" }, select:{ finishedAt:true },
  });
  const pacedRun = { ...sharedSelection, ids: [businesses[9].id] };
  await changePause(actor.id, false);
  const pacedSnapshot = await inspectSelection(prisma, pacedRun, actor.id);
  await confirmRun(pacedRun, actor.id, uuid(), pacedSnapshot.signature);
  // Simulate a pre-upgrade policy and its already scheduled callback.
  await prisma.bulkPolicy.update({ where:{ id:1 }, data:{
    minSeconds:1, maxSeconds:2, nextAt:new Date(+previous.finishedAt + 1000),
  } });
  const attemptsBeforePacing = recipientAttempts;
  now = new Date(+previous.finishedAt + 2000);
  assert.equal(await tick(), 58);
  assert.equal(recipientAttempts, attemptsBeforePacing);
  now = new Date(+previous.finishedAt + 60000);
  assert.equal(await tick(), 60);
  assert.equal(recipientAttempts, attemptsBeforePacing + 1);
  const edge = new Date("2027-02-05T17:59:50+03:00");
  const shortForecast = await inspectSelection(prisma, {
    ...sharedSelection, ids:businesses.slice(12,15).map(row=>row.id),
  }, actor.id, edge);
  assert.equal(shortForecast.today, 1);
  console.log("Eski 1–2 saniyelik ayarda işçi ve önizleme 60 saniyelik alt sınırı korudu PASS");
  const pacedJob = await prisma.bulkJob.findFirstOrThrow({ where:{ agencyId:businesses[9].id,templateId:sharedTemplate.id } });
  const wireId = wireMessageIds.at(-1);
  assert.match(wireId, /^<crm\.[A-Za-z0-9_-]+@example\.invalid>$/);
  const different = await prisma.bulkJob.create({data:{
    runId:pacedJob.runId, agencyId:uuid(), categoryId:category.id, templateId:uuid(), state:"SENT",
    email:pacedJob.email, companyName:"Ayrı kampanya", sender:pacedJob.sender, attemptedAt:now,
  }});
  await assert.rejects(recordFeedback("provider", pacedJob.email, "BOUNCED", different.id, wireId), /eşleşmedi/);
  await assert.rejects(recordFeedback("provider", "other@example.invalid", "BOUNCED", undefined, wireId), /eşleşmedi/);
  await assert.rejects(recordFeedback("provider", pacedJob.email, "BOUNCED", undefined, wireId.replace("@example.", "@different.")), /eşleşmedi/);
  await recordFeedback("provider", pacedJob.email, "BOUNCED", undefined, wireId);
  assert.equal((await prisma.bulkJob.findUniqueOrThrow({where:{id:pacedJob.id}})).state, "BOUNCED");
  assert.equal((await prisma.bulkJob.findUniqueOrThrow({where:{id:different.id}})).state, "SENT");
  await recordFeedback("admin", pacedJob.email, "REJECTED", different.id);
  assert.equal((await prisma.bulkJob.findUniqueOrThrow({where:{id:different.id}})).state, "REJECTED");
  console.log("SMTP'den okunan Message-ID ile doğru gönderim eşleşti; eski gönderim numarası desteği geçti PASS");
  await changePause(actor.id, false);
  const revokedSelection = { ...sharedSelection, ids: [businesses[50].id] };
  const approved = await inspectSelection(prisma, revokedSelection, actor.id);
  await confirmRun(revokedSelection, actor.id, uuid(), approved.signature);
  const limitedRole = await prisma.role.create({
    data: { name: "Sınırlı yönetici", permissions: ["*"], reportAllCategories: false, reportCategoryIds: [] },
  });
  await prisma.user.update({ where: { id: actor.id }, data: { roleId: limitedRole.id } });
  now = new Date("2027-03-01T10:00:00+03:00");
  const attemptsBeforeRevocation = recipientAttempts;
  await tick();
  const revoked = await prisma.bulkJob.findFirstOrThrow({ where: { agencyId: businesses[50].id } });
  assert.equal(revoked.state, "SKIPPED");
  assert.match(revoked.detail, /yetkisi kaldırıldı/);
  assert.equal(recipientAttempts, attemptsBeforeRevocation);
  console.log("Onaydan sonra kategori yetkisi kaldırılınca SMTP'ye ulaşmadan atlandı PASS");

  // A different category has its own sole sender and quota. Old mixed-account
  // runs remain inert, never silently redirected to another SMTP account.
  await prisma.user.update({where:{id:actor.id},data:{roleId:actor.roleId}});
  const otherTemplate=await prisma.emailTemplate.create({data:{categoryId:otherCategory.id,name:"Fixture",content:"Merhaba",subject:"Fixture"}});
  const others=[];
  for(let i=0;i<2;i++){
    const a=await prisma.agency.create({data:{categoryId:otherCategory.id,companyName:"Fixture B "+i,documentNo:"fixture-b-"+i,
      contacts:{create:{email:"other-fixture-"+i+"@example.invalid"}}}});
    others.push(a.id);
  }
  now=new Date("2027-03-02T10:00:00+03:00");
  await changePause(actor.id,false);
  const second={categoryId:otherCategory.id,templateId:otherTemplate.id,ids:others,accountIds:[accounts[0]]};
  const secondPreview=await inspectSelection(prisma,second,actor.id,now);
  const secondRun=uuid();
  // Use the same service clock for creating the signed preview and approval.
  const approval=await inspectSelection(prisma,second,actor.id);
  await confirmRun(second,actor.id,secondRun,approval.signature);
  assert.equal(secondPreview.recipients.length,2);
  const badTemplate=await prisma.emailTemplate.create({data:{categoryId:otherCategory.id,name:"Legacy Fixture",content:"Merhaba",subject:"Fixture"}});
  const badRun=uuid();
  await prisma.bulkRun.create({data:{id:badRun,ownerId:actor.id,categoryId:otherCategory.id,categoryName:"Fixture B",
    templateId:badTemplate.id,templateName:"Legacy Fixture",subject:"Fixture",content:"Fixture",accountIds:[accounts[1]],createdAt:new Date(+now-3600000)}});
  await prisma.bulkJob.create({data:{runId:badRun,agencyId:others[1],categoryId:otherCategory.id,templateId:badTemplate.id,companyName:"Legacy Fixture",email:"other-fixture-1@example.invalid"}});
  const beforeSecond=recipientAttempts;
  await tick();
  await next();
  await tick();
  assert.equal(recipientAttempts,beforeSecond+1);
  assert.equal(await prisma.bulkJob.count({where:{runId:secondRun,state:"SENT",accountId:accounts[0]}}),1);
  assert.equal(await prisma.bulkJob.count({where:{runId:secondRun,state:"QUEUED"}}),1);
  assert.equal(await prisma.bulkJob.count({where:{runId:badRun,state:"QUEUED"}}),1);
  // With the new minute precision, an existing queued job waits for the
  // exact local opening minute and can never start at the closing minute.
  await prisma.bulkPolicy.update({where:{id:1},data:{startHour:10,startMinute:15,endHour:10,endMinute:16}});
  await changePause(actor.id,false);
  now=new Date("2027-03-03T10:14:59+03:00");
  const beforeMinuteWindow=recipientAttempts;
  assert.equal(await tick(),1);
  assert.equal(recipientAttempts,beforeMinuteWindow);
  now=new Date("2027-03-03T10:15:00+03:00");
  await tick();
  assert.equal(recipientAttempts,beforeMinuteWindow+1);
  assert.equal(await prisma.bulkJob.count({where:{runId:secondRun,state:"SENT"}}),2);
  now=new Date("2027-03-03T10:16:00+03:00");
  await tick();
  assert.equal(recipientAttempts,beforeMinuteWindow+1);
  const minuteTemplate=await prisma.emailTemplate.create({data:{categoryId:otherCategory.id,name:"Dakika testi",content:"Merhaba",subject:"Fixture"}});
  const minuteSelection={...second,templateId:minuteTemplate.id};
  const minutePreview=await inspectSelection(prisma,minuteSelection,actor.id,new Date("2027-03-04T10:15:00+03:00"));
  assert.equal(minutePreview.today,1);
  assert.deepEqual(minutePreview.schedule.map(s=>s.count),[1,1]);
  console.log("Dakikalı Türkiye saati penceresi: işçi ve önizleme PASS");
  await assert.rejects(MailService.sendEmail({to:"report@example.invalid",subject:"Fixture",text:"Fixture"}),/Sistem SMTP/);
  const systemId=uuid();
  await prisma.smtpAccount.create({data:{id:systemId,name:"System",fromName:"System",fromEmail:"system@example.invalid",
    host:"127.0.0.1",port:smtp.server.address().port,security:"NONE",username:"fixture-system",password:encryptSecret(randomUUID(),"smtp."+systemId),systemRole:SYSTEM_SMTP_ROLE}});
  await assert.rejects(inspectSelection(prisma,{...second,accountIds:[systemId]},actor.id));
  await MailService.sendEmail({to:"report@example.invalid",subject:"Fixture",text:"Fixture"});
  assert.equal(await prisma.smtpDelivery.count({where:{accountId:systemId,status:"SENT"}}),1);
  console.log("Category sender isolation, independent limit, stale queued run and dedicated system sender PASS");

  const { releaseTest } = require("./test-daily-report-release.cjs");
  const plan=await prisma.systemSetting.create({data:{category:"reports",key:"dailyAdminDelivery",
    value:JSON.stringify({email:"manager@example.invalid",time:"23:59"})}});
  const revision=plan.updatedAt.getTime();
  const production={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main",
    VERCEL_GIT_COMMIT_MESSAGE:"Delivery fixture [daily-report-test:"+revision+"]"};
  const beforeTest=received;
  assert.equal(await releaseTest({...production,VERCEL_ENV:"preview"}),"disabled");
  assert.equal(await releaseTest({...production,VERCEL_GIT_COMMIT_REF:"other"}),"disabled");
  assert.equal(await releaseTest({...production,VERCEL_GIT_COMMIT_MESSAGE:"normal"}),"disabled");
  assert.equal(await releaseTest({...production,VERCEL_GIT_COMMIT_MESSAGE:"[daily-report-test:"+(revision-1)+"]"}),"changed");
  assert.equal(await releaseTest({...production,VERCEL_GIT_COMMIT_MESSAGE:"[daily-report-test:"+(revision-86400001)+"]"}),"expired");
  assert.equal(received,beforeTest);
  assert.deepEqual((await Promise.all([releaseTest(production),releaseTest(production)])).sort(),["already-claimed","sent"]);
  assert.equal(await releaseTest(production),"already-claimed");
  assert.equal(received,beforeTest+1);
  assert.equal(await prisma.smtpDelivery.count({where:{accountId:systemId,recipient:"manager@example.invalid",
    subject:{startsWith:"[TEST] "},status:"SENT"}}),1);
  console.log("Single opt-in sample, registered manager only, no parallel or replay delivery PASS");

  // Keep this final scenario on the guarded, disposable bulk_test database and SMTP server.
  await prisma.bulkJob.updateMany({where:{state:{in:["DISPATCHING","QUEUED"]}},data:{state:"SKIPPED"}});
  await prisma.bulkJob.updateMany({data:{attemptedAt:new Date("2020-01-01"),finishedAt:new Date("2020-01-01")}});
  await prisma.bulkPolicy.update({where:{id:1},data:{paused:false,nextAt:null}});
  const { run: deliverPair, validate } = require("./deliver-approved-previews.cjs");
  const previewSender=uuid();
  const previewAddress="brand@example.invalid";
  const reply="manager@example.invalid";
  await prisma.smtpAccount.create({data:{id:previewSender,name:"Brand",fromName:"Brand",fromEmail:previewAddress,replyTo:reply,
    host:"127.0.0.1",port:smtp.server.address().port,security:"NONE",username:"brand",password:encryptSecret(uuid(),"smtp."+previewSender)}});
  const brand=await prisma.businessCategory.create({data:{name:"Brand",slug:"preview-brand",formType:"SHORT",smtpAccountId:previewSender}});
  const previewTemplate=await prisma.emailTemplate.create({data:{categoryId:brand.id,category:"offer_intro",name:"Delivery",
    content:'Merhaba {{companyName}} ekibi, <a href="https://www.acentemuhasebe.com/#am-demo-1804">Demo</a>',subject:"Original subject"}});
  const targets=[];
  for (const name of ["AB","CD"]) {
    const email=name.toLowerCase()+"@example.invalid";
    const a=await prisma.agency.create({data:{categoryId:brand.id,companyName:name,status:"ACTIVE",
      documentNo:"TEST-AM-20260101-"+name,contacts:{create:{email}}}});
    targets.push({id:a.id,documentNo:a.documentNo,email,name});
  }
  const previewTicket=uuid();
  const request={state:"approved",targets,categoryId:brand.id,ownerId:actor.id,templateId:previewTemplate.id,
    subject:previewTemplate.subject,templateRevision:previewTemplate.updatedAt.getTime(),accountId:previewSender,
    sender:previewAddress,fromName:"Brand",replyTo:reply,reportRevision:revision,expires:Date.now()+300000};
  await assert.rejects(validate(prisma,request,[{...targets[0],email:"other@example.invalid"}]));
  await assert.rejects(validate(prisma,request,[{...targets[0],documentNo:"normal"}]));
  await prisma.systemSetting.create({data:{category:"approved_mail_previews",key:previewTicket,value:JSON.stringify(request)}});
  const previousCount=received;
  await deliverPair(previewTicket);
  await assert.rejects(deliverPair(previewTicket));
  assert.equal(received,previousCount+2);
  const previews=await prisma.smtpDelivery.findMany({where:{accountId:previewSender},include:{mailLog:true},orderBy:{createdAt:"asc"}});
  assert.equal(previews.length,2);
  for (const [i,m] of previews.entries()) {
    assert.equal(m.recipient,targets[i].email);
    assert.equal(m.subject,request.subject);
    assert.equal(m.status,"SENT");
    assert.ok(m.mailLog.content.includes("Merhaba "+targets[i].name+" ekibi,"));
    assert.ok(m.mailLog.trackingId.startsWith("amdemo_"));
  }
  assert.ok(+previews[1].createdAt-Number(previews[0].createdAt)>=60000);
  assert.equal(await prisma.bulkJob.count({where:{state:{in:["QUEUED","DISPATCHING"]}}}),0);
  console.log("Two isolated approved samples with original subjects, distinct greetings, one-minute interval and no replay PASS");
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    smtp.close();
  });
