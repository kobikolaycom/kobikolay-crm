const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");
const utils = load("lib/utils.ts", {});
const { renderManagerBrief, sampleManagerBrief } = load("lib/manager-brief.ts", { "./utils": utils });
const demo = load("lib/demo-link.ts", {});
const date = "26 Aralık 2026";

test("manager preview is short, escaped, and clearly distinguished from a live report", () => {
  const data = sampleManagerBrief();
  data.assignments[0].content = "<script>\n" + "🙂".repeat(250);
  const report = renderManagerBrief(data, date, true, true);
  assert.match(report.subject, /8 acente için ilk demo tıklaması, 2 görev gecikti/);
  assert.match(report.text, /^Murat Bey, Onur Bey merhabalar,/);
  assert.match(report.text, /120 acenteye/);
  assert.match(report.text, /117 acente/);
  assert.match(report.text, /3 e-posta geri döndü/);
  assert.match(report.text, /42 acente için açılma kaydı var/);
  assert.match(report.text, /Deniz → Ece · Açık\n<script> 🙂/);
  assert.match(report.text, /Ece → Deniz · Tamamlandı/);
  assert.match(report.text, /5 görev açık kaldı/);
  assert.match(report.text, /sayılar ve görevler örnektir/);
  assert.match(report.html, /&lt;script&gt;/);
  assert.doesNotMatch(report.html, /<script>|�/);
  assert.ok(!report.text.includes("🙂".repeat(201)));
});

test("quiet days, unknown deliveries, cancellations and unmeasured clicks are explicit", () => {
  const data = { ...sampleManagerBrief(), mail:{attempted:0}, demo:{newAgencies:0}, total:0, assignments:[], backlog:[] };
  const quiet = renderManagerBrief(data, date, true);
  assert.match(quiet.text, /göndermedik/);
  assert.match(quiet.text, /yeni görev ataması olmadı/);
  assert.match(quiet.text, /açık görev kalmadı/);
  assert.doesNotMatch(quiet.text, /kapatmanızı|örnektir|tekil acente için ilk demo bağlantısı tıklaması kaydedildi/);
  const more = sampleManagerBrief();
  Object.assign(more.mail,{accepted:1, untracked:1, opened:0, rejected:2, uncertain:1, attempted:7});
  more.demo.newAgencies=0;
  more.cancelled=1;
  more.assignments[0].status="CANCELLED";
  more.total=10;
  const result = renderManagerBrief(more, date, false);
  assert.match(result.text, /2 gönderim reddedildi/);
  assert.match(result.text, /sonucu henüz doğrulanamadı/);
  assert.match(result.text, /takipli demo bağlantısı doğrulanamadı/);
  assert.doesNotMatch(result.text, /Bugün|henüz tıklanmadı|0 acente demo/);
  assert.match(result.text, /1 görev iptal edildi, 8 görev açık/);
  assert.match(result.text, /Diğer 8 görevin/);
});

test("no sends does not hide newly recorded demo clicks in either body or subject", () => {
  const data = { ...sampleManagerBrief(), mail:{attempted:0}, demo:{newAgencies:2},
    total:0, completed:0, cancelled:0, assignments:[], backlog:[] };
  const report = renderManagerBrief(data, date, true);
  assert.match(report.subject, /2 acente için ilk demo tıklaması/);
  for (const body of [report.text,report.html]) {
    assert.match(body,/tanıtım e-postası göndermedik/);
    assert.match(body,/2 tekil acente için ilk demo bağlantısı tıklaması kaydedildi/);
    assert.match(body,/Güvenlik taramaları/);
    assert.match(body,/doğrulanmış demo talebi değildir/);
  }
});

test("only the exact demo CTA is rewritten, tokens are unique and destinations cannot be overridden", async t => {
  const base = "https://crm.example.invalid";
  const target = demo.demoDestination;
  const other = '<a href="' + target + '-other">A</a><a href="https://example.invalid">B</a>';
  const main = '<a style="color:red" href="' + target + '">Demo</a>';
  const body = other + main + main;
  const link = demo.trackDemoLink(body, base);
  assert.ok(link.html.startsWith(other));
  assert.equal(link.html.split("type=demo&amp;tid=").length, 3);
  assert.ok(!link.textUrl.includes("&amp;"));
  assert.notEqual(demo.trackDemoLink(body, base).trackingId, link.trackingId);
  assert.equal(demo.trackDemoLink(other, base).trackingId, undefined);
  const writes = [];
  let fail = false;
  t.mock.method(console,"error",()=>{});
  const { GET } = load("app/api/track/route.ts", {
    "@/lib/utils":utils, "@/lib/demo-link":demo,
    "@/lib/prisma":{default:{mailLog:{updateMany:async args=>{if(fail)throw Error("offline");writes.push(args);}}}},
  });
  const get=url=>GET(new Request(url));
  assert.equal((await get(link.textUrl+"&url=https://example.invalid/")).status,400);
  assert.equal((await get(link.textUrl.replace("type=demo","type=click"))).status,400);
  assert.equal((await get(link.textUrl.replace(link.trackingId,"old"))).status,400);
  assert.equal(writes.length,0);
  const response=await get(link.textUrl);
  assert.equal(response.status,302);
  assert.equal(response.headers.get("location"),target);
  assert.deepEqual(writes.map(w=>w.where),[
    {trackingId:link.trackingId,clickedAt:null}, {trackingId:link.trackingId,openedAt:null},
  ]);
  fail=true;
  assert.equal((await get(link.textUrl)).headers.get("location"),target);
});
