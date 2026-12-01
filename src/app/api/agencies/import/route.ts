import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { agencyCategory, requireAgencyActor } from "@/lib/agency-access";
import { agencyApiError, agencyJson } from "@/lib/agency-api";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import { lockBusinessIdentities } from "@/services/BusinessIdentityService";
import { planBusinessImport,commitBusinessImport,importSignature,sameImportSignature,importSummary } from "@/services/BusinessImportService";

export const maxDuration=300;
export async function POST(req:NextRequest) {
  try {
    const actor=await requireAgencyActor("canImport");
    const form=await req.formData();
    const category=await agencyCategory(actor,form.get("categoryId"));
    const file=form.get("file");
    if (!file || typeof file==="string") return agencyJson({error:"Dosya yüklenmedi."},400);
    if (file.size>10*1024*1024 || !/\.(xlsx|xls)$/i.test(file.name)) return agencyJson({error:"10 MB altında .xlsx veya .xls yükleyin."},400);
    const bytes=Buffer.from(await file.arrayBuffer());
    const action=form.get("action");
    if (action==="preview") {
      const plan=await prisma.$transaction(tx=>planBusinessImport(tx,bytes,category,actor.allowedCategoryIds),{isolationLevel:"RepeatableRead",timeout:180000});
      return agencyJson({...importSummary(plan),signature:importSignature(bytes,category.id,actor.id,plan),categoryName:category.name});
    }
    if (action!=="commit") return agencyJson({error:"Önce dosyayı önizleyin."},400);
    await requireCrmWrites();
    const result=await prisma.$transaction(async tx=>{
      await lockBusinessIdentities(tx);
      const plan=await planBusinessImport(tx,bytes,category,actor.allowedCategoryIds);
      if (!sameImportSignature(form.get("signature"),importSignature(bytes,category.id,actor.id,plan))) return null;
      return commitBusinessImport(tx,category.id,plan);
    },{timeout:240000});
    if (!result) return agencyJson({error:"İşletme eşleşmeleri veya dosya değişti. Önizlemeyi yenileyin."},409);
    return agencyJson({...result,success:true,categoryName:category.name});
  } catch(error) { return agencyApiError(error); }
}
