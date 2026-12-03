import { processDailyReport, schedulePeriodicReport, sendDailyReportTest } from "./daily-report-delivery";
import type { ReportPeriod } from "@/lib/daily-report";

// All report types share the administrator recipient, system SMTP transport,
// delivery journal and retry/duplicate protection.
export class ReportService {
  static async sendDailyReport() {
    return processDailyReport();
  }

  static async sendWeeklyReport() {
    return schedulePeriodicReport("weekly");
  }

  static async sendMonthlyReport() {
    return schedulePeriodicReport("monthly");
  }

  static async sendDemoReport(type: ReportPeriod, recipientEmail: string) {
    return sendDailyReportTest(recipientEmail, type);
  }
}
