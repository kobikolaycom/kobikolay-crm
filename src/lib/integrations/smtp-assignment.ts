export const SYSTEM_SMTP_ASSIGNMENT = "__system__";
export const UNASSIGNED_SMTP = "__unassigned__";
export const SYSTEM_SMTP_ROLE = "NOTIFICATIONS";

export type SmtpAssignment = { categoryIds: string[]; systemRole: string | null };

export function categoryAssignmentValue(ids: string[]): string {
  const unique = [...new Set(ids)].sort();
  return unique.length > 1 ? JSON.stringify(unique) : unique[0] || UNASSIGNED_SMTP;
}

export function assignmentValue(account: { categories?: { id: string }[]; systemRole?: string | null }): string {
  if (account.systemRole === SYSTEM_SMTP_ROLE) return SYSTEM_SMTP_ASSIGNMENT;
  return categoryAssignmentValue((account.categories || []).map(category => category.id));
}

export function parseSmtpAssignment(value: unknown, existing: boolean): SmtpAssignment | null {
  if (typeof value !== "string" || !value.trim() || value.length > 24000) return null;
  if (value === SYSTEM_SMTP_ASSIGNMENT) return { categoryIds: [], systemRole: SYSTEM_SMTP_ROLE };
  if (value === UNASSIGNED_SMTP) return existing ? { categoryIds: [], systemRole: null } : null;
  let ids: unknown;
  try { ids = value.startsWith("[") ? JSON.parse(value) : [value]; } catch { return null; }
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id=>typeof id!=="string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(id) || [SYSTEM_SMTP_ASSIGNMENT,UNASSIGNED_SMTP].includes(id))) return null;
  return { categoryIds: [...new Set<string>(ids)].sort(), systemRole: null };
}

export function singleSenderMatches(accountId: string | null | undefined, requested: unknown): boolean {
  return !!accountId && Array.isArray(requested) && requested.length === 1 && requested[0] === accountId;
}
