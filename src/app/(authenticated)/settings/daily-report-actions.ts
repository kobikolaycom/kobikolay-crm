"use server";

import { revalidatePath } from "next/cache";
import { getReportAccess } from "@/lib/report-access";
import { dailyReportSettingsSchema, getDailyReportSettings, storeDailyReportSettings } from "@/services/daily-report-settings";
import { scheduleDailyReports, sendDailyReportTest } from "@/services/daily-report-delivery";

const denied = "Günlük yönetici raporu için tüm kategorilerde yönetici yetkisi gerekiyor.";

async function canManageDailyReport() {
  const access = await getReportAccess();
  return access?.isAdmin === true && access.allCategories;
}

export async function getDailyReportSettingsForAdmin() {
  if (!await canManageDailyReport()) return null;
  return getDailyReportSettings();
}

export async function saveDailyReportSettingsAction(input: unknown) {
  if (!await canManageDailyReport()) return { error: denied };
  const parsed = dailyReportSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues.some(issue => issue.path[0] === "email")
      ? "Geçerli tek bir yönetici e-posta adresi girin."
      : "Türkiye saatiyle geçerli bir gönderim saati girin (00:00–23:59)." };
  }
  await storeDailyReportSettings(parsed.data);
  revalidatePath("/settings");
  try {
    await scheduleDailyReports();
  } catch {
    return { saved: parsed.data, error: "Ayarlar kaydedildi ancak gönderim planlanamadı. Planlamayı tekrar deneyin." };
  }
  return { saved: parsed.data };
}

export async function sendDailyReportTestAction() {
  if (!await canManageDailyReport()) return { success: false, error: denied };
  return sendDailyReportTest();
}
