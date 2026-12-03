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
      if(target.endsWith(".json")&&fs.existsSync(target))return JSON.parse(fs.readFileSync(target,"utf8"));
    }
    return local(name);
  }
  new Function("module","exports","require",source)(module,module.exports,resolve);
  return module.exports;
}
const data=load("lib/discovery-data.ts");
const osm=load("services/discovery/open-places.ts");
const trBoundaries=load("services/discovery/tr-boundaries.ts");
const google=load("services/discovery/google-places.ts");
const sites=load("services/discovery/site-contacts.ts");
const records=load("services/discovery/records.ts");
const exportsService=load("services/discovery/workbooks.ts");
const overture=load("services/discovery/overture-places.ts");
const outline=load("services/discovery/overture-boundaries.ts");
const multi=load("services/discovery/search.ts");
const categoryHistory=load("services/discovery/category-history.ts");
const search={country:"TR",province:"İstanbul",district:"Ümraniye",neighborhood:"Atakent",query:"diş hekimleri",limit:50};
const observed="2026-12-01T10:00:00.000Z";
const point=(id,tags,type="node")=>({type,id,tags});

const hotelSearch={country:"TR",province:"İstanbul",district:"Beşiktaş",neighborhood:"",query:"otel",limit:20};
const sourceCatalog=require("../src/data/discovery-overture-places.json");
const hotelAsset=sourceCatalog.files.find(file=>file.id==="00008");
const placeFixture=(patch={})=>({
  id:"11111111-2222-4333-8444-555555555555",names:{primary:"Örnek Otel"},basic_category:"hotel",taxonomy:{primary:"hotel",hierarchy:["travel","hotel"]},
  bbox:{xmin:29.006,ymin:41.043},addresses:[{freeform:"Sinanpaşa Mah. Örnek Sokak 1, Beşiktaş",country:"TR"}],
  photos:[],phones:["+90 212 555 01 23"],emails:["person@example.test","info@hotel.example.test"],websites:["https://hotel.example.test"],socials:["https://instagram.com/hotel_fixture"],confidence:0.9,operating_status:"open",...patch,
});
const overtureFixture=(patch={},research=true)=>overture.overtureRecord(placeFixture(patch),hotelSearch,hotelAsset.sourceUrl,observed,research);

test("Overture beta uses pinned district polygons, Turkish categories and only valid public institutional contacts",()=>{
  const district=outline.overtureDistrict(hotelSearch);
  assert.ok(district);assert.ok(outline.insideOvertureDistrict(29.006,41.043,district));
  assert.equal(outline.insideOvertureDistrict(29.05,41.04,district),false,"Bounding box alone must not include the Bosphorus/outside district");
  const row=overtureFixture();assert.ok(row);assert.equal(row.provider,"overture");assert.equal(row.email,"info@hotel.example.test");
  assert.equal(row.phone,"+90 212 555 01 23");assert.equal(row.instagramUsername,"hotel_fixture");assert.equal(row.websiteState,"pending");
  assert.equal(row.licenseUrl,data.OVERTURE_LICENSE);assert.ok(row.sourceUrl.includes(placeFixture().id));assert.ok(data.openDiscoveryRecordSchema.safeParse(row).success);
  assert.equal(overtureFixture({emails:["personal@example.test"]}).email,"");
  assert.equal(overtureFixture({operating_status:"temporarily_closed"}),null);
  assert.equal(overtureFixture({confidence:0.2}),null);
  assert.equal(overtureFixture({bbox:{xmin:29.05,ymin:41.04}}),null);
  assert.equal(overtureFixture({addresses:[{freeform:"Example",country:"GR"}]}),null);
  assert.equal(overtureFixture({basic_category:"bar",taxonomy:{primary:"hotel_bar",hierarchy:["bar"]}}),null);
  const forSearch=(patch,query,neighborhood="")=>overture.overtureRecord(placeFixture(patch),{...hotelSearch,query,neighborhood},hotelAsset.sourceUrl,observed,false);
  assert.equal(forSearch({basic_category:"auto_dealer",taxonomy:{primary:"used_auto_dealer"}},"oto galeri").sector,"Otomotiv");
  assert.equal(forSearch({basic_category:"dental_clinic",taxonomy:{primary:"dental_clinic"}},"DİŞ HEKİMLERİ").sector,"Diş hekimliği");
  assert.equal(forSearch({},"ornek otel").companyName,"Örnek Otel");
  assert.equal(forSearch({},"otel","Sinanpaşa").neighborhood,"Sinanpaşa");
  assert.equal(forSearch({},"otel","Levent"),null);
  assert.equal(outline.overtureDistrict({...hotelSearch,country:"NL"}),null);
  assert.equal(outline.overtureDistrict({...hotelSearch,province:"Ankara"}),null);
  let n=0;for(const province of data.turkeyProvinces)for(const d of trBoundaries.turkeyDistrictChoices(province.id)){assert.ok(outline.overtureDistrict({...hotelSearch,province:province.name,district:d.name}));n++;}assert.equal(n,973);
});

