const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("mail opt-out links and plain-text alternative retain the recipient's opt-out path", () => {
  const {unsubscribeLinks,renderBulkText} = load("lib/bulk/email.ts", {"@/lib/utils":{"escapeHtml":s=>s}});
  const links = unsubscribeLinks("https://example.invalid","fixture-token","fixture-job");
  assert.equal(new URL(links.visible).pathname,"/unsubscribe");
  assert.equal(new URL(links.oneClick).pathname,"/api/unsubscribe");
  assert.equal(new URL(links.oneClick).searchParams.get("jobId"),"fixture-job");
  const content=renderBulkText("<p>Merhaba &amp; teşekkürler</p>",null,"Firma","sender@example.invalid",links.visible);
  assert.ok(content.includes("Merhaba & teşekkürler"));
  assert.ok(content.includes(links.visible));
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

test("early delivery failure guard is conservative for a small sample", () => {
  const {badRate} = load("lib/bulk/policy.ts",{});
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
