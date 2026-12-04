import { importByteLimit } from "@/lib/excel-transfer";
import Link from "next/link";
import { redirect } from "next/navigation";
import { categoryAssignees } from "@/services/category-assignees";
import { agencyActor,allowedAgencyCategories } from "@/lib/agency-access";
import { validateAgencyDates,validateAgencyFilters,parseAgencyListParams } from "@/lib/agency-list-params";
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
  if (!categories.length) return <div className="space-y-3 p-6"><h1 className="text-2xl font-semibold">İşletmeler</h1><p role="status">Henüz erişebildiğiniz kategori yok.</p>{actor.canEdit&&<Link href="/categories" className="text-blue-700 underline">Kategorilere git</Link>}</div>;
  const category=categories.find(item=>item.id===selected);
  if (!category) redirect("/agents?"+new URLSearchParams({categoryId:categories[0].id}));
  const categoryId=category.id;
  const filters=parseAgencyListParams(params,categoryId);
  const error=validateAgencyFilters(filters);
  if(error) {
    const invalidDate=!!validateAgencyDates(filters);
    (invalidDate?["dateFrom","dateTo","callFrom","callTo","followFrom","followTo","page"]:["focus","page"]).forEach(key=>params.delete(key));
    return <div className="p-6 space-y-3"><h1 className="text-xl font-semibold">İşletmeler</h1><p role="alert">{error}</p><Link className="underline" href={"/agents?"+params}>{invalidDate?"Tarih filtrelerini temizle":"Öncelik filtresini temizle"}</Link></div>;
  }
  const [list,options,users]=await Promise.all([
    listCategoryAgencies({...filters,allowedCategoryIds:actor.allowedCategoryIds,taskOwnerId:actor.taskOwnerId,personalTaskOwnerId:actor.id}),
    categoryFilterOptions(categoryId,filters.btkZone,filters.province,actor.allowedCategoryIds,actor.taskOwnerId,actor.id),
    actor.canEdit ? categoryAssignees(categoryId) : [],
  ]);
  const {canEdit,canImport,canExport,canDelete,canChangeCategory,canMail}=actor;
  return <AgentsTableClient key={categoryId} importLimit={importByteLimit(process.env)} list={list} categories={categories} filters={filters}
    options={options} users={users.map(user=>({id:user.id,name:user.name||user.email}))}
    permissions={{canEdit,canImport,canExport,canDelete,canChangeCategory,canMail}}
    initialPreferences={normalizeAgencyPreferences(actor.preferences)}/>;
}
