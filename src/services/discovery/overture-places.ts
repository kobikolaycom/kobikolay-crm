import { parquetMetadataAsync, parquetReadObjects, type AsyncBuffer, type FileMetaData, type RowGroup } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import catalog from "@/data/discovery-overture-places.json";
import { OVERTURE_CREDIT, OVERTURE_LICENSE, cleanText, countryName, foldDiscovery, instagramProfile, phoneValue, publicHttpUrl, publicMailbox, selectDiscoveryCandidates, type DiscoveryCandidateSelection, type DiscoverySearch, type OpenDiscoveryRecord } from "@/lib/discovery-data";
import { DiscoveryProviderError } from "./google-places";
import { insideOvertureDistrict, intersectsBounds, overtureDistrict, type Bounds } from "./overture-boundaries";

export const OVERTURE_RELEASE = catalog.release;
const TIME_LIMIT = 42000;
const BYTE_LIMIT = 64 * 1024 * 1024;
const RANGE_LIMIT = 12 * 1024 * 1024;
const ROW_LIMIT = 400000;
const columns = ["id", "names", "bbox", "basic_category", "taxonomy", "addresses", "phones", "websites", "emails", "socials", "confidence", "operating_status"];
type Asset = typeof catalog.files[number];
type Place = Record<string,unknown>;
const object = (value:unknown):Place => value && typeof value==="object" && !Array.isArray(value) ? value as Place : {};
const list = (value:unknown): unknown[] => Array.isArray(value) ? value : [];
const first = (values:unknown, clean:(value:unknown)=>string) => list(values).map(clean).find(Boolean) || "";
const normalized = (value:string) => foldDiscovery(value.replace(/_/g," "));

// Keep the free-text search. Aliases supplement names and the provider's
// category taxonomy for commonly requested Turkish industries.
const aliases: { words:string[]; codes:string[]; label:string }[] = [
  {words:["otel","oteller","konaklama","hotel","pansiyon"],codes:["hotel","hostel","motel","guest_house","bed_and_breakfast","resort"],label:"Konaklama"},
  {words:["restoran","restoranlar","lokanta","restaurant"],codes:["restaurant","fast_food_restaurant"],label:"Restoran"},
  {words:["oto galeri","oto galerileri","oto galeriler","araba galerisi","arac satis","otomobil","car dealer"],codes:["auto_dealer","car_dealer","used_auto_dealer"],label:"Otomotiv"},
  {words:["dis hekimi","dis hekimleri","dis klinigi","dis klinikleri","disci","dentist","dental"],codes:["dental_clinic","dentist","orthodontist"],label:"Diş hekimliği"},
  {words:["hastane","hastaneler","hospital"],codes:["hospital"],label:"Sağlık"},
  {words:["saglik","klinik","klinikler","poliklinik","clinic"],codes:["health_care","outpatient_care_facility","dental_clinic","hospital","medical_service","doctors_office"],label:"Sağlık"},
  {words:["eczane","eczaneler","pharmacy"],codes:["pharmacy"],label:"Eczane"},
  {words:["veteriner","veterinerler","veterinary"],codes:["veterinarian","veterinary_service","animal_hospital"],label:"Veteriner"},
  {words:["seyahat acentesi","seyahat acentalari","seyahat acenteleri","turizm acentesi","tur ajansi","travel agent","travel agency"],codes:["travel_agency","travel_agent","travel_service","tour_operator"],label:"Seyahat acentesi"},
  {words:["kafe","kahve","cafeler","cafe"],codes:["cafe","coffee_shop"],label:"Kafe"},
  {words:["firin","pastane","bakery"],codes:["bakery","pastry_shop"],label:"Fırın / pastane"},
  {words:["market","supermarket","super market","bakkal"],codes:["grocery_store","supermarket","convenience_store"],label:"Market"},
  {words:["guzellik","kuafor","berber","hairdresser","beauty"],codes:["beauty_salon","hair_salon","barber_shop","personal_or_beauty_service"],label:"Güzellik ve bakım"},
  {words:["emlak","emlakcilar","gayrimenkul","estate agent"],codes:["real_estate_service","real_estate_agent"],label:"Emlak"},
  {words:["avukat","avukatlar","hukuk","lawyer"],codes:["attorney_or_law_firm","lawyer"],label:"Hukuk"},
  {words:["muhasebe","muhasebeci","mali musavir","accountant"],codes:["accountant","accounting_service","accounting_firm"],label:"Muhasebe"},
  {words:["sigorta","sigortaci","insurance"],codes:["insurance_agency","insurance_service"],label:"Sigorta"},
  {words:["lojistik","nakliye","tasimacilik","logistics"],codes:["b2b_transportation_and_storage_service","freight_and_cargo_service","logistics_service","moving_service"],label:"Lojistik"},
  {words:["yazilim","bilisim","software","it company"],codes:["software_company","information_technology_company","it_service"],label:"Yazılım ve bilişim"},
  {words:["arac kiralama","oto kiralama","rent a car","car rental"],codes:["car_rental_service"],label:"Araç kiralama"},
  {words:["oto servis","oto tamir","araba tamiri","car repair"],codes:["automotive_repair","automotive_service"],label:"Oto servisi"},
  {words:["cicekci","cicekciler","florist"],codes:["florist","flower_shop"],label:"Çiçekçi"},
  {words:["optik","gozlukcu","optician"],codes:["optician","eyewear_store"],label:"Optik"},
  {words:["mobilya","mobilyaci","furniture"],codes:["furniture_store"],label:"Mobilya"},
  {words:["tekstil","giyim","clothes"],codes:["fashion_and_apparel_store","clothing_store","fabric_store"],label:"Tekstil"},
  {words:["mimar","mimarlik","architect"],codes:["architect","architecture_firm"],label:"Mimarlık"},
  {words:["insaat","muteahhit","construction"],codes:["construction_company","construction_service","general_contractor"],label:"İnşaat"},
  {words:["spor salonu","fitness","gym"],codes:["gym","fitness_center","sports_facility"],label:"Spor"},
  {words:["okul","okullar","kolej","school"],codes:["school","educational_facility","college","preschool"],label:"Eğitim"},
  {words:["kurs","dershane","dil okulu"],codes:["language_school","tutoring_service","training_center"],label:"Eğitim"},
];
function sectorMatch(place:Place, query:string) {
  const taxonomy=object(place.taxonomy);
  const codes=[place.basic_category,taxonomy.primary,...list(taxonomy.hierarchy),...list(taxonomy.alternates)].filter((v):v is string=>typeof v==="string");
  const term=normalized(query);
  const alias=aliases.find(a=>a.words.includes(term));
  const name=normalized(cleanText(object(place.names).primary,300));
  const category=cleanText(place.basic_category||taxonomy.primary,160).replace(/_/g," ");
  if(alias && codes.some(code=>alias.codes.includes(code))) return alias.label;
  // For a recognised sector, a name by itself is not enough to change a
  // different known category. Unknown terms keep the normal name search.
  if(alias) return "";
  return name.includes(term) || codes.some(code=>normalized(code).includes(term)) ? category || "İşletme" : "";
}

