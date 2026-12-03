// Only the isolated loopback fixture is allowed. All provider responses are
// synthetic. This test does not scan real websites, use a Google key or send mail.
const assert=require("node:assert/strict");
const {PrismaClient}=require("@prisma/client");
const bcrypt=require("bcryptjs");
const XLSX=require("xlsx");
const {openRecord}=require("../src/services/discovery/open-places.ts");
const {overtureRecord}=require("../src/services/discovery/overture-places.ts");
const {mergeDiscoveryResults}=require("../src/services/discovery/search.ts");
const {signDiscoveryRecord,reserveDiscoveryRequest}=require("../src/services/discovery/records.ts");
const {identityKey}=require("../src/services/BusinessIdentityService.ts");
const {readIntegration,editIntegration}=require("../src/services/IntegrationService.ts");
const singleton=require("../src/lib/prisma.ts").default;
const url=new URL(process.env.DATABASE_URL||"http://invalid");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/discovery_fixture");
assert.ok(!process.env.CRM_YENI_DATABASE_URL&&!process.env.VERCEL_ENV&&!process.env.CRM_BULK_RELEASE);
const db=new PrismaClient({datasourceUrl:url.href});
const base=new URL(process.env.DISCOVERY_TEST_BASE||"http://127.0.0.1:3307");assert.equal(base.hostname,"127.0.0.1");
const admin="discovery-admin",scoped="discovery-scoped",viewer="discovery-viewer",A="discovery-a",B="discovery-b",T="discovery-travel";
const password="local-discovery-fixture-password";
const search={country:"TR",province:"İstanbul",district:"Ümraniye",neighborhood:"Atakent",query:"Şirket",limit:50};
const make=(id,name,tags={})=>openRecord({type:"node",id,tags:{name,office:"company","addr:street":"Gül Sokağı","addr:housenumber":"7",...tags}},search,new Date().toISOString(),true);
const apiRecords=[
  make(8101,"Şeker Diş Merkezi Fixture",{amenity:"dentist",office:undefined,"contact:phone":"+90 216 555 01 01","contact:email":"info@clinic.example.test",website:"https://clinic.example.test/","contact:instagram":"@seker_fixture"}),
  make(8102,"Ada Oto Galeri Fixture",{shop:"car",office:undefined,"contact:phone":"02165550102"}),
  make(8103,"Çağrı Hastane Fixture",{amenity:"hospital",office:undefined,"contact:email":"info@hospital.example.test"}),
  make(8104,"Eksik Firma Fixture"),
  make(8105,"Yol Seyahat Fixture",{shop:"travel_agency",office:undefined,"contact:phone":"02165550105","contact:email":"info@travel.example.test"}),
];
const uiRecords=[
  make(9101,"Işıl Çiçek Atölyesi UI Fixture",{shop:"florist",office:undefined,"contact:phone":"02165550901",website:"https://florist.example.test/"}),
  make(9102,"Ada Oto Galeri UI Fixture",{shop:"car",office:undefined,"contact:phone":"02165550902",website:"https://dealer.example.test/"}),
  make(9103,"İletişim Yok UI Fixture"),
  make(9104,"Çağrı Hastane UI Fixture",{amenity:"hospital",office:undefined,"contact:phone":"02165550904","contact:email":"info@hospital-ui.example.test"}),
];

async function seed(){
  assert.equal(await db.user.count(),0);
  const hash=bcrypt.hashSync(password,10);
  for(const [id,roleName,permissions,all,ids] of [[admin,"Super Admin",["*"],true,[]],[scoped,"Category import fixture",["*"],false,[B]],[viewer,"Viewer fixture",["agents:view"],true,[]]]){
    const role=await db.role.create({data:{name:roleName,permissions,reportAllCategories:all,reportCategoryIds:ids}});
    await db.user.create({data:{id,email:id+"@example.test",name:roleName,password:hash,roleId:role.id}});
  }
  await db.businessCategory.createMany({data:[{id:A,name:"Acente Muhasebe Fixture",slug:A,formType:"SHORT"},{id:B,name:"Sektör Fixture",slug:B,formType:"SHORT"},{id:T,name:"Seyahat Fixture",slug:T,formType:"TRAVEL_AGENCY"}]});
  const existing=apiRecords[0],contact={phone:"02165550101",email:existing.email,address:existing.address,province:existing.province,district:existing.district};
  await db.business.create({data:{id:"previous-business",companyName:existing.companyName,authorizedPerson:"Önceki Yetkili",sector:"Korunan sektör",contacts:[contact],matchKey:identityKey(existing.companyName,contact)}});
  await db.agency.create({data:{id:"previous-agency",companyName:existing.companyName,authorizedPerson:"Önceki Yetkili",sector:"Korunan sektör",documentNo:"AUTO-fixture-old",categoryId:A,businessId:"previous-business",status:"ACTIVE",isUnsubscribed:true,contacts:{create:contact}}});
  await db.activity.create({data:{id:"previous-call",agencyId:"previous-agency",type:"CALL_LOG",content:"Korunacak görüşme",status:"COMPLETED",creatorId:admin,assignedToId:admin,callStatus:"REACHED"}});
  await db.bulkPolicy.create({data:{id:1,paused:true}});
  console.log("Seed: existing shared CRM identity, one category relationship and one previous call.");
}

