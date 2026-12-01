import { redirect } from "next/navigation";
import { agencyActor,allowedAgencyCategories } from "@/lib/agency-access";
import prisma from "@/lib/prisma";
import { countryOptions,turkeyProvinces } from "@/lib/discovery-data";
import { DiscoveryClient } from "./DiscoveryClient";

export const dynamic="force-dynamic";

export default async function BusinessDiscoveryPage(){
  const actor=await agencyActor();
  if(!actor)redirect("/");
  if(!actor.canView||!actor.canImport)return <div role="alert" className="p-6 text-sm text-slate-600">İşletme Keşfi için aktarım yetkiniz yok.</div>;
  const [categories,key]=await Promise.all([allowedAgencyCategories(actor),prisma.systemSetting.findUnique({where:{category_key:{category:"google_places",key:"apiKey"}},select:{id:true}})]);
  // Send the exact localized option labels to the client: browsers and Node
  // can have different Intl/CLDR versions, especially for country names.
  return <DiscoveryClient categories={categories} canExport={actor.canExport} googleConfigured={!!key} countries={countryOptions} provinces={turkeyProvinces}/>;
}
