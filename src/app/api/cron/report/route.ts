import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ReportService } from "@/services/ReportService";
import { crmResetPaused } from "@/lib/crm-reset-maintenance";
import { removeExpiredReportExports } from "@/services/report-export";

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

  const isTest = request.nextUrl.searchParams.get("test") === "true";
  const testEmail = request.nextUrl.searchParams.get("email");
  const type = request.nextUrl.searchParams.get("type") as "daily" | "weekly" | "monthly";

  if (!type || !["daily", "weekly", "monthly"].includes(type)) {
    return NextResponse.json({ error: "Invalid type. Use: daily, weekly, monthly" }, { status: 400 });
  }

  // Validate test email format if provided
  if (isTest && testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
    return NextResponse.json({ error: "Invalid email format" }, { status: 400 });
  }

  try {
    if (await crmResetPaused()) return NextResponse.json({ message: "CRM data reset in progress; report skipped." });
    if (type === "daily" && !isTest) await removeExpiredReportExports().catch(() => console.warn("Expired report export cleanup will be retried."));
    let result;

    if (isTest && testEmail) {
      result = await ReportService.sendDemoReport(type, testEmail);
    } else if (type === "monthly") {
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      if (tomorrow.getDate() !== 1 && !isTest) {
        return NextResponse.json({ message: "Not the last day of month, skipping." });
      }
      result = await ReportService.sendMonthlyReport();
    } else if (type === "weekly") {
      result = await ReportService.sendWeeklyReport();
    } else {
      result = await ReportService.sendDailyReport();
    }

    if (result.success) {
      return NextResponse.json({ success: true, message: `${type} report sent successfully` });
    } else {
      return NextResponse.json({ success: false, error: "Report sending failed" }, { status: 500 });
    }
  } catch (error: any) {
    console.error("Report cron error:", error);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