function addressHasNeighborhood(address:string, neighborhood:string) {
  const fold=(value:string)=>foldDiscovery(value).replace(/[^a-z0-9]+/g," ").trim();
  const wanted=fold(neighborhood).replace(/ (mahallesi|mahalle|mah|mh)$/,""),text=" "+fold(address)+" ";
  return !!wanted && [" mahallesi "," mahalle "," mah "," mh "].some(suffix=>text.includes(" "+wanted+suffix));
}

export function overtureRecord(place:Place, search:DiscoverySearch, sourceUrl:string, observedAt:string, researchSite:boolean, district= overtureDistrict(search)):OpenDiscoveryRecord|null {
  const bbox=object(place.bbox),x=Number(bbox.xmin),y=Number(bbox.ymin);
  // A rectangle match can include neighbouring districts. Test the actual
  // pinned polygon and never silently broaden a failed area selection.
  if(!district || typeof bbox.xmin!=="number" || typeof bbox.ymin!=="number" || !insideOvertureDistrict(x,y,district))return null;
  if(/[\s_-]closed$/i.test(cleanText(place.operating_status,50))||place.operating_status==="closed")return null;
  if(typeof place.confidence==="number"&&place.confidence<0.5)return null;
  const companyName=cleanText(object(place.names).primary,300),sector=sectorMatch(place,search.query);
  const id=cleanText(place.id,80).toLowerCase();
  if(!companyName||!sector||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(id))return null;
  const addressRows=list(place.addresses).map(object);
  const localAddresses=addressRows.filter(a=>!a.country||cleanText(a.country,10).toUpperCase()===search.country);
  if(addressRows.length&&!localAddresses.length)return null;
  const address=localAddresses.map(a=>cleanText(a.freeform,1000)).find(a=>a&&(!search.neighborhood||addressHasNeighborhood(a,search.neighborhood)))||"";
  // Overture has no authoritative neighbourhood polygon in this snapshot.
  // Require an explicit neighbourhood marker in the original address.
  if(search.neighborhood&&!address)return null;
  const ref=sourceUrl+"#"+id;
  const phone=first(place.phones,phoneValue),email=first(place.emails,publicMailbox),website=first(place.websites,publicHttpUrl);
  const social=list(place.socials).map(v=>typeof v==="string"&&/instagram\.com\//i.test(v)?instagramProfile(v):{username:"",url:""}).find(v=>v.url)||{username:"",url:""};
  return {provider:"overture",sourceId:"overture:"+id,sourceUrl:ref,observedAt,companyName,address,
    country:countryName(search.country),province:search.province,district:search.district,neighborhood:search.neighborhood,sector,phone,email,website,
    instagramUsername:social.username,instagramUrl:social.url,phoneSource:phone?ref:"",emailSource:email?ref:"",instagramSource:social.url?ref:"",addressSource:address?ref:"",websiteSource:website?ref:"",
    websiteState:!website?"no_website":researchSite?"pending":"not_requested",attribution:OVERTURE_CREDIT,licenseUrl:OVERTURE_LICENSE};
}

// Only the pinned public catalog assets are read. Range responses are checked
// before allocating buffers; an ignored Range can never download a GB file.
type Budget={bytes:number};
export function overtureRangeFile(asset:Asset, budget:Budget, signal:AbortSignal, fetcher:typeof fetch=fetch):AsyncBuffer {
  if(!catalog.files.some(entry=>entry.url===asset.url&&entry.byteLength===asset.byteLength))throw new Error("Unknown Overture asset");
  return {byteLength:asset.byteLength,async slice(start,end=asset.byteLength){
    const size=end-start;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>asset.byteLength||size<0||size>RANGE_LIMIT||budget.bytes+size>BYTE_LIMIT)throw new Error("Overture read budget exceeded");
    if(!size)return new ArrayBuffer(0);
    budget.bytes+=size;
    if(signal.aborted)throw signal.reason;
    const response=await fetcher(asset.url,{headers:{Range:`bytes=${start}-${end-1}`},redirect:"error",signal,cache:"no-store"});
    if(response.status!==206||response.headers.get("content-range")!==`bytes ${start}-${end-1}/${asset.byteLength}`){await response.body?.cancel().catch(()=>{});throw new Error("Invalid Overture range response");}
    if(!response.body)throw new Error("Empty Overture range response");
    const reader=response.body.getReader();const bytes=new Uint8Array(size);let offset=0;
    try{for(;;){const next=await reader.read();if(next.done)break;if(offset+next.value.byteLength>size)throw new Error("Oversized Overture range");bytes.set(next.value,offset);offset+=next.value.byteLength;}}
    finally{await reader.cancel().catch(()=>{});}
    if(offset!==size)throw new Error("Incomplete Overture range response");
    return bytes.buffer;
  }};
}

