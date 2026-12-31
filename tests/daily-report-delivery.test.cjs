const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

function fixture(db) {
  const messages = [], queue = [], periods = [], journal = new Map();
  const state = { email: "yonetici@example.invalid", time: "00:00", revision:null, failures: [], maintenance: false };
  class MailDeliveryError extends Error { constructor(message, retrySafe) { super(message); this.retrySafe = retrySafe; }}
  let previous = Promise.resolve();
  const tx = { $queryRaw: async()=>[], systemSetting: {
    findUnique: async ({where}) => journal.get(where.category_key.key) ?? null,
    upsert: async ({create, update}) => { const row = { ...create, ...update }; journal.set(create.key, row); return row; },
  }};
  const mailer = {
    async sendEmail(args) { messages.push(args); const error = state.failures.shift(); if (error) throw error; return true; },
  };
  const service = load("services/daily-report-delivery.ts", {
    "@/lib/prisma": { default: db || { $transaction(fn) { const task = previous.then(()=>fn(tx)); previous=task.catch(()=>{}); return task; }}},
    "@vercel/queue": { send: async (topic, data, options) => { queue.push({topic,...data,...options}); }},
    "@/lib/crm-reset-maintenance": { crmResetPaused: async()=>state.maintenance },
    "@/lib/daily-report": {
      renderDailyReport: data=>({subject:data.dateLabel,html:"<p>Rapor</p>",text:"Rapor"}),
      exampleDailyReport: dateLabel=>({dateLabel,categories:[]}),
    },
    "@/lib/manager-brief": load("lib/manager-brief.ts", { "./utils": load("lib/utils.ts", {}) }),
    "./manager-brief-data": { collectManagerBrief: async (start,end) => {
      periods.push([start,end]);
      if (state.whilePreparing) await state.whilePreparing();
      return {mail:{attempted:0},demo:{newAgencies:0},total:0,assignments:[],backlog:[]};
    }},
    "./daily-report-data": { collectDailyCategories: async (start,end,previousStart)=> { periods.push(previousStart ? [start,end,previousStart] : [start,end]); if (state.whilePreparing) await state.whilePreparing(); return []; } },
    "./daily-report-settings": { getDailyReportPlan: async()=>({email:state.email,time:state.time,revision:state.revision}) },
    "./MailService": { MailDeliveryError, MailService:mailer },
  });
  return { ...service, state, periods, queue, journal, messages, MailDeliveryError };
}

const day = "2026-12-02";
const midnight = new Date("2026-12-01T21:00:00.000Z");
const clock = (seconds=0) => ()=>new Date(+midnight + seconds*1000);

test("weekly and monthly reports use completed Istanbul periods and independent duplicate protection", async t => {
  const old = process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  const f=fixture();
  const now=new Date("2026-10-31T21:00:00Z"); // Sunday, November 1 in Istanbul.
  for (const kind of ["weekly","monthly"]) {
    assert.equal((await f.schedulePeriodicReport(kind, new Date(+now-1000))).state,"not-due");
    assert.equal((await f.schedulePeriodicReport(kind, now)).state,"scheduled");
    const event=f.queue.find(item=>item.kind===kind);
    assert.equal(event.day,"2026-11-01");
    await Promise.all([f.processPeriodicReport(kind,event.day,()=>now,event.plan),f.processPeriodicReport(kind,event.day,()=>now,event.plan)]);
    assert.equal((await f.processPeriodicReport(kind,event.day,()=>now,event.plan)).state,"sent");
  }
  await f.processDailyReport("2026-11-01",()=>now);
  assert.equal(f.messages.length,3);
  assert.ok(f.messages.every(m=>m.to===f.state.email && !m.accountId && !m.categoryId));
  assert.deepEqual(f.periods.slice(0,2).map(p=>p.map(d=>d.toISOString())),[
    ["2026-10-24T21:00:00.000Z","2026-10-31T21:00:00.000Z","2026-10-17T21:00:00.000Z"],
    ["2026-09-30T21:00:00.000Z","2026-10-31T21:00:00.000Z","2026-08-31T21:00:00.000Z"],
  ]);
  const leap = f.reportDates("2028-03-01","monthly");
  assert.equal(leap.start.toISOString(),"2028-01-31T21:00:00.000Z");
  assert.equal(leap.end.toISOString(),"2028-02-29T21:00:00.000Z");
  const year=f.reportDates("2027-01-01","monthly");
  assert.equal(year.start.toISOString(),"2026-11-30T21:00:00.000Z");
  assert.equal(year.previousStart.toISOString(),"2026-10-31T21:00:00.000Z");
  assert.equal((await f.sendDailyReportTest("someone-else@example.invalid","weekly")).success,false);
  assert.equal((await f.sendDailyReportTest(undefined,"weekly")).success,true);
  assert.equal(f.messages.length,4);
  assert.equal(f.periods.length,3);
  process.env.VERCEL_ENV="preview";
  assert.equal((await f.schedulePeriodicReport("weekly",now)).state,"non-production");
  assert.equal((await f.processPeriodicReport("weekly","2026-11-01",()=>now)).state,"non-production");
  assert.equal(f.messages.length,4);
});

