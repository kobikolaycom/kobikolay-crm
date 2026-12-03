// Reproduce the synthetic 03.12.2026 live CRM demo in a fresh local database.
// No real SMTP, credentials, recipients or production data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const XLSX = require("xlsx");
const url = new URL(process.env.DATABASE_URL || "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/demo_workflow_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL && !process.env.VERCEL_ENV && !process.env.CRM_BULK_RELEASE);
const db = require("../src/lib/prisma").default;
const { prepareBusiness, businessCreateData, attachBusiness } = require("../src/services/BusinessIdentityService");
const { getDashboardReport, getOperationPage } = require("../src/services/category-report");
const { createReportWorkbook } = require("../src/services/report-workbook");
const { collectDailyCategories } = require("../src/services/daily-report-data");
const { renderDailyReport } = require("../src/lib/daily-report");
const { emptyReportFilters } = require("../src/lib/report-params");
const { listCategoryAgencies } = require("../src/services/agency-list");
const { parseAgencyListParams } = require("../src/lib/agency-list-params");

const category = {id:"demo-workflow-fixture",name:"DEMO CRM TEST",slug:"demo-workflow-fixture",formType:"SHORT"};
const start = new Date("2026-12-03T00:00:00+03:00");
const end = new Date("2026-12-04T00:00:00+03:00");
const moment = new Date("2026-12-03T13:30:00+03:00");
const people = [{id:"demo-a",name:"DEMO Ayşe Yılmaz"},{id:"demo-b",name:"DEMO Emre Kaya"},{id:"demo-admin",name:"Onurhan"}];
const firms = [
  ["DEMO 01 Atlas Yazılım","Yazılım","İstanbul","OFFERED",0,"GOOD","Fiyat ve ürün sunumu olumlu; teklif bekliyor."],
  ["DEMO 02 Mavi Otel","Konaklama","Antalya","CONTACTED",1,"REACHED","Yetkiliyle görüşüldü, bilgi paylaşıldı."],
  ["DEMO 03 Çınar Lojistik","Lojistik","İstanbul","NEW",0,"NO_ANSWER","İlk arama cevapsız."],
  ["DEMO 04 Güneş Klinik","Sağlık","Ankara","INTERESTED",1,"BUSY","Yetkili meşgul, tekrar ulaşılacak."],
  ["DEMO 05 Işık Galeri","Otomotiv","İzmir",null,0,"WRONG_NUMBER","Telefon doğrulanmalı."],
  ["DEMO 06 Deniz Restoran","Restoran","İstanbul","DEMO_PLANNED",1,"NORMAL","Demo için ikinci görüşme planlandı."],
  ["DEMO 07 Kuzey Danışmanlık","Danışmanlık","Ankara","NEGATIVE",0,"BAD","Şu anda ihtiyaç bulunmadığını bildirdi."],
  ["DEMO 08 Ada Ticaret","Ticaret","İzmir","CUSTOMER",1,"GOOD","Demo satış kazanıldı."],
  ["DEMO 09 İşlem Yok","Perakende","Bursa",null,null,null,""],
];

async function run() {
  assert.equal(await db.businessCategory.count(),0,"Fresh synthetic database required");
  await db.businessCategory.create({data:category});
  await db.role.create({data:{id:"demo-role",name:"DEMO CRM Personeli",permissions:["agents:view","agents:edit"],reportAllCategories:false,reportCategoryIds:[category.id]}});
  await db.role.create({data:{id:"demo-admin-role",name:"Super Admin",permissions:["*"],reportAllCategories:true}});
  await db.user.createMany({data:people.map((person,i)=>({...person,email:person.id+"@example.test",password:"fixture-only",roleId:i===2?"demo-admin-role":"demo-role"}))});
  const members=[];
  for(const [i,[companyName,sector,province,salesStage,owner,status,note]] of firms.entries()){
    const business=prepareBusiness("SHORT",{companyName,sector,province,phone:"00000000"+String(i+1).padStart(2,"0"),email:"demo.firma"+String(i+1).padStart(2,"0")+"@example.test",address:"DEMO Test adresi "+(i+1)+" (sentetik)",authorizedPerson:"DEMO Yetkili "+(i+1)});
    const member=await db.$transaction(async tx=>{
      await tx.business.create({data:businessCreateData(business)});
      const attached=await attachBusiness(tx,business,category.id,"ACTIVE");
      await tx.agency.update({where:{id:attached.id},data:{createdAt:moment,representativeId:owner===null?null:people[owner].id,salesStage}});
      return attached.id;
    });
    members.push(member);
    if(status){
      const actor=people[owner].id;
      if(i===7)await db.activity.create({data:{agencyId:member,type:"CALL_LOG",content:"DEMO İlk aramada cevap alınamadı.",callStatus:"NO_ANSWER",creatorId:actor,assignedToId:actor,status:"COMPLETED",createdAt:new Date(+moment+1000*i)}});
      await db.activity.create({data:{agencyId:member,type:"CALL_LOG",content:note,callStatus:status,creatorId:actor,assignedToId:actor,status:"COMPLETED",createdAt:new Date(+moment+1000*i+500)}});
    }
  }
  const tasks=[
    [1,1,"2026-12-04","COMPLETED","DEMO Ulaşıldığında otomatik kapanacak takip","SELF_REMINDER"],
    [0,0,"2026-12-03","PENDING","DEMO Teklif dönüşünü bekle","SELF_REMINDER"],
    [5,1,"2026-12-02","PENDING","DEMO Gecikmiş görüşmeyi takip et","SELF_REMINDER"],
    [7,1,"2026-12-05","COMPLETED","DEMO Müşteri teslim kontrolü (manuel tamamlanacak)","SELF_REMINDER"],
    [1,1,"2026-12-04","PENDING","DEMO Manuel görev: Mavi Otel için teklif dokümanını hazırla","TASK_ASSIGNMENT"],
  ];
  await db.activity.createMany({data:tasks.map(([index,owner,date,status,content,type])=>({agencyId:members[index],type,status,content,creatorId:people[2].id,assignedToId:people[owner].id,createdAt:new Date(+moment-180000),updatedAt:moment,dueDate:new Date(date+"T00:00:00+03:00")}))});
  for(const [index,owner,content] of [[0,0,"DEMO Ayşe notu: teklif dosyasına ürün listesi eklenmeli."],[5,1,"DEMO Emre notu: ikinci görüşmede demo randevusu kesinleşecek."]]){
    await db.conversation.create({data:{agencyId:members[index],channelType:"MANUAL_NOTE",status:"RESOLVED",createdByUserId:people[owner].id,createdAt:moment,messages:{create:{content,isInternalNote:true,createdAt:moment}}}});
  }
  const dashboard=await getDashboardReport(category.id);
  assert.deepEqual(dashboard.stats,{totalAgencies:9,pendingTasks:3,sentPromotions:0,totalCalls:9});
  assert.equal(dashboard.totalOperations,16);
  for(const [type,count] of [["all",16],["CALL_LOG",9],["TASK_ASSIGNMENT",1],["SELF_REMINDER",4],["MANUAL_NOTE",2],["EMAIL",0]]){
    const filters={...emptyReportFilters,type};
    for(const period of ["all","today"]){
      const result=await getOperationPage(category.id,{...filters,period,page:1},db,50,moment);
      assert.equal(result.total,count,type+" "+period);
      assert.equal(result.rows.length,count);
      assert.ok(result.rows.every(row=>row.categoryId===category.id));
    }
    const workbook=await createReportWorkbook(db,category,"activities",filters,count,moment);
    const book=XLSX.read(workbook.bytes,{type:"array"});
    assert.equal(XLSX.utils.sheet_to_json(book.Sheets["İşlemler"],{header:1}).length,count+1);
  }
  for(const [id,count] of [[people[0].id,4],[people[1].id,5]]){
    const result=await getOperationPage(category.id,{...emptyReportFilters,type:"CALL_LOG",representativeId:id,page:1},db,50,moment);
    assert.equal(result.total,count);
  }
  const report=await collectDailyCategories(start,end);
  assert.equal(report.length,1);
  const summary=report[0];
  assert.deepEqual([summary.calls,summary.newBusinesses,summary.sent,summary.positive],[9,9,0,2]);
  assert.deepEqual(summary.staff.map(s=>[s.name,s.calls,s.sent]).sort(),[["DEMO Ayşe Yılmaz",4,0],["DEMO Emre Kaya",5,0],["Onurhan",0,0]].sort());
  assert.equal(summary.attention.waiting.length,2);
  assert.deepEqual(summary.attention.bounced,[]);
  const preview=renderDailyReport({dateLabel:"3 Aralık 2026",categories:report});
  assert.equal(preview.subject,"Günlük Rapor – 3 Aralık 2026 | 9 görüşme, 0 mail");
  assert.ok(preview.html.includes("DEMO Ayşe Yılmaz")&&preview.html.includes("Bugün işlem yok"));
  if(process.env.DEMO_REPORT_OUTPUT)fs.writeFileSync(process.env.DEMO_REPORT_OUTPUT,preview.html,"utf8");
  console.log("PASS 9 firms, 9 calls, 3 pending, 16 operations; every history type and XLSX count; daily report 9 / 9 / 0 / 2.");
  console.log(JSON.stringify({staff:summary.staff.map(s=>({name:s.name,calls:s.calls,sent:s.sent})),waiting:summary.attention.waiting,subject:preview.subject}));

  // Synthetic mail outcomes, not delivery. Three SMTP accepted records,
  // opens/clicks, a failed attempt, pending, bounce, rejection and opt-out.
  for(const [i,status,opened,clicked] of [[0,"SENT",false,false],[1,"SENT",true,false],[2,"SENT",true,true],[3,"FAILED",false,false],[4,"PENDING",false,false]]){
    await db.mailLog.create({data:{agencyId:members[i],subject:"DEMO e-posta",content:"Sentetik kayıt; posta gönderilmedi.",status,createdAt:moment,sentById:people[i%2].id,
      sentAt:status==="SENT"?moment:null,openedAt:opened?moment:null,clickedAt:clicked?moment:null,errorMessage:status==="FAILED"?"Fixture hata":null}});
  }
  await db.bulkRun.create({data:{id:"demo-mail-run",ownerId:people[0].id,categoryId:category.id,categoryName:category.name,templateId:"demo-template",templateName:"DEMO",subject:"DEMO",content:"Sentetik",accountIds:[],createdAt:moment}});
  for(const [index,state] of [[5,"BOUNCED"],[6,"REJECTED"]]){
    await db.bulkJob.create({data:{runId:"demo-mail-run",agencyId:members[index],templateId:"demo-template",categoryId:category.id,email:"demo.firma"+String(index+1).padStart(2,"0")+"@example.test",companyName:firms[index][0],state,attemptedAt:moment,finishedAt:moment}});
  }
  await db.agency.update({where:{id:members[7]},data:{isUnsubscribed:true}});
  const reportWithMail=(await collectDailyCategories(start,end))[0];
  assert.equal(reportWithMail.sent,3);
  assert.equal(reportWithMail.attention.bounced.length,2);
  const emailHistory=await getOperationPage(category.id,{...emptyReportFilters,type:"EMAIL",page:1});
  assert.equal(emailHistory.total,5);
  for(const [key,value,count] of [["mailStatus","SENT",3],["mailStatus","FAILED",1],["mailStatus","PENDING",1],["mailStatus","BOUNCED",1],["mailStatus","REJECTED",1],["mailInteraction","sent_only",1],["mailInteraction","opened",1],["mailInteraction","clicked",1],["mailInteraction","unsubscribed",1]]){
    const result=await listCategoryAgencies(parseAgencyListParams(new URLSearchParams({[key]:value}),category.id));
    assert.equal(result.total,count,key+" "+value);
  }
  console.log("PASS synthetic SMTP accepted/open/click/failed/pending/bounced/rejected/opt-out filters and daily report, zero real mail.");
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
