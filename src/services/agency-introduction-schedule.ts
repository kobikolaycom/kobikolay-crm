import prisma from "@/lib/prisma";
import { wakeWorker } from "@/lib/bulk/wake";
import { introductionWindow } from "@/lib/bulk/agency-hours";
import { productionReleased } from "./BulkMailing";
import { introductionPlan } from "./AgencyIntroduction";

// The existing authenticated recovery cron runs every morning. The first
// deployment can also prime today's queue without sending during a build.
export async function scheduleIntroduction(now = new Date(), leadSeconds = 0) {
  if (process.env.VERCEL_ENV!=="production" || !productionReleased()) return;
  const plan=await introductionPlan(prisma);
  if (!plan) return;
  const window=introductionWindow(now,plan.first,plan.last);
  if (!window || (await prisma.bulkPolicy.findUniqueOrThrow({where:{id:1}})).paused) return;
  const delay=Math.max(leadSeconds,Math.ceil((window.start-Number(now))/1000));
  if (+now+delay*1000>=window.end) return;
  await wakeWorker(delay,true);
  return {date:window.date, delay};
}
