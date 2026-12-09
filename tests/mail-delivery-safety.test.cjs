const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("mail header is category brand-specific, independent of a shared SMTP sender",()=>{
  const {categoryMailBrand,normalizeMailBrand}=load("lib/category-mail-brand.ts",{});
  const {renderBulkEmail}=load("lib/bulk/email.ts",{"@/lib/utils":load("lib/utils.ts",{})});
  const cases=[
    ["Acente Muhasebe TR",null,"acentemuhasebe.com"],
    ["Acente Yazılım TR",null,"acenteyazilim.com"],
    ["Kobi Seyahat B2B TR",null,"kobiseyahat.com"],
    ["Kobi Seyahat Corp TR",null,"kobiseyahat.com"],
    ["Kobi Kolay Yazılım TR",null,"kobikolay.com"],
    ["Özel kategori","marka.example","marka.example"],
  ];
  for(const [name,mailBrand,domain] of cases){
    const brand=categoryMailBrand({name,mailBrand});
    assert.deepEqual(brand,{title:domain,href:"https://"+domain});
    const html=renderBulkEmail("Merhaba","Ortak SMTP","sender@example.invalid","https://example.invalid/unsubscribe",brand);
    const heading=html.split("<!-- Body -->")[0];
    assert.ok(heading.includes(`href="https://${domain}"`));
    assert.ok(heading.includes(`>${domain}</a>`));
    assert.doesNotMatch(heading,/KobiKolay B2B|Dijital Altyapı Çözümleri|Ortak SMTP/);
    assert.ok(html.includes("KOBİ KOLAY YAZILIM LİMİTED ŞİRKETİ"));
    assert.ok(html.includes("https://example.invalid/unsubscribe"));
  }
  const unknown=categoryMailBrand({name:"Özel & <Kategori>"});
  assert.equal(unknown.href,null);
  const html=renderBulkEmail("Merhaba","Ortak SMTP","sender@example.invalid","https://example.invalid/unsubscribe",unknown);
  assert.ok(html.includes("Özel &amp; &lt;Kategori&gt;"));
  for(const invalid of ["javascript:alert(1)","https://marka.com/yol","marka.com@other.com","marka.com\nother.com","127.0.0.1"])assert.equal(normalizeMailBrand(invalid),null);
});

test("mail opt-out links and plain-text alternative retain the recipient's opt-out path", () => {
  const {unsubscribeLinks,renderBulkText} = load("lib/bulk/email.ts", {"@/lib/utils":{"escapeHtml":s=>s}});
  const links = unsubscribeLinks("https://example.invalid","fixture-token","fixture-job");
  assert.equal(new URL(links.visible).pathname,"/unsubscribe");
  assert.equal(new URL(links.oneClick).pathname,"/api/unsubscribe");
  assert.equal(new URL(links.oneClick).searchParams.get("jobId"),"fixture-job");
  const content=renderBulkText("<p>Merhaba &amp; teşekkürler</p>","Firma","sender@example.invalid",links.visible);
  assert.ok(content.includes("Merhaba & teşekkürler"));
  assert.ok(content.includes(links.visible));
});

test("the template alone controls the opening greeting in both email formats", () => {
  const utils = load("lib/utils.ts", {});
  const {EmailTemplateService} = load("services/EmailTemplateService.ts", {
    "@/lib/prisma": { default: {} }, "@/lib/utils": utils,
  });
  const {renderBulkText,renderBulkEmail,unsubscribeLinks} = load("lib/bulk/email.ts", {"@/lib/utils":utils});
  const links = unsubscribeLinks("https://example.invalid","fixture-token","fixture-job");
  const agency = { companyName: "Örnek & Turizm", authorizedPerson: "Örnek Yetkili", documentNo: "42", unsubscribeToken: "fixture-token" };
  for (const source of [
    "Merhaba {{companyName}} Ekibi,\n\nTanıtım metni.",
    "<p>Merhaba {{companyName}} Ekibi,</p><p>Tanıtım metni.</p>",
  ]) {
    const body = EmailTemplateService.parseTemplate(source,agency);
    const html = renderBulkEmail(body,"Firma","sender@example.invalid",links.visible);
    const plain = renderBulkText(body,"Firma","sender@example.invalid",links.visible);
    assert.ok(plain.startsWith("Merhaba Örnek & Turizm Ekibi,"));
    assert.match(html, /<!-- Body -->[\s\S]*?Merhaba Örnek &amp; Turizm Ekibi,/);
    for (const result of [html,plain]) {
      assert.equal(result.match(/Merhaba /g)?.length,1);
      assert.doesNotMatch(result,/Sayın Yetkili|Sayın Örnek Yetkili|\{\{companyName\}\}/);
      assert.ok(result.includes("sender@example.invalid"));
    }
    assert.ok(plain.includes(links.visible));
    assert.ok(html.includes(utils.escapeHtml(links.visible)));
  }
  assert.ok(renderBulkText("Doğrudan içerik","Firma","sender@example.invalid",links.visible).startsWith("Doğrudan içerik"));
});

