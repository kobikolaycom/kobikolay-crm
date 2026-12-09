// Local regression only. Phase "seed" starts from the preceding schema;
// phase "api" exercises a locally running Next server using synthetic records.
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {PrismaClient,Prisma}=require("@prisma/client");
const bcrypt=require("bcryptjs");
const XLSX=require("xlsx");
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/agency_workspace_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL&&!process.env.VERCEL_ENV&&!process.env.CRM_BULK_RELEASE);
const db=new PrismaClient({datasourceUrl:url.href});
const base=new URL(process.env.WORKSPACE_TEST_BASE||"http://127.0.0.1:3303");
assert.equal(base.hostname,"127.0.0.1");
const password="workspace-local-fixture-password";
const A="fixture-a",B="fixture-b",C="fixture-c",ADMIN="fixture-admin",REP="fixture-rep";

async function seed(){
  const [empty]=await db.$queryRaw`SELECT count(*)::int AS n FROM agencies`;
  assert.equal(empty.n,0,"Seed requires a fresh database with the preceding CRM schema.");
  const hash=bcrypt.hashSync(password,10);
  await db.$executeRaw`INSERT INTO roles(id,name,permissions,report_all_categories,report_category_ids,updated_at) VALUES
    ('role-admin','Super Admin',ARRAY['*'],true,ARRAY[]::text[],now()),
    ('role-rep','Representative',ARRAY['agents:view','agents:edit','agents:export','campaigns:manage'],true,ARRAY[]::text[],now()),
    ('role-restricted','Restricted',ARRAY['agents:view','agents:edit','agents:export'],false,ARRAY[${B}],now())`;
  await db.$executeRaw`INSERT INTO users(id,name,email,password_hash,role_id,updated_at) VALUES
    (${ADMIN},'Fixture Admin','admin@example.test',${hash},'role-admin',now()),
    (${REP},'Fixture Temsilci','rep@example.test',${hash},'role-rep',now()),
    ('fixture-restricted','Fixture Restricted','restricted@example.test',${hash},'role-restricted',now())`;
  await db.$executeRaw`INSERT INTO business_categories(id,name,slug,form_type,sort_order,updated_at) VALUES
    (${A},'Acente Yazılım Fixture','fixture-a','SHORT',1,now()),
    (${B},'Acente Muhasebe Fixture','fixture-b','SHORT',2,now()),
    (${C},'Seyahat Fixture','fixture-c','TRAVEL_AGENCY',3,now())`;
  await db.$executeRaw`INSERT INTO agencies(id,company_name,document_no,category_id,sector,representative_id,status,updated_at) VALUES
    ('legacy-a','Legacy Ortak','900001',${A},'Turizm',${REP},'ACTIVE',now()),
    ('legacy-b','Legacy Ortak','900001',${B},'Turizm',NULL,'PASSIVE',now()),
    ('conflict-a','Legacy Çakışma A','900002',${A},'Turizm',NULL,'ACTIVE',now()),
    ('conflict-b','Legacy Çakışma B','900002',${B},'Turizm',NULL,'ACTIVE',now()),
    ('legacy-orphan','Legacy Kategorisiz','900003',NULL,NULL,NULL,'PASSIVE',now())`;
  await db.$executeRaw`INSERT INTO contacts(id,agency_id,phone,email,address,province,district,updated_at) VALUES
    ('legacy-ca','legacy-a','02121110000','legacy@example.test','Ortak adres','İstanbul','Şişli',now()),
    ('legacy-cb','legacy-b','02121110000','legacy@example.test','Ortak adres','İstanbul','Şişli',now()),
    ('conflict-ca','conflict-a','02121110001','a@example.test','A adres','İstanbul','Şişli',now()),
    ('conflict-cb','conflict-b','02121110002','b@example.test','B adres','Ankara','Çankaya',now())`;
  await db.$executeRaw`INSERT INTO activities(id,agency_id,type,content,creator_id,assigned_to_id,status,call_status,updated_at)
    VALUES ('legacy-call','legacy-a','CALL_LOG','Eski görüşme',${REP},${REP},'COMPLETED','NO_ANSWER',now())`;
  for(let i=0;i<2;i++)execFileSync("node_modules/.bin/prisma",["db","execute","--schema","prisma/schema.prisma","--file","prisma/migrations/20261201_business_workspace/migration.sql"],{stdio:"inherit"});
  const legacy=await db.agency.findMany({where:{id:{in:["legacy-a","legacy-b","conflict-a","conflict-b","legacy-orphan"]}},include:{contacts:true,activities:true}});
  const byId=new Map(legacy.map(row=>[row.id,row]));
  assert.equal(legacy.length,5);
  assert.equal(await db.business.count(),4);
  assert.equal(byId.get("legacy-a").businessId,byId.get("legacy-b").businessId);
  assert.notEqual(byId.get("conflict-a").businessId,byId.get("conflict-b").businessId);
  assert.equal(byId.get("legacy-a").representativeId,REP);
  assert.equal(byId.get("legacy-a").contacts[0].id,"legacy-ca");
  assert.equal(byId.get("legacy-a").activities[0].id,"legacy-call");
  assert.ok(legacy.every(row=>row.salesStage===null));
  console.log("PASS migration: duplicate exact identity linked, conflicts separate, IDs/history preserved, repeatable.");
  await db.bulkPolicy.create({data:{id:1}});
  await db.$executeRaw`INSERT INTO businesses(id,company_name,document_no,sector,contacts,match_key)
    SELECT 'perf-b-'||i, 'Kapasite Firma '||lpad(i::text,5,'0'),
      'CAP-'||i, CASE WHEN i%2=0 THEN 'Lojistik' ELSE 'Sağlık' END,
      jsonb_build_array(jsonb_build_object('phone','0212'||lpad(i::text,7,'0'),'email','capacity'||i||'@example.test',
       'address','Fixture adres','province',CASE WHEN i%3=0 THEN 'İstanbul' ELSE 'Ankara' END,'district',NULL)),
      'Kapasite Firma '||lpad(i::text,5,'0')||chr(31)||'capacity'||i||'@example.test'||chr(31)||'0212'||lpad(i::text,7,'0')
    FROM generate_series(1,15025) i`;
  await db.$executeRaw`INSERT INTO agencies(id,business_id,company_name,document_no,category_id,sector,representative_id,sales_stage,unsubscribe_token,updated_at)
    SELECT 'perf-a-'||i,'perf-b-'||i,'Kapasite Firma '||lpad(i::text,5,'0'),'CAP-'||i,${A},
      CASE WHEN i%2=0 THEN 'Lojistik' ELSE 'Sağlık' END,CASE WHEN i%5=0 THEN ${REP} ELSE NULL END,
      CASE WHEN i%5=0 THEN 'INTERESTED'::"SalesStage" ELSE 'NEW'::"SalesStage" END,'fixture-token-'||i,now()
      FROM generate_series(1,15025) i`;
  await db.$executeRaw`INSERT INTO contacts(id,agency_id,phone,email,address,province,updated_at)
    SELECT 'perf-c-'||i,'perf-a-'||i,'0212'||lpad(i::text,7,'0'),'capacity'||i||'@example.test','Fixture adres',
      CASE WHEN i%3=0 THEN 'İstanbul' ELSE 'Ankara' END,now() FROM generate_series(1,15025) i`;
  await db.$executeRawUnsafe("ANALYZE");
  assert.equal(await db.agency.count({where:{categoryId:A}}),15027);
  console.log("Fixture: 15,025 synthetic firms plus legacy records; no real SMTP configured.");
}

