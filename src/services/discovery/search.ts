import { discoveryRecordSources, sameDiscoveryPlace, type DiscoveryCandidateSelection, type DiscoverySearch, type DiscoverySourceChoice, type DiscoveryTransferFilter, type OpenDiscoveryRecord } from "@/lib/discovery-data";
import { DiscoveryProviderError } from "./google-places";
import { OSM_DISCOVERY_CANDIDATE_LIMIT, searchOpenPlaces } from "./open-places";
import { discoveryCompleteness, searchOverturePlaces } from "./overture-places";
import { overtureDistrict } from "./overture-boundaries";

type Provider = "overture" | "osm";
type SearchProvider = (search:DiscoverySearch,researchSite:boolean,signal?:AbortSignal,selection?:DiscoveryCandidateSelection)=>Promise<OpenDiscoveryRecord[]>;
type CategoryScope = { filter:DiscoveryTransferFilter; isImported:(record:OpenDiscoveryRecord)=>boolean; regionalCount:number };
const defaultProviders:{overture:SearchProvider;osm:SearchProvider}={
  overture:(search,researchSite,signal,selection)=>searchOverturePlaces(search,researchSite,signal,fetch,selection),
  osm:(search,researchSite,signal,selection)=>searchOpenPlaces(search,researchSite,signal,fetch,selection),
};
export type DiscoverySearchStatus = { provider:Provider; status:"ok"|"unavailable"|"skipped"; count:number; message?:string };

// Use the existing conservative matching rule (no merging merely on name).
// Keep the source's original value when both sources contain information;
// fill only blanks and retain references and per-field source links.
function mergeMatched(primary:OpenDiscoveryRecord,other:OpenDiscoveryRecord):OpenDiscoveryRecord {
  const references=[...new Map([...discoveryRecordSources(primary),...discoveryRecordSources(other)].map(ref=>[ref.sourceId,ref])).values()].filter(ref=>ref.sourceId!==primary.sourceId).slice(0,4);
  return {...primary,relatedSources:references,
    address:primary.address||other.address,addressSource:primary.address?(primary.addressSource||primary.sourceUrl):other.address?(other.addressSource||other.sourceUrl):"",
    phone:primary.phone||other.phone,phoneSource:primary.phone?primary.phoneSource:other.phoneSource,
    email:primary.email||other.email,emailSource:primary.email?primary.emailSource:other.emailSource,
    website:primary.website||other.website,websiteSource:primary.website?(primary.websiteSource||primary.sourceUrl):other.website?(other.websiteSource||other.sourceUrl):"",
    websiteState:primary.website?primary.websiteState:other.websiteState,
    instagramUsername:primary.instagramUsername||other.instagramUsername,instagramUrl:primary.instagramUrl||other.instagramUrl,instagramSource:primary.instagramUrl?primary.instagramSource:other.instagramSource,
    neighborhood:primary.neighborhood||other.neighborhood,
  };
}

export function mergeDiscoveryResults(rows:OpenDiscoveryRecord[],limit:number,accept:(record:OpenDiscoveryRecord)=>boolean=()=>true) {
  const result:OpenDiscoveryRecord[]=[];
  for(const row of rows){const index=result.findIndex(existing=>sameDiscoveryPlace(existing,row));if(index===-1)result.push(row);else result[index]=mergeMatched(result[index],row);}
  return result.filter(accept).sort((a,b)=>discoveryCompleteness(b)-discoveryCompleteness(a)||a.companyName.localeCompare(b.companyName,"tr")||a.sourceId.localeCompare(b.sourceId)).slice(0,limit);
}

export async function searchDiscoveryPlaces(search:DiscoverySearch,researchSite:boolean,source:DiscoverySourceChoice,signal?:AbortSignal,providers:{overture:SearchProvider;osm:SearchProvider}=defaultProviders,scope?:CategoryScope) {
  const enabledOverture=!!overtureDistrict(search);
  const selection:Provider[]=source==="auto"?(enabledOverture?["overture","osm"]:["osm"]):[source];
  const statuses:DiscoverySearchStatus[]=[];
  const accepts=(record:OpenDiscoveryRecord)=>!scope||scope.filter==="all"||(scope.filter==="imported"?scope.isImported(record):!scope.isImported(record));
  const osmWindow=scope?.filter==="imported"?OSM_DISCOVERY_CANDIDATE_LIMIT:scope?.filter==="unimported"?Math.min(OSM_DISCOVERY_CANDIDATE_LIMIT,search.limit+scope.regionalCount+50):search.limit;
  let osmWindowFull=false;
  const candidateSelection=scope?{accept:accepts,osmWindow,onOsmWindowFull:()=>{osmWindowFull=true;}}:undefined;
  if(source==="auto"&&!enabledOverture)statuses.push({provider:"overture",status:"skipped",count:0,message:"Overture Beta bu bölgeyi henüz desteklemiyor; OpenStreetMap kullanıldı."});
  const results=await Promise.all(selection.map(async provider=>{
    // Independent sources requested at the same time. In automatic mode the
    // optional OSM request has a smaller budget so it cannot hold back a
    // successful Overture search. Never retry or bypass a refused provider.
    const osmDeadline=provider==="osm"&&selection.length>1?AbortSignal.timeout(18000):undefined;
    const requestSignal=osmDeadline?AbortSignal.any([osmDeadline,...(signal?[signal]:[])]):signal;
    try{const rows=await providers[provider](search,researchSite,requestSignal,candidateSelection);return {provider,rows};}
    catch(error){return {provider,error:osmDeadline?.aborted&&!signal?.aborted?new DiscoveryProviderError(504,"OpenStreetMap bu aramanın süre sınırında yanıt vermedi."):error instanceof DiscoveryProviderError?error:new DiscoveryProviderError(503,"Veri kaynağı okunamadı.")};}
  }));
  if(signal?.aborted)throw new DiscoveryProviderError(499,"Tarama durduruldu.");
  let firstError:DiscoveryProviderError|undefined;const all:OpenDiscoveryRecord[]=[];
  for(const result of results){
    if(result.rows){statuses.push({provider:result.provider,status:"ok",count:result.rows.length,...(result.provider==="osm"&&osmWindowFull&&scope?.filter!=="all"?{message:"OpenStreetMap'in sınırlı aday penceresinde daha fazla uygun kayıt bulunamadı. Daha küçük bir bölge seçebilirsiniz."}:{})});all.push(...result.rows);}
    else if(result.error){firstError ||= result.error;statuses.push({provider:result.provider,status:"unavailable",count:0,message:result.error.message});}
  }
  if(!statuses.some(status=>status.status==="ok"))throw firstError||new DiscoveryProviderError(503,"Seçilen açık veri kaynaklarından sonuç alınamadı.");
  return {rows:mergeDiscoveryResults(all,search.limit,accepts),sources:statuses};
}