test("Overture reads only intersecting Parquet row groups and rejects ignored ranges / excessive reads",async()=>{
  const stat=(path,min,max)=>({meta_data:{path_in_schema:path.split("."),statistics:{min,max},total_compressed_size:12n}});
  const group=(x1,y1,x2,y2)=>({num_rows:10n,columns:[stat("bbox.xmin",x1,x2),stat("bbox.xmax",x1,x2),stat("bbox.ymin",y1,y2),stat("bbox.ymax",y1,y2)]});
  const groups=overture.overtureRowGroups({row_groups:[group(0,0,1,1),group(28,41,30,42),group(35,40,36,41)]},[28.99,41.03,29.06,41.11]);
  assert.deepEqual(groups,[{start:10,end:20,bytes:48}]);
  const controller=new AbortController(),budget={bytes:0};let calls=0;
  const file=overture.overtureRangeFile(hotelAsset,budget,controller.signal,async(url,options)=>{
    calls++;assert.equal(url,hotelAsset.url);assert.equal(options.headers.Range,"bytes=0-3");
    return new Response(new Uint8Array([1,2,3,4]),{status:206,headers:{"content-range":`bytes 0-3/${hotelAsset.byteLength}`}});
  });
  assert.deepEqual([...new Uint8Array(await file.slice(0,4))],[1,2,3,4]);assert.equal(budget.bytes,4);
  await assert.rejects(file.slice(0,20*1024*1024),/budget/);assert.equal(calls,1);
  const wrong=overture.overtureRangeFile(hotelAsset,{bytes:0},controller.signal,async()=>new Response("ignored range"));
  await assert.rejects(wrong.slice(0,4),/range response/);
});

