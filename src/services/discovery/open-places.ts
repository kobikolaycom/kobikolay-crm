import {
  OSM_CREDIT, OSM_LICENSE, cleanText, countryName, foldDiscovery, instagramProfile, phoneValue,
  publicHttpUrl, publicMailbox, sameDiscoveryPlace, type DiscoverySearch, type LocationChoice,
  type OpenDiscoveryRecord,
} from "@/lib/discovery-data";
import { DiscoveryProviderError } from "./google-places";

const OVERPASS = "https://overpass-api.de/api/interpreter";
const businessTags = "^(amenity|shop|office|craft|healthcare|tourism|leisure|industrial|club|sport)$";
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
function boundaryName(name:string,suffix?:string) {
  const folded=foldDiscovery(name), ending=suffix?" "+foldDiscovery(suffix):"";
  const normalized=ending&&folded.endsWith(ending)?folded.slice(0,-ending.length):folded;
  return quoted("^"+literalRegex(normalized)+(suffix?"([ _-]+"+literalRegex(suffix)+")?":"")+"$");
}

export function openPlacesQuery(search:DiscoverySearch) {
  const tr=search.country==="TR";
  const regionFilter='["boundary"="administrative"]';
  const level=(specific:string,generic:string)=>tr?`["admin_level"="${specific}"]`:`["admin_level"~"^(${generic})$"]`;
  const names=(name:string,suffix?:string)=>`[~"^name(:tr|:en)?$"~${boundaryName(name,suffix)},i]`;
  const term=quoted(literalRegex(search.query));
  const target=search.neighborhood?"neighborhood":"district";
  const base=`nwr(area.${target})["name"][!disused][!abandoned]`;
  const searches=[`${base}[~"${businessTags}"~".+"][~"^(name(:tr|:en)?|brand|operator)$"~${term},i];`,
    `${base}[~"${businessTags}"~${term},i];`];
  const normalized=foldDiscovery(search.query);
  for(const alias of aliases)if(alias.words.includes(normalized))searches.push(`${base}[${quoted(alias.tag)}~"^(${alias.value})$"];`);
  return `[out:json][timeout:18][maxsize:67108864];
area["ISO3166-1"=${quoted(search.country)}]${regionFilter}["admin_level"="2"]->.country;
rel(area.country)${regionFilter}${level("4","3|4|5|6")}${names(search.province,tr?"ili":undefined)};
map_to_area->.province;
rel(area.province)${regionFilter}${level("6","4|5|6|7|8|9")}${names(search.district,tr?"ilçesi":undefined)};
map_to_area->.district;
${search.neighborhood?`rel(area.district)${regionFilter}${level("8","7|8|9|10|11")}${names(search.neighborhood,tr?"mahallesi":undefined)};\nmap_to_area->.neighborhood;`:""}
.${target} out count;
(${searches.join("\n")});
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

export async function searchOpenPlaces(search:DiscoverySearch,researchSite:boolean,signal?:AbortSignal,fetcher:typeof fetch=fetch) {
  try {
    const result=await fetcher(OVERPASS,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","User-Agent":"KobiKolayCRMDiscovery/1.0 (low-volume interactive lookup)"},
      body:new URLSearchParams({data:openPlacesQuery(search)}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(24000)]):AbortSignal.timeout(24000),cache:"no-store",redirect:"error"});
    if(!result.ok)throw new DiscoveryProviderError(result.status===429?429:502,result.status===429?"Açık veri kaynağı yoğun. Bir süre sonra yeniden deneyin.":"Açık veri kaynağına ulaşılamadı. Daha sonra yeniden deneyin.");
    const response=await limitedJson(result,2*1024*1024);
    if(response.remark)throw new DiscoveryProviderError(502,"Açık veri sorgusu tamamlanamadı. Daha küçük bir bölge seçip yeniden deneyin.");
    if(!Array.isArray(response.elements))throw new DiscoveryProviderError(502,"Açık veri kaynağından geçerli sonuç alınamadı.");
    const area=response.elements.find((element:OsmElement)=>element.type==="count");
    if(Number(area?.tags?.total)!==1)throw new DiscoveryProviderError(422,"Seçilen bölgenin sınırı açık kaynakta kesin olarak eşleştirilemedi. İl, ilçe ve varsa mahalle adını kontrol edin. Arama otomatik olarak genişletilmedi.");
    const records:OpenDiscoveryRecord[]=[];
    const observedAt=new Date().toISOString();
    for(const element of response.elements) {
      const row=openRecord(element,search,observedAt,researchSite);
      if(row&&!records.some(existing=>sameDiscoveryPlace(existing,row)))records.push(row);
      if(records.length===search.limit)break;
    }
    return records;
  } catch(error) {
    if(error instanceof DiscoveryProviderError)throw error;
    throw new DiscoveryProviderError(502,"Açık veri sorgusu yanıt vermedi veya zaman aşımına uğradı. Tekrar deneyin.");
  }
}

export async function turkeyLocations(kind:"district"|"neighborhood",id:number,fetcher:typeof fetch=fetch):Promise<LocationChoice[]> {
  const path=kind==="district"?`districts?provinceId=${id}&limit=100&fields=id,name&sort=name`:`neighborhoods?districtId=${id}&limit=1000&fields=id,name&sort=name`;
  try {
    const response=await fetcher("https://api.turkiyeapi.dev/v1/"+path,{signal:AbortSignal.timeout(8000),redirect:"error",next:{revalidate:86400}});
    if(!response.ok)throw new Error("Location provider unavailable");
    const body=await limitedJson(response,512*1024);
    if(!Array.isArray(body.data))throw new Error("Invalid location response");
    return body.data.map((item:{id?:unknown;name?:unknown})=>({id:Number(item.id),name:cleanText(item.name,120)}))
      .filter((item:LocationChoice)=>Number.isSafeInteger(item.id)&&item.id>0&&item.name).sort((a:LocationChoice,b:LocationChoice)=>a.name.localeCompare(b.name,"tr"));
  } catch {throw new DiscoveryProviderError(502,"Bölge listesi alınamadı. Bölge adını elle girebilirsiniz.");}
}
