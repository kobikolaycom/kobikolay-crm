import { handleCallback } from "@vercel/queue";
import { processDailyReport } from "@/services/daily-report-delivery";

export const maxDuration = 120;
const receive = handleCallback<{day: string; plan: string}>(async ({day, plan}) => {
  if (!/^[a-f0-9]{64}$/.test(plan)) return;
  await processDailyReport(day, undefined, plan);
});

export function POST(request: Request) {
  return receive(request);
}
