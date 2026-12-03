import {
  OSM_CREDIT, OSM_LICENSE, cleanText, countryName, foldDiscovery, instagramProfile, phoneValue,
  publicHttpUrl, publicMailbox, sameDiscoveryPlace, selectDiscoveryCandidates, type DiscoveryCandidateSelection, type DiscoverySearch, type LocationChoice,
  type OpenDiscoveryRecord, turkeyProvinces,
} from "@/lib/discovery-data";
import { DiscoveryProviderError } from "./google-places";
import { turkeyBoundaryIds,turkeyDistrictBounds,turkeyDistrictChoices } from "./tr-boundaries";

// Turkey is part of the Geofabrik Europe extract. The regional service
// explicitly permits low-volume commercial use, without an API key.
// Keep the worldwide provider for other countries. Selection is geographic,
// never a retry/failover after a provider refuses or times out.
export const OVERPASS_TURKEY_ENDPOINT = "https://ovp.dresel.systems/api/interpreter";
export const OVERPASS_WORLD_ENDPOINT = "https://overpass.private.coffee/api/interpreter";
export const OVERPASS_QUERY_SECONDS = 30;
export const OVERPASS_REQUEST_MS = 50000; // Includes upstream admission/queue time and response transfer; route has 60s.
const CACHE_TTL_MS=5*60*1000;
const CACHE_LIMIT=32;
// Cache successful, public-only observations briefly, per running worker. This
// keeps repeated identical searches off the shared service; tokens are always
// issued separately per CRM user. Failures are never cached or retried.
const openCache=new WeakMap<typeof fetch,Map<string,{expiresAt:number;rows:OpenDiscoveryRecord[];windowFull:boolean}>>();
const businessTags = ["amenity","shop","office","craft","healthcare","tourism","leisure","industrial","club","sport"];
// Aliases supplement name and arbitrary OSM tag search; the UI never restricts
// the user's search text to a predefined set of occupations.
const aliases: { words: string[]; tag: string; value: string; sector: string }[] = [
  {words:["dis hekimi","dis hekimleri","dis klinigi","dis klinikleri","disci","dentist","dental"],tag:"amenity",value:"dentist",sector:"Diş hekimliği"},
  {words:["dis hekimi","dis hekimleri","dis klinigi","dis klinikleri","disci","dentist","dental"],tag:"healthcare",value:"dentist",sector:"Diş hekimliği"},
  {words:["oto galeri","oto galerileri","oto galeriler","araba galerisi","arac satis","otomobil","car dealer"],tag:"shop",value:"car",sector:"Otomotiv"},
  {words:["hastane","hastaneler","hospital"],tag:"amenity",value:"hospital",sector:"Sağlık"},
  {words:["hastane","hastaneler","hospital"],tag:"healthcare",value:"hospital",sector:"Sağlık"},
  {words:["saglik","klinik","klinikler","poliklinik","clinic"],tag:"amenity",value:"clinic|doctors|hospital|dentist",sector:"Sağlık"},
  {words:["eczane","eczaneler","pharmacy"],tag:"amenity",value:"pharmacy",sector:"Eczane"},
  {words:["veteriner","veterinerler","veterinary"],tag:"amenity",value:"veterinary",sector:"Veteriner"},
  {words:["seyahat acentesi","seyahat acentalari","seyahat acenteleri","turizm acentesi","tur ajansi","travel agent","travel agency"],tag:"shop",value:"travel_agency",sector:"Seyahat acentesi"},
  {words:["seyahat acentesi","seyahat acentalari","seyahat acenteleri","turizm acentesi","travel agent","travel agency"],tag:"office",value:"travel_agent|travel_agency",sector:"Seyahat acentesi"},
  {words:["otel","oteller","pansiyon","konaklama","hotel"],tag:"tourism",value:"hotel|guest_house|motel|hostel",sector:"Konaklama"},
  {words:["restoran","restoranlar","lokanta","restaurant"],tag:"amenity",value:"restaurant",sector:"Restoran"},
  {words:["kafe","kahve","cafeler","cafe"],tag:"amenity",value:"cafe",sector:"Kafe"},
  {words:["firin","pastane","bakery"],tag:"shop",value:"bakery|pastry",sector:"Fırın / pastane"},
  {words:["market","supermarket","super market","bakkal"],tag:"shop",value:"supermarket|convenience",sector:"Market"},
  {words:["guzellik","kuafor","berber","hairdresser","beauty"],tag:"shop",value:"hairdresser|beauty",sector:"Güzellik ve bakım"},
  {words:["emlak","emlakcilar","gayrimenkul","estate agent"],tag:"office",value:"estate_agent",sector:"Emlak"},
  {words:["avukat","avukatlar","hukuk","lawyer"],tag:"office",value:"lawyer",sector:"Hukuk"},
  {words:["muhasebe","muhasebeci","mali musavir","accountant"],tag:"office",value:"accountant",sector:"Muhasebe"},
  {words:["sigorta","sigortaci","insurance"],tag:"office",value:"insurance",sector:"Sigorta"},
  {words:["lojistik","nakliye","tasimacilik","logistics"],tag:"office",value:"logistics|transport",sector:"Lojistik"},
  {words:["yazilim","bilisim","software","it company"],tag:"office",value:"it",sector:"Yazılım ve bilişim"},
  {words:["arac kiralama","oto kiralama","rent a car","car rental"],tag:"amenity",value:"car_rental",sector:"Araç kiralama"},
  {words:["oto servis","oto tamir","araba tamiri","car repair"],tag:"shop",value:"car_repair",sector:"Oto servisi"},
  {words:["cicekci","cicekciler","florist"],tag:"shop",value:"florist",sector:"Çiçekçi"},
  {words:["optik","gozlukcu","optician"],tag:"shop",value:"optician",sector:"Optik"},
  {words:["mobilya","mobilyaci","furniture"],tag:"shop",value:"furniture",sector:"Mobilya"},
  {words:["tekstil","giyim","clothes"],tag:"shop",value:"clothes|fabric",sector:"Tekstil"},
  {words:["mimar","mimarlik","architect"],tag:"office",value:"architect",sector:"Mimarlık"},
  {words:["insaat","muteahhit","construction"],tag:"office",value:"construction_company",sector:"İnşaat"},
  {words:["spor salonu","fitness","gym"],tag:"leisure",value:"fitness_centre|sports_centre",sector:"Spor"},
  {words:["okul","okullar","kolej","school"],tag:"amenity",value:"school|college|kindergarten",sector:"Eğitim"},
  {words:["kurs","dershane","dil okulu"],tag:"amenity",value:"language_school|training",sector:"Eğitim"},
];

