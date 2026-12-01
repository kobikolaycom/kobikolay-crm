import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { recordFeedback } from "@/services/BulkWorker";
const notification = z.object({
  email: z.string().email(),
  kind: z.enum(["BOUNCED", "REJECTED", "COMPLAINT"]),
  jobId: z.string().max(128).optional(),
  messageId: z.string().min(1).max(512).optional(),
});
export async function POST(req: Request) {
  const key = process.env.BULK_FEEDBACK_SECRET,
    ts = req.headers.get("x-crm-timestamp") || "",
    sig = req.headers.get("x-crm-signature") || "";
  if (
    !key ||
    !/^\d{10}$/.test(ts) ||
    Math.abs(Date.now() / 1000 - Number(ts)) > 300 ||
    !/^[0-9a-f]{64}$/.test(sig)
  )
    return new Response(null, { status: 403 });
  const body = await req.text();
  if (body.length > 8192) return new Response(null, { status: 413 });
  const mac = createHmac("sha256", key)
    .update(ts + "." + body)
    .digest();
  if (!timingSafeEqual(mac, Buffer.from(sig, "hex")))
    return new Response(null, { status: 403 });
  try {
    const n = notification.parse(JSON.parse(body));
    await recordFeedback("provider", n.email, n.kind, n.jobId, n.messageId);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
