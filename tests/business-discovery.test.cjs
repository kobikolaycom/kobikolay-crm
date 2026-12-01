const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

// Pure functions and mocked providers only: never call Google, Overpass,
// third-party websites or a real database from the default test suite.
const root = path.resolve(__dirname,"../src");
const loaded = new Map();
class TestAccessError extends Error { constructor(status,message){super(message);this.status=status;} }
function load(filename) {
  const absolute=path.resolve(root,filename);
  if(loaded.has(absolute))return loaded.get(absolute).exports;
  const module={exports:{}};loaded.set(absolute,module);
  const local=createRequire(absolute);
  const source=ts.transpileModule(fs.readFileSync(absolute,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  function resolve(name){
    if(name==="@/lib/prisma")return {__esModule:true,default:{}};
    if(name==="@/lib/agency-access")return {AgencyAccessError:TestAccessError};
    if(name.startsWith("@/")||name.startsWith(".")){
      const target=name.startsWith("@/")?path.join(root,name.slice(2)):path.resolve(path.dirname(absolute),name);
      if(fs.existsSync(target+".ts"))return load(target+".ts");
    }
    return local(name);
  }
  new Function("module","exports","require",source)(module,module.exports,resolve);
  return module.exports;
}
const data=load("lib/discovery-data.ts");
const osm=load("services/discovery/open-places.ts");
const google=load("services/discovery/google-places.ts");
const sites=load("services/discovery/site-contacts.ts");
const records=load("services/discovery/records.ts");
const exportsService=load("services/discovery/workbooks.ts");
const search={country:"TR",province:"İstanbul",district:"Ümraniye",neighborhood:"Atakent",query:"diş hekimleri",limit:50};
const observed="2026-12-01T10:00:00.000Z";
const point=(id,tags,type="node")=>({type,id,tags});
const fixture=(overrides={})=>osm.openRecord(point(1234,{name:"Şeker Diş Fixture",amenity:"dentist","addr:street":"Gül Sokak","addr:housenumber":"7","contact:phone":"+90 216 555 01 23","contact:email":"info@clinic.example.test",website:"https://clinic.example.test/","contact:instagram":"@seker_fixture",...overrides}),search,observed,true);

test("arbitrary free text with a bounded country, city, district and optional neighborhood",()=>{
  assert.equal(data.turkeyProvinces.length,81);
  assert.equal(data.turkeyProvinces.find(p=>p.name==="İstanbul").id,34);
  assert.ok(data.countryOptions.some(c=>c.code==="NL"));
  assert.equal(data.discoverySearchSchema.safeParse({...search,query:"Özgür Çiçek Atölyesi (A&B)"}).success,true);
  assert.equal(data.discoverySearchSchema.safeParse({...search,district:""}).success,false);
  assert.equal(data.discoverySearchSchema.safeParse({...search,limit:101}).success,false);
  const query=osm.openPlacesQuery(search);
  assert.match(query,/rel\(area\.district\)/);
  assert.match(query,/\.neighborhood out count;/);
  assert.match(query,/\["amenity"~"\^\(dentist\)\$"\]/);
  assert.match(query,/out tags 50 qt;/);
  assert.match(osm.openPlacesQuery({...search,neighborhood:"",query:"oto galeriler"}),/\["shop"~"\^\(car\)\$"\]/);
  assert.match(osm.openPlacesQuery({...search,neighborhood:"",query:"hastaneler"}),/hospital/);
  assert.match(osm.openPlacesQuery({...search,neighborhood:"",query:"Zeytin Atölyesi"}),/\.district out count;/);
  assert.match(query,/\(i\|I\|ı\|İ/);
  assert.equal(data.foldDiscovery("ŞEKER IŞIL ÇIĞ"),"seker isil cig");
});

test("open-data provider preserves only observed fields, deduplicates and fails closed for ambiguous geography",async()=>{
  const tags={name:"Şeker Diş Fixture",amenity:"dentist","contact:phone":"02165550123","addr:street":"Gül Sokak","addr:housenumber":"7","contact:email":"info@clinic.example.test"};
  let calls=0;
  const fetcher=async(url,options)=>{
    calls++;assert.equal(url,"https://overpass-api.de/api/interpreter");assert.equal(options.method,"POST");
    assert.equal(options.cache,"no-store");assert.match(options.body.get("data"),/out tags 50/);
    return Response.json({elements:[{type:"count",tags:{total:"1"}},point(1,tags),point(2,tags,"way"),point(3,{name:"Çağrı Fixture",office:"it"})]});
  };
  const rows=await osm.searchOpenPlaces(search,true,undefined,fetcher);
  assert.equal(calls,1);assert.equal(rows.length,2);assert.equal(rows[0].province,"İstanbul");assert.equal(rows[0].district,"Ümraniye");
  assert.equal(rows[0].sourceUrl,"https://www.openstreetmap.org/node/1");assert.equal(rows[0].attribution,data.OSM_CREDIT);
  assert.equal(rows[1].phone,"");assert.equal(rows[1].email,"");assert.equal(rows[1].address,"");assert.equal(rows[1].instagramUrl,"");
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[{type:"count",tags:{total:"0"}}]})),/kesin olarak eşleştirilemedi/);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[{type:"count",tags:{total:"2"}}]})),/kesin olarak eşleştirilemedi/);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>new Response("busy",{status:429})),/yoğun/);
});

