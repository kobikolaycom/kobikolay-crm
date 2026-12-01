"use server";

import { canResetAgencyTestData } from "@/lib/agency-test-reset";
import { auth } from "@/auth";
import { randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { formValues, missingRequiredFields, type BusinessFormValues } from "@/lib/business-forms";
import { deleteUnworkedAgencies } from "@/services/AgencyDeletionService";
import { requireCrmWrites } from "@/lib/crm-reset-maintenance";

type AgencyFormInput = BusinessFormValues & { categoryId: string };

async function checkedAgencyForm(db: Prisma.TransactionClient, data: AgencyFormInput) {
  if (typeof data.categoryId !== "string" || !data.categoryId.trim()) throw new Error("Bir işletme kategorisi seçin.");
  const category = await db.businessCategory.findUnique({
    where: { id: data.categoryId }, select: { id: true, formType: true },
  });
  if (!category) throw new Error("İşletme kategorisi bulunamadı.");
  const values = formValues(category.formType, data);
  const missing = missingRequiredFields(category.formType, values);
  if (missing.length) throw new Error("Zorunlu alanlar: " + missing.join(", "));
  return { category, values };
}

async function requireAgencyDeletionPermission() {
  const session = await auth();
  const user = session?.user?.id ? await prisma.user.findFirst({
    where: { id: session.user.id, isActive: true },
    select: { role: { select: { name: true } } },
  }) : null;
  if (user?.role.name !== "Super Admin") {
    throw new Error("Acenteleri silme yetkiniz bulunmamaktadır. Sadece Yöneticiler acente silebilir.");
  }
  await requireCrmWrites();
}

export async function deleteAgencyAction(id: string, categoryId: string) {
  await requireAgencyDeletionPermission();
  const result = await deleteUnworkedAgencies(categoryId, [id]);
  revalidatePath("/agents");
  return result;
}

export async function createAgencyAction(data: AgencyFormInput) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  const { category, values } = await checkedAgencyForm(prisma, data);

  // A document number uniquely identifies a business within its category.
  if (values.documentNo) {
    const existing = await prisma.agency.findFirst({
      where: { categoryId: category.id, documentNo: values.documentNo },
      select: { id: true, companyName: true },
    });
    if (existing) {
      throw new Error(
        `Bu kategoride TÜRSAB numarası zaten kayıtlı: "${existing.companyName}" (${values.documentNo})`
      );
    }
  }

  const agency = await prisma.agency.create({
    data: {
      companyName: values.companyName!,
      documentNo: values.documentNo || `MANUAL-${randomUUID()}`,
      authorizedPerson: values.authorizedPerson || null,
      website: values.website || null,
      btkZone: values.btkZone || null,
      sector: values.sector || null,
      status: "ACTIVE",
      categoryId: category.id,
      contacts: {
        create: {
          phone: values.phone!,
          email: values.email!,
          address: values.address || null,
          province: values.province || null,
          district: values.district || null,
        },
      },
    },
  });

  revalidatePath("/agents");
  return { success: true, id: agency.id };
}

export async function resetBatchImportedAgenciesAction(categoryId: string) {
  const session = await auth();
  if (!(await canResetAgencyTestData(session?.user))) throw new Error("Test verilerini sıfırlama yetkiniz yok.");
  if (!categoryId?.trim() || categoryId === "all") throw new Error("Bir işletme kategorisi seçin.");

  // Contacts and tax details are deleted by their existing cascading foreign keys.
  const count = await prisma.$executeRaw`
    DELETE FROM agencies a WHERE a.category_id = ${categoryId} AND a.status = 'PASSIVE'
      AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.agency_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM activities v WHERE v.agency_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM mail_logs m WHERE m.agency_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM campaign_logs l WHERE l.agency_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.agency_id = a.id OR a.id = ANY(o.agency_ids))
  `;
  revalidatePath("/agents");
  return { success: true, count };
}

export async function updateAgencyAction(id: string, data: AgencyFormInput) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  await prisma.$transaction(async tx => {
    const { category, values } = await checkedAgencyForm(tx, data);
    const travel = category.formType === "TRAVEL_AGENCY";

    if (travel) {
      const duplicate = await tx.agency.findFirst({
        where: { categoryId: category.id, documentNo: values.documentNo, id: { not: id } },
        select: { companyName: true },
      });
      if (duplicate) throw new Error(`Bu kategoride TÜRSAB numarası zaten kayıtlı: "${duplicate.companyName}" (${values.documentNo})`);
    }

    // Editing a short-form record preserves any older full-form data.
    await tx.agency.update({
      where: { id },
      data: {
        categoryId: category.id,
        companyName: values.companyName!,
        authorizedPerson: values.authorizedPerson || null,
        ...(travel ? {
          documentNo: values.documentNo!,
          website: values.website || null,
          btkZone: values.btkZone || null,
        } : { sector: values.sector || null }),
      },
    });

    const contactValues = {
      phone: values.phone!,
      email: values.email!,
      address: values.address || null,
      ...(travel ? { province: values.province || null, district: values.district || null } : {}),
    };
    const existingContact = await tx.contact.findFirst({
      where: { agencyId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (existingContact) {
      await tx.contact.update({ where: { id: existingContact.id }, data: contactValues });
    } else {
      await tx.contact.create({ data: { agencyId: id, ...contactValues } });
    }
  });

  revalidatePath("/agents");
  return { success: true };
}



export async function bulkDeleteAgenciesAction(ids: string[], categoryId: string) {
  await requireAgencyDeletionPermission();
  const result = await deleteUnworkedAgencies(categoryId, ids);
  revalidatePath("/agents");
  return result;
}
