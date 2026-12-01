import { countryName, cleanText, publicHttpUrl, type DiscoverySearch, type GooglePlacePreview } from "@/lib/discovery-data";
import type { TestState } from "@/lib/integrations/fields";

const endpoint = "https://places.googleapis.com/v1/places:searchText";
const previewFields = "places.displayName,places.formattedAddress,places.googleMapsUri,places.attributions";
export class DiscoveryProviderError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function googleReason(status:number) {
  if (status===400 || status===401 || status===403) return "Google Places anahtarı, Places API (New) etkinliği, faturalandırma veya anahtar kısıtlarını kontrol edin.";
  if (status===429) return "Google Places istek kotası doldu. Daha sonra tekrar deneyin.";
  return "Google Places hizmetine erişilemedi.";
}

async function requestPlace(apiKey:string, textQuery:string, regionCode:string, fields:string, signal?:AbortSignal, fetcher:typeof fetch=fetch) {
  try {
    const response=await fetcher(endpoint,{
      method:"POST", headers:{"Content-Type":"application/json","X-Goog-Api-Key":apiKey,"X-Goog-FieldMask":fields},
      body:JSON.stringify({textQuery,regionCode,languageCode:"tr",pageSize:1}),
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),
      redirect:"error", cache:"no-store",
    });
    if(!response.ok)throw new DiscoveryProviderError(response.status===429?429:502,googleReason(response.status));
    return await response.json();
  } catch(error) {
    if(error instanceof DiscoveryProviderError)throw error;
    throw new DiscoveryProviderError(502,"Google Places hizmetine erişilemedi veya bağlantı zaman aşımına uğradı.");
  }
}

export async function checkGooglePlaces(apiKey:string, fetcher:typeof fetch=fetch):Promise<TestState> {
  const testedAt=new Date().toISOString();
  try {
    // A single IDs-only, user-initiated request verifies the configuration.
    await requestPlace(apiKey,"Taksim Meydanı, İstanbul, Türkiye","TR","places.id",undefined,fetcher);
    return {testStatus:"connected",testedAt,testError:null};
  } catch(error) {
    return {testStatus:"error",testedAt,testError:error instanceof DiscoveryProviderError?error.message:"Google Places bağlantısı doğrulanamadı."};
  }
}

export async function googlePlacePreview(apiKey:string, search:DiscoverySearch, signal?:AbortSignal, fetcher:typeof fetch=fetch):Promise<GooglePlacePreview|null> {
  const query=[search.query,search.neighborhood,search.district,search.province,countryName(search.country)].filter(Boolean).join(", ");
  const result=await requestPlace(apiKey,query,search.country,previewFields,signal,fetcher);
  const place=Array.isArray(result?.places)?result.places[0]:null;
  if(!place)return null;
  // Never sign these records for import, copy them to CRM, or follow links for enrichment.
  return {name:cleanText(place.displayName?.text,300),address:cleanText(place.formattedAddress,1000),mapsUrl:publicHttpUrl(place.googleMapsUri),
    attributions:Array.isArray(place.attributions)?place.attributions.slice(0,20).map((a:{provider?:unknown;providerUri?:unknown})=>({name:cleanText(a.provider,200),url:publicHttpUrl(a.providerUri)})).filter((a:{name:string})=>a.name):[]};
}
