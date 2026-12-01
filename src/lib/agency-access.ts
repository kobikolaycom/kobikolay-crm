import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { businessCategoryOrder } from "@/services/BusinessCategoryService";

export class AgencyAccessError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function agencyActor(userId?: string) {
  const id = userId || (await auth())?.user?.id;
  if (!id) return null;
  const user = await prisma.user.findFirst({
    where: { id,isActive:true },
    select: { id:true, name:true, agencyListPreferences:true, role:{select:{ name:true,permissions:true,reportAllCategories:true,reportCategoryIds:true }} },
  });
  if (!user) return null;
  const admin = user.role.name === "Super Admin";
  const can = (permission: string) => admin || user.role.permissions.includes("*") || user.role.permissions.includes(permission);
  return {
    id:user.id, name:user.name, preferences:user.agencyListPreferences,
    canView: can("agents:view") || can("agents:edit"), canEdit:can("agents:edit"),
    canExport:can("agents:export"), canImport:admin || user.role.permissions.includes("*"),
    canDelete:admin, canMail:can("campaigns:manage"),
    allowedCategoryIds:admin || user.role.reportAllCategories ? undefined : user.role.reportCategoryIds,
  };
}
export type AgencyActor = NonNullable<Awaited<ReturnType<typeof agencyActor>>>;

export function categoryManagementPermissions(actor: AgencyActor) {
  const unrestricted = actor.allowedCategoryIds === undefined;
  return {
    create: actor.canView && actor.canEdit && unrestricted,
    edit: actor.canView && actor.canEdit,
    remove: actor.canView && actor.canDelete,
    migrate: actor.canView && actor.canImport && unrestricted,
  };
}

export async function requireAgencyActor(permission: "canView"|"canEdit"|"canExport"|"canImport"|"canDelete"|"canMail" = "canView") {
  const actor = await agencyActor();
  if (!actor) throw new AgencyAccessError(401,"Oturum açmanız gerekiyor.");
  if (!actor.canView || !actor[permission]) throw new AgencyAccessError(403,"Bu işlem için yetkiniz yok.");
  return actor;
}
export async function agencyCategory(actor: AgencyActor, id: unknown) {
  if (typeof id !== "string" || !id.trim() || id === "all" || id.length > 200) throw new AgencyAccessError(400,"İşlem yapılacak kategoriyi seçin.");
  if (actor.allowedCategoryIds && !actor.allowedCategoryIds.includes(id)) throw new AgencyAccessError(403,"Bu kategoriye erişim yetkiniz yok.");
  const category = await prisma.businessCategory.findUnique({where:{id},select:{id:true,name:true,slug:true,formType:true}});
  if (!category) throw new AgencyAccessError(404,"Kategori bulunamadı.");
  return category;
}
export async function allowedAgencyCategories(actor: AgencyActor) {
  return prisma.businessCategory.findMany({
    where:actor.allowedCategoryIds === undefined ? {} : {id:{in:actor.allowedCategoryIds}},
    orderBy:businessCategoryOrder,select:{id:true,name:true,formType:true,slug:true},
  });
}
export async function requireAgencyMembership(actor: AgencyActor,id: string,categoryId?: string) {
  const membership = await prisma.agency.findFirst({
    where:{id,status:{not:"DELETED"},...(categoryId ? {categoryId} : {}), ...(actor.allowedCategoryIds ? {AND:[{categoryId:{in:actor.allowedCategoryIds}}]} : {})},
    select:{id:true,categoryId:true,businessId:true},
  });
  if (!membership) throw new AgencyAccessError(404,"İşletme bu kategoride bulunamadı veya erişim yok.");
  return membership;
}
