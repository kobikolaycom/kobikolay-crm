import prisma from "@/lib/prisma";

// The one-time reset script writes this journal and database-level write guards.
// Do not cache this check: the production deployment and previews may share a DB.
export async function crmResetPaused(): Promise<boolean> {
  const marker = await prisma.systemSetting.findUnique({
    where: { category_key: { category: "migration", key: "crmDataReset20261130" } },
    select: { value: true },
  });
  if (!marker) return false;
  try {
    return JSON.parse(marker.value).phase !== "completed";
  } catch {
    return true;
  }
}

export const crmResetMessage = "CRM veri sıfırlaması sürüyor. İşlem tamamlanınca tekrar deneyin.";

export async function requireCrmWrites() {
  if (await crmResetPaused()) throw new Error(crmResetMessage);
}

export function crmResetResponse() {
  return Response.json({ error: crmResetMessage }, { status: 503, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
}
