import { mailingTemplateTypes } from "@/services/EmailTemplateService";
import { agencyActor } from "@/lib/agency-access";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";
import { activeSenders } from "@/services/SmtpService";
import { releaseBlockReason } from "@/services/BulkMailing";
import { decideMailing, MailingError, runSummary, mailingRunFields } from "@/services/MailingService";

export const maxDuration = 60;
export async function GET(request: Request) {
  const user = (await auth())?.user;
  if (!user?.id || user.isActive === false) return Response.json({ error: "Oturum gerekli." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const categoryId = params.get("categoryId");
  if (!categoryId) return Response.json({ error: "Kategori seçin." }, { status: 400 });
  const access=await agencyActor(user.id);
  if(!access?.canView || !access.canMail || (access.allowedCategoryIds && !access.allowedCategoryIds.includes(categoryId)))
    return Response.json({error:"Bu kategoriye erişim yetkiniz yok."},{status:403});
  const category = await prisma.businessCategory.findUnique({ where: { id: categoryId }, select: {
    id: true, name: true, _count: {select: {agencies: {where: {status: {not:"DELETED"}}}}},
  }});
  if (!category) return Response.json({ error: "Kategori bulunamadı." }, { status: 404 });
  const [accounts, templates, run] = await Promise.all([
    activeSenders(categoryId),
    prisma.emailTemplate.findMany({ where: { categoryId, category: { in: mailingTemplateTypes } },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }, {id:"asc"}], select: { id: true, name: true, isDefault: true, content: true, subject:true,updatedAt:true } }),
    params.get("runId") ? prisma.campaign.findFirst({ where: { id: params.get("runId")!, categoryId, ownerId: user.id }, select: mailingRunFields }) : null,
  ]);
  if (params.has("runId") && !run) return Response.json({ error: "Mailing bulunamadı." }, { status: 404 });
  return Response.json({ category:{id:category.id,name:category.name,firmCount:category._count.agencies}, releaseReason:releaseBlockReason(), accounts, templates, run: run ? runSummary(run) : null }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(request: Request) {
  const user = (await auth())?.user;
  if (!user?.id || user.isActive === false) return Response.json({ error: "Oturum gerekli." }, { status: 401 });
  try {
    const actor = await agencyActor(user.id);
    if (!actor?.canView || !actor.canMail) return Response.json({ error: "Mailing yetkiniz yok." }, { status: 403 });
    if (await crmResetPaused()) return crmResetResponse();
    const data = await request.json();

    if (data.action === "cancel" && typeof data.id === "string") return Response.json(await decideMailing(data.id, user.id, actor.allowedCategoryIds));
    if (["start", "step", "retry", "skip"].includes(data.action)) return Response.json({ error: "Toplu gönderim güvenlik kontrolü için kapalı." }, { status: 423 });
    return Response.json({ error: "Geçersiz işlem." }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof MailingError ? e.message : "İşlem doğrulanamadı. Mailing geçmişini kontrol edin." }, { status: e instanceof MailingError ? 409 : 500 });
  }
}
