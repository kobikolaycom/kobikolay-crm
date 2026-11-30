"use server";
import { EmailTemplateService, TemplateValidationError } from "@/services/EmailTemplateService";
import { auth } from "@/auth";
import { revalidatePath } from "next/cache";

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