test("independent source selection keeps partial results and merges only corroborated businesses with provenance",async()=>{
  const row=overtureFixture({emails:[],websites:[],socials:[]});
  const other=osm.openRecord(point(999,{name:"Örnek Otel",tourism:"hotel","addr:full":row.address,phone:row.phone,email:"info@hotel.example.test",website:"https://hotel.example.test"}),hotelSearch,observed,true);
  const combined=multi.mergeDiscoveryResults([row,other],20);
  assert.equal(combined.length,1);assert.equal(combined[0].email,other.email);assert.equal(combined[0].emailSource,other.sourceUrl);assert.equal(combined[0].websiteState,"pending");
  assert.equal(data.discoveryRecordSources(combined[0]).length,2);
  assert.equal(multi.mergeDiscoveryResults([row,{...other,address:"Farklı Şube"}],20).length,2);
  const result=await multi.searchDiscoveryPlaces(hotelSearch,false,"auto",undefined,{overture:async()=>[row],osm:async()=>{throw new google.DiscoveryProviderError(503,"OSM geçici hata");}});
  assert.equal(result.rows.length,1);assert.equal(result.sources.find(s=>s.provider==="osm").status,"unavailable");
  const direct=await multi.searchDiscoveryPlaces(hotelSearch,false,"overture",undefined,{overture:async()=>[row],osm:async()=>assert.fail("OSM must not be requested for Overture-only mode")});
  assert.equal(direct.rows[0].provider,"overture");
  const foreign=await multi.searchDiscoveryPlaces({...hotelSearch,country:"NL"},false,"auto",undefined,{overture:async()=>assert.fail("Unsupported area"),osm:async()=>[other]});
  assert.equal(foreign.sources.find(s=>s.provider==="overture").status,"skipped");
  const old=process.env.AUTH_SECRET;process.env.AUTH_SECRET="synthetic-overture-test-key";
  try{const signed=records.signDiscoveryRecord(combined[0],"fixture",1000);assert.deepEqual(records.readDiscoveryToken(signed.token,"fixture",1100),data.openDiscoveryRecordSchema.parse(combined[0]));}
  finally{if(old===undefined)delete process.env.AUTH_SECRET;else process.env.AUTH_SECRET=old;}
  const cells=exportsService.discoveryCells(combined[0]);assert.match(cells.at(-2),/Overture Maps/);assert.match(cells.at(-2),/OpenStreetMap/);assert.ok(cells.at(-1).includes(data.OVERTURE_LICENSE));assert.ok(cells.at(-1).includes(data.OSM_LICENSE));
});

function fixtureHotels(count=90){
  return Array.from({length:count},(_,index)=>osm.openRecord(point(30001+index,{name:`Fixture Hotel ${String(index+1).padStart(3,"0")}`,tourism:"hotel","addr:full":`Örnek Sokak ${index+1}, Beşiktaş`,phone:"0212555"+String(index+1).padStart(4,"0"),email:`info@hotel-${index+1}.example.test`,website:`https://hotel-${index+1}.example.test`}),hotelSearch,observed,false));
}
function historyRow(record){return {companyName:record.companyName,documentNo:null,contacts:[{phone:record.phone,email:record.email,address:record.address,province:record.province,district:record.district}],discoverySources:[{id:record.sourceId,data:record}]};}

test("50 found, 35 transferred: tomorrow's 30 omit only imported records, fill from later candidates, and respect target category",async()=>{
  const candidates=fixtureHotels();
  const empty=categoryHistory.buildCategoryDiscoveryHistory([],hotelSearch);
  const providers={overture:async(search,research,signal,selection)=>data.selectDiscoveryCandidates(candidates,search.limit,selection?.accept),osm:async()=>assert.fail("only one provider selected")};
  const run=(scope,limit,filter="unimported")=>multi.searchDiscoveryPlaces({...hotelSearch,limit},false,"overture",undefined,providers,{...scope,filter});
  const first=(await run(empty,50)).rows;assert.equal(first.length,50);
  const imported=first.slice(0,35),scope=categoryHistory.buildCategoryDiscoveryHistory(imported.map(historyRow),hotelSearch);
  const second=(await run(scope,30)).rows;
  assert.equal(second.length,30);assert.ok(second.every(record=>!scope.isImported(record)));
  assert.ok(first.slice(35).every(record=>second.some(row=>row.sourceId===record.sourceId)),"Query-only records must return");
  assert.equal(second.filter(record=>!first.some(row=>row.sourceId===record.sourceId)).length,15,"Fill beyond first 50");
  assert.equal((await run(scope,50,"imported")).rows.length,35);
  assert.equal((await run(scope,50,"all")).rows.length,50);
  assert.equal((await run(empty,30)).rows[0].sourceId,first[0].sourceId,"A different category must allow the same business");
  const otherProvider={...overtureFixture(),companyName:first[0].companyName,phone:first[0].phone,email:first[0].email,address:first[0].address};
  assert.equal(scope.isImported(otherProvider),true,"Cross-provider identity match uses same company and contact");
  assert.equal(scope.isImported({...otherProvider,address:"Farklı şube",phone:"02125559999",email:"info@other.example.test"}),false,"Never suppress a branch on name alone");
  const exactRef={...otherProvider,relatedSources:data.discoveryRecordSources(first[0])};
  assert.equal(scope.isImported(exactRef),true,"Corroborating source ID is recognized");
});