// Compile the user text as literal characters in a quoted Overpass regex;
// Turkish dotted/dotless letters and common accents match either spelling.
function literalRegex(value:string) {
  // Multibyte characters must be complete alternations, not bytes inside
  // POSIX character classes on Overpass's regex implementation.
  const chars:Record<string,string>={i:"(i|I|ı|İ|î|Î|í|Í|ï|Ï)",s:"(s|S|ş|Ş|š|Š)",g:"(g|G|ğ|Ğ)",c:"(c|C|ç|Ç|č|Č)",o:"(o|O|ö|Ö|ó|Ó|ô|Ô)",u:"(u|U|ü|Ü|û|Û|ú|Ú)",a:"(a|A|â|Â|á|Á|ä|Ä)",e:"(e|E|ê|Ê|é|É|è|È|ë|Ë)",n:"(n|N|ñ|Ñ)"};
  return [...foldDiscovery(value)].map(c=>chars[c]||(c===" "?"[ _-]+":c.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"))).join("");
}
const quoted=JSON.stringify;
function boundaryRelation(parent:string,output:string,level:string,name:string,suffix?:string,province?:string) {
  const base=`rel(area.${parent})["boundary"="administrative"]${level}`;
  const keys=suffix?["name","name:tr"]:["name","name:en","name:tr"];
  // The searchable Turkish pickers select canonical display names. Use exact
  // tag matches for administrative boundaries in Turkey too: even a complex
  // anchored name regex can be expensive against the global relation index.
  // Accept the standard long names and common capitalisation variants.
  const raw=name.normalize("NFC").trim().replace(/\s+/gu," ");
  const locale=suffix?"tr-TR":"en-US";
  const title=(value:string)=>value.toLocaleLowerCase(locale).replace(/(^|[\s-])\p{L}/gu,letter=>letter.toLocaleUpperCase(locale));
  let names:string[];
  if(suffix){
    const ending=" "+suffix.toLocaleLowerCase("tr-TR");
    const short=raw.toLocaleLowerCase("tr-TR").endsWith(ending)?raw.slice(0,-ending.length):raw;
    const variants=[short,title(short)];
    if(suffix==="İlçesi"&&foldDiscovery(short)==="merkez"&&province)variants.push(province+" Merkez");
    names=[...new Set(variants.flatMap(value=>[value,value+" "+suffix]).concat(raw))];
  }else names=[...new Set([raw,title(raw)])];
  return `(${keys.flatMap(key=>names.map(value=>`${base}[${quoted(key)}=${quoted(value)}];`)).join("\n")});\nmap_to_area->.${output};`;
}

function searchBody(search:DiscoverySearch,target:string,box?:[number,number,number,number]|null) {
  const namedFilters='["name"][!disused][!abandoned]';
  const base=`nwr(${box?box.join(","):`area.${target}`})${namedFilters}`;
  // With a pinned district rectangle, use indexed tag/name + spatial lookups
  // first and apply the exact (live) administrative area to the small union
  // once. Never return candidates merely because they fall in the rectangle.
  const result=(parts:string[])=>`(${parts.join("\n")})${box?`->.candidates;\nnwr.candidates(area.${target});`:";"}`;
  const normalized=foldDiscovery(search.query);
  const exact=[...new Set(aliases.filter(alias=>alias.words.includes(normalized)).flatMap(alias=>
    alias.value.split("|").map(value=>`${base}[${quoted(alias.tag)}=${quoted(value)}];`)))];
  // A known sector uses only indexed tag equality filters. In particular the
  // hospital query no longer scans all named/tagged objects in the district.
  if(exact.length)return result(exact);

  // Other terms remain free-text. First identify the named objects in the
  // chosen area, then keep business POIs using fixed-key filters on that set.
  // Also match an exact OSM tag value (e.g. bicycle or auto_parts). Avoid
  // key-regex scans over the entire OSM tag index.
  const term=quoted(literalRegex(search.query));
  const names=["name","name:tr","name:en","brand","operator"].map(key=>`${base}[${quoted(key)}~${term},i];`);
  const value=normalized.replace(/[ -]+/g,"_");
  const byValue=/^[a-z0-9_]{2,80}$/.test(value)?businessTags.map(key=>`${base}[${quoted(key)}=${quoted(value)}];`):[];
  return `(${names.join("\n")})->.named;\n${result(businessTags.map(key=>`nwr.named[${quoted(key)}];`).concat(byValue))}`;
}

export function openPlacesQuery(search:DiscoverySearch) {
  const tr=search.country==="TR";
  const regionFilter='["boundary"="administrative"]';
  const level=(specific:string,generic:string)=>tr?`["admin_level"="${specific}"]`:`["admin_level"~"^(${generic})$"]`;
  const province=tr?turkeyProvinces.find(item=>foldDiscovery(item.name)===foldDiscovery(search.province)):undefined;
  if(tr&&!province)throw new DiscoveryProviderError(422,"Türkiye için listeden geçerli bir il seçin.");
  const target=search.neighborhood?"neighborhood":"district";
  const indexed=province?turkeyBoundaryIds(province.id,search.district):null;
  const box=indexed?.district?turkeyDistrictBounds(indexed.district):null;
  // Turkey's 81 provinces and 973 districts are already matched to stable
  // OSM relation IDs in a pinned, licensed administrative dataset. No global
  // name or geometry lookup is necessary for these ordinary searches.
  const provinceQuery=indexed
    ? `rel(${indexed.province})${regionFilter}["admin_level"="4"];\nmap_to_area->.province;`
    : province
    ? `area["ISO3166-2"=${quoted("TR-"+String(province.id).padStart(2,"0"))}]${regionFilter}["admin_level"="4"]->.province;`
    : `area["ISO3166-1"=${quoted(search.country)}]${regionFilter}["admin_level"="2"]->.country;\n.country out count;\n${boundaryRelation("country","province",level("4","3|4|5|6"),search.province)}`;
  const districtQuery=indexed?.district
    ? `rel(${indexed.district})${regionFilter}["admin_level"="6"];\nmap_to_area->.district;`
    : boundaryRelation("province","district",level("6","4|5|6|7|8|9"),search.district,tr?"İlçesi":undefined,province?.name);
  return `[out:json][timeout:${OVERPASS_QUERY_SECONDS}][maxsize:67108864];
${provinceQuery}
.province out count;
${districtQuery}
.district out count;
${search.neighborhood?`${boundaryRelation("district","neighborhood",level("8","7|8|9|10|11"),search.neighborhood,tr?"Mahallesi":undefined)}\n.neighborhood out count;`:""}
${searchBody(search,target,box)}
out tags ${search.limit} qt;`;
}

type OsmElement={type?:unknown;id?:unknown;tags?:Record<string,unknown>};

function sectorFor(tags:Record<string,unknown>) {
  const alias=aliases.find(a=>typeof tags[a.tag]==="string"&&a.value.split("|").includes(tags[a.tag] as string));
  if(alias)return alias.sector;
  return cleanText([tags.office,tags.shop,tags.healthcare,tags.amenity,tags.craft,tags.tourism,tags.leisure,tags.industrial].find(v=>typeof v==="string"),160).replace(/_/g," ");
}

export function openRecord(element:OsmElement, search:DiscoverySearch, observedAt:string, researchSite:boolean):OpenDiscoveryRecord|null {
  const {type,id,tags}=element;
  if(!tags||typeof tags!=="object"||Array.isArray(tags)||!["node","way","relation"].includes(String(type))||typeof id!=="number"||!Number.isSafeInteger(id)||id<=0)return null;
  const companyName=cleanText(tags["name:tr"]||tags.name,300);
  if(!companyName)return null;
  const sourceUrl=`https://www.openstreetmap.org/${type}/${id}`;
  const website=publicHttpUrl(tags["contact:website"]||tags.website||tags.url);
  const phone=phoneValue(tags["contact:phone"]||tags.phone);
  const email=publicMailbox(tags["contact:email"]||tags.email);
  const social=instagramProfile(tags["contact:instagram"]||tags.instagram);
  const neighborhood=cleanText(search.neighborhood||tags["addr:neighbourhood"]||tags["addr:suburb"],120);
  const street=cleanText(tags["addr:street"]||tags["addr:place"],200);
  const house=cleanText(tags["addr:housenumber"],80);
  const address=cleanText(tags["addr:full"]||(street?[street,house,neighborhood,search.district,search.province].filter(Boolean).join(", "):""),1000);
  return {provider:"openstreetmap",sourceId:`osm:${type}:${id}`,sourceUrl,observedAt,companyName,address,
    country:countryName(search.country),province:search.province,district:search.district,neighborhood,sector:sectorFor(tags),
    phone,email,website,instagramUsername:social.username,instagramUrl:social.url,
    phoneSource:phone?sourceUrl:"",emailSource:email?sourceUrl:"",instagramSource:social.url?sourceUrl:"",
    websiteState:!website?"no_website":researchSite?"pending":"not_requested",attribution:OSM_CREDIT,licenseUrl:OSM_LICENSE};
}

export async function limitedJson(response:Response, maxBytes:number) {
  if(Number(response.headers.get("content-length"))>maxBytes)throw new DiscoveryProviderError(502,"Kaynak yanıtı beklenenden büyük.");
  if(!response.body)throw new DiscoveryProviderError(502,"Kaynak boş yanıt döndürdü.");
  const reader=response.body.getReader();
  const buffers:Uint8Array[]=[];let length=0;
  try {
    for(;;){const value=await reader.read();if(value.done)break;length+=value.value.byteLength;if(length>maxBytes)throw new DiscoveryProviderError(502,"Kaynak yanıtı beklenenden büyük.");buffers.push(value.value);}
    return JSON.parse(Buffer.concat(buffers).toString("utf8"));
  } finally {await reader.cancel().catch(()=>{});}
}

export const OSM_DISCOVERY_CANDIDATE_LIMIT=1000;
export async function searchOpenPlaces(search:DiscoverySearch,researchSite:boolean,signal?:AbortSignal,fetcher:typeof fetch=fetch,selection?:DiscoveryCandidateSelection) {
  // A bounded wider source window is necessary when the first N POIs have
  // already been imported. Still make a single request and cap its size.
  const window=Math.min(OSM_DISCOVERY_CANDIDATE_LIMIT,Math.max(search.limit,Math.floor(selection?.osmWindow||search.limit)));
  const query=openPlacesQuery({...search,limit:window});
  const regional=search.country==="TR";
  const endpoint=regional?OVERPASS_TURKEY_ENDPOINT:OVERPASS_WORLD_ENDPOINT;
  const provider=regional?"dresel-europe":"private.coffee";
  if(signal?.aborted)throw new DiscoveryProviderError(499,"Tarama durduruldu.");
  let cache=openCache.get(fetcher);
  if(!cache){cache=new Map();openCache.set(fetcher,cache);}
  const cacheKey=JSON.stringify([endpoint,search.country,search.province,search.district,search.neighborhood,search.query,window,researchSite]);
  const cached=cache.get(cacheKey);
  if(cached&&cached.expiresAt>Date.now()){
    const rows=selectDiscoveryCandidates(cached.rows,search.limit,selection?.accept);
    if(cached.windowFull&&rows.length<search.limit)selection?.onOsmWindowFull?.();
    return rows.map(row=>({...row}));
  }
  if(cached)cache.delete(cacheKey);
  const started=Date.now(),timeout=AbortSignal.timeout(OVERPASS_REQUEST_MS);
  const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  let stage:"headers"|"body"="headers";
  // Standard form-encoded POST keeps all user search terms out of URLs.
  const method="POST";
  const log=(reason:string,detail:Record<string,string|number>={})=>console.warn("[discovery/overpass]",{provider,reason,stage,method,elapsedMs:Date.now()-started,...detail});
  const fail=(status:number,message:string,reason:string,detail?:Record<string,string|number>):never=>{
    log(reason,detail);throw new DiscoveryProviderError(status,message);
  };
  try {
    if(requestSignal.aborted)throw requestSignal.reason;
    const result=await fetcher(endpoint,{method,headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","Accept":"application/json","User-Agent":"KobiKolayCRMDiscovery/1.3 (+https://kobikolay.com/)"},
      body:new URLSearchParams({data:query}),signal:requestSignal,cache:"no-store",redirect:"error"});
    stage="body";
    if(!result.ok){
      await result.body?.cancel().catch(()=>{});
      const detail={httpStatus:result.status};
      if(result.status===429||result.status===406)fail(429,"Açık veri kaynağı yoğun veya istek sınırında. En az 30 saniye bekleyip yeniden deneyin.","rate_limit",detail);
      if(result.status===504)fail(504,"Açık veri sağlayıcısı sorguyu süresi içinde tamamlayamadı (HTTP 504). Daha küçük bir bölge seçin veya sonra yeniden deneyin.","upstream_timeout",detail);
      if(result.status===400)fail(502,"Açık veri sağlayıcısı sorguyu kabul etmedi (HTTP 400). Teknik kontrol gerekli.","rejected_query",detail);
      if(result.status===401||result.status===403)fail(503,"Açık veri sağlayıcısı erişimi reddetti. Tekrar tekrar denemeyin; teknik kontrol gerekli.","access_denied",detail);
      fail(503,`Açık veri hizmeti geçici olarak yanıt veremiyor (HTTP ${result.status}). Daha sonra yeniden deneyin.`,"http_failure",detail);
    }
    const response=await limitedJson(result,2*1024*1024);
    if(response?.remark){
      const remark=typeof response.remark==="string"?response.remark:"";
      if(/timed?\s*out|timeout/i.test(remark))fail(504,"Açık veri sağlayıcısı sorguyu süre sınırında durdurdu. Daha küçük bir bölge seçip yeniden deneyin.","query_timeout");
      if(/memory|maxsize/i.test(remark))fail(503,"Açık veri sorgusu sağlayıcının kaynak sınırına ulaştı. Daha küçük bir bölge veya daha belirgin bir arama kullanın.","query_resources");
      fail(502,"Açık veri sağlayıcısı eksik sonuç döndürdü. Daha sonra yeniden deneyin.","partial_response");
    }
    if(!Array.isArray(response?.elements))fail(502,"Açık veri kaynağından geçerli sonuç alınamadı.","invalid_response");
    const hierarchy=[...(search.country==="TR"?[]:["Ülke"]),"İl","İlçe",...(search.neighborhood?["Mahalle"]:[])];
    const counts=response.elements.filter((element:OsmElement)=>element?.type==="count");
    if(counts.length!==hierarchy.length)fail(502,"Açık veri sağlayıcısı bölge doğrulamasını tamamlayamadı. Daha sonra yeniden deneyin.","incomplete_boundaries");
    for(let i=0;i<counts.length;i++){
      if(Number(counts[i]?.tags?.total)!==1)fail(422,`${hierarchy[i]} sınırı açık kaynakta kesin olarak eşleştirilemedi. Seçimi kontrol edin; arama başka bir bölgeye genişletilmedi.`,"ambiguous_boundary",{level:i+1});
    }
    const records:OpenDiscoveryRecord[]=[];
    const observedAt=new Date().toISOString();
    for(const element of response.elements) {
      const row=element&&typeof element==="object"?openRecord(element,search,observedAt,researchSite):null;
      if(row&&!records.some(existing=>sameDiscoveryPlace(existing,row)))records.push(row);
      if(records.length===window)break;
    }
    const windowFull=response.elements.length-counts.length>=window;
    const selected=selectDiscoveryCandidates(records,search.limit,selection?.accept);
    if(windowFull&&selected.length<search.limit)selection?.onOsmWindowFull?.();
    if(!requestSignal.aborted){
      if(cache.size>=CACHE_LIMIT){const oldest=cache.keys().next();if(!oldest.done)cache.delete(oldest.value);}
      cache.set(cacheKey,{expiresAt:Date.now()+CACHE_TTL_MS,rows:records.map(row=>({...row})),windowFull});
    }
    console.info("[discovery/overpass]",{provider,reason:"ok",elapsedMs:Date.now()-started,count:selected.length});
    return selected;
  } catch(error) {
    if(signal?.aborted)throw new DiscoveryProviderError(499,"Tarama durduruldu.");
    if(timeout.aborted||(error instanceof Error&&error.name==="TimeoutError"))return fail(504,
      stage==="headers"
        ? `Açık veri bağlantısı zaman aşımına uğradı. Sağlayıcıdan ${OVERPASS_REQUEST_MS/1000} saniye içinde HTTP yanıtı alınamadı. Bölgeyi veya kayıt sayısını değiştirmek bağlantı sorununu çözmeyebilir.`
        : "Açık veri sağlayıcısının yanıtı alınırken zaman aşımı oluştu. Daha sonra yeniden deneyin.",
      "client_timeout");
    if(error instanceof DiscoveryProviderError)throw error;
    if(error instanceof SyntaxError)return fail(502,"Açık veri sağlayıcısı okunamayan bir yanıt döndürdü. Daha sonra yeniden deneyin.","invalid_json");
    const cause=error instanceof Error?error.cause:undefined;
    const code=cause&&typeof cause==="object"&&"code" in cause&&typeof cause.code==="string"&&/^[A-Z0-9_]{1,40}$/.test(cause.code)?cause.code:null;
    return fail(503,"Açık veri sağlayıcısına ağ bağlantısı kurulamadı. Daha sonra yeniden deneyin.","network_failure",code?{code}:{});
  }
}

export async function turkeyLocations(kind:"district"|"neighborhood",id:number,fetcher:typeof fetch=fetch):Promise<LocationChoice[]> {
  if(kind==="district")return turkeyDistrictChoices(id);
  const path=`neighborhoods?districtId=${id}&limit=1000&fields=id,name&sort=name`;
  try {
    const response=await fetcher("https://api.turkiyeapi.dev/v1/"+path,{signal:AbortSignal.timeout(8000),redirect:"error",next:{revalidate:86400}});
    if(!response.ok)throw new Error("Location provider unavailable");
    const body=await limitedJson(response,512*1024);
    if(!Array.isArray(body.data))throw new Error("Invalid location response");
    return body.data.map((item:{id?:unknown;name?:unknown})=>({id:Number(item.id),name:cleanText(item.name,120)}))
      .filter((item:LocationChoice)=>Number.isSafeInteger(item.id)&&item.id>0&&item.name).sort((a:LocationChoice,b:LocationChoice)=>a.name.localeCompare(b.name,"tr"));
  } catch {throw new DiscoveryProviderError(502,"Bölge listesi alınamadı. Bölge adını elle girebilirsiniz.");}
}
