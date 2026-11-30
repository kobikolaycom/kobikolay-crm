import { createHmac, timingSafeEqual } from "node:crypto";
import { SystemSettingService } from "@/services/SystemSettingService";

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function verifyChallenge(section: "whatsapp" | "meta", candidate: string) {
  const key = section === "whatsapp" ? "webhookSecret" : "webhookVerifyToken";
  const saved = await SystemSettingService.get(section, key);
  const expected = saved || (!process.env.CRM_YENI_DATABASE_URL && process.env.META_WEBHOOK_VERIFY_TOKEN);
  return !!expected && equal(candidate, expected);
}

export async function verifyWebhookSignature(rawBody: string, signature: string | null) {
  const secret = await SystemSettingService.get("meta", "appSecret") || (!process.env.CRM_YENI_DATABASE_URL && process.env.META_APP_SECRET);
  if (!secret || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  return equal(signature, "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex"));
}