async function login(email){
  const cookies=new Map();
  async function request(path,options={}){
    const response=await fetch(new URL(path,base),{...options,redirect:"manual",headers:{...options.headers,cookie:[...cookies].map(([key,value])=>key+"="+value).join("; ")}});
    for(const cookie of response.headers.getSetCookie()){const first=cookie.split(";")[0],i=first.indexOf("=");cookies.set(first.slice(0,i),first.slice(i+1));}
    return response;
  }
  const {csrfToken}=await (await request("/api/auth/csrf")).json();
  await request("/api/auth/callback/credentials",{method:"POST",body:new URLSearchParams({csrfToken,email,password,callbackUrl:new URL("/agents",base).href})});
  const session=await (await request("/api/auth/session")).json();
  assert.equal(session.user.email,email);
  return request;
}
async function json(response,status=200){
  const raw=await response.text();
  assert.equal(response.status,status,raw.slice(0,500));
  return JSON.parse(raw);
}
const shortHeaders=["İşletme adı *","Adres","Telefon *","E-posta *","Yetkili kişi adı","Sektör","İl"];
const workbook=rows=>{const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),"Veri");return XLSX.write(book,{type:"buffer",bookType:"xlsx"});};
const file=workbook([shortHeaders,
  ["ÖRNEK Atlanır","","02121234567","sample@example.test","","",""],
  ["Şeker Çığ Firması","Ortak adres","02121234568","seker@example.test","Işıl Şeker","Sağlık","İstanbul"],
  ["Özgür Firma","Adres","02121234569","ozgur@example.test","Çağrı Duru","Lojistik","İzmir"],
  ["Şeker Çığ Firması","Ortak adres","02121234568","seker@example.test","Işıl Şeker","Sağlık","İstanbul"],
  ["Hatalı Firma","","","","","",""],
]);

