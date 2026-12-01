import { handleCallback } from "@vercel/queue";
import { workOne } from "@/services/BulkWorker";
import { wakeWorker } from "@/lib/bulk/wake";
export const maxDuration = 60;
const callback = handleCallback(async () => {
  const delay = await workOne();
  if (delay !== null) await wakeWorker(delay);
});


// Next route handlers receive the Fetch API Request form of the queue callback.
export function POST(request: Request) {
  return callback(request);
}