test("OSM reads a bounded wider window before hiding imports and its raw cache is category-neutral",async()=>{
  const candidates=fixtureHotels(90),seen=new Set(candidates.slice(0,35).map(row=>row.sourceId));let calls=0;
  const responseElements=candidates.map((row,index)=>point(30001+index,{name:row.companyName,tourism:"hotel","addr:full":row.address,phone:row.phone,email:row.email,website:row.website}));
  const fetcher=async(url,request)=>{calls++;assert.match(request.body.get("data"),/out tags 90 qt;/);return Response.json({elements:[{type:"count",tags:{total:1}},{type:"count",tags:{total:1}},...responseElements]});};
  const search={...hotelSearch,limit:30};
  const rows=await osm.searchOpenPlaces(search,false,undefined,fetcher,{osmWindow:90,accept:record=>!seen.has(record.sourceId)});
  assert.equal(rows.length,30);assert.equal(rows[0].sourceId,"osm:node:30036");
  const other=await osm.searchOpenPlaces(search,false,undefined,fetcher,{osmWindow:90,accept:()=>true});
  assert.equal(other.length,30);assert.equal(other[0].sourceId,"osm:node:30001");assert.equal(calls,1);
  let full=false;const none=await osm.searchOpenPlaces(search,false,undefined,fetcher,{osmWindow:90,accept:()=>false,onOsmWindowFull:()=>{full=true;}});
  assert.equal(none.length,0);assert.ok(full);assert.equal(calls,1);
});
const fixture=(overrides={})=>osm.openRecord(point(1234,{name:"Şeker Diş Fixture",amenity:"dentist","addr:street":"Gül Sokak","addr:housenumber":"7","contact:phone":"+90 216 555 01 23","contact:email":"info@clinic.example.test",website:"https://clinic.example.test/","contact:instagram":"@seker_fixture",...overrides}),search,observed,true);

