import { excelDownloadStream } from "@/lib/excel-transfer";
import * as XLSX from "xlsx";
import prisma from "@/lib/prisma";
import { requireAgencyActor,agencyCategory,AgencyAccessError } from "@/lib/agency-access";
import { agencyApiError } from "@/lib/agency-api";
import { parseAgencyListParams,validateAgencyScope,stageLabels } from "@/lib/agency-list-params";
import { businessExportValues,exportBusinessWorkbook } from "@/lib/business-excel";
import { exportCategoryAgencies } from "@/services/agency-list";
import { resolveSelection } from "@/services/agency-selection";
import { callLabels,mailStateLabels,engagementLabels,turkeyDate } from "@/lib/agency-labels";
import { z } from "zod";
import { discoverySourcesForBusinesses } from "@/services/discovery/records";
import { appendDiscoverySources } from "@/services/discovery/workbooks";

export const maxDuration=300;
function stage(value:string|null) { return value ? stageLabels[value as keyof typeof stageLabels] || "Belirlenmedi" : "Belirlenmedi"; }

async function exportList(categoryId:string,params:URLSearchParams,selection?:unknown) {
  const actor=await requireAgencyActor("canExport");
  const category=categoryId==="all"?null:await agencyCategory(actor,categoryId);
  const filters=parseAgencyListParams(params,categoryId);
  const error=validateAgencyScope(filters);
  if (error) throw new AgencyAccessError(400,error);
  const {rows,sources}=await prisma.$transaction(async tx=>{
    const selected=selection!==undefined ? await resolveSelection(actor,categoryId,selection,tx) : null;
    const rows=await exportCategoryAgencies({...filters,allowedCategoryIds:actor.allowedCategoryIds},tx,selected?.ids);
    return {rows,sources:await discoverySourcesForBusinesses(tx,rows.map(row=>row.businessId))};
  },{isolationLevel:"RepeatableRead",timeout:180000});
  let workbook:XLSX.WorkBook;
  if (category) {
    workbook=XLSX.read(exportBusinessWorkbook(category.formType,rows.map(row=>businessExportValues(category.formType,row))),{type:"buffer"});
    const process=XLSX.utils.aoa_to_sheet([
      ["İşletme adı","Kategori","Temsilci","Satış aşaması","Mail durumu","Etkileşim","Son gönderim","Son kampanya","Arama durumu","Son arama","Sonraki takip","Sonraki işlem"],
      ...rows.map(row=>[row.companyName,category.name,row.representativeName||"Atanmamış",stage(row.salesStage),
        mailStateLabels[row.mailStatus||"none"]||row.mailStatus||"—",engagementLabels[row.mailInteraction||"no_mail"]||"—",
        turkeyDate(row.mailDate),row.campaignName||"",callLabels[row.callStatus||"none"]||"—",turkeyDate(row.callDate),
        turkeyDate(row.followUp),row.nextAction||""]),
    ]);
    XLSX.utils.book_append_sheet(workbook,process,"Kategori süreci");
  } else {
    workbook=XLSX.utils.book_new();
    const sheet=XLSX.utils.aoa_to_sheet([
      ["İşletme adı","Belge no","Sektör","Yetkili kişi","İl","İlçe","Adres","Telefon","E-posta","Kategoriler"],
      ...rows.map(row=>[row.companyName,row.documentNo||"",row.sector||"",row.authorizedPerson||"",
        row.contacts.map(c=>c.province||"").join("\n"),row.contacts.map(c=>c.district||"").join("\n"),
        row.contacts.map(c=>c.address||"").join("\n"),row.contacts.map(c=>c.phone||"").join("\n"),
        row.contacts.map(c=>c.email||"").join("\n"),row.memberships.map(c=>c.name).join(", ")]),
    ]);
    sheet["!cols"]=[42,20,24,28,20,20,45,24,36,48].map(wch=>({wch}));
    XLSX.utils.book_append_sheet(workbook,sheet,"Veri");
  }
  appendDiscoverySources(workbook,sources);
  const bytes=XLSX.write(workbook,{type:"buffer",bookType:"xlsx",compression:true}) as Buffer;
  const slug=(category?.slug||"tum-isletmeler").replace(/[^a-z0-9_-]/gi,"-");
  return new Response(excelDownloadStream(bytes),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition":'attachment; filename="isletmeler-'+slug+'.xlsx"',"Cache-Control":"private, no-store","X-Export-Row-Count":String(rows.length)}});
}

export async function GET(request:Request) {
  try {
    const params=new URL(request.url).searchParams;
    const categoryId=params.get("categoryId")?.trim();
    if (!categoryId) throw new AgencyAccessError(400,"Excel için bir kategori veya Tüm işletmeler seçin.");
    return await exportList(categoryId,params);
  } catch(error) { return agencyApiError(error); }
}
export async function POST(request:Request) {
  try {
    const {categoryId,query,selection}=z.object({categoryId:z.string().min(1),query:z.string().max(12000),selection:z.unknown().optional()}).parse(await request.json());
    const params=new URLSearchParams(query);
    if (params.get("categoryId")!==categoryId) throw new AgencyAccessError(400,"Kategori seçimi değişti.");
    return await exportList(categoryId,params,selection);
  } catch(error) { return agencyApiError(error); }
}