async function login(userId){
  const cookies=new Map();
  async function request(path,options={}){
    const response=await fetch(new URL(path,base),{...options,redirect:"manual",headers:{...options.headers,cookie:[...cookies].map(([key,value])=>key+"="+value).join("; ")}});
    for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(";")[0],index=pair.indexOf("=");cookies.set(pair.slice(0,index),pair.slice(index+1));}
    return response;
  }
  const {csrfToken}=await(await request("/api/auth/csrf")).json();
  await request("/api/auth/callback/credentials",{method:"POST",body:new URLSearchParams({csrfToken,email:userId+"@example.test",password,callbackUrl:new URL("/business-discovery",base).href})});
  assert.equal((await(await request("/api/auth/session")).json()).user.id,userId);
  return request;
}
const send=(request,path,body)=>request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function json(response,status=200){const raw=await response.text();assert.equal(response.status,status,raw.slice(0,500));return JSON.parse(raw);}

async function setupIntegration(){
  const original=global.fetch,key="fixture-only-google-places-key";
  try{
    global.fetch=async(url,request)=>{assert.equal(url,"https://places.googleapis.com/v1/places:searchText");assert.equal(request.headers["X-Goog-Api-Key"],key);assert.equal(request.headers["X-Goog-FieldMask"],"places.id");return Response.json({places:[{id:"fixture-place"}]});};
    const previous=await readIntegration("google_places");
    const saved=await editIntegration("google_places",{apiKey:key},previous.version,false);
    assert.equal(saved.saved,true);assert.equal(saved.test.testStatus,"connected");
    const encrypted=await db.systemSetting.findUnique({where:{category_key:{category:"google_places",key:"apiKey"}}});
    assert.match(encrypted.value,/^enc1:/);assert.ok(!encrypted.value.includes(key));
    const read=await readIntegration("google_places");assert.deepEqual(read.savedSecrets,["apiKey"]);assert.equal(read.values.apiKey,undefined);
    console.log("PASS Google integration save/test uses mocked connection, encrypted value, masked response.");
  }finally{global.fetch=original;}
}