test("daily scheduling follows the local calendar and updated time, including two concurrent due callbacks", async t=>{
  const old = process.env.VERCEL_ENV;
  t.after(()=>{ if(old === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old; });
  process.env.VERCEL_ENV="production";
  const f=fixture();
  f.state.time="06:25";
  await f.scheduleDailyReports(midnight);
  assert.deepEqual(f.queue.map(w=>[w.day,w.delaySeconds]), [[day,23100],["2026-12-03",109500]]);
  assert.equal((await f.processDailyReport(day,clock())).state,"scheduled");
  assert.equal(f.messages.length,0);
  f.state.time="00:00";
  await Promise.all([f.processDailyReport(day,clock()),f.processDailyReport(day,clock())]);
  assert.equal(f.messages.length,1);
  assert.deepEqual(f.periods[0].map(d=>d.toISOString()),["2026-11-30T21:00:00.000Z","2026-12-01T21:00:00.000Z"]);
  assert.equal(f.messages[0].to,f.state.email);
  assert.equal((await f.processDailyReport(day,clock(300))).state,"sent");
  assert.equal(f.messages.length,1);

  const changed=fixture();
  changed.state.whilePreparing=()=>{ changed.state.email="new@example.invalid"; changed.state.time="07:00"; };
  assert.equal((await changed.processDailyReport(day,clock())).state,"scheduled");
  assert.equal(changed.messages.length,0);
  assert.equal((await changed.processDailyReport(day,clock(7*3600))).state,"sent");
  assert.equal(changed.messages[0].to,"new@example.invalid");
});

test("a known SMTP failure gets one retry; ambiguous delivery and lost claims never double-send", async t=>{
  const old = process.env.VERCEL_ENV; t.after(()=>{ if(old === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old; });
  process.env.VERCEL_ENV="production";
  const f=fixture();
  const reject = () => new f.MailDeliveryError("SMTP isteği reddedildi.",true);
  f.state.failures=[reject(),reject()];
  assert.equal((await f.processDailyReport(day,clock())).state,"retry");
  assert.ok(f.queue.some(m=>m.delaySeconds===60));
  assert.equal((await f.processDailyReport(day,clock(59))).state,"retry");
  assert.equal(f.messages.length,1);
  assert.equal((await f.processDailyReport(day,clock(60))).state,"failed");
  assert.equal((await f.processDailyReport(day,clock(400))).state,"failed");
  assert.equal(f.messages.length,2);
  assert.equal(JSON.parse(f.journal.get(day).value).errors.length,2);

  const g=fixture();
  g.state.failures=[new g.MailDeliveryError("SMTP sonucu bilinmiyor.",false)];
  assert.equal((await g.processDailyReport(day,clock())).state,"uncertain");
  assert.equal((await g.processDailyReport(day,clock(400))).state,"uncertain");
  assert.equal(g.messages.length,1);
  for (const [status, expected, count] of [["preparing","sent",1],["sending","uncertain",0]]) {
    const h=fixture();
    h.journal.set(day,{value:JSON.stringify({status,token:"old",attempts:1,timestamp:+midnight,recipient:h.state.email,errors:[]})});
    assert.equal((await h.processDailyReport(day,clock(30))).state,"in-progress");
    assert.equal((await h.processDailyReport(day,clock(200))).state,expected);
    assert.equal(h.messages.length,count);
  }
  const retry=fixture();
  retry.state.failures=[new retry.MailDeliveryError("SMTP reddi",true)];
  await retry.processDailyReport(day,clock());
  assert.equal((await retry.processDailyReport(day,clock(60))).state,"sent");
  assert.equal(retry.messages.length,2);
});

test("rescheduling a confirmed failed daily report to 23:59 allows one fresh delivery with its prior errors retained", async t=>{
  const old=process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  const f=fixture();
  f.state.failures=[new f.MailDeliveryError("Sistem SMTP hesabı atanmadı.",true),new f.MailDeliveryError("Sistem SMTP hesabı atanmadı.",true)];
  assert.equal((await f.processDailyReport(day,clock())).state,"retry");
  assert.equal((await f.processDailyReport(day,clock(60))).state,"failed");
  const stale=f.queue[0];
  const saved=clock(23*3600+30*60)();
  f.state.time="23:59";f.state.revision=saved.toISOString();
  f.queue.length=0;
  await f.scheduleDailyReports(saved);
  const event=f.queue.find(item=>item.day===day);
  assert.equal(event.delaySeconds,29*60);
  const due=23*3600+59*60;
  assert.equal((await f.processDailyReport(day,clock(due),stale.plan)).state,"superseded");
  assert.equal((await f.processDailyReport(day,clock(due-1),event.plan)).state,"scheduled");
  assert.equal(f.messages.length,2);
  // A queue callback may run after midnight. It still describes the original day.
  await Promise.all([f.processDailyReport(day,clock(due+120),event.plan),f.processDailyReport(day,clock(due+120),event.plan)]);
  assert.equal(f.messages.length,3);
  assert.equal((await f.processDailyReport(day,clock(due+300),event.plan)).state,"sent");
  assert.equal(f.messages.length,3);
  const savedRun=JSON.parse(f.journal.get(day).value);
  assert.equal(savedRun.previousAttempts,2);
  assert.equal(savedRun.attempts,1);
  assert.equal(savedRun.errors.length,2);
  assert.deepEqual(f.periods.at(-1).map(d=>d.toISOString()),["2026-12-01T21:00:00.000Z","2026-12-02T21:00:00.000Z"]);
  assert.match(f.messages.at(-1).text, /2 Aralık 2026 günü/);
  assert.doesNotMatch(f.messages.at(-1).text, /Bugün/);
});

test("the new schedule still has only two attempts and cannot reopen sent or uncertain reports", async t=>{
  const old=process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  for (const status of ["sent","uncertain","failed"]) {
    const f=fixture();
    f.journal.set(day,{value:JSON.stringify({status,token:"legacy",attempts:2,timestamp:+clock(60)(),recipient:f.state.email,errors:status==="sent"?[]:["Önceki kayıt"]})});
    const saved=clock(23*3600)();
    const due=23*3600+59*60;
    f.state.time="23:59";f.state.revision=saved.toISOString();
    await f.scheduleDailyReports(saved);
    const event=f.queue.find(item=>item.day===day);
    if(status!=="failed"){
      assert.equal((await f.processDailyReport(day,clock(due),event.plan)).state,status);
      assert.equal(f.messages.length,0);
      continue;
    }
    f.state.failures=[new f.MailDeliveryError("SMTP reddi",true),new f.MailDeliveryError("SMTP reddi",true)];
    assert.equal((await f.processDailyReport(day,clock(due),event.plan)).state,"retry");
    assert.equal((await f.processDailyReport(day,clock(due+60),event.plan)).state,"failed");
    assert.equal((await f.processDailyReport(day,clock(due+300),event.plan)).state,"failed");
    assert.equal(f.messages.length,2);
    const journal=JSON.parse(f.journal.get(day).value);
    assert.equal(journal.attempts,2);
    assert.equal(journal.previousAttempts,2);
    assert.equal(journal.errors.length,3);
  }
});

test("preview only permits an explicit test to the configured recipient, and never uses live report data", async t=>{
  const old = process.env.VERCEL_ENV; t.after(()=>{ if(old === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old; });
  process.env.VERCEL_ENV="preview";
  const f=fixture();
  await f.scheduleDailyReports(midnight);
  assert.equal((await f.processDailyReport(day,clock())).state,"non-production");
  assert.equal(f.queue.length,0);assert.equal(f.messages.length,0);
  assert.equal((await f.sendDailyReportTest("other@example.invalid")).success,false);
  await Promise.all([f.sendDailyReportTest(),f.sendDailyReportTest()]);
  assert.equal(f.periods.length,0);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].to,"yonetici@example.invalid");
  assert.match(f.messages[0].subject,/^\[TEST\]/);
  assert.match(f.messages[0].text,/Bu testteki sayılar ve görevler örnektir/);
  assert.match(f.messages[0].text,/8 tekil acente için ilk demo bağlantısı tıklaması kaydedildi/);
  f.state.maintenance=true;
  assert.equal((await f.sendDailyReportTest()).success,false);
});

test("mail transport distinguishes preparation and known rejection from ambiguous acceptance", async () => {
  const delivery={id:"local-delivery"};
  const account={id:"local-account",name:"Test",fromName:"Test",fromEmail:"from@example.invalid"};
  for (const [failAt, retrySafe, failedLog] of [
    ["account-read",true,false],["decrypt",true,true],["transport",true,true],
    ["negative-data",true,true],["uncertain-data",false,true],
  ]) {
    const updates=[];
    let smtpCalls=0;
    const { MailService, MailDeliveryError }=load("services/MailService.ts",{
      "@/lib/prisma": {default:{
        smtpAccount:{findFirst:async()=>{if(failAt==="account-read")throw Error("DB");return account;}},
        smtpDelivery:{create:async()=>delivery,update:async args=>{updates.push(args.data.status);}},
      }},
      "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>false},
      "@/lib/integrations/smtp-assignment":load("lib/integrations/smtp-assignment.ts",{}),
      "@/lib/bulk/smtp-rejection":load("lib/bulk/smtp-rejection.ts",{}),
      "./SmtpService":{
        accountPassword:()=>{if(failAt==="decrypt")throw Error("fixture decrypt"); return "fixture";},
        createMailTransport:()=>{
          if(failAt==="transport")throw Error("fixture create");
          return {close(){},sendMail:async()=>{
            smtpCalls++;
            if(failAt==="negative-data")throw Object.assign(Error("negative"),{responseCode:451,command:"DATA"});
            throw Object.assign(Error("interrupted"),{code:"ECONNRESET",command:"CONN"});
          }};
        }, smtpFailure:()=>"SMTP denemesi başarısız.",
      },
    });
    await assert.rejects(MailService.sendEmail({to:"admin@example.invalid",subject:"fixture",text:"fixture"}),
      error=>error instanceof MailDeliveryError && error.retrySafe===retrySafe);
    assert.equal(smtpCalls,["negative-data","uncertain-data"].includes(failAt)?1:0);
    assert.deepEqual(updates,failedLog?["FAILED"]:[]);
  }
});

test("a noon settings save skips the missed midnight, and superseded queue events cannot dispatch", async t => {
  const old=process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  const f=fixture();
  f.state.time="14:00";
  await f.scheduleDailyReports(midnight);
  const oldEvent=f.queue.find(w=>w.day===day);
  f.queue.length=0;
  const noon=clock(12*3600)();
  f.state.time="00:00";f.state.revision=noon.toISOString();
  await f.scheduleDailyReports(noon);
  assert.deepEqual(f.queue.map(w=>[w.day,w.delaySeconds]),[["2026-12-03",43200]]);
  assert.equal((await f.processDailyReport(day,clock(14*3600),oldEvent.plan)).state,"superseded");
  assert.equal(f.messages.length,0);
  await f.scheduleDailyReports(noon,"cron");
  assert.ok(f.queue.every(w=>w.day!=="2026-12-02"));
  const next=f.queue[0];
  assert.equal((await f.processDailyReport(next.day,clock(24*3600+120),next.plan)).state,"sent");
  const stable=fixture();
  await stable.scheduleDailyReports(clock(42*60)(),"cron");
  assert.equal(stable.queue[0].day,day);
  assert.equal(stable.queue[0].delaySeconds,0);
  assert.equal((await stable.processDailyReport(day,clock(42*60),stable.queue[0].plan)).state,"sent");
});

test("23:59 takes today's Istanbul snapshot and protects it from duplicate sends", async t => {
  const old=process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  const f=fixture();
  f.state.time="23:59";
  const due=clock(23*3600+59*60);
  await Promise.all([f.processDailyReport(day,due),f.processDailyReport(day,due)]);
  assert.equal(f.messages.length,1);
  assert.deepEqual(f.periods[0].map(d=>d.toISOString()),["2026-12-01T21:00:00.000Z","2026-12-02T20:59:00.000Z"]);
  assert.match(f.messages[0].subject,/2 Aralık 2026/);
  assert.match(f.messages[0].text,/Bugün ekip içinde yeni görev ataması olmadı/);
  assert.doesNotMatch(f.messages[0].text,/örnektir/);
});

test("evening check restores today's revised destination without replaying an old, past or duplicate report",async t=>{
  const old=process.env.VERCEL_ENV;
  t.after(()=>{if(old===undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV=old;});
  process.env.VERCEL_ENV="production";
  const f=fixture();
  f.state.time="23:59";
  const evening=clock(21*3600)(), due=clock(23*3600+59*60);
  await f.scheduleDailyReports(midnight);
  const original=f.queue[0];
  f.queue.length=0;
  f.state.revision=clock(-3600)().toISOString();
  await f.scheduleDailyReports(evening,"revision");
  assert.equal(f.queue.length,0);
  f.state.email="current@example.invalid";
  f.state.revision=clock(16*3600)().toISOString();
  await f.scheduleDailyReports(evening,"revision");
  await f.scheduleDailyReports(due(),"revision");
  assert.equal(f.queue.length,1);
  assert.equal(f.queue[0].delaySeconds,10740);
  assert.equal(f.queue[0].day,day);
  assert.notEqual(f.queue[0].plan,original.plan);
  await f.processDailyReport(day,due,original.plan);
  assert.equal(f.messages.length,0);
  await Promise.all([1,2].map(()=>f.processDailyReport(day,due,f.queue[0].plan)));
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].to,f.state.email);
});
