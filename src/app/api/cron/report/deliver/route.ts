import { handleCallback } from "@vercel/queue";
import { processDailyReport, processPeriodicReport } from "@/services/daily-report-delivery";

export const maxDuration = 120;
const receive = handleCallback<{day: string; plan: string; kind?: "weekly" | "monthly"}>(async ({day, plan, kind}) => {
  if (!/^[a-f0-9]{64}$/.test(plan)) return;
  if (kind === "weekly" || kind === "monthly") await processPeriodicReport(kind, day, undefined, plan);
  else if (kind === undefined) await processDailyReport(day, undefined, plan);
});

export function POST(request: Request) {
  return receive(request);
}