test("arbitrary free text with a bounded country, city, district and optional neighborhood",()=>{
  assert.equal(data.turkeyProvinces.length,81);
  assert.equal(data.turkeyProvinces.find(p=>p.name==="İstanbul").id,34);
  assert.ok(data.countryOptions.some(c=>c.code==="NL"));
  assert.equal(data.discoverySearchSchema.safeParse({...search,query:"Özgür Çiçek Atölyesi (A&B)"}).success,true);
  assert.equal(data.discoverySearchSchema.safeParse({...search,district:""}).success,false);
  assert.equal(data.discoverySearchSchema.safeParse({...search,limit:101}).success,false);
  const query=osm.openPlacesQuery(search);
  assert.match(query,/rel\(223474\)/);
  assert.match(query,/rel\(1276890\)/);
  assert.doesNotMatch(query,/area\["ISO3166-1"/);
  assert.match(query,/rel\(area\.district\)/);
  assert.match(query,/\.neighborhood out count;/);
  assert.match(query,/\["amenity"="dentist"\]/);
  assert.doesNotMatch(query,/\[~/);
  assert.match(query,/nwr\.candidates\(area\.neighborhood\);/);
  assert.match(query,/out tags 50 qt;/);
  assert.match(osm.openPlacesQuery({...search,neighborhood:"",query:"oto galeriler"}),/\["shop"="car"\]/);
  const hospital=osm.openPlacesQuery({...search,province:"Ankara",district:"Çankaya",neighborhood:"",query:"hastane",limit:5});
  assert.match(hospital,/rel\(223422\)/);
  assert.match(hospital,/rel\(1812321\)/);
  assert.doesNotMatch(hospital,/rel\(area\.province\)/);
  assert.match(hospital,/\["amenity"="hospital"\]/);
  assert.match(hospital,/\["healthcare"="hospital"\]/);
  assert.match(hospital,/nwr\(39\.5[\d]+,32\.5[\d]+,40\.0[\d]+,33\.2[\d]+\)/);
  assert.match(hospital,/\)->\.candidates;\s*nwr\.candidates\(area\.district\);/);
  assert.doesNotMatch(hospital,/~|\.named/);
  assert.match(hospital,/out tags 5 qt;/);
  const free=osm.openPlacesQuery({...search,neighborhood:"",query:"Zeytin Atölyesi"});
  assert.match(free,/\.district out count;/);
  assert.match(free,/\(i\|I\|ı\|İ/);
  assert.match(free,/nwr\.named\["shop"\]/);
  assert.match(free,/nwr\.candidates\(area\.district\);/);
  assert.doesNotMatch(free,/\[~/);
  assert.match(osm.openPlacesQuery({...search,neighborhood:"",query:"auto parts"}),/\["shop"="auto_parts"\]/);
  assert.throws(()=>osm.openPlacesQuery({...search,province:"Nonexistent fixture province"}),/geçerli bir il/);
  const foreign=osm.openPlacesQuery({...search,country:"NL",province:"Noord-Holland",district:"Amsterdam",neighborhood:"",query:"hotel"});
  assert.match(foreign,/area\["ISO3166-1"="NL"\]/);
  assert.match(foreign,/\.country out count;/);
  const manualBoundary=osm.openPlacesQuery({...search,province:"Ankara",district:"Yeni İdari Alan",neighborhood:"",query:"hastane"});
  assert.match(manualBoundary,/rel\(area\.province\)/);
  assert.match(manualBoundary,/\["name"="Yeni İdari Alan"\]/);
  assert.doesNotMatch(manualBoundary,/\.candidates/);
  assert.equal(data.foldDiscovery("ŞEKER IŞIL ÇIĞ"),"seker isil cig");
});

test("licensed pinned Turkish geography provides 973 districts without an external lookup and matches the exact parent",async()=>{
  const ids=new Set(),relations=new Set();let total=0;
  for(const province of data.turkeyProvinces){
    const districts=await osm.turkeyLocations("district",province.id,async()=>assert.fail("Local district choices must not call the network"));
    assert.ok(districts.length>0);
    for(const district of districts){
      const result=trBoundaries.turkeyBoundaryIds(province.id,district.name);
      assert.ok(result?.province>0&&result?.district>0);ids.add(district.id);relations.add(result.district);total++;
      const box=trBoundaries.turkeyDistrictBounds(result.district);
      assert.ok(box?.length===4&&box[0]<box[2]&&box[1]<box[3]&&box.every(Number.isFinite));
    }
  }
  assert.equal(total,973);assert.equal(ids.size,973);assert.equal(relations.size,973);
  assert.deepEqual(trBoundaries.turkeyBoundaryIds(6,"cankaya"),{province:223422,district:1812321});
  const cankayaBox=trBoundaries.turkeyDistrictBounds(1812321);
  assert.ok(cankayaBox[0]<39.65827&&cankayaBox[1]<32.62651&&cankayaBox[2]>39.93763&&cankayaBox[3]>33.14354);
  assert.equal(trBoundaries.turkeyDistrictBounds(0),null);
  assert.equal(trBoundaries.turkeyBoundaryIds(34,"Çankaya").district,null);
  assert.equal(trBoundaries.turkeyBoundaryIds(4,"Patnos").district,1780615);
  assert.equal(trBoundaries.turkeyBoundaryIds(45,"Yunusemre").district,3668268);
  assert.ok((await osm.turkeyLocations("district",6)).some(d=>d.id===1231&&d.name==="Çankaya"));
  const neighborhoods=await osm.turkeyLocations("neighborhood",1231,async(url)=>{
    assert.match(url,/neighborhoods\?districtId=1231/);return Response.json({data:[{id:9001,name:"Ayrancı"}]});
  });
  assert.deepEqual(neighborhoods,[{id:9001,name:"Ayrancı"}]);
});

test("open-data provider preserves only observed fields, deduplicates and fails closed for ambiguous geography",async()=>{
  const tags={name:"Şeker Diş Fixture",amenity:"dentist","contact:phone":"02165550123","addr:street":"Gül Sokak","addr:housenumber":"7","contact:email":"info@clinic.example.test"};
  let calls=0;
  const count=(total="1")=>({type:"count",tags:{total}});
  const fetcher=async(url,options)=>{
    calls++;assert.equal(url,osm.OVERPASS_TURKEY_ENDPOINT);
    assert.equal(options.cache,"no-store");assert.equal(options.method,"POST");assert.match(options.body.get("data"),/out tags 50/);
    return Response.json({elements:[count(),count(),count(),point(1,tags),point(2,tags,"way"),point(3,{name:"Çağrı Fixture",office:"it"})]});
  };
  const rows=await osm.searchOpenPlaces(search,true,undefined,fetcher);
  assert.equal(calls,1);assert.equal(rows.length,2);assert.equal(rows[0].province,"İstanbul");assert.equal(rows[0].district,"Ümraniye");
  assert.equal(rows[0].sourceUrl,"https://www.openstreetmap.org/node/1");assert.equal(rows[0].attribution,data.OSM_CREDIT);
  assert.equal(rows[1].phone,"");assert.equal(rows[1].email,"");assert.equal(rows[1].address,"");assert.equal(rows[1].instagramUrl,"");
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[count("0"),count(),count(),point(1,tags)]})),/İl sınırı.*kesin olarak eşleştirilemedi/);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[count(),count("2"),count()]})),/İlçe sınırı.*kesin olarak eşleştirilemedi/);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[count(),count(),count("0")]})),/Mahalle sınırı.*kesin olarak eşleştirilemedi/);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[count(),count()]})),/bölge doğrulamasını tamamlayamadı/);
  assert.deepEqual(await osm.searchOpenPlaces(search,true,undefined,async()=>Response.json({elements:[count(),count(),count()]})),[]);
  await assert.rejects(osm.searchOpenPlaces(search,true,undefined,async()=>new Response("busy",{status:429})),/yoğun/);
});

