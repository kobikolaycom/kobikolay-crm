"use server";

import { BusinessCategoryService } from "@/services/BusinessCategoryService";
import { revalidatePath } from "next/cache";
import { isBusinessFormType } from "@/lib/business-forms";
import { AgencyAccessError, agencyCategory, categoryManagementPermissions, requireAgencyActor } from "@/lib/agency-access";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import prisma from "@/lib/prisma";
import { randomUUID } from "node:crypto";
import { notificationEmail } from "@/lib/activity-notification";
import { normalizeMailBrand } from "@/lib/category-mail-brand";

async function authorize(operation: keyof ReturnType<typeof categoryManagementPermissions>, categoryId?: string) {
  const actor = await requireAgencyActor();
  if (!categoryManagementPermissions(actor)[operation]) {
    throw new AgencyAccessError(403, "Bu kategori işlemi için yetkiniz yok.");
  }
  if (operation !== "create") await agencyCategory(actor, categoryId);
  await requireCrmWrites();
  return actor;
}

function senderChoice(actor: Awaited<ReturnType<typeof authorize>>, accountId: unknown) {
  if(accountId===undefined)return undefined;
  if(!actor.canManageBulkSettings)throw new AgencyAccessError(403,"Gönderici hesabı atama yetkiniz yok.");
  if(accountId!==null && (typeof accountId!=="string" || !accountId.trim() || accountId.length>200))throw new Error("Geçerli bir SMTP hesabı seçin.");
  return { accountId, actor:actor.id };
}

function notificationChoice(actor:Awaited<ReturnType<typeof authorize>>,value:unknown) {
  if(value===undefined)return {};
  if(!actor.canManageBulkSettings)throw new AgencyAccessError(403,"Kategori bildirim adresi düzenleme yetkiniz yok.");
  if(value===null||value==="")return {notificationEmail:null};
  const email=notificationEmail(value);
  if(!email)throw new Error("Geçerli tek bir kategori yöneticisi e-posta adresi girin.");
  return {notificationEmail:email};
}

function mailBrandChoice(actor:Awaited<ReturnType<typeof authorize>>,value:unknown) {
  if(value===undefined)return {};
  if(!actor.canManageBulkSettings)throw new AgencyAccessError(403,"Mail marka bilgisini düzenleme yetkiniz yok.");
  if(value===null||value==="")return {mailBrand:null};
  const domain=normalizeMailBrand(value);
  if(!domain)throw new Error("Geçerli bir alan adı girin. Örneğin acentemuhasebe.com.");
  return {mailBrand:domain};
}

export async function createCategoryAction(name: string, formType: string, description?: string, smtpAccountId?: string|null, managerEmail?:string|null, mailBrand?:string|null) {
  const actor=await authorize("create");
  const sender=senderChoice(actor,smtpAccountId);
  if (!name || name.trim().length === 0) {
    throw new Error("Kategori adı boş olamaz.");
  }
  if (!isBusinessFormType(formType)) throw new Error("Form tipi seçin.");
  const slug = name.trim().toLocaleLowerCase("tr-TR").normalize("NFKD")
    .replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kategori";
  const category=await BusinessCategoryService.create({
    name: name.trim(), slug: slug + "-" + randomUUID().slice(0, 8), formType, description: description?.trim(), ...notificationChoice(actor,managerEmail), ...mailBrandChoice(actor,mailBrand),
  },sender);
  revalidatePath("/categories");
  revalidatePath("/agents");
  if(sender)revalidatePath("/settings/integrations");
  return {id:category.id};
}

export async function updateCategoryAction(id: string, name: string, description?: string, smtpAccountId?: string|null, managerEmail?:string|null, mailBrand?:string|null) {
  const actor=await authorize("edit", id);
  const sender=senderChoice(actor,smtpAccountId);
  if (!name || name.trim().length === 0) {
    throw new Error("Kategori adı boş olamaz.");
  }
  await BusinessCategoryService.update(id, { name: name.trim(), description: description?.trim(), ...notificationChoice(actor,managerEmail), ...mailBrandChoice(actor,mailBrand) },sender);
  revalidatePath("/categories");
  revalidatePath("/agents");
  if(sender)revalidatePath("/settings/integrations");
}

export async function deleteCategoryAction(id: string) {
  await authorize("remove", id);
  await BusinessCategoryService.delete(id);
  revalidatePath("/categories");
  revalidatePath("/agents");
}


export async function migrateAgenciesAction(targetCategoryId: string) {
  await authorize("migrate", targetCategoryId);
  const result = await prisma.agency.updateMany({
    where: { categoryId: null },
    data: { categoryId: targetCategoryId }
  });
  revalidatePath("/categories");
  revalidatePath("/agents");
  return result.count;
}
