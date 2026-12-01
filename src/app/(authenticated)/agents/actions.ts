"use server";

import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { canResetAgencyTestData } from "@/lib/agency-test-reset";
import { requireAgencyActor,agencyCategory,requireAgencyMembership } from "@/lib/agency-access";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";
import { createWorkspaceBusiness,updateWorkspaceBusiness } from "@/services/BusinessWorkspaceService";
import { deleteUnworkedAgencies } from "@/services/AgencyDeletionService";
import type { BusinessFormValues } from "@/lib/business-forms";

type AgencyFormInput=BusinessFormValues & {categoryId:string};
export async function createAgencyAction(data:AgencyFormInput) {
  const actor=await requireAgencyActor("canEdit");
  await requireCrmWrites();
  const result=await createWorkspaceBusiness(actor,data.categoryId,data);
  revalidatePath("/agents");
  return {success:true,...result};
}
export async function updateAgencyAction(id:string,data:AgencyFormInput) {
  const actor=await requireAgencyActor("canEdit");
  await requireCrmWrites();
  const membership=await requireAgencyMembership(actor,id,data.categoryId);
  await updateWorkspaceBusiness(actor,membership.businessId||id,data.categoryId,id,data);
  revalidatePath("/agents");
  return {success:true};
}
export async function bulkDeleteAgenciesAction(ids:string[],categoryId:string) {
  const actor=await requireAgencyActor("canDelete");
  await agencyCategory(actor,categoryId);
  await requireCrmWrites();
  const result=await deleteUnworkedAgencies(categoryId,ids);
  revalidatePath("/agents");
  return result;
}
export async function deleteAgencyAction(id:string,categoryId:string) {
  return bulkDeleteAgenciesAction([id],categoryId);
}

export async function resetBatchImportedAgenciesAction(categoryId:string) {
  const session=await auth();
  if (!(await canResetAgencyTestData(session?.user))) throw new Error("Test verilerini sıfırlama yetkiniz yok.");
  const actor=await requireAgencyActor("canDelete");
  await agencyCategory(actor,categoryId);
  const agencies=await prisma.agency.findMany({where:{categoryId,status:"PASSIVE"},select:{id:true}});
  if (!agencies.length) return {success:true,count:0};
  const result=await deleteUnworkedAgencies(categoryId,agencies.map(row=>row.id));
  revalidatePath("/agents");
  return {success:true,count:result.deletedCount};
}
