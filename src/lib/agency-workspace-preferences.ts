import { agencyViews, type AgencyView } from "@/lib/agency-list-params";

export const columnLabels = {
  business:"İşletme", contact:"İletişim", email:"E-posta", phone:"Telefon",
  mail:"Mail durumu", campaign:"Son kampanya", mailDate:"Gönderim tarihi", delivery:"Teslimat",
  opened:"Açılma", clicked:"Tıklanma", call:"Arama durumu", callDate:"Son arama",
  representative:"Temsilci", stage:"Satış durumu", followUp:"Sonraki takip",
  authorized:"Yetkili", sector:"Sektör", activity:"Son aktivite", categories:"Kategoriler",
  status:"Aktif / pasif",
} as const;
export type AgencyColumn = keyof typeof columnLabels;
export const defaultColumns: Record<AgencyView,AgencyColumn[]> = {
  general:["business","contact","mail","call","representative","stage"],
  mailing:["business","email","campaign","mailDate","delivery","opened","clicked"],
  sales:["business","authorized","phone","callDate","call","followUp","representative","stage"],
};
export const allColumns:AgencyColumn[] = ["business","contact","authorized","sector","categories"];
export const commonViewColumns:Record<AgencyView,AgencyColumn[]> = {
  general:allColumns,mailing:["business","email","authorized","categories"],sales:["business","authorized","phone","sector","categories"],
};
export const categoryOnlyColumns = new Set<AgencyColumn>(["mail","campaign","mailDate","delivery","opened","clicked","call","callDate","representative","stage","followUp","activity","status"]);
export type AgencyPreferences = {
  density:"normal"|"compact";
  columns:Record<AgencyView,AgencyColumn[]>;
  allColumns:Record<AgencyView,AgencyColumn[]>;
  savedViews:{id:string;name:string;query:string}[];
};
export function normalizeAgencyPreferences(raw:unknown):AgencyPreferences {
  const value = raw && typeof raw==="object" ? raw as Record<string,unknown> : {};
  const rawColumns = value.columns && typeof value.columns==="object" ? value.columns as Record<string,unknown> : {};
  const columns = Object.fromEntries(agencyViews.map(view=>{
    const list = rawColumns[view];
    if (!Array.isArray(list)) return [view,[...defaultColumns[view]]];
    return [view,["business",...new Set(list.filter((item):item is AgencyColumn=>typeof item==="string" && item!=="business" && Object.hasOwn(columnLabels,item)))]];
  })) as AgencyPreferences["columns"];
  const savedViews = Array.isArray(value.savedViews) ? value.savedViews.filter(item=>item && typeof item.id==="string" && typeof item.name==="string" && typeof item.query==="string")
    .slice(0,50).map(item=>({id:String(item.id).slice(0,100),name:String(item.name).trim().slice(0,80),query:String(item.query).slice(0,12000)})).filter(item=>item.name) : [];
  const savedCommon=value.allColumns&&typeof value.allColumns==="object"&&!Array.isArray(value.allColumns)?value.allColumns as Record<string,unknown>:{general:value.allColumns};
  const common=Object.fromEntries(agencyViews.map(view=>{
    const list=savedCommon[view];
    return [view,Array.isArray(list)?["business",...new Set(list.filter((item):item is AgencyColumn=>typeof item==="string"&&item!=="business"&&Object.hasOwn(columnLabels,item)&&!categoryOnlyColumns.has(item as AgencyColumn)))]:[...commonViewColumns[view]]];
  })) as AgencyPreferences["allColumns"];
  return {density:value.density==="compact"?"compact":"normal",columns,allColumns:common,savedViews};
}