test("Overpass has a bounded timeout including admission time and distinct actionable provider failures",async()=>{
  assert.ok(osm.OVERPASS_REQUEST_MS >= (osm.OVERPASS_QUERY_SECONDS+15)*1000);
  assert.ok(osm.OVERPASS_REQUEST_MS<60000);
  const cases=[
    [async()=>{throw new DOMException("elapsed","TimeoutError");},504,new RegExp(`Sağlayıcıdan ${osm.OVERPASS_REQUEST_MS/1000} saniye içinde HTTP yanıtı alınamadı`)],
    [async()=>new Response(new ReadableStream({start(controller){controller.error(new DOMException("elapsed","TimeoutError"));}})),504,/yanıtı alınırken zaman aşımı/],
    [async()=>{throw new TypeError("fetch failed",{cause:{code:"ENOTFOUND"}});},503,/ağ bağlantısı kurulamadı/],
    [async()=>new Response("html",{status:200}),502,/okunamayan bir yanıt/],
    [async()=>new Response("busy",{status:504}),504,/HTTP 504/],
    [async()=>new Response("busy",{status:503}),503,/HTTP 503/],
    [async()=>new Response("denied",{status:403}),503,/erişimi reddetti/],
    [async()=>new Response("invalid",{status:400}),502,/HTTP 400/],
    [async()=>new Response("limit",{status:406}),429,/30 saniye/],
    [async()=>Response.json({remark:"Query timed out in statement.",elements:[]}),504,/süre sınırında durdurdu/],
    [async()=>Response.json({remark:"Query run out of memory",elements:[]}),503,/kaynak sınırına ulaştı/],
  ];
  for(const [fetcher,status,message] of cases){
    let calls=0;
    await assert.rejects(osm.searchOpenPlaces(search,false,undefined,async(...args)=>{calls++;return fetcher(...args);}),error=>error.status===status&&message.test(error.message));
    assert.equal(calls,1,"A rejected request must not trigger automatic retries or another endpoint.");
  }
  const controller=new AbortController();controller.abort();
  await assert.rejects(osm.searchOpenPlaces(search,false,controller.signal,async()=>assert.fail("Cancelled request should not reach provider")),error=>error.status===499);
});

