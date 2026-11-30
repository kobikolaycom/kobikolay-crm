import { resolveTxt, resolveCname } from "node:dns/promises";
export async function checkDomain(address: string, selector: string) {
  const domain = address.split("@")[1]?.toLowerCase();
  if (
    !domain ||
    !/^[a-z0-9.-]+$/.test(domain) ||
    !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(selector)
  )
    return false;
  const txt = async (name: string) =>
    (await resolveTxt(name)).map((v) => v.join(""));
  try {
    const [spf, dmarc, key] = await Promise.all([
      txt(domain),
      txt("_dmarc." + domain),
      txt(selector + "._domainkey." + domain).catch(async () => {
        const [target] = await resolveCname(selector + "._domainkey." + domain);
        return txt(target);
      }),
    ]);
    return (
      spf.filter((v) => /^v=spf1\s/i.test(v)).length === 1 &&
      dmarc.filter(
        (v) =>
          /^v=DMARC1\s*;/i.test(v) &&
          /(?:^|;)\s*p=(none|quarantine|reject)(?:\s*;|$)/i.test(v),
      ).length === 1 &&
      key.some((v) => /(?:^|;)\s*p=[a-z0-9+/=]+/i.test(v))
    );
  } catch {
    return false;
  }
}
