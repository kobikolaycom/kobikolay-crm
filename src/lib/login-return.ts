export function loginReturnPath(value: string | null, origin: string): string {
  if (value) {
    try {
      const target = new URL(value, origin);
      if (target.origin === origin && ["http:", "https:"].includes(target.protocol) &&
          target.pathname.startsWith("/") && !target.pathname.startsWith("//") &&
          target.pathname !== "/" && target.pathname !== "/login") {
        return target.pathname + target.search + target.hash;
      }
    } catch {
      // Missing and invalid destinations use the normal landing page.
    }
  }
  return "/dashboard";
}
