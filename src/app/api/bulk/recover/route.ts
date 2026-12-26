import prisma from "@/lib/prisma";
import { productionReleased } from "@/services/BulkMailing";
import { wakeWorker } from "@/lib/bulk/wake";
import { runIntroductionTick, scheduleIntroduction } from "@/services/agency-introduction-schedule";
export const maxDuration = 60;
export async function GET(req: Request) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 403 });
  if (new URL(req.url).searchParams.get("scope")==="intro") {
    await runIntroductionTick("recovery");
    return new Response(null, { status: 204 });
  }
  if (
    productionReleased() &&
    !(await prisma.bulkPolicy.findUniqueOrThrow({ where: { id: 1 } })).paused &&
    (await prisma.bulkJob.count({
      where: { state: { in: ["QUEUED", "DISPATCHING"] } },
    }))
  )
    await wakeWorker();
  await scheduleIntroduction();
  return new Response(null, { status: 204 });
}
