import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { scheduleDailyReports, sendDailyReportTest } from "@/services/daily-report-delivery";
import { ReportService } from "@/services/ReportService";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { removeExpiredReportExports } from "@/services/report-export";
import { recoverActivityNotifications } from "@/services/activity-notifications";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) {
    return NextResponse.json({ error: "Rapor görevi için yetkilendirme yapılandırılmamış." }, { status: 503 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const token = Buffer.from(request.headers.get("authorization") ?? "");
  if (expected.length !== token.length || !timingSafeEqual(expected, token)) {
    return NextResponse.json({ error: "Yetkisiz istek." }, { status: 401 });
  }

  const testMode = request.nextUrl.searchParams.get("test");
  if (testMode !== null && testMode !== "true" && testMode !== "false")
    return NextResponse.json({ error: "Test seçimi geçersiz." }, { status: 400 });
  const isTest = testMode === "true";
  const testEmail = request.nextUrl.searchParams.get("email");
  const type = request.nextUrl.searchParams.get("type") as "daily" | "weekly" | "monthly";

  if (!isTest && testEmail !== null)
    return NextResponse.json({ error: "Alıcı adresi yalnızca test isteğinde kullanılabilir." }, { status: 400 });
  if (!type || !["daily", "weekly", "monthly"].includes(type)) {
    return NextResponse.json({ error: "Invalid type. Use: daily, weekly, monthly" }, { status: 400 });
  }

  // Validate test email format if provided
  if (isTest && testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
    return NextResponse.json({ error: "Invalid email format" }, { status: 400 });
  }

  if (isTest && type !== "daily" && !testEmail) {
    return NextResponse.json({ error: "Test alıcısı gerekli." }, { status: 400 });
  }

  try {
    if (await crmResetPaused()) return NextResponse.json({ message: "CRM data reset in progress; report skipped." });
    let result;
    if (type === "daily") {
      if (isTest) {
        result = await sendDailyReportTest(testEmail ?? undefined);
      } else if (request.nextUrl.searchParams.get("check")==="revision") {
        await scheduleDailyReports(new Date(), "revision");
        return new Response(null,{status:204});
      } else {
        await removeExpiredReportExports().catch(() => console.warn("Süresi dolan rapor dosyaları sonraki çalışmada temizlenecek."));
        await scheduleDailyReports(new Date(), "cron");
        await recoverActivityNotifications().catch(()=>console.warn("Bekleyen işlem bildirimlerinin kurtarma kontrolü tamamlanamadı."));
        return NextResponse.json({ success: true, message: "Günlük rapor zamanlaması kontrol edildi." });
      }
    } else if (isTest) {
      result = await ReportService.sendDemoReport(type, testEmail!);
    } else if (type === "monthly") {
      result = await ReportService.sendMonthlyReport();
    } else {
      result = await ReportService.sendWeeklyReport();
    }

    if (result.success) {
      return NextResponse.json({ success: true, message: isTest ? "Test raporu gönderildi." : "Rapor zamanlaması kontrol edildi." });
    } else {
      return NextResponse.json({ success: false, error: "Report sending failed" }, { status: 500 });
    }
  } catch (error) {
    console.error("Report cron error:", error);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
