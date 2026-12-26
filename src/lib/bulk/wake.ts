import { send } from "@vercel/queue";
export async function wakeWorker(seconds = 0, automatic = false) {
  await send(
    "crm-bulk-dispatch",
    { version: 1, ...(automatic ? {automatic:true} : {}) },
    {
      delaySeconds: Math.min(86400, Math.max(0, Math.ceil(seconds))),
      retentionSeconds: 604800,
    },
  );
}
