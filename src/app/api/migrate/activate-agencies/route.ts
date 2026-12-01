import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getReportAccess } from "@/lib/report-access";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";

export async function POST() {
  const access = await getReportAccess();
  if (!access) return Response.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  if (!access.isAdmin) return Response.json({ error: "Yönetim yetkiniz yok." }, { status: 403 });

  try {
    if (await crmResetPaused()) return crmResetResponse();
    const scope = access.allCategories ? {} : { categoryId: { in: access.categoryIds } };
    const withActivities = { activities: { some: {} } };
    const withMailLogs = { mailLogs: { some: { status: "SENT" } } } satisfies Prisma.AgencyWhereInput;
    const withCampaignLogs = { campaignLogs: { some: { status: "SENT" } } } satisfies Prisma.AgencyWhereInput;
    const withConversations = { conversations: { some: { messages: { some: {} } } } };
    const sources = [withActivities, withMailLogs, withCampaignLogs, withConversations];
    const interacted = { ...scope, OR: sources };
    const result = await prisma.$transaction(async tx => {
      const totalInteractedAgencies = await tx.agency.count({ where: interacted });
      const counts = await Promise.all(sources.map(source => tx.agency.count({ where: { ...scope, ...source } })));
      const activated = await tx.agency.updateMany({ where: { ...interacted, status: "PASSIVE" }, data: { status: "ACTIVE" } });
      return {
        totalInteractedAgencies, activatedCount: activated.count,
        breakdown: { withActivities: counts[0], withMailLogs: counts[1], withCampaignLogs: counts[2], withConversations: counts[3] },
      };
    }, { isolationLevel: "RepeatableRead" });
    return Response.json({ success: true, message: `${result.activatedCount} pasif acente AKTİF yapıldı.`, details: result });
  } catch {
    return Response.json({ error: "Aktarım tamamlanamadı." }, { status: 500 });
  }
}