async function verifyDocumentSort() {
  const {listCategoryAgencies,exportCategoryAgencies}=require("../src/services/agency-list");
  const {id:categoryId}=await db.businessCategory.create({data:{
    name:"Sıralama Fixture",slug:"sort-"+require("node:crypto").randomUUID(),formType:"TRAVEL_AGENCY",
  }});
  try {
    const numbers=["0","0002","2",...Array.from({length:24},(_,i)=>String(i+3)),"100","9999999999999999999999999"];
    const legacy=["A-4","B-2"], missing=["","MANUAL-0","AUTO-0"];
    const docs=[...numbers,...legacy,...missing];
    const rowId=(i)=>categoryId+"-"+String(i).padStart(2,"0");
    await db.agency.createMany({data:docs.map((documentNo,i)=>({
      categoryId,id:rowId(i),documentNo,companyName:"Sıralama "+(docs.length-i),
    }))});
    for (const sortOrder of ["asc","desc"]) {
      const filter={categoryId,sortBy:"documentNo",sortOrder,search:"Sıralama",take:25};
      // Equal numeric values keep their stable row IDs in both directions.
      const descending=[...numbers.slice(3).reverse(),"0002","2","0",...legacy.toReversed(),...missing];
      const expected=(sortOrder==="asc"?docs:descending).map(doc=>rowId(docs.indexOf(doc)));
      const pages=await Promise.all([1,2].map(page=>listCategoryAgencies({...filter,page})));
      assert.deepEqual(pages.flatMap(page=>page.data.map(row=>row.id)),expected);
      const exported=await exportCategoryAgencies(filter);
      assert.deepEqual(exported.map(row=>row.id),expected);
      assert.equal(exported.find(row=>row.id===rowId(1)).documentNo,"0002");
    }
  } finally {
    await db.agency.deleteMany({where:{categoryId}});
    await db.businessCategory.delete({where:{id:categoryId}});
  }
}

