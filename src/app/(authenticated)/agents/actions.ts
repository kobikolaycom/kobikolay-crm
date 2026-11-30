"use server";

import { canResetAgencyTestData } from "@/lib/agency-test-reset";
import { auth } from "@/auth";
import { randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { formValues, missingRequiredFields, type BusinessFormValues } from "@/lib/business-forms";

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

export async function deleteAgencyAction(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Yetkisiz erişim");

  // Only Super Admin is authorized to delete agencies
  if (session.user.role !== "Super Admin") {
    throw new Error("Acenteleri silme yetkiniz bulunmamaktadır. Sadece Yöneticiler acente silebilir.");
  }

  // Fetch test mode setting from system settings
  const testModeSetting = await prisma.systemSetting.findUnique({
    where: { category_key: { category: "system", key: "testMode" } },
  });
  const isTestMode = testModeSetting?.value === "true";

  if (!isTestMode) {
    // In live mode (testMode is false), prevent deletion if the agency has related records
    const agencyWithCounts = await prisma.agency.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            conversations: true,
            activities: true,
            mailLogs: true,
            campaignLogs: true,
            offers: true,
          },
        },
      },
    });

    if (!agencyWithCounts) throw new Error("Acente bulunamadı");

    const blocks: string[] = [];
    if (agencyWithCounts._count.conversations > 0) blocks.push(`${agencyWithCounts._count.conversations} yazışma`);
    if (agencyWithCounts._count.activities > 0) blocks.push(`${agencyWithCounts._count.activities} aktivite`);
    if (agencyWithCounts._count.mailLogs > 0) blocks.push(`${agencyWithCounts._count.mailLogs} mail kaydı`);
    if (agencyWithCounts._count.campaignLogs > 0) blocks.push(`${agencyWithCounts._count.campaignLogs} kampanya kaydı`);
    if (agencyWithCounts._count.offers > 0) blocks.push(`${agencyWithCounts._count.offers} teklif`);

    if (blocks.length > 0) {
      throw new Error(
        `Bu acente canlı modda silinemez. Bağlı geçmiş kayıtlar var: ${blocks.join(", ")}. Ayarlar > Sistem Çalışma Modu bölümünden Test Modunu açarak silebilirsiniz.`
      );
    }
  }

  // Safe to delete or in Test Mode (Cascade Delete)
  // 1. Delete conversation messages first (associated with the agency's conversations)
  await prisma.conversationMessage.deleteMany({
    where: {
      conversation: {
        agencyId: id,
      },
    },
  });

  // 2. Delete conversations
  await prisma.conversation.deleteMany({
    where: { agencyId: id },
  });

  // 3. Delete activities
  await prisma.activity.deleteMany({
    where: { agencyId: id },
  });

  // 4. Delete mail logs
  await prisma.mailLog.deleteMany({
    where: { agencyId: id },
  });

  // 5. Delete campaign logs
  await prisma.campaignLog.deleteMany({
    where: { agencyId: id },
  });

  // 6. Delete offers
  await prisma.offer.deleteMany({
    where: { agencyId: id },
  });

  // 7. Delete contacts
  await prisma.contact.deleteMany({ where: { agencyId: id } });

  // 8. Delete tax info
  await prisma.taxInfo.deleteMany({ where: { agencyId: id } });

  // 9. Finally delete the agency itself
  await prisma.agency.delete({ where: { id } });

  revalidatePath("/agents");
  return { success: true };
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



export async function bulkDeleteAgenciesAction(ids: string[]) {
  if (!ids || ids.length === 0) return;

  let successCount = 0;
  let lastError = null;

  for (const id of ids) {
    try {
      await deleteAgencyAction(id);
      successCount++;
    } catch (err: any) {
      lastError = err.message;
    }
  }

  revalidatePath("/agents");

  if (lastError && successCount === 0) {
    throw new Error(lastError);
  } else if (lastError && successCount > 0) {
    throw new Error(`${successCount} işletme silindi ancak diğerleri silinemedi: ${lastError}`);
  }
}
