import { z } from "zod";
import prisma from "@/lib/prisma";

const category = "reports";
const key = "dailyAdminDelivery";
const defaultTime = "00:00";
const emailAddress = z.string().trim().max(254).pipe(z.email());
export const dailyReportSettingsSchema = z.object({
  email: emailAddress,
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
});
export type DailyReportSettings = z.infer<typeof dailyReportSettingsSchema>;

export async function getDailyReportPlan(): Promise<DailyReportSettings & { revision: string | null }> {
  const saved = await prisma.systemSetting.findUnique({
    where: { category_key: { category, key } },
    select: { value: true, updatedAt: true },
  });
  if (saved) {
    const revision = saved.updatedAt.toISOString();
    let value: unknown;
    try {
      value = JSON.parse(saved.value);
    } catch {
      return { email: "", time: defaultTime, revision };
    }
    const parsed = dailyReportSettingsSchema.safeParse(value);
    return parsed.success ? { ...parsed.data, revision } : { email: "", time: defaultTime, revision };
  }

  // An unconfigured installation has a recipient only if the administrator is unambiguous.
  const admins = await prisma.user.findMany({
    where: { isActive: true, role: { name: "Super Admin" } },
    select: { email: true },
    take: 2,
  });
  const email = admins.length === 1 ? emailAddress.safeParse(admins[0].email) : null;
  return { email: email?.success ? email.data : "", time: defaultTime, revision: null };
}

export async function getDailyReportSettings(): Promise<DailyReportSettings> {
  const { email, time } = await getDailyReportPlan();
  return { email, time };
}

export async function storeDailyReportSettings(settings: DailyReportSettings) {
  const value = JSON.stringify(dailyReportSettingsSchema.parse(settings));
  // A retry with unchanged settings must keep already queued work valid.
  await prisma.$transaction([
    prisma.systemSetting.createMany({ data: { category, key, value }, skipDuplicates: true }),
    prisma.systemSetting.updateMany({ where: { category, key, value: { not: value } }, data: { value } }),
  ]);
}