async function api(){
  assert.equal(await db.business.count(),1);assert.equal(await db.activity.count(),1);assert.equal(await db.businessDiscoverySource.count(),0);
  console.log("PASS additive migration preserved old CRM records and the previous call.");
  await setupIntegration();
  const request=await login(admin),restricted=await login(scoped),readonly=await login(viewer);
  const districtList=await json(await request("/api/discovery?kind=district&id=6"));
  assert.equal(districtList.locations.length,25);
  assert.ok(districtList.locations.some(row=>row.name==="Çankaya"&&row.id===1231));
  console.log("PASS pinned Ankara district list via the actual API without an external lookup.");
  const signed=apiRecords.map(record=>signDiscoveryRecord(record,admin));
  const post=(body,status=200)=>send(request,"/api/discovery",body).then(r=>json(r,status));
  const importRows=(categoryId,rows)=>post({action:"import",categoryId,rows}).then(r=>r.outcomes);
  const asInput=(row,documentNo)=>({token:row.token,documentNo});
  const source=(index)=>asInput(signed[index]);
  await json(await fetch(new URL("/api/discovery?kind=district&id=34",base)),401);
  await json(await send(readonly,"/api/discovery",{action:"export",format:"xlsx",tokens:[signed[0].token]}),403);
  await json(await send(restricted,"/api/discovery",{action:"import",categoryId:A,rows:[asInput(signDiscoveryRecord(apiRecords[0],scoped))]}),403);
  await json(await send(restricted,"/api/discovery",{action:"import",categoryId:B,rows:[source(0)]}),400);
  const denied=await json(await send(restricted,"/api/discovery",{action:"import",categoryId:B,rows:[asInput(signDiscoveryRecord(apiRecords[0],scoped))]}));
  assert.equal(denied.outcomes[0].status,"error");assert.equal(await db.businessDiscoverySource.count(),0);
  await post({action:"import",categoryId:A,rows:[{token:"invalid-fixture-token"}]},400);
  await post({action:"export",format:"xlsx",tokens:["invalid-fixture-token"]},400);
  await post({action:"import",categoryId:A,rows:[source(1),source(1)]},400);
  const masked=await json(await request("/api/settings/integrations?tab=google_places"));assert.deepEqual(masked.savedSecrets,["apiKey"]);assert.equal(masked.values.apiKey,undefined);
  console.log("PASS unauthenticated, read-only, category-scoped, other actor, duplicate and unsigned records are blocked.");

  let results=await importRows(B,[source(0),source(1),source(2),source(3)]);
  assert.deepEqual(results.map(r=>r.status),["linked","new","new","error"]);
  const old=await db.business.findUniqueOrThrow({where:{id:"previous-business"},include:{memberships:true}});
  assert.equal(old.authorizedPerson,"Önceki Yetkili");assert.equal(old.sector,"Korunan sektör");assert.equal(old.memberships.length,2);assert.ok(old.memberships.every(m=>m.isUnsubscribed));assert.equal(await db.activity.count(),1);
  const partialSource=await db.businessDiscoverySource.findUniqueOrThrow({where:{id:"osm:node:8102"}});
  const partial=await db.business.findUniqueOrThrow({where:{id:partialSource.businessId},include:{memberships:true}});
  assert.equal(partial.contacts[0].email,null);assert.equal(partial.contacts[0].district,"Ümraniye");
  assert.equal((await importRows(B,[source(1)]))[0].status,"existing");assert.equal((await importRows(A,[source(1)]))[0].status,"linked");
  assert.equal(await db.agency.count({where:{businessId:partial.id}}),2);assert.equal(await db.business.count(),3);
  let travel=await importRows(T,[source(4),asInput(signed[1],"012345")]);assert.deepEqual(travel.map(r=>r.status),["error","error"]);
  travel=await importRows(T,[asInput(signed[4],"012345")]);assert.equal(travel[0].status,"new");assert.equal(await db.agency.count({where:{categoryId:T,documentNo:"012345"}}),1);
  console.log("PASS mixed bulk import, conservative matches, single-channel data, repeated/cross-category import and unchanged travel requirements.");

  const member=await db.agency.findFirstOrThrow({where:{businessId:partial.id,categoryId:A}});
  let detail=await json(await request(`/api/agencies/workspace?businessId=${partial.id}&categoryId=${A}&agencyId=${member.id}`));
  assert.equal(detail.discoverySources[0].sourceId,"osm:node:8102");
  const workspacePost=(body,status=200)=>send(request,"/api/agencies/workspace",body).then(r=>json(r,status));
  const values={companyName:partial.companyName,phone:"02165550102",email:"",address:"Yeni gerçek adres",province:"İstanbul",sector:"Otomotiv",authorizedPerson:"Fixture Yetkili"};
  await workspacePost({action:"update",businessId:partial.id,categoryId:A,agencyId:member.id,version:detail.version,values});
  detail=await json(await request(`/api/agencies/workspace?businessId=${partial.id}&categoryId=${A}&agencyId=${member.id}`));
  assert.equal(detail.common.authorizedPerson,"Fixture Yetkili");assert.equal(detail.common.contacts[0].district,"Ümraniye");assert.equal(detail.common.contacts[0].email,null);
  await workspacePost({action:"update",businessId:partial.id,categoryId:A,agencyId:member.id,version:detail.version,values:{...values,phone:""}},400);
  await workspacePost({action:"create",categoryId:A,values:{companyName:"Normal eksik form",phone:"02121111111",email:""}},400);
  const normal=await workspacePost({action:"create",categoryId:A,values:{companyName:"Normal form Fixture",phone:"02121111999",email:"info@normal.example.test"}});assert.equal(normal.status,"new");
  const response=await request(`/api/agencies/export?categoryId=${B}`);assert.equal(response.status,200);assert.equal(response.headers.get("X-Export-Row-Count"),"3");
  const mainWorkbook=XLSX.read(Buffer.from(await response.arrayBuffer()),{type:"buffer"});assert.ok(mainWorkbook.SheetNames.includes("Keşif kaynakları"));
  assert.deepEqual(XLSX.utils.sheet_to_json(mainWorkbook.Sheets.Veri,{header:1})[0],["İşletme adı *","Adres","Telefon *","E-posta *","Yetkili kişi adı","Sektör","İl","Instagram adresi"]);
  assert.equal(XLSX.utils.sheet_to_json(mainWorkbook.Sheets["Keşif kaynakları"],{header:1}).length,4);
  for(const format of ["xlsx","csv"]){
    const res=await send(request,"/api/discovery",{action:"export",format,tokens:signed.map(row=>row.token)});
    assert.equal(res.status,200);assert.equal(res.headers.get("X-Export-Row-Count"),"5");
    if(format==="xlsx"){const book=XLSX.read(Buffer.from(await res.arrayBuffer()),{type:"buffer"});assert.equal(XLSX.utils.sheet_to_json(book.Sheets["İşletmeler"],{header:1}).length,6);}
    else {const csv=await res.text();assert.match(csv,/Şeker Diş Merkezi Fixture/);assert.match(csv,/OpenStreetMap contributors/);}
  }
  await reserveDiscoveryRequest("open",new Date("2026-12-01T10:00:00Z"));
  await assert.rejects(reserveDiscoveryRequest("open",new Date("2026-12-01T10:00:01Z")),error=>error.status===429);
  await reserveDiscoveryRequest("open",new Date("2026-12-01T10:00:30Z"));
  const [meta]=await db.systemSetting.findMany({where:{category:"discovery_limits",key:"open"}});assert.equal(JSON.parse(meta.value).count,2);
  assert.equal(await db.businessDiscoverySource.count(),4);
  assert.equal(await db.mailLog.count(),0);assert.equal(await db.bulkJob.count(),0);
  console.log("PASS source details, partial-record editing, unchanged regular form rules, both export formats and rate limits; no mail queued.");
}

