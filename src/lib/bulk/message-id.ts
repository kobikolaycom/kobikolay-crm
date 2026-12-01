import { domainToASCII } from "node:url";

export function bulkMessageId(jobId: string, sender: string) {
  // The job's saved sender is either an address or "Display name <address>".
  const domain = domainToASCII(/@([^\s<>@]+)>?$/.exec(sender.trim())?.[1] || "").toLowerCase();
  if (!domain || !/^[a-z0-9.-]+$/.test(domain)) throw new Error("Gönderici alan adı geçersiz.");
  return `<crm.${Buffer.from(jobId).toString("base64url")}@${domain}>`;
}

export function parseBulkMessageId(value: string) {
  const bare = value.trim().replace(/^<([^<>]+)>$/, "$1");
  const parts = /^crm\.([A-Za-z0-9_-]{1,172})@([A-Za-z0-9.-]{1,253})$/.exec(bare);
  if (!parts) return null;
  const jobId = Buffer.from(parts[1], "base64url").toString("utf8");
  if (!jobId || Buffer.from(jobId).toString("base64url") !== parts[1]) return null;
  return { jobId, canonical: `<crm.${parts[1]}@${parts[2].toLowerCase()}>` };
}