test("marketing messages carry standard opt-out headers; internal reports do not", async () => {
  const sent=[];
  const account={id:"fixture",name:"Fixture",fromEmail:"sender@example.invalid",fromName:"Fixture"};
  const {MailService}=load("services/MailService.ts",{
    "@/lib/prisma":{default:{smtpAccount:{findFirst:async()=>account},smtpDelivery:{create:async()=>({id:"delivery"}),update:async()=>{}}}},
    "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>false},
    "@/lib/integrations/smtp-assignment":load("lib/integrations/smtp-assignment.ts",{}),
    "./SmtpService":{accountPassword:()=>undefined,createMailTransport:()=>({sendMail:async mail=>sent.push(mail),close(){}})},
  });
  const url="https://example.invalid/api/unsubscribe?token=fixture-token&jobId=fixture-job";
  await MailService.sendEmail({to:"recipient@example.invalid",subject:"Fixture",text:"Fixture",unsubscribeUrl:url,categoryId:"fixture-category"});
  assert.deepEqual(sent[0].headers,{"List-Unsubscribe":"<"+url+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"});
  await MailService.sendEmail({to:"admin@example.invalid",subject:"Fixture",text:"Fixture"});
  assert.equal(sent[1].headers,undefined);
});

test("subject substitutions preserve literal company names while the HTML body escapes them", () => {
  const {EmailTemplateService} = load("services/EmailTemplateService.ts", {
    "@/lib/prisma": { default: {} }, "@/lib/utils": load("lib/utils.ts", {}),
  });
  const agency = {companyName: "A&B $& <Tur> {{authorizedPerson}}", authorizedPerson: "O'Brien"};
  const template = "{{companyName}} / {{authorizedPerson}}";
  assert.equal(EmailTemplateService.parseTemplate(template, agency, "subject"),
    "A&B $& <Tur> {{authorizedPerson}} / O'Brien");
  assert.equal(EmailTemplateService.parseTemplate(template, agency),
    "A&amp;B $&amp; &lt;Tur&gt; {{authorizedPerson}} / O&#039;Brien");
});

test("bulk suppression distinguishes bad recipients and spam from other SMTP rejections", async () => {
  let reply;
  const {MailService} = load("services/MailService.ts", {
    "@/lib/prisma": {default: {smtpAccount: {findFirst: async () => ({id:"fixture"})},
      smtpDelivery: {create: async () => ({id:"delivery"}), update: async () => {}}}},
    "@/lib/crm-reset-maintenance": {crmResetPaused: async () => false},
    "@/lib/integrations/smtp-assignment": load("lib/integrations/smtp-assignment.ts", {}),
    "./SmtpService": {accountPassword: () => "fixture", smtpFailure: () => "SMTP rejected",
      createMailTransport: () => ({sendMail: async () => {throw reply;}, close() {}})},
  });
  for (const [command, code, response, suppress] of [
    ["DATA", 552, "552 5.3.4 Message too large", false],
    ["RCPT TO", 550, "550 5.1.8 Bad sender's system address", false],
    ["RCPT TO", 550, "550 5.1.1 Bad destination mailbox address", true],
    ["RCPT TO", 550, "550 No such user", true],
    ["RCPT TO", 451, "451 4.2.0 Temporary mailbox failure", false],
    ["RCPT TO", 550, "550 5.7.1 spam", true],
  ]) {
    reply = Object.assign(new Error(response), {command, responseCode:code, response});
    await assert.rejects(MailService.sendEmail({to:"recipient@example.invalid", subject:"Fixture"}),
      error => error.suppressRecipient === suppress && error.retrySafe === true, response);
  }
});

test("early delivery failure guard is conservative for a small sample", () => {
  const {badRate} = load("lib/bulk/policy.ts",{"./window":load("lib/bulk/window.ts",{})});
  const states = (sent,failed) => [...Array(sent).fill({state:"SENT"}),...Array(failed).fill({state:"BOUNCED"})];
  assert.equal(badRate(states(5,1)),false);
  assert.equal(badRate(states(9,1)),true);
  assert.equal(badRate(states(19,1)),false);
  assert.equal(badRate(states(47,3)),true);
  assert.equal(badRate(states(50,0)),false);
});

test("production SMTP transport refuses unencrypted connections before contacting the server", async t => {
  const previous=process.env.VERCEL_ENV;
  t.after(()=>{if(previous===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=previous;});
  process.env.VERCEL_ENV="production";
  let transports=0;
  const {createMailTransport} = load("services/SmtpService.ts",{
    "nodemailer":{default:{createTransport:()=>{transports++;return {};}}},
    "@/lib/prisma":{default:{}},
    "@/lib/integrations/crypto.cjs":{},
    "@/lib/integrations/fields":{},
    "@/lib/integrations/smtp-assignment":load("lib/integrations/smtp-assignment.ts",{}),
  });
  assert.throws(()=>createMailTransport({security:"NONE"}),/requires encryption/);
  assert.equal(transports,0);
  createMailTransport({security:"STARTTLS"});
  assert.equal(transports,1);
});
