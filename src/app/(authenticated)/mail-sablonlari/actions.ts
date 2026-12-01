"use server";
import { EmailTemplateService, TemplateValidationError } from "@/services/EmailTemplateService";
import { auth } from "@/auth";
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
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  try {
    await EmailTemplateService.create(templateFields(formData));
  } catch (error) {
    return { success: false, error: error instanceof TemplateValidationError ? error.message : "Şablon oluşturulamadı." };
  }
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function updateTemplateAction(formData: FormData): Promise<TemplateActionResult> {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  const id = formData.get("id") as string;
  try {
    await EmailTemplateService.update(id, templateFields(formData));
  } catch (error) {
    return { success: false, error: error instanceof TemplateValidationError ? error.message : "Şablon güncellenemedi." };
  }
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function deleteTemplateAction(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await EmailTemplateService.delete(id);
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function seedDefaultsAction() {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await EmailTemplateService.seedDefaults();
  revalidatePath("/mail-sablonlari");
  return { success: true };
}

export async function setDefaultTemplateAction(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await EmailTemplateService.setDefault(id);
  revalidatePath("/mail-sablonlari");
  revalidatePath("/tanitim");
  return { success: true };
}

export async function duplicateTemplateAction(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await EmailTemplateService.duplicate(id);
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
  try {
    const actor = await requireAgencyActor("canMail");
    await agencyCategory(actor, templateFields(formData).categoryId);
    await requireCrmWrites();
    return await createTemplateAction(formData);
  } catch (error) {
    return setupError(error,"Şablon oluşturulamadı.");
  }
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
        ...(actor.allowedCategoryIds===undefined?{}:{OR:[{categoryId:null},{categoryId:{in:actor.allowedCategoryIds}}]}),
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
