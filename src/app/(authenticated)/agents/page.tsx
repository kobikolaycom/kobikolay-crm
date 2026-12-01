import { importByteLimit } from "@/lib/excel-transfer";
import Link from "next/link";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { agencyActor,allowedAgencyCategories } from "@/lib/agency-access";
import { validateAgencyDates,parseAgencyListParams,agencyFilterKeys } from "@/lib/agency-list-params";
import { normalizeAgencyPreferences } from "@/lib/agency-workspace-preferences";
import { categoryFilterOptions,listCategoryAgencies } from "@/services/agency-list";
import { AgentsTableClient } from "./AgentsTableClient";

export const dynamic="force-dynamic";

export default async function AgentsPage({ searchParams }:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const [raw,actor]=await Promise.all([searchParams,agencyActor()]);
  if (!actor) redirect("/");
  if (!actor.canView) return <div className="p-6 text-sm" role="alert">İşletmeleri görüntüleme yetkiniz yok.</div>;
  const categories=await allowedAgencyCategories(actor);
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(raw)) {
    const first=Array.isArray(value)?value[0]:value;
    if(first) params.set(key,first);
  }
  const selected=params.get("categoryId");
  const categoryId=selected==="all" || categories.some(category=>category.id===selected)?selected!:"all";
  if (selected!==categoryId) {
    params.set("categoryId",categoryId);
    redirect("/agents?"+params.toString());
  }
  if (categoryId==="all") {
    const common=new Set(["province","district","sector","btkZone"]);
    const stale=agencyFilterKeys.filter(key=>!common.has(key)&&params.has(key));
    if(stale.length){stale.forEach(key=>params.delete(key));params.delete("page");redirect("/agents?"+params.toString());}
  }
  const filters=parseAgencyListParams(params,categoryId);
  const error=validateAgencyDates(filters);
  if(error) {
    ["dateFrom","dateTo","callFrom","callTo","followFrom","followTo","page"].forEach(key=>params.delete(key));
    return <div className="p-6 space-y-3"><h1 className="text-xl font-semibold">İşletmeler</h1><p role="alert">{error}</p><Link className="underline" href={"/agents?"+params}>Tarih filtrelerini temizle</Link></div>;
  }
  const [list,options,users]=await Promise.all([
    listCategoryAgencies({...filters,allowedCategoryIds:actor.allowedCategoryIds}),
    categoryFilterOptions(categoryId,filters.btkZone,filters.province,actor.allowedCategoryIds),
    actor.canEdit ? prisma.user.findMany({where:{isActive:true},select:{id:true,name:true,email:true},orderBy:[{name:"asc"},{id:"asc"}]}) : [],
  ]);
  const {canEdit,canImport,canExport,canDelete,canMail}=actor;
  return <AgentsTableClient key={categoryId} importLimit={importByteLimit(process.env)} list={list} categories={categories} filters={filters}
    options={options} users={users.map(user=>({id:user.id,name:user.name||user.email}))}
    permissions={{canEdit,canImport,canExport,canDelete,canMail}}
    initialPreferences={normalizeAgencyPreferences(actor.preferences)}/>;
}
