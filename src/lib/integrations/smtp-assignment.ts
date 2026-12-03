export const SYSTEM_SMTP_ASSIGNMENT = "__system__";
export const UNASSIGNED_SMTP = "__unassigned__";
export const SYSTEM_SMTP_ROLE = "NOTIFICATIONS";

export type SmtpAssignment = { categoryId: string | null; systemRole: string | null };

export function assignmentValue(account: { category?: { id: string } | null; systemRole?: string | null }): string {
  if (account.systemRole === SYSTEM_SMTP_ROLE) return SYSTEM_SMTP_ASSIGNMENT;
  return account.category?.id || UNASSIGNED_SMTP;
}

export function parseSmtpAssignment(value: unknown, existing: boolean): SmtpAssignment | null {
  if (typeof value !== "string" || !value.trim() || value.length > 200) return null;
  if (value === SYSTEM_SMTP_ASSIGNMENT) return { categoryId: null, systemRole: SYSTEM_SMTP_ROLE };
  if (value === UNASSIGNED_SMTP) return existing ? { categoryId: null, systemRole: null } : null;
  return { categoryId: value, systemRole: null };
}

export function singleSenderMatches(accountId: string | null | undefined, requested: unknown): boolean {
  return !!accountId && Array.isArray(requested) && requested.length === 1 && requested[0] === accountId;
}
