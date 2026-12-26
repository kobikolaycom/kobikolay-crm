const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-module.cjs");

test("mail click tracking retains approved navigation when recording is unavailable", async (t) => {
  t.mock.method(console,"error",()=>{});
  const {GET}=load("app/api/track/route.ts",{
    "@/lib/prisma":{default:{mailLog:{updateMany:async()=>{throw Error("offline");}}}},
    "@/lib/utils":{isCrmOrigin:origin=>origin==="https://app.example.invalid"},
    "@/lib/demo-link":load("lib/demo-link.ts",{}),
  });
  const make=to=>new Request("https://app.example.invalid/api/track?"+new URLSearchParams({tid:"fixture",type:"click",url:to}));
  const trusted=await GET(make("https://app.example.invalid/dashboard"));
  assert.equal(trusted.status,302);
  assert.equal(trusted.headers.get("location"),"https://app.example.invalid/dashboard");
  assert.equal((await GET(make("https://unapproved.example.invalid/"))).status,400);
  const pixel=await GET(new Request("https://app.example.invalid/api/track?tid=fixture&type=open"));
  assert.equal(pixel.headers.get("content-type"),"image/gif");
  assert.match(pixel.headers.get("cache-control"),/no-store/);
});

test("legacy mailing cancellation rechecks current permissions and passes category scope", async()=>{
  let access=null;
  const called=[];
  const {POST}=load("app/api/mailings/route.ts",{
    "@/auth":{auth:async()=>({user:{id:"fixture"}})},
    "@/lib/agency-access":{agencyActor:async()=>access},
    "@/lib/prisma":{default:{}},
    "@/lib/crm-reset-maintenance":{crmResetPaused:async()=>false},
    "@/services/EmailTemplateService":{},
    "@/services/SmtpService":{},
    "@/services/BulkMailing":{},
    "@/services/MailingService":{ MailingError:class extends Error{},decideMailing:async(...args)=>{called.push(args);return {status:"CANCELLED"};} },
  });
  const req=()=>new Request("https://example.invalid/api/mailings",{method:"POST",body:JSON.stringify({action:"cancel",id:"fixture-run"})});
  assert.equal((await POST(req())).status,403);
  access={canView:true,canMail:false,allowedCategoryIds:["fixture-category"]};
  assert.equal((await POST(req())).status,403);
  access.canMail=true;
  assert.equal((await POST(req())).status,200);
  assert.deepEqual(called,[["fixture-run","fixture",["fixture-category"]]]);
});