test("source parsing preserves real phone, public mailbox and Instagram profile; no invented contact",()=>{
  const row=fixture();
  assert.equal(row.companyName,"Şeker Diş Fixture");assert.equal(row.sector,"Diş hekimliği");
  assert.equal(row.phone,"+90 216 555 01 23");assert.equal(row.email,"info@clinic.example.test");
  assert.equal(row.instagramUsername,"seker_fixture");assert.equal(row.websiteState,"pending");
  assert.ok(row.address.includes("Gül Sokak"));assert.equal(row.emailSource,row.sourceUrl);
  assert.equal(data.publicMailbox("personal.name@clinic.example.test"),"");
  assert.equal(data.instagramProfile("https://instagram.com/p/not-a-profile/").url,"");
  assert.equal(data.instagramProfile("https://instagram.com.example.test/brand/").url,"");
  assert.equal(data.publicHttpUrl("javascript:invalid"),"");
  assert.match(data.mapSearchLink(row),/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
});

test("Google integration test uses a key header and IDs-only field mask; preview is ephemeral and not importable",async()=>{
  const key="fixture-key-only";
  let mask="";
  const mocked=async(url,request)=>{
    assert.equal(url,"https://places.googleapis.com/v1/places:searchText");
    assert.equal(request.headers["X-Goog-Api-Key"],key);assert.equal(request.cache,"no-store");
    const query=JSON.parse(request.body);assert.equal(query.pageSize,1);assert.equal(query.regionCode,"TR");
    mask=request.headers["X-Goog-FieldMask"];
    return Response.json({places:[{displayName:{text:"Fixture place"},formattedAddress:"Fixture address",googleMapsUri:"https://maps.google.com/maps?q=fixture",phone:"02121111111",websiteUri:"https://example.test",attributions:[{provider:"Fixture credit",providerUri:"https://example.test"}]}]});
  };
  const state=await google.checkGooglePlaces(key,mocked);assert.equal(state.testStatus,"connected");assert.equal(mask,"places.id");
  const place=await google.googlePlacePreview(key,search,undefined,mocked);assert.equal(place.name,"Fixture place");
  assert.ok(mask.includes("places.googleMapsUri"));assert.equal(place.phone,undefined);assert.equal(place.website,undefined);assert.equal(place.token,undefined);
  assert.equal(data.openDiscoveryRecordSchema.safeParse(place).success,false);
  const failure=await google.checkGooglePlaces(key,async()=>Response.json({error:{message:key}},{status:403}));
  assert.equal(failure.testStatus,"error");assert.ok(!JSON.stringify(failure).includes(key));
});

test("site policy and same-site public contact extraction honor restrictions and never visit social profiles",()=>{
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /private\nAllow: /iletisim", "/iletisim"),true);
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /private\nAllow: /iletisim", "/private/file"),false);
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /", "/"),false);
  assert.equal(sites.robotsAllows("User-agent: AnotherBot\nAllow: /", "/"),false);
  assert.equal(sites.robotsAllows("User-agent: *\nAllow: /\nCrawl-delay: 60", "/"),false);
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /*.pdf$", "/brosur.pdf"),false);
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /*.pdf$", "/iletisim"),true);
  assert.equal(sites.robotsAllows("User-agent: *\nDisallow: /\nUser-agent: KobiKolayCRMDiscovery\nAllow: /", "/"),true);
  const html=`<script>var e="info@clinic.example.com"</script><footer><a href="mailto:private.name@clinic.example.com">Person</a><a href="mailto:info@another.example.com">Designer</a><a href="mailto:contact&#64;clinic.example.com">Contact</a><a href="tel:+902165550123">Phone</a><a href="https://www.instagram.com/fixture.clinic/">Instagram</a><a href="/iletisim">İletişim</a></footer>`;
  const result=sites.readPageContacts(html,"https://clinic.example.com/");
  assert.equal(result.email,"contact@clinic.example.com");assert.equal(result.phone,"+902165550123");
  assert.equal(result.instagramUsername,"fixture.clinic");assert.equal(result.contactUrl,"https://clinic.example.com/iletisim");
  assert.equal(sites.readPageContacts('<meta name="robots" content="noindex,nofollow">'+html,"https://clinic.example.com/").email,"");
  assert.equal(sites.readPageContacts(html,"https://clinic.example.com/","noarchive").forbidden,true);
  for(const ip of ["127.0.0.1","10.0.0.1","172.16.0.1","192.168.1.1","169.254.0.1","100.64.0.1","::1","192.0.2.1","198.51.100.1"]){assert.equal(sites.isPublicIPv4(ip),false);}
  assert.equal(sites.isPublicIPv4("93.184.216.34"),true);
});

test("bounded website enrichment checks robots, homepage and one contact page only",async()=>{
  const row={...fixture(),website:"https://clinic.example.com/",phone:"",phoneSource:"",email:"",emailSource:"",instagramUsername:"",instagramUrl:"",instagramSource:""};
  const visited=[];
  const requester=async(url,signal,robots)=>{
    assert.equal(url.hostname,"clinic.example.com");visited.push(url.pathname);
    let body="";
    if(robots)body="User-agent: *\nAllow: /";
    else if(url.pathname==="/")body='<a href="/iletisim">İletişim</a><a href="https://instagram.com/fixture.clinic/">Instagram</a>';
    else if(url.pathname==="/iletisim")body='<footer><a href="mailto:info@clinic.example.com">Mail</a><a href="tel:+902165550123">Telefon</a></footer>';
    else assert.fail("Unexpected website request");
    return {status:200,url,headers:{},body};
  };
  const enriched=await sites.enrichOpenRecord(row,undefined,requester);
  assert.deepEqual(visited,["/robots.txt","/","/iletisim"]);
  assert.equal(enriched.websiteState,"checked");assert.equal(enriched.email,"info@clinic.example.com");assert.equal(enriched.emailSource,"https://clinic.example.com/iletisim");
  assert.equal(enriched.phone,"+902165550123");assert.equal(enriched.instagramUsername,"fixture.clinic");
  visited.length=0;
  const blocked=await sites.enrichOpenRecord(row,undefined,async(url,signal,robots)=>{visited.push(url.pathname);assert.equal(robots,true);return {status:200,url,headers:{},body:"User-agent: *\nDisallow: /"};});
  assert.deepEqual(visited,["/robots.txt"]);assert.equal(blocked.websiteState,"not_allowed");assert.equal(blocked.email,"");
});

test("licensed candidates are signed, actor-bound and expire; Google results cannot receive an import token",()=>{
  const previous=process.env.AUTH_SECRET;process.env.AUTH_SECRET="fixture-signing-key-only";
  try{
    const row=fixture(),signed=records.signDiscoveryRecord(row,"user-a",1000);
    assert.deepEqual(records.readDiscoveryToken(signed.token,"user-a",1001),row);
    assert.throws(()=>records.readDiscoveryToken(signed.token,"user-b",1001),/başka bir oturuma/);
    assert.throws(()=>records.readDiscoveryToken(signed.token,"user-a",5*60*60*1000),/süresi doldu/);
    assert.throws(()=>records.readDiscoveryToken(signed.token.slice(0,-1)+(signed.token.endsWith("a")?"b":"a"),"user-a",1001),/doğrulanamadı/);
    assert.throws(()=>records.signDiscoveryRecord({...row,provider:"google"},"user-a"));
  }finally{if(previous===undefined)delete process.env.AUTH_SECRET;else process.env.AUTH_SECRET=previous;}
});

test("short form accepts a genuine single channel; full travel form still needs both channels and a document",()=>{
  const row=fixture(),phoneOnly={...row,email:""},emailOnly={...row,phone:""};
  assert.equal(data.discoveryEligibility(phoneOnly,"SHORT"),"");assert.equal(data.discoveryEligibility(emailOnly,"SHORT"),"");
  assert.match(data.discoveryEligibility({...row,phone:"",email:""},"SHORT"),/bulunamadı/);
  assert.match(data.discoveryEligibility(row,"TRAVEL_AGENCY"),/belge numarası/);
  assert.match(data.discoveryEligibility(phoneOnly,"TRAVEL_AGENCY","01234"),/telefon ve e-posta/);
  assert.match(data.discoveryEligibility(row,"TRAVEL_AGENCY","AUTO-123"),/belge numarası/);
  const partial=records.prepareDiscoveryBusiness(phoneOnly,"SHORT");
  assert.equal(partial.contacts[0].email,null);assert.equal(partial.contacts[0].district,"Ümraniye");assert.equal(partial.website,row.website);
  assert.equal(records.prepareDiscoveryBusiness(row,"TRAVEL_AGENCY","01234").documentNo,"01234");
  const same=records.prepareDiscoveryBusiness({...row,phone:"02165550123"},"SHORT");
  assert.equal(records.partialDiscoveryMatch(partial,same),"match");
  const conflict=records.prepareDiscoveryBusiness({...row,province:"Ankara",district:"Çankaya"},"SHORT");
  assert.equal(records.partialDiscoveryMatch(partial,conflict),"review");
});

test("Excel and CSV include real rows, Turkish text, source attribution and formula-safe strings",()=>{
  const row=fixture(),formula={...row,companyName:"=Fixture",phone:"+902165550123"};
  const book=XLSX.read(exportsService.discoveryWorkbook([row,formula]),{type:"buffer"});
  assert.deepEqual(book.SheetNames,["İşletmeler","Kaynak ve lisans"]);
  const sheet=book.Sheets["İşletmeler"], cells=XLSX.utils.sheet_to_json(sheet,{header:1,defval:""});
  assert.equal(cells.length,3);assert.deepEqual(cells[0],exportsService.discoveryHeaders);assert.equal(cells[1][0],row.companyName);assert.equal(cells[1].at(-1),data.OSM_LICENSE);
  assert.equal(sheet.A3.t,"s");assert.equal(sheet.A3.f,undefined);assert.equal(sheet.A3.v,"=Fixture");
  const csv=exportsService.discoveryCsv([formula]);assert.equal(csv.charCodeAt(0),0xfeff);assert.ok(csv.includes(`"'=Fixture"`));assert.ok(csv.includes(`"'+902165550123"`));assert.ok(csv.includes(data.OSM_CREDIT));
  const existing=XLSX.utils.book_new();XLSX.utils.book_append_sheet(existing,XLSX.utils.aoa_to_sheet([["İşletme adı *","Telefon *"],["Firma","02121111111"]]),"Veri");
  exportsService.appendDiscoverySources(existing,[{businessId:"fixture-id",record:row}]);assert.deepEqual(existing.SheetNames,["Veri","Keşif kaynakları"]);assert.equal(existing.Sheets.Veri.A1.v,"İşletme adı *");
});
