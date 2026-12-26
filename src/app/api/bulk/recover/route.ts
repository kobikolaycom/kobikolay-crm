import prisma from "@/lib/prisma";
import { productionReleased } from "@/services/BulkMailing";
import { wakeWorker } from "@/lib/bulk/wake";
import { scheduleIntroduction } from "@/services/agency-introduction-schedule";
export async function GET(req: Request) {
  if (
    !process.env.CRON_SECRET ||
    req.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 403 });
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
