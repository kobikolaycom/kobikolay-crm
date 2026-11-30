import { send } from "@vercel/queue";
export async function wakeWorker(seconds = 0) {
  await send(
    "crm-bulk-dispatch",
    { version: 1 },
    {
      delaySeconds: Math.min(86400, Math.max(0, Math.ceil(seconds))),
      retentionSeconds: 604800,
    },
  );
}
