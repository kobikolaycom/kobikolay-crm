import type { AgencyListRow,AgencyFilterOptions } from "@/services/agency-list";
import type { BusinessFormType } from "@/lib/business-forms";
import type { AgencySelection,AgencyListParams } from "@/lib/agency-list-params";
import type { AgencyPreferences } from "@/lib/agency-workspace-preferences";

export type WorkspaceCategory={id:string;name:string;formType:BusinessFormType};
export type WorkspaceUser={id:string;name:string};
export type WorkspacePermissions={canEdit:boolean;canDelete:boolean;canChangeCategory:boolean;canImport:boolean;canExport:boolean;canMail:boolean};
export type WorkspaceProps={
  importLimit:number;
  list:{data:AgencyListRow[];total:number;currentPage:number};
  categories:WorkspaceCategory[];
  filters:AgencyListParams;
  options:AgencyFilterOptions;
  users:WorkspaceUser[];
  permissions:WorkspacePermissions;
  initialPreferences:AgencyPreferences;
};
export type BulkKind="assign"|"stage"|"remove"|"delete";
export type SelectionTarget={selection:AgencySelection;count:number};
export const bulkLabels:Record<BulkKind,string>={
  assign:"Temsilci ata",stage:"Satış aşaması değiştir",remove:"Kategoriden çıkar",delete:"İşletmeyi tamamen sil",
};
export const selectClass="h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
export const focusClass="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1";
export const fmt=(value:number)=>value.toLocaleString("tr-TR");
export function errorText(error:unknown){
  if(typeof navigator!=="undefined"&&!navigator.onLine)return "Bağlantı kesildi. Bilgileriniz ekranda korundu. Bağlantınızı kontrol edip tekrar deneyin.";
  if(error instanceof TypeError)return "Sunucuya ulaşılamadı. İşlemin sonucunu kontrol edip tekrar deneyin.";
  return error instanceof Error?error.message:"İşlem tamamlanamadı.";
}
export async function readResponse<T>(response:Response):Promise<T> {
  let value;
  try {value=await response.json();} catch {throw new Error("Sunucudan geçerli bir yanıt alınamadı.");}
  if(!response.ok) throw new Error(value.error||"İşlem tamamlanamadı.");
  return value as T;
}
export async function workspaceRequest<T>(body:object):Promise<T>{
  return readResponse<T>(await fetch("/api/agencies/workspace",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
}
