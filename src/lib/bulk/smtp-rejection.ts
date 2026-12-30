// Store only an allowlisted SMTP diagnostic, never the provider's raw response.
// The explicit prefix distinguishes new, positively identified address failures
// from historical 550 records whose enhanced status was not stored.
export const permanentRecipientPrefix = "SMTP kalıcı alıcı reddi ";

type FailureKind = "recipient" | "policy" | "quota" | "unknown";

export function classifySmtpRejection(error: unknown, host = ""): { kind: FailureKind; detail: string } {
  const e = (error ?? {}) as { responseCode?: number; response?: string; command?: string };
  const response = typeof e.response === "string" ? e.response : "";
  const code = Number.isInteger(e.responseCode) && Number(e.responseCode) >= 400 &&
    Number(e.responseCode) < 600 ? Number(e.responseCode) : null;
  const enhanced = [...response.matchAll(/\b([245]\.[0-9]{1,3}\.[0-9]{1,3})\b/g)].map(m => m[1]);
  const command = /^(RCPT|DATA|MAIL|AUTH|STARTTLS|EHLO|HELO)\b/i.exec(e.command || "")?.[1].toUpperCase();
  const diagnostic = [code, ...new Set(enhanced), command].filter(Boolean).join("; ");
  const suffix = diagnostic ? "(" + diagnostic + ")." : "(ayrıntı yok).";
  // Only an explicit final non-acceptance can release a delivery slot.
  // Never infer quota from a generic 550, a timeout, or mixed policy codes.
  const daily = /daily (?:user sending|smtp relay) limit exceeded/i.test(response);
  if (code === 550 && (command === "DATA" || command === "RCPT" || command === "MAIL") &&
      enhanced.includes("5.4.5") && enhanced.every(c => c === "5.4.5") &&
      (daily || /^smtp(?:-relay)?\.gmail\.com$/i.test(host)) &&
      !/\bspam\b|unsolicited|sender (?:blocked|rejected|not authorized)|policy (?:rejection|violation)|relay (?:access )?denied/i.test(response)) {
    return { kind: "quota", detail: "SMTP gönderici günlük kotası doldu " + suffix };
  }
  // Policy and sender reputation/limits take precedence even when a response
  // also mentions an address. 4.7.x and 5.7.x cover temporary/permanent policy.
  if (enhanced.includes("5.4.5") || enhanced.some(s => /^(4|5)\.7\./.test(s)) ||
      /\bspam\b|unsolicited|rate[ -]?limit|sending limit|daily (?:sending |mail )?limit|too many (?:messages|emails|connections)|sender (?:blocked|rejected|not authorized)|policy (?:rejection|violation)|relay (?:access )?denied/i.test(response)) {
    return {kind:"policy", detail:"SMTP spam/politika veya gönderici sınırı reddi " + suffix};
  }
  // A bare 550, a full mailbox, an ambiguous address, or a rejection during
  // MAIL FROM is NOT proof that the recipient is invalid.
  if (code !== null && code >= 500 && (command === "RCPT" || command === "DATA") &&
      (enhanced.some(s => /^5\.1\.(1|2|3|6)$/.test(s)) ||
        /\b(?:no such (?:user|recipient|mailbox)|unknown (?:user|recipient|mailbox)|(?:recipient|user|mailbox|email account|address) (?:does not exist|not found)|invalid recipient address)\b/i.test(response))) {
    return {kind:"recipient", detail:permanentRecipientPrefix + suffix};
  }
  return {kind:"unknown", detail:"SMTP reddi (nedeni doğrulanamadı) " + suffix};
}

type Attempt = { state: string; detail?: string | null };
const negative = (state: string) => ["REJECTED", "BOUNCED", "COMPLAINT"].includes(state);

// Unknown/feedback errors keep the existing 5% safeguard. Verified hard
// address failures do not count as sender-policy errors, but all negative
// outcomes still trigger a separate list-quality stop above 10%.
export function mailingRateRisk(recent: Attempt[], checkUnknown = true): "unknown" | "list" | null {
  if (recent.length < 10) return null;
  const failures = recent.filter(j => negative(j.state));
  const risky = failures.filter(j => !(j.state === "REJECTED" && j.detail?.startsWith(permanentRecipientPrefix)));
  if (checkUnknown && risky.length / recent.length > 0.05) return "unknown";
  if (failures.length / recent.length > 0.10) return "list";
  return null;
}
