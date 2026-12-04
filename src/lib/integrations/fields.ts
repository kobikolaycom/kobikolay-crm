export const tabs = [
  { id: "smtp", slug: "eposta", name: "E-posta (SMTP)" },
  { id: "whatsapp", slug: "whatsapp", name: "WhatsApp Business" },
  { id: "meta", slug: "meta-instagram", name: "Meta / Instagram" },
  { id: "meta_capi", slug: "meta-donusum", name: "Meta Conversions API" },
  { id: "google_places", slug: "google-places", name: "Google Places API" },
] as const;
export type Integration = (typeof tabs)[number]["id"];
export type ApiIntegration = Exclude<Integration, "smtp">;
export const integrationPath = "/settings/integrations";
export const smtpPath = integrationPath + "/eposta";
export type Fields = Record<string, string>;
export interface Field {
  key: string; label: string; help: string;
  type?: "email" | "password" | "number" | "select"; optional?: boolean; numericId?: boolean;
}
export const fields: Record<Integration, Field[]> = {
  smtp: [
    { key: "assignment", label: "İşletme kategorileri / kullanım alanı", type: "select", help: "Bir hesap birden fazla kategoriye atanabilir; her kategorinin tek göndericisi vardır. Sistem hesabı yalnızca yönetici raporu ve bildirimlerde kullanılır." },
    { key: "dailyLimit", label: "Günlük toplu mail limiti", type: "number", help: "Bu hesabın tüm kategorilerdeki toplam günlük limiti (Türkiye saati)." },
    { key: "dkimSelector", label: "DKIM seçicisi", optional: true, help: "Gönderici sağlayıcınızın imzalama seçicisi. Toplu gönderim için gereklidir." },
    { key: "name", label: "Hesap adı", help: "Mailing sırasında göreceğiniz ad. Örneğin Satış." },
    { key: "fromName", label: "Gönderen adı", help: "Alıcının gelen kutusunda görünecek ad." },
    { key: "fromEmail", label: "Gönderici e-posta adresi", type: "email", help: "Bu sunucunun gönderime izin verdiği adres." },
    { key: "host", label: "SMTP sunucusu", help: "E-posta sağlayıcınızın SMTP sunucu adı." },
    { key: "port", label: "Port", type: "number", help: "Sağlayıcınızın verdiği 1–65535 arasında bir port." },
    { key: "security", label: "Güvenlik türü", type: "select", help: "Sağlayıcınızın istediği bağlantı şifrelemesi." },
    { key: "username", label: "Kullanıcı adı", help: "SMTP oturum açma adı. Çoğu sağlayıcıda e-posta adresidir." },
    { key: "password", label: "Şifre", type: "password", help: "SMTP veya uygulama şifresi. Düzenlerken boş bırakırsanız kayıtlı şifre korunur." },
    { key: "replyTo", label: "Yanıt adresi", type: "email", optional: true, help: "İsteğe bağlı. Yanıtlar bu adrese gider." },
  ],
  whatsapp: [
    { key: "phoneId", label: "Phone Number ID", numericId: true, help: "WhatsApp Business telefon numarasının sayısal kimliği." },
    { key: "token", label: "Erişim tokenı", type: "password", help: "WhatsApp Cloud API erişimine yetkili token." },
    { key: "webhookSecret", label: "Webhook doğrulama tokenı", type: "password", help: "Meta webhook ayarlarındaki doğrulama değeri." },
  ],
  meta: [
    { key: "appId", label: "Uygulama kimliği", numericId: true, help: "Meta uygulamanızın sayısal kimliği." },
    { key: "appSecret", label: "Uygulama sırrı", type: "password", help: "Meta uygulamasının webhook imzalama sırrı." },
    { key: "pageToken", label: "Erişim tokenı", type: "password", help: "Bağlı sayfa veya Instagram işletme hesabının erişim tokenı." },
    { key: "igAccountId", label: "Instagram işletme kimliği", numericId: true, help: "Bağlı Instagram işletme hesabının sayısal kimliği." },
    { key: "webhookVerifyToken", label: "Webhook doğrulama tokenı", type: "password", help: "Meta webhook ayarlarındaki doğrulama değeri." },
  ],
  meta_capi: [
    { key: "datasetId", label: "Veri kümesi kimliği", numericId: true, help: "Olay Yöneticisi’ndeki veri kümesi veya piksel kimliği." },
    { key: "accessToken", label: "Erişim tokenı", type: "password", help: "Bu veri kümesi için üretilen Conversions API tokenı." },
    { key: "testEventCode", label: "Test olay kodu", optional: true, help: "İsteğe bağlı. Bağlantı testinde Meta’ya test olayı göndermek için girin." },
  ],
  google_places: [
    { key: "apiKey", label: "API anahtarı", type: "password", help: "Google Cloud projenizde Places API (New) etkin olmalıdır. Anahtar yalnızca sunucuda canlı konum kontrolünde kullanılır. Düzenlerken boş bırakırsanız kayıtlı anahtar korunur." },
  ],
};
export const securityOptions = { TLS: "SSL/TLS", STARTTLS: "STARTTLS", NONE: "Yok" };
export interface TestState { testStatus: string; testedAt: string | null; testError: string | null }
export const untested: TestState = { testStatus: "unverified", testedAt: null, testError: null };

export function validate(integration: Integration, values: Fields, savedSecrets: string[] = []) {
  const errors: Fields = {};
  for (const field of fields[integration]) {
    const value = values[field.key] || "";
    if (!value.trim()) {
      if (!field.optional && !(field.type === "password" && savedSecrets.includes(field.key))) {
        errors[field.key] = field.label + " zorunludur.";
      }
    } else if (value.length > (field.type === "password" ? 8192 : field.key === "assignment" ? 24000 : 320) || /[\r\n\0]/.test(value)) {
      errors[field.key] = "Geçersiz veya çok uzun değer.";
    } else if (integration === "google_places" && field.key === "apiKey" && !/^[A-Za-z0-9_-]{10,200}$/.test(value)) {
      errors[field.key] = "Geçerli bir Google Places API anahtarı girin.";
    } else if (field.type === "email" && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value)) {
      errors[field.key] = "Geçerli bir e-posta adresi girin.";
    } else if (field.key === "host" && !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)*[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(value)) {
      errors[field.key] = "Protokol veya yol içermeyen sunucu adını girin.";
    } else if (field.key === "dailyLimit" && (!/^\d+$/.test(value) || Number(value)<1 || Number(value)>100000)) {
      errors.dailyLimit = "1 ile 100000 arasında tam sayı girin.";
    } else if (field.key === "dkimSelector" && value && !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(value)) {
      errors.dkimSelector = "Geçerli bir DKIM seçicisi girin.";
    } else if (field.key === "port" && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)) {
      errors[field.key] = "Port 1 ile 65535 arasında tam sayı olmalıdır.";
    } else if (field.key === "security" && !Object.hasOwn(securityOptions, value)) {
      errors[field.key] = "Bir güvenlik türü seçin.";
    } else if (field.numericId && !/^\d+$/.test(value)) {
      errors[field.key] = "Yalnızca sayısal kimliği girin.";
    }
  }
  return errors;
}
