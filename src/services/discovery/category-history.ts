import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { discoveryRecordSources, foldDiscovery, openDiscoveryRecordSchema, sameDiscoveryPlace, type DiscoverySearch, type OpenDiscoveryRecord } from "@/lib/discovery-data";
import { sharedContacts } from "@/services/BusinessIdentityService";
import { partialDiscoveryMatch } from "./records";

const selectHistory = { companyName:true, documentNo:true, contacts:true, discoverySources:{select:{id:true,data:true}} } as const;
type HistoryRow = Prisma.BusinessGetPayload<{select:typeof selectHistory}>;
type Registered = { business:{companyName:string;documentNo:string|null;contacts:ReturnType<typeof sharedContacts>}; observations:OpenDiscoveryRecord[] };

function conflicts(a:string|null|undefined,b:string|null|undefined) {return !!a&&!!b&&foldDiscovery(a)!==foldDiscovery(b);}
function sameRegion(row:Pick<OpenDiscoveryRecord,"province"|"district">,search:DiscoverySearch){return foldDiscovery(row.province)===foldDiscovery(search.province)&&(!row.district||foldDiscovery(row.district)===foldDiscovery(search.district));}

/** An exact source key or a conservative shared-business match proves an
 * existing category membership. Search-only observations are never stored.
 * The index is created per request from only the authorized category. */
export function buildCategoryDiscoveryHistory(rows:readonly HistoryRow[],search?:DiscoverySearch){
  const sourceIds=new Set<string>(),byName=new Map<string,Registered[]>();let regionalCount=0;
  for(const row of rows){
    const observations:OpenDiscoveryRecord[]=[];
    for(const source of row.discoverySources){
      sourceIds.add(source.id);
      const parsed=openDiscoveryRecordSchema.safeParse(source.data);
      if(parsed.success){observations.push(parsed.data);for(const ref of discoveryRecordSources(parsed.data))sourceIds.add(ref.sourceId);}
    }
    const contacts=sharedContacts(row.contacts),business={companyName:row.companyName,documentNo:row.documentNo,contacts};
    const registered={business,observations};
    const names=new Set([foldDiscovery(row.companyName),...observations.map(observation=>foldDiscovery(observation.companyName))]);
    for(const name of names){const list=byName.get(name)||[];list.push(registered);byName.set(name,list);}
    if(search&&(observations.some(observation=>sameRegion(observation,search))||contacts.some(contact=>!!contact.province&&sameRegion({province:contact.province,district:contact.district||""},search))))regionalCount++;
  }
  function isImported(record:OpenDiscoveryRecord){
    if(discoveryRecordSources(record).some(source=>sourceIds.has(source.sourceId)))return true;
    const registered=byName.get(foldDiscovery(record.companyName))||[];
    const candidate={companyName:record.companyName,documentNo:null,contacts:[{phone:record.phone||null,email:record.email||null,address:record.address||null,province:record.province||null,district:record.district||null}]};
    return registered.some(existing=>
      partialDiscoveryMatch(candidate,existing.business)==="match"||existing.observations.some(previous=>!conflicts(previous.country,record.country)&&!conflicts(previous.province,record.province)&&!conflicts(previous.district,record.district)&&sameDiscoveryPlace(previous,record)));
  }
  return {isImported,regionalCount};
}

export async function loadCategoryDiscoveryHistory(categoryId:string,search:DiscoverySearch){
  const rows=await prisma.business.findMany({where:{memberships:{some:{categoryId}}},select:selectHistory});
  return buildCategoryDiscoveryHistory(rows,search);
}

// Website enrichment can reveal a previously missing phone/email. Recheck
// only matching names and stable source IDs, rather than loading thousands
// of category rows for every site. Category authorization precedes this call.
export async function isDiscoveryImportedInCategory(categoryId:string,record:OpenDiscoveryRecord){
  const characters="ÇĞİIÖŞÜçğıöşüÂâÊêÎîÔôÛû",folded=[...characters].map(foldDiscovery).join("");
  const sourceIds=discoveryRecordSources(record).map(source=>source.sourceId);
  const ids=await prisma.$queryRaw<{id:string}[]>`SELECT DISTINCT b.id FROM businesses b JOIN agencies a ON a.business_id=b.id
    WHERE a.category_id=${categoryId} AND (regexp_replace(lower(translate(normalize(trim(b.company_name), NFC),${characters},${folded})), '[[:space:]]+', ' ', 'g')=${foldDiscovery(record.companyName)}
    OR EXISTS (SELECT 1 FROM business_discovery_sources s WHERE s.business_id=b.id AND s.id IN (${Prisma.join(sourceIds)})))`;
  if(!ids.length)return false;
  const rows=await prisma.business.findMany({where:{id:{in:ids.map(row=>row.id)},memberships:{some:{categoryId}}},select:selectHistory});
  return buildCategoryDiscoveryHistory(rows).isImported(record);
}
