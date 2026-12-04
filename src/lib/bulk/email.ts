import { escapeHtml } from "@/lib/utils";

export function unsubscribeLinks(base: string, token: string, jobId: string) {
  const query = new URLSearchParams({ token, jobId });
  return {
    visible: new URL("/unsubscribe?" + query, base).href,
    oneClick: new URL("/api/unsubscribe?" + query, base).href,
  };
}

// A conventional text alternative also makes the opt-out accessible in text-only clients.
export function renderBulkText(content: string, fromName: string, fromEmail: string, unsubscribeUrl: string) {
  const plain = content.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#039|#39|nbsp);/g, (_, entity: string) => ({amp:"&",lt:"<",gt:">",quot:'"', "#039":"'", "#39":"'",nbsp:" "} as Record<string,string>)[entity])
    .trim();
  return [plain,
    "Saygılarımızla,\n" + fromName + " · " + fromEmail,
    "KOBİ KOLAY YAZILIM LİMİTED ŞİRKETİ\nBarbaros Mah. Şebboy Sokak No:4/1 İç Kapı No:1 Ataşehir/İstanbul (Dijitalpark Teknokent)",
    "E-posta listesinden çıkmak için: " + unsubscribeUrl].join("\n\n");
}

export function renderBulkEmail(
  content: string,
  fromName: string,
  fromEmail: string,
  unsubscribeUrl: string,
  brand: { title:string;href:string|null } = {title:fromName,href:null},
) {
  const introHtml = /<[a-z/][\s\S]*>/i.test(content) ? content : content.replace(/\n/g, "<br>");
  const brandTitle=escapeHtml(brand.title);
  // Only HTTPS links derived from the validated brand domain are accepted.
  const brandHeader=brand.href && /^https:\/\/[a-z0-9.-]+$/i.test(brand.href)
    ? `<a href="${escapeHtml(brand.href)}" style="color: #ffffff; text-decoration: none;">${brandTitle}</a>` : brandTitle;
  return `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e8ecf1; border-radius: 16px; overflow: hidden;">

        <!-- Header -->
        <div style="background-color: #4338ca; padding: 24px 28px; text-align: center;">
          <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px; color: #ffffff; overflow-wrap: anywhere;">
            ${brandHeader}
          </h1>
        </div>

        <!-- Body -->
        <div style="padding: 32px;">
          <div style="font-size: 14px; color: #475569; line-height: 1.8; margin-bottom: 28px;">
            ${introHtml}
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #f8fafc; border-top: 1px solid #e8ecf1; padding: 20px 32px; text-align: center;">
          <p style="margin: 0 0 4px 0; font-size: 13px; color: #64748b;">Saygılarımızla,</p>
          <p style="margin: 0; font-size: 14px; font-weight: 700; color: #1e293b;">${escapeHtml(fromName)} · ${escapeHtml(fromEmail)}</p>
          <p style="margin: 8px 0 0 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
            KOBİ KOLAY YAZILIM LİMİTED ŞİRKETİ<br>
            Barbaros Mah. Şebboy Sokak No:4/1 İç Kapı No:1 Ataşehir/İstanbul (Dijitalpark Teknokent)
          </p>
          <hr style="border: none; border-top: 1px solid #e8ecf1; margin: 16px 0;">
          <p style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
            Bu e-posta KobiKolay CRM sistemi üzerinden gönderilmiştir.<br>
            E-posta listesinden çıkmak için <a href="${escapeHtml(unsubscribeUrl)}" style="color: #4f46e5; text-decoration: underline;">buraya tıklayabilirsiniz</a>.
          </p>
        </div>
      </div>
    `;
}
