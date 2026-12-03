import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Escapes HTML metacharacters to prevent XSS in email templates.
 */
export function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Get the base URL for the application.
 * Standardized across all services — single source of truth.
 */
export const CRM_PREVIOUS_ORIGIN = "https://kobikolay-crm.vercel.app";
export const CRM_CUSTOM_ORIGIN = "https://vitelygo.com";

export function getBaseUrl(): string {
  // Only the two explicitly assigned CRM production origins are accepted.
  // Keep the established URL until the production public URL is configured.
  for (const configured of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXTAUTH_URL]) {
    if (!configured) continue;
    try {
      const url = new URL(configured);
      if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) continue;
      if (url.origin === CRM_CUSTOM_ORIGIN || url.origin === CRM_PREVIOUS_ORIGIN) return url.origin;
      if (process.env.VERCEL_ENV !== "production" && ["http:", "https:"].includes(url.protocol) &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
    } catch {
      // An invalid configuration cannot redirect recipients elsewhere.
    }
  }
  return CRM_PREVIOUS_ORIGIN;
}

export function isCrmOrigin(origin: string): boolean {
  return origin === CRM_CUSTOM_ORIGIN || origin === CRM_PREVIOUS_ORIGIN || origin === getBaseUrl();
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
