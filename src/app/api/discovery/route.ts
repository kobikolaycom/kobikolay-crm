import { z } from "zod";
import { AgencyAccessError,agencyCategory,requireAgencyActor } from "@/lib/agency-access";
import { agencyApiError,agencyJson } from "@/lib/agency-api";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import { DISCOVERY_LIMIT,discoverySearchSchema,discoverySources,discoveryTransferFilters,type DiscoveryImportOutcome } from "@/lib/discovery-data";
import { SystemSettingService } from "@/services/SystemSettingService";
import { DiscoveryProviderError,googlePlacePreview } from "@/services/discovery/google-places";
import { turkeyLocations } from "@/services/discovery/open-places";
import { searchDiscoveryPlaces } from "@/services/discovery/search";
import { isDiscoveryImportedInCategory,loadCategoryDiscoveryHistory } from "@/services/discovery/category-history";
import { enrichOpenRecord } from "@/services/discovery/site-contacts";
import { importDiscoveryRecord,readDiscoveryToken,reserveDiscoveryRequest,signDiscoveryRecord } from "@/services/discovery/records";
import { discoveryCsv,discoveryWorkbook } from "@/services/discovery/workbooks";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=60;

const token=z.string().min(1).max(16000);
const categoryId=z.string().min(1).max(200);
const input=z.discriminatedUnion("action",[
  z.object({action:z.literal("search"),search:discoverySearchSchema,researchSite:z.boolean(),source:z.enum(discoverySources).default("auto"),categoryId,transferFilter:z.enum(discoveryTransferFilters).default("unimported")}),
  z.object({action:z.literal("google"),search:discoverySearchSchema}),
  z.object({action:z.literal("enrich"),token,categoryId:categoryId.optional()}),
  z.object({action:z.literal("import"),categoryId:z.string().min(1).max(200),rows:z.array(z.object({token,documentNo:z.string().trim().max(120).optional()})).min(1).max(10)}),
  z.object({action:z.literal("export"),format:z.enum(["xlsx","csv"]),tokens:z.array(token).min(1).max(DISCOVERY_LIMIT)}),
]);

function errorResponse(error:unknown){
  if(error instanceof DiscoveryProviderError)return agencyJson({error:error.message},error.status);
  return agencyApiError(error);
}

export async function GET(request:Request){
  try{
    await requireAgencyActor("canImport");
    const query=new URL(request.url).searchParams;
    const kind=z.enum(["district","neighborhood"]).parse(query.get("kind"));
    const id=z.coerce.number().int().positive().max(kind==="district"?81:10000000).parse(query.get("id"));
    return agencyJson({locations:await turkeyLocations(kind,id)});
  }catch(error){return errorResponse(error);}
}

export async function POST(request:Request){
  try{
    const actor=await requireAgencyActor("canImport");
    const data=input.parse(await request.json());
    if(data.action==="export"){
      if(!actor.canExport)throw new AgencyAccessError(403,"Dışa aktarım yetkiniz yok.");
      const records=[...new Map(data.tokens.map(value=>{const record=readDiscoveryToken(value,actor.id);return [record.sourceId,record] as const;})).values()];
      const isCsv=data.format==="csv";
      const bytes=isCsv?discoveryCsv(records):new Uint8Array(discoveryWorkbook(records));
      return new Response(bytes,{headers:{"Content-Type":isCsv?"text/csv; charset=utf-8":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":`attachment; filename="isletme-kesfi.${data.format}"`,"Cache-Control":"private, no-store","X-Export-Row-Count":String(records.length)}});
    }
    await requireCrmWrites();
    if(data.action==="search"){
      const category=await agencyCategory(actor,data.categoryId);
      await reserveDiscoveryRequest("open");
      const history=await loadCategoryDiscoveryHistory(category.id,data.search);
      const result=await searchDiscoveryPlaces(data.search,data.researchSite,data.source,request.signal,undefined,{filter:data.transferFilter,...history});
      return agencyJson({rows:result.rows.map(record=>({...signDiscoveryRecord(record,actor.id),alreadyImported:history.isImported(record)})),sources:result.sources});
    }
    if(data.action==="google"){
      const key=await SystemSettingService.get("google_places","apiKey");
      if(!key)throw new AgencyAccessError(409,"Önce Ayarlar > Entegrasyonlar > Google Places API bölümünde anahtarınızı kaydedin.");
      await reserveDiscoveryRequest("google");
      return agencyJson({place:await googlePlacePreview(key,data.search,request.signal)});
    }
    if(data.action==="enrich"){
      const category=data.categoryId?await agencyCategory(actor,data.categoryId):null;
      const record=readDiscoveryToken(data.token,actor.id);
      let next=record;
      if(record.websiteState==="pending"&&(!category||!await isDiscoveryImportedInCategory(category.id,record))){
        await reserveDiscoveryRequest("website");
        next=await enrichOpenRecord(record,request.signal);
      }
      return agencyJson({row:{...signDiscoveryRecord(next,actor.id),...(category?{alreadyImported:await isDiscoveryImportedInCategory(category.id,next)}:{})}});
    }
    const category=await agencyCategory(actor,data.categoryId);
    const records=data.rows.map(row=>({record:readDiscoveryToken(row.token,actor.id),documentNo:row.documentNo}));
    if(new Set(records.map(row=>row.record.sourceId)).size!==records.length)throw new AgencyAccessError(400,"Aynı keşif kaydı birden fazla seçildi.");
    const outcomes:DiscoveryImportOutcome[]=[];
    for(const row of records){
      try{outcomes.push(await importDiscoveryRecord(actor,category,row.record,row.documentNo));}
      catch(error){
        console.error("[Discovery import]",error instanceof Error?error.name:"Unknown error");
        outcomes.push({sourceId:row.record.sourceId,status:"error",message:"Kayıt aktarılamadı. Yeniden deneyin; tamamlanan kayıtlar yinelenmez."});
      }
    }
    return agencyJson({outcomes});
  }catch(error){return errorResponse(error);}
}
