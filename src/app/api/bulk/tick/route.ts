import { handleCallback } from "@vercel/queue";
import { workOne } from "@/services/BulkWorker";
import { wakeWorker } from "@/lib/bulk/wake";
export const maxDuration = 60;
export const POST = handleCallback(async () => {
  const delay = await workOne();
  if (delay !== null) await wakeWorker(delay);
});