export function overtureRowGroups(metadata:Pick<FileMetaData,"row_groups">,bounds:Bounds) {
  const groups:{start:number;end:number;bytes:number}[]=[];let start=0;
  const stat=(group:RowGroup,path:string,side:"min"|"max")=>{const statistics=group.columns.find(c=>c.meta_data?.path_in_schema.join(".")===path)?.meta_data?.statistics;const value=statistics?.[side];return typeof value==="number"&&Number.isFinite(value)?value:null;};
  for(const group of metadata.row_groups){
    const count=Number(group.num_rows),end=start+count;
    if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(end))throw new Error("Invalid Overture row group");
    const box=[stat(group,"bbox.xmin","min"),stat(group,"bbox.ymin","min"),stat(group,"bbox.xmax","max"),stat(group,"bbox.ymax","max")];
    if(box.some(v=>v===null)||intersectsBounds(box as number[],bounds))groups.push({start,end,bytes:group.columns.filter(c=>c.meta_data&&columns.includes(c.meta_data.path_in_schema[0])).reduce((sum,c)=>sum+Number(c.meta_data!.total_compressed_size),0)});
    start=end;
  }
  return groups;
}

export function discoveryCompleteness(row:OpenDiscoveryRecord){return Number(!!row.email)*8+Number(!!row.phone)*7+Number(!!row.website)*4+Number(!!row.address)*2+Number(!!row.instagramUrl);}
const caches=new WeakMap<typeof fetch,Map<string,{until:number;rows:OpenDiscoveryRecord[]}>>();

