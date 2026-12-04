const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-module.cjs");
const renderer=load("lib/activity-notification.ts",{"./agency-labels":load("lib/agency-labels.ts",{}),"./utils":load("lib/utils.ts",{})});

test("internal notifications show Turkish task/call details, escape HTML, and omit any client-supplied URL",()=>{
  const base={agencyId:"fixture-1",companyName:"Şeker & <Firma>\r\n",categoryName:"Otel",creatorName:"Atayan",assigneeName:"Atanan",actorName:"Tamamlayan",content:"Açıklama\n<script>not</script>",completionNote:"İş tamamlandı",callStatus:"BUSY",dueDate:new Date("2026-12-05T00:00:00Z"),occurredAt:new Date("2026-12-04T10:00:00Z")};
  for(const kind of ["TASK_ASSIGNED","TASK_COMPLETED","CALL_RECORDED"]){
    const mail=renderer.renderActivityNotification({...base,kind});
    assert.ok(mail.html.includes("&lt;script&gt;not&lt;/script&gt;"));
    assert.ok(!mail.html.includes("<script>"));
    assert.ok(mail.text.includes(base.content));
    assert.ok(!/[\r\n]/.test(mail.subject));
    assert.ok(mail.html.includes("/agents/fixture-1"));
    if(kind==="TASK_COMPLETED")assert.match(mail.text,/Tamamlama notu:\nİş tamamlandı/);
    if(kind==="CALL_RECORDED")assert.match(mail.text,/Görüşme sonucu: Meşgul/);
    if(kind==="TASK_ASSIGNED")assert.match(mail.text,/Görevi atayan: Atayan/);
  }
  for(const invalid of ["a@example.invalid,b@example.invalid","a@example.invalid\r\nb@example.invalid","<a@example.invalid>","not-an-email",null])assert.equal(renderer.notificationEmail(invalid),null);
});

test("queue callback accepts only an opaque stored notification ID; requeues only its returned delay",async()=>{
  const calls=[];
  const {POST}=load("app/api/activity-notifications/deliver/route.ts",{
    "@vercel/queue":{handleCallback:fn=>fn},
    "@/services/activity-notifications":{processActivityNotification:async id=>{calls.push(["process",id]);return 60;},queueActivityNotification:async(id,delay)=>calls.push(["retry",id,delay])},
  });
  await POST({id:"bad@mail.example.invalid",recipient:"other@example.invalid"});
  await POST({id:"fixture-123",recipient:"other@example.invalid",html:"ignored"});
  assert.deepEqual(calls,[["process","fixture-123"],["retry","fixture-123",60]]);
});
