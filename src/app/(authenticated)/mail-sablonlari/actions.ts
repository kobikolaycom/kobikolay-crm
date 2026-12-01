"use server";
import { EmailTemplateService, templateScope, TemplateValidationError } from "@/services/EmailTemplateService";
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { AgencyAccessError,agencyCategory, requireAgencyActor } from "@/lib/agency-access";
import { crmResetMessage,requireCrmWrites } from "@/lib/crm-reset-maintenance";

type TemplateActionResult = { success: true } | { success: false; error: string };

function templateFields(formData: FormData) {
  function read(key: string) {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  }
  const name = read("name").trim();
  const content = read("content");
  if (!name || !content.trim()) throw new TemplateValidationError("Ad ve içerik alanları zorunludur.");
  const categoryId = read("categoryId").trim();
  if (!categoryId) throw new TemplateValidationError("İşletme kategorisi seçin.");
  return {
    name,
    category: read("category"),
    categoryId,
    subject: read("subject").trim() || undefined,
    content,
    isDefault: read("isDefault") === "true",
  };
}

export async function createTemplateAction(formData: FormData): Promise<TemplateActionResult> {
  try {
    const actor = await requireAgencyActor("canMail");
    const values = templateFields(formData);
    await agencyCategory(actor, values.categoryId);
    await requireCrmWrites();
    await EmailTemplateService.create(values);
  } catch (error) {
    return setupError(error, "Şablon oluşturulamadı.");
  }
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function updateTemplateAction(formData: FormData): Promise<TemplateActionResult> {
  const id = formData.get("id") as string;
  try {
    const actor = await requireAgencyActor("canMail");
    const values = templateFields(formData);
    await agencyCategory(actor, values.categoryId);
    await requireCrmWrites();
    await EmailTemplateService.update(id, values, actor.allowedCategoryIds);
  } catch (error) {
    return setupError(error, "Şablon güncellenemedi.");
  }
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function deleteTemplateAction(id: string) {
  const actor = await requireAgencyActor("canMail");
  await requireCrmWrites();
  await EmailTemplateService.delete(id, actor.allowedCategoryIds);
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function seedDefaultsAction() {
  await requireAgencyActor("canMail");
  await requireCrmWrites();
  await EmailTemplateService.seedDefaults();
  revalidatePath("/mail-sablonlari");
  return { success: true };
}

export async function setDefaultTemplateAction(id: string) {
  const actor = await requireAgencyActor("canMail");
  await requireCrmWrites();
  await EmailTemplateService.setDefault(id, actor.allowedCategoryIds);
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function duplicateTemplateAction(id: string) {
  const actor = await requireAgencyActor("canMail");
  await requireCrmWrites();
  await EmailTemplateService.duplicate(id, actor.allowedCategoryIds);
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

// Entry points used only by the mailing modal's setup links. Keep the same
// template definitions and category-scoped permission checks as mailing.
function setupError(error:unknown,fallback:string):TemplateActionResult{
  return {success:false,error:error instanceof AgencyAccessError||error instanceof TemplateValidationError||error instanceof Error&&error.message===crmResetMessage?error.message:fallback};
}
export async function createMailingTemplateAction(formData: FormData): Promise<TemplateActionResult> {
  return createTemplateAction(formData);
}

export async function assignMailingTemplateAction(templateId:string, categoryId:string):Promise<TemplateActionResult>{
  try {
    const actor=await requireAgencyActor("canMail");
    await agencyCategory(actor,categoryId);
    await requireCrmWrites();
    const types=["offer_intro","promotion_intro"];
    await prisma.$transaction(async tx=>{
      const original=await tx.emailTemplate.findFirst({where:{
        id:templateId,category:{in:types},
        ...templateScope(actor.allowedCategoryIds),
      }});
      if(!original)throw new TemplateValidationError("Atanabilecek şablon bulunamadı.");
      if(original.categoryId===categoryId)return;
      if(original.categoryId===null){
        const result=await tx.emailTemplate.updateMany({where:{id:original.id,categoryId:null,updatedAt:original.updatedAt},data:{categoryId,isDefault:false}});
        if(!result.count)throw new TemplateValidationError("Şablon değişti. Listeyi yenileyip tekrar deneyin.");
      }else{
        // Assigned templates keep their original category and mailing history.
        // Only their content is reused in the explicitly selected new category.
        const copy={name:original.name,category:original.category,categoryId,subject:original.subject,content:original.content};
        if(!await tx.emailTemplate.findFirst({where:copy,select:{id:true}}))
          await tx.emailTemplate.create({data:{...copy,isDefault:false}});
      }
    });
    revalidatePath("/mail-sablonlari");
    revalidatePath("/tanitim");
    return {success:true};
  }catch(error){
    return setupError(error,"Şablon atanamadı.");
  }
}