async function api(){
  await verifyDocumentSort();
  const req=await login("admin@example.test");
  const post=(body,status=200)=>req("/api/agencies/workspace",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(r=>json(r,status));
  async function upload(categoryId,bytes=file,action="preview",signature="",status=200){
    const body=new FormData();body.set("action",action);body.set("file",new Blob([bytes]),"fixture.xlsx");body.set("categoryId",categoryId);if(signature)body.set("signature",signature);
    return json(await req("/api/agencies/import",{method:"POST",body}),status);
  }
  const countBefore=await db.business.count();
  const preview=await upload(A);
  assert.deepEqual([preview.createdBusinesses,preview.linkedBusinesses,preview.existingBusinesses,preview.errors,preview.examplesSkipped],[2,0,1,1,1]);
  assert.equal(await db.business.count(),countBefore);
  await upload(A,file,"commit","bad",409);
  const first=await upload(A,file,"commit",preview.signature);
  assert.equal(first.created,2);
  const secondPreview=await upload(B);
  assert.equal(secondPreview.createdBusinesses,0);assert.equal(secondPreview.linkedBusinesses,2);
  const second=await upload(B,file,"commit",secondPreview.signature);
  assert.equal(second.created,2);
  assert.equal(await db.business.count(),countBefore+2);
  const repeat=await upload(B);
  assert.equal(repeat.created,0);assert.equal(repeat.existingBusinesses,3);
  assert.equal((await upload(B,file,"commit",repeat.signature)).created,0);
  await upload(A,workbook([shortHeaders.slice(0,-2)]),"preview","",400);
  const template=await req("/api/agencies/import/template?categoryId="+C);
  assert.equal(template.status,200);
  const travelBook=XLSX.read(Buffer.from(await template.arrayBuffer()));
  assert.equal(XLSX.utils.sheet_to_json(travelBook.Sheets.Veri,{header:1})[0][1],"TÜRSAB / Belge No *");
  const shared=await db.business.findFirstOrThrow({where:{companyName:"Şeker Çığ Firması"},include:{memberships:true}});
  const a=shared.memberships.find(m=>m.categoryId===A),b=shared.memberships.find(m=>m.categoryId===B);
  assert.ok(a&&b&&a.id!==b.id);
  assert.notEqual(a.unsubscribeToken,b.unsubscribeToken);
  await post({action:"assign",categoryId:A,agencyId:a.id,value:REP});
  await post({action:"stage",categoryId:A,agencyId:a.id,value:"OFFERED"});
  await post({action:"note",categoryId:A,agencyId:a.id,content:"A kategorisine özel not"});
  await post({action:"call",categoryId:A,agencyId:a.id,callStatus:"NO_ANSWER",content:"Fixture görüşme"});
  await post({action:"followup",categoryId:A,agencyId:a.id,date:"2026-12-15",content:"Teklifi takip et",assignedToId:REP});
  const details=categoryId=>req("/api/agencies/workspace?"+new URLSearchParams({businessId:shared.id,categoryId})).then(r=>json(r));
  const da=await details(A),dbb=await details(B);
  assert.equal(da.process.salesStage,"OFFERED");assert.equal(da.process.representativeId,REP);
  assert.equal(da.process.notes.length,1);assert.equal(da.process.activities.length,2);assert.equal(da.process.pending.content,"Teklifi takip et");
  assert.equal(dbb.process.salesStage,"NEW");assert.equal(dbb.process.representativeId,null);
  assert.equal(dbb.process.notes.length,0);assert.equal(dbb.process.activities.length,0);
  const changes={companyName:shared.companyName,phone:"02121239999",email:"seker@example.test",address:"Güncel adres",authorizedPerson:"Işıl Güncel",sector:"Sağlık",province:"İstanbul"};
  await post({action:"update",businessId:shared.id,categoryId:A,agencyId:a.id,version:da.version,values:changes});
  const after=await details(B);assert.equal(after.common.authorizedPerson,"Işıl Güncel");assert.equal(after.common.contacts[0].phone,"02121239999");
  assert.equal((await db.contact.findFirstOrThrow({where:{agencyId:b.id}})).phone,"02121239999");
  await post({action:"update",businessId:shared.id,categoryId:A,agencyId:a.id,version:da.version,values:changes},409);
  console.log("PASS Excel preview/commit/repeat, shared master and category-scoped representative, stage, notes, call and follow-up.");

  const {listCategoryAgencies,categoryFilterOptions}=require("../src/services/agency-list");
  const f={categoryId:A,search:"seker",province:"istanbul",sector:"SAGLIK",representativeId:REP,salesStage:"OFFERED",callStatusFilter:"NO_ANSWER",take:25,page:1};
  const combined=await listCategoryAgencies(f);
  assert.equal(combined.total,1);assert.equal(combined.data[0].id,a.id);
  assert.equal(combined.data[0].followUp.slice(0,10),"2026-12-14"); // midnight Istanbul stored UTC
  await assert.rejects(listCategoryAgencies({categoryId:"all",search:"seker",take:25}),/kategori/);
  assert.equal((await listCategoryAgencies({categoryId:B,search:"seker",salesStage:"OFFERED"})).total,0);
  const expected=await db.agency.count({where:{categoryId:A,companyName:{startsWith:"Kapasite"},sector:"Lojistik",representativeId:REP,contacts:{some:{province:"İstanbul"}}}});
  const params={categoryId:A,search:"Kapasite",sector:"lojistik",province:"İstanbul",salesStage:"INTERESTED",representativeId:REP,take:25,sortBy:"name",sortOrder:"desc",page:2};
  const start=performance.now(),page=await listCategoryAgencies(params);const elapsed=performance.now()-start;
  assert.equal(page.total,expected);assert.equal(page.currentPage,2);assert.equal(page.data.length,25);
  assert.ok(page.data[0].companyName>page.data.at(-1).companyName);
  const options=await categoryFilterOptions(A);assert.ok(options.provinces.includes("İstanbul"));
  assert.ok(options.sectors.includes("Sağlık"));assert.ok(options.callStatuses.includes("NO_ANSWER"));
  const query=new URLSearchParams({...f,take:"25",pageSize:"25"}).toString();
  const exportResponse=await req("/api/agencies/export?"+query);assert.equal(exportResponse.status,200);
  assert.equal(exportResponse.headers.get("X-Export-Row-Count"),"1");
  const exported=XLSX.read(Buffer.from(await exportResponse.arrayBuffer()));
  assert.deepEqual(exported.SheetNames,["Veri","Kategori süreci"]);
  assert.equal(XLSX.utils.sheet_to_json(exported.Sheets.Veri,{header:1})[1][5],"Sağlık");
  assert.ok(XLSX.utils.sheet_to_json(exported.Sheets["Kategori süreci"],{header:1})[1].includes("Teklif verildi"));
  const selection={mode:"filtered",query:new URLSearchParams({categoryId:A,search:"Kapasite Firma",sector:"Lojistik"}).toString(),excluded:["perf-a-2"]};
  const largeExport=await req("/api/agencies/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({categoryId:A,query:selection.query,selection})});
  assert.equal(largeExport.status,200);
  const large=XLSX.read(Buffer.from(await largeExport.arrayBuffer()));
  assert.equal(XLSX.utils.sheet_to_json(large.Sheets.Veri,{header:1}).length-1,7511);
  console.log("PASS Turkish search, AND filtering, sort/pagination, deduplicated All, selected/filtered Excel; 15k query "+Math.round(elapsed)+"ms.");

  const other=await db.business.findFirstOrThrow({where:{companyName:"Özgür Firma"},include:{memberships:true}});
  const otherB=other.memberships.find(m=>m.categoryId===B);
  await post({action:"note",categoryId:B,agencyId:otherB.id,content:"Korunan B notu"});
  const selected={mode:"ids",ids:[b.id,otherB.id],query:"categoryId="+B};
  const block=await post({action:"bulkPreview",kind:"delete",categoryId:B,selection:selected});
  assert.equal(block.eligible,0);assert.equal(block.reasons["Başka kategori ilişkileri var"],2);
  const remove=await post({action:"bulkPreview",kind:"remove",categoryId:B,selection:selected});
  assert.equal(remove.eligible,1);assert.equal(remove.protectedCount,1);
  assert.ok(remove.reasons["Not veya yazışma geçmişi"]);
  await post({action:"bulkApply",kind:"remove",categoryId:B,selection:selected,signature:"invalid"},409);
  const result=await post({action:"bulkApply",kind:"remove",categoryId:B,selection:selected,signature:remove.signature});
  assert.equal(result.completed,1);assert.equal(result.protectedCount,1);
  assert.equal(await db.agency.count({where:{id:b.id}}),0);
  assert.equal(await db.agency.count({where:{id:a.id}}),1);
  assert.equal(await db.business.count({where:{id:shared.id}}),1);
  assert.equal(await db.conversation.count({where:{agencyId:otherB.id}}),1);
  const protectedA=await post({action:"bulkPreview",kind:"remove",categoryId:A,selection:{mode:"ids",ids:[a.id],query:"categoryId="+A}});
  assert.equal(protectedA.eligible,0);
  const clean=await post({action:"create",categoryId:B,values:{companyName:"Fixture Silinebilir",phone:"02129876543",email:"delete@example.test",sector:"Restoran"}});
  const delSelection={mode:"ids",ids:[clean.id],query:"categoryId="+B};
  const full=await post({action:"bulkPreview",kind:"delete",categoryId:B,selection:delSelection});
  assert.equal(full.eligible,1);
  await post({action:"bulkApply",kind:"delete",categoryId:B,selection:delSelection,signature:full.signature});
  assert.equal(await db.business.count({where:{id:clean.businessId}}),0);
  const restricted=await login("restricted@example.test");
  assert.equal((await restricted("/api/agencies/export?categoryId="+A)).status,403);
  assert.notEqual((await restricted("/api/agencies/workspace?businessId="+shared.id+"&categoryId="+A)).status,200);
  assert.equal((await restricted("/api/agencies/districts?categoryId="+A)).status,403);
  const restrictedAll=await restricted("/api/agencies/export?categoryId=all");
  assert.equal(restrictedAll.status,400);
  assert.equal(await db.bulkJob.count(),0);
  console.log("PASS scoped removal vs protected full deletion, partial results, signed approval and category authorization. No mails queued or sent.");
}
async function resetUi(){
  await db.user.update({where:{id:ADMIN},data:{agencyListPreferences:Prisma.DbNull}});
  await db.agency.updateMany({where:{categoryId:A,companyName:"Şeker Çığ Firması"},data:{salesStage:"OFFERED"}});
  const synthetic=await db.business.findMany({where:{companyName:"UI Fixture İmalat"},include:{memberships:true}});
  for(const business of synthetic){
    assert.ok(business.memberships.every(m=>m.categoryId===B));
    await db.$transaction([db.agency.deleteMany({where:{businessId:business.id}}),db.business.delete({where:{id:business.id}})]);
  }
}
async function mailPreview(){
  const sent=new Date("2026-11-20T08:00:00Z");
  await db.mailLog.upsert({where:{id:"fixture-mail-history"},update:{},create:{
    id:"fixture-mail-history",agencyId:"perf-a-1",status:"SENT",subject:"Synthetic history",content:"Fixture only",
    sentAt:sent,openedAt:new Date(+sent+1000),clickedAt:new Date(+sent+2000),sentById:REP,
  }});
  await db.campaign.upsert({where:{id:"fixture-campaign-history"},update:{},create:{
    id:"fixture-campaign-history",name:"Synthetic campaign",subject:"Fixture",content:"Fixture",ownerId:REP,categoryId:A,
    logs:{create:{id:"fixture-campaign-log",agencyId:"perf-a-2",status:"SENT",sentAt:sent}},
  }});
  await db.bulkRun.upsert({where:{id:"fixture-bulk-history"},update:{},create:{
    id:"fixture-bulk-history",ownerId:REP,categoryId:A,categoryName:"Fixture",templateId:"old-fixture-template",templateName:"Synthetic mailing",
    subject:"Fixture",content:"Fixture",accountIds:[],jobs:{create:{id:"fixture-bulk-job",agencyId:"perf-a-3",categoryId:A,templateId:"old-fixture-template",
    email:"capacity3@example.test",companyName:"Kapasite Firma 00003",state:"SENT",attemptedAt:sent,finishedAt:sent}},
  }});
  await db.agency.update({where:{id:"perf-a-4"},data:{isUnsubscribed:true}});
  const {listCategoryAgencies}=require("../src/services/agency-list");
  const click=await listCategoryAgencies({categoryId:A,mailInteraction:"clicked"});
  assert.equal(click.total,1);assert.ok(click.data[0].clickedAt);assert.equal(click.data[0].id,"perf-a-1");
  const bulk=await listCategoryAgencies({categoryId:A,search:"CAP-3",take:50});
  const exact=bulk.data.find(row=>row.id==="perf-a-3");
  assert.equal(exact.mailStatus,"SENT");assert.ok(exact.mailDate);assert.equal(exact.openedAt,null);
  const date=await listCategoryAgencies({categoryId:A,dateFrom:"2026-11-20",dateTo:"2026-11-20"});
  assert.equal(date.total,3);
  const unsubscribed=await listCategoryAgencies({categoryId:A,mailInteraction:"unsubscribed"});
  assert.equal(unsubscribed.total,1);
  const req=await login("admin@example.test");
  const detail=await json(await req("/api/agencies/workspace?businessId=perf-b-3&categoryId="+A));
  assert.equal(detail.process.actors[REP],"Fixture Temsilci");
  await db.emailTemplate.upsert({where:{id:"fixture-preview-template"},update:{},create:{
    id:"fixture-preview-template",name:"Preview only",categoryId:A,subject:"Fixture",content:"Sayın {{companyName}}",
  }});
  await db.smtpAccount.upsert({where:{id:"fixture-preview-smtp"},update:{},create:{
    id:"fixture-preview-smtp",name:"Local only",fromName:"Fixture",fromEmail:"sender@example.test",host:"127.0.0.1",port:2529,security:"none",username:"local",
    password:"unused-fixture-value",active:true,
  }});
  await db.businessCategory.update({where:{id:A},data:{smtpAccountId:"fixture-preview-smtp"}});
  const before=await db.bulkJob.count();
  const body={categoryId:A,templateId:"fixture-preview-template",accountIds:["fixture-preview-smtp"],ids:[],
    workspaceSelection:{mode:"filtered",query:new URLSearchParams({categoryId:A,search:"Kapasite Firma 00"}).toString(),excluded:["perf-a-2"]}};
  const send=(params)=>req("/api/bulk",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(params)});
  const preview=await json(await send({...body,action:"preview"}));
  assert.equal(preview.recipientCount,997);
  assert.equal(preview.recipients.length,100);assert.equal(preview.warningCount,1);assert.equal(preview.enabled,false);
  assert.notEqual((await send({...body,action:"confirm",id:require("node:crypto").randomUUID(),signature:preview.signature})).status,200);
  assert.equal(await db.bulkJob.count(),before);assert.equal(await db.bulkJob.count({where:{state:"QUEUED"}}),0);
  console.log("PASS historical mail/campaign/bulk status, clicked and date filters, real actor, server-resolved mailing preview and release lock (no delivery).");
}
const phase=process.argv[2];
(phase==="seed"?seed():phase==="api"?api():phase==="document-sort"?verifyDocumentSort():phase==="reset-ui"?resetUi():phase==="mail-preview"?mailPreview():Promise.reject(new Error("Use seed, api, document-sort, reset-ui or mail-preview."))).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