export async function searchOverturePlaces(search:DiscoverySearch,researchSite:boolean,signal?:AbortSignal,fetcher:typeof fetch=fetch,selection?:DiscoveryCandidateSelection):Promise<OpenDiscoveryRecord[]> {
  const district=overtureDistrict(search);
  if(!district)throw new DiscoveryProviderError(422,"Overture Beta şu anda Türkiye'de listeden seçilen il ve ilçelerde kullanılabilir. Diğer bölgeler için OpenStreetMap'i seçin.");
  if(signal?.aborted)throw new DiscoveryProviderError(499,"Tarama durduruldu.");
  let cache=caches.get(fetcher);if(!cache){cache=new Map();caches.set(fetcher,cache);}
  // Only public, unfiltered source observations are cached. A changed target
  // category or a successful import immediately changes selection on cache hits.
  const key=JSON.stringify([search.country,search.province,search.district,search.neighborhood,search.query,researchSite]);const cached=cache.get(key);
  if(cached&&cached.until>Date.now())return selectDiscoveryCandidates(cached.rows,search.limit,selection?.accept).map(row=>({...row}));
  const deadline=AbortSignal.timeout(TIME_LIMIT),abort=new AbortController(),combined=AbortSignal.any([deadline,abort.signal,...(signal?[signal]:[])]),budget={bytes:0},started=Date.now();
  const assets=catalog.files.filter(asset=>intersectsBounds(asset.bbox,district.bbox));
  try{
    if(!assets.length)return [];
    const files=await Promise.all(assets.map(async asset=>{const file=overtureRangeFile(asset,budget,combined,fetcher);const metadata=await parquetMetadataAsync(file);return {asset,file,metadata,groups:overtureRowGroups(metadata,district.bbox)};}));
    const jobs=files.flatMap(file=>file.groups.map(group=>({...file,group})));
    if(jobs.reduce((sum,job)=>sum+job.group.end-job.group.start,0)>ROW_LIMIT||jobs.reduce((sum,job)=>sum+job.group.bytes,0)>BYTE_LIMIT)throw new DiscoveryProviderError(422,"Overture için seçilen bölge bu deneme sürümünün okuma sınırını aşıyor. OpenStreetMap ile arayabilir veya daha küçük bir ilçe seçebilirsiniz.");
    const observedAt=new Date().toISOString(),candidates:OpenDiscoveryRecord[]=[];
    for(let i=0;i<jobs.length;i+=4){
      await Promise.all(jobs.slice(i,i+4).map(async ({asset,file,metadata,group})=>{
        if(combined.aborted)throw combined.reason;
        const rows=await parquetReadObjects({file,metadata,compressors,columns,rowStart:group.start,rowEnd:group.end});
        for(const row of rows){const record=overtureRecord(row,search,asset.sourceUrl,observedAt,researchSite,district);if(record)candidates.push(record);}
      }));
    }
    candidates.sort((a,b)=>discoveryCompleteness(b)-discoveryCompleteness(a)||a.companyName.localeCompare(b.companyName,"tr")||a.sourceId.localeCompare(b.sourceId));
    const rows=selectDiscoveryCandidates(candidates,search.limit,selection?.accept);
    if(combined.aborted)throw combined.reason;
    if(candidates.length<=4000){if(cache.size>=8)cache.delete(cache.keys().next().value!);cache.set(key,{until:Date.now()+5*60*1000,rows:candidates});}
    console.info("[discovery/overture]",{release:OVERTURE_RELEASE,elapsedMs:Date.now()-started,bytes:budget.bytes,count:rows.length});
    return rows;
  }catch(error){
    abort.abort();
    if(signal?.aborted)throw new DiscoveryProviderError(499,"Tarama durduruldu.");
    if(error instanceof DiscoveryProviderError)throw error;
    if(deadline.aborted)throw new DiscoveryProviderError(504,"Overture Beta sorgusu zaman aşımına uğradı. Daha sonra tekrar deneyin veya OpenStreetMap'i seçin.");
    console.warn("[discovery/overture]",{release:OVERTURE_RELEASE,elapsedMs:Date.now()-started,kind:error instanceof Error?error.name:"Unknown"});
    throw new DiscoveryProviderError(503,"Overture Beta veri kaynağı şu anda okunamadı. Daha sonra tekrar deneyin.");
  }
}