test("Turkish searches use the regional endpoint and overseas searches keep the worldwide endpoint; all terms stay in POST",async()=>{
  const counts=[{type:"count",tags:{total:"1"}},{type:"count",tags:{total:"1"}}];
  const target={...search,province:"Ankara",district:"Çankaya",neighborhood:"",query:"hastane",limit:5};
  let calls=0;
  await osm.searchOpenPlaces(target,false,undefined,async(url,options)=>{
    calls++;assert.equal(url,osm.OVERPASS_TURKEY_ENDPOINT);assert.equal(options.method,"POST");
    assert.equal(options.body.get("data"),osm.openPlacesQuery(target));assert.equal(new URL(url).search,"");
    return Response.json({elements:counts});
  });
  await osm.searchOpenPlaces({...target,query:"Örnek İşletme"},false,undefined,async(url,options)=>{
    calls++;assert.equal(url,osm.OVERPASS_TURKEY_ENDPOINT);assert.equal(options.method,"POST");assert.equal(new URL(url).search,"");
    assert.match(options.body.get("data"),/\.named/);return Response.json({elements:counts});
  });
  await osm.searchOpenPlaces({...target,country:"NL",province:"Noord-Holland",district:"Amsterdam"},false,undefined,async(url,options)=>{
    calls++;assert.equal(url,osm.OVERPASS_WORLD_ENDPOINT);assert.equal(options.method,"POST");
    assert.match(options.body.get("data"),/\.country out count/);return Response.json({elements:[...counts,counts[0]]});
  });
  assert.equal(calls,3);
});

test("successful identical public queries use a short worker cache without mixing scopes, and rejected requests stay uncached",async()=>{
  const target={...search,province:"Ankara",district:"Çankaya",neighborhood:"",query:"hastane",limit:5};
  const counts=[{type:"count",tags:{total:"1"}},{type:"count",tags:{total:"1"}}];
  let calls=0;
  const fetcher=async()=>{calls++;return Response.json({elements:[...counts,point(99,{name:"Test Hastanesi",amenity:"hospital",website:"https://hospital.example.test/"})]});};
  const first=await osm.searchOpenPlaces(target,false,undefined,fetcher);
  first[0].companyName="Modified by caller";
  const repeat=await osm.searchOpenPlaces(target,false,undefined,fetcher);
  assert.equal(calls,1);assert.equal(repeat[0].companyName,"Test Hastanesi");
  assert.equal((await osm.searchOpenPlaces(target,true,undefined,fetcher))[0].websiteState,"pending");
  await osm.searchOpenPlaces({...target,district:"Keçiören"},false,undefined,fetcher);
  await osm.searchOpenPlaces({...target,limit:10},false,undefined,fetcher);
  assert.equal(calls,4);
  const controller=new AbortController();controller.abort();
  await assert.rejects(osm.searchOpenPlaces(target,false,controller.signal,fetcher),error=>error.status===499);
  assert.equal(calls,4);
  let failures=0;const busy=async()=>{failures++;return new Response("busy",{status:429});};
  await assert.rejects(osm.searchOpenPlaces(target,false,undefined,busy),error=>error.status===429);
  await assert.rejects(osm.searchOpenPlaces(target,false,undefined,busy),error=>error.status===429);
  assert.equal(failures,2);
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