async function browserFixtures(){
  const enriched={...uiRecords[0],email:"info@florist.example.test",emailSource:"https://florist.example.test/iletisim",instagramUsername:"fixture_florist",instagramUrl:"https://www.instagram.com/fixture_florist/",instagramSource:"https://florist.example.test/",websiteState:"checked"};
  process.stdout.write(JSON.stringify({rows:uiRecords.map(row=>signDiscoveryRecord(row,admin)),enriched:signDiscoveryRecord(enriched,admin)}));
}
async function verifyBrowser(){
  const first=await db.businessDiscoverySource.findUniqueOrThrow({where:{id:"osm:node:9101"},include:{business:{include:{memberships:true}}}});
  assert.equal(first.business.memberships.length,2);assert.equal(first.business.contacts[0].email,"info@florist.example.test");
  assert.equal(first.data.instagramUsername,"fixture_florist");
  assert.equal(await db.businessDiscoverySource.count({where:{id:{in:["osm:node:9101","osm:node:9102","osm:node:9104"]}}}),3);
  assert.equal(await db.businessDiscoverySource.count({where:{id:"osm:node:9103"}}),0);
  assert.equal(await db.agency.count({where:{categoryId:T,documentNo:"019104"}}),1);
  assert.equal(await db.activity.count(),1);assert.equal(await db.bulkJob.count(),0);assert.equal(await db.mailLog.count(),0);
  console.log("PASS browser imports persisted with source provenance, shared identities, unchanged prior history and zero mail.");
}
async function resetBrowserFixtures(){
  const known=["osm:node:9101","osm:node:9102","osm:node:9103","osm:node:9104"];
  const sources=await db.businessDiscoverySource.findMany({where:{id:{in:known}},include:{business:true}});
  assert.ok(sources.every(source=>source.business.companyName.endsWith("UI Fixture")&&source.businessId!=="previous-business"));
  const ids=[...new Set(sources.map(source=>source.businessId))];
  if(ids.length)await db.$transaction(async tx=>{
    await tx.agency.deleteMany({where:{businessId:{in:ids}}});
    await tx.business.deleteMany({where:{id:{in:ids}}});
    assert.equal(await tx.businessDiscoverySource.count({where:{id:{in:known}}}),0,"Source records must cascade with fixture identity deletion");
  });
  console.log("Reset only the isolated synthetic browser fixture records; source cascade verified.");
}
function overtureFixtures(kind){
  const scope={country:"TR",province:"İstanbul",district:"Beşiktaş",neighborhood:"",query:"otel",limit:20};
  const isUI=kind==="UI",name=`Overture Otel ${kind} Fixture`,id=isUI?"aaaaaaaa-2222-4333-8444-555555555555":"bbbbbbbb-2222-4333-8444-555555555555",osmId=isUI?99100:99200;
  const phone=isUI?"02125559100":"02125559200",email=`info@overture-${kind.toLowerCase()}.example.test`,address="Sinanpaşa Mah. Örnek Sokak 1, Beşiktaş";
  const place=overtureRecord({id,names:{primary:name},basic_category:"hotel",taxonomy:{primary:"hotel"},bbox:{xmin:29.006,ymin:41.043},addresses:[{freeform:address,country:"TR"}],phones:[phone],websites:[`https://overture-${kind.toLowerCase()}.example.test/`],emails:[],confidence:0.9,operating_status:"open"},scope,"https://stac.overturemaps.org/2026-11-18.0/places/place/00008/00008.json",new Date().toISOString(),false);
  assert.ok(place);
  const osm=openRecord({type:"node",id:osmId,tags:{name,tourism:"hotel","addr:full":address,phone,email}},scope,place.observedAt,false);
  const merged=mergeDiscoveryResults([place,osm],20);assert.equal(merged.length,1);
  return {place,osm,merged:merged[0]};
}
async function overtureApi(){
  const request=await login(admin),{place,osm,merged}=overtureFixtures("API");
  const post=async(body)=>json(await send(request,"/api/discovery",body));
  const submit=(record,categoryId)=>post({action:"import",categoryId,rows:[{token:signDiscoveryRecord(record,admin).token}]});
  assert.equal((await submit(merged,B)).outcomes[0].status,"new");
  const original=await db.businessDiscoverySource.findUniqueOrThrow({where:{id:place.sourceId}});
  const corroborating=await db.businessDiscoverySource.findUniqueOrThrow({where:{id:osm.sourceId}});
  assert.equal(original.businessId,corroborating.businessId);
  assert.equal((await submit(osm,B)).outcomes[0].status,"existing");
  assert.equal((await submit(place,A)).outcomes[0].status,"linked");
  assert.equal(await db.business.count({where:{companyName:place.companyName}}),1);
  const business=await db.business.findUniqueOrThrow({where:{id:original.businessId},include:{memberships:true}});
  assert.equal(business.memberships.length,2);assert.equal(business.contacts[0].email,merged.email);
  const member=business.memberships.find(m=>m.categoryId===B);
  const detail=await json(await request(`/api/agencies/workspace?businessId=${business.id}&categoryId=${B}&agencyId=${member.id}`));
  assert.equal(detail.discoverySources.length,1,"Combined source aliases must not duplicate the displayed observation");
  assert.ok(detail.discoverySources[0].relatedSources.length===1);
  const result=await send(request,"/api/discovery",{action:"export",format:"xlsx",tokens:[signDiscoveryRecord(merged,admin).token]});
  assert.equal(result.status,200);const workbook=XLSX.read(Buffer.from(await result.arrayBuffer()),{type:"buffer"});
  const rows=XLSX.utils.sheet_to_json(workbook.Sheets["İşletmeler"],{header:1});
  assert.equal(rows.length,2);assert.match(rows[1].at(-2),/Overture Maps/);assert.match(rows[1].at(-2),/OpenStreetMap/);
  assert.equal(await db.bulkJob.count(),0);assert.equal(await db.mailLog.count(),0);
  console.log("PASS Overture real API import, independent source aliases, cross-category deduplication, details and workbook provenance; no mail.");
}
async function overtureBrowserFixtures(){
  const {merged}=overtureFixtures("UI");process.stdout.write(JSON.stringify(signDiscoveryRecord(merged,admin)));
}
async function overtureLiveApi(){
  // Opt-in read-only at the real public provider, through the production-built
  // local API. No business import, website scanning or email.
  const request=await login(admin),before=await db.business.count();
  const result=await json(await send(request,"/api/discovery",{action:"search",source:"overture",researchSite:false,search:{country:"TR",province:"İstanbul",district:"Beşiktaş",neighborhood:"",query:"otel",limit:5}}));
  assert.equal(result.rows.length,5);assert.ok(result.rows.every(row=>row.provider==="overture"&&row.token&&row.websiteState!=="pending"));
  assert.equal(result.sources[0].status,"ok");assert.equal(await db.business.count(),before);assert.equal(await db.bulkJob.count(),0);assert.equal(await db.mailLog.count(),0);
  console.log("PASS real Overture provider through compiled local API, five signed observations, no business or mail writes.");
}
const phase=process.argv[2];
({seed,api,fixtures:browserFixtures,verify:verifyBrowser,"reset-ui":resetBrowserFixtures,overture:overtureApi,"overture-fixtures":overtureBrowserFixtures,"overture-live-api":overtureLiveApi}[phase]||(()=>{throw Error("Unknown phase");}))()
  .catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await db.$disconnect();await singleton.$disconnect();});
