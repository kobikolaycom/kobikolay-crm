import type { BusinessFormType } from "@prisma/client";

export type { BusinessFormType };

export type BusinessFieldKey =
  | "companyName" | "documentNo" | "authorizedPerson" | "phone" | "email"
  | "address" | "province" | "district" | "website" | "btkZone" | "sector" | "instagramUrl";

export type BusinessFormValues = Partial<Record<BusinessFieldKey, string>>;

export type BusinessContactFields = Partial<Record<"address" | "phone" | "email" | "province" | "district", string | null>>;
export type BusinessCardData = Partial<Record<Exclude<BusinessFieldKey, keyof BusinessContactFields>, string | null>> & {
  contacts: readonly BusinessContactFields[];
};

const contactFieldKeys = ["address", "phone", "email", "province", "district"] as const;

// The same source values feed the edit form and both read-only detail cards.
export function businessRecordValues(record: BusinessCardData, contactIndex = 0): BusinessFormValues {
  const { contacts, ...company } = record;
  const contact = contacts[contactIndex];
  return {
    ...Object.fromEntries(Object.entries(company).filter(([, value]) => typeof value === "string")),
    ...Object.fromEntries(contactFieldKeys.map(key => [key, contact?.[key] ?? ""])),
  };
}

export function businessCardFields(formType: BusinessFormType, record: BusinessCardData, contactIndex = 0) {
  const values = businessRecordValues(record, contactIndex);
  return businessForms[formType].fields
    .filter(field => contactIndex === 0 || contactFieldKeys.some(key => key === field.key))
    .map(field => ({ ...field, value: values[field.key] || "" }));
}

export interface BusinessField {
  key: BusinessFieldKey;
  label: string;
  required: boolean;
  format: string;
  example: string;
  placeholder?: string;
  inputType?: "text" | "tel" | "email";
  fullWidth?: boolean;
  width: number;
}

const company: BusinessField = {
  key: "companyName", label: "İşletme adı", required: true, format: "Metin",
  example: "ÖRNEK Şeker İşletmesi", fullWidth: true, width: 42,
};
const address: BusinessField = {
  key: "address", label: "Adres", required: false, format: "Açık adres (metin)",
  example: "Gül Sokağı No: 7, Şişli", width: 55,
};
const phone: BusinessField = {
  key: "phone", label: "Telefon", required: true, format: "Telefon numarası (0 ve + işaretlerini koruyacak metin)",
  example: "+90 212 555 01 23", inputType: "tel", width: 25,
};
const email: BusinessField = {
  key: "email", label: "E-posta", required: true, format: "E-posta adresi",
  example: "ornek@example.com", inputType: "email", width: 38,
};
const person: BusinessField = {
  key: "authorizedPerson", label: "Yetkili kişi adı", required: false, format: "Ad soyad (metin)",
  example: "Çağrı Şeker", width: 31,
};

export const businessForms: Record<BusinessFormType, {
  label: string;
  templateFilename: string;
  fields: readonly BusinessField[];
}> = {
  TRAVEL_AGENCY: {
    label: "Seyahat Acentesi Formu",
    templateFilename: "ornek-seyahat-acentesi.xlsx",
    fields: [
      { ...company, label: "Firma Adı", example: "ÖRNEK Şeker Seyahat Acentesi", placeholder: "Örn: ABC Turizm Ltd. Şti." },
      { key: "documentNo", label: "TÜRSAB / Belge No", required: true, format: "Seçili kategoride benzersiz belge numarası (metin)", example: "0012345", placeholder: "Örn: 12345", width: 24 },
      { ...person, label: "Yetkili Kişi", placeholder: "Ad Soyad" },
      { ...phone, placeholder: "0212 XXX XX XX" },
      { ...email, placeholder: "info@firma.com" },
      { ...address, fullWidth: true, placeholder: "Cadde/Sokak No" },
      { key: "province", label: "İl", required: false, format: "İl adı", example: "İstanbul", placeholder: "İstanbul", width: 20 },
      { key: "district", label: "İlçe", required: false, format: "İlçe adı", example: "Şişli", placeholder: "Beyoğlu", width: 20 },
      { key: "website", label: "Web Sitesi", required: false, format: "Web sitesi adresi", example: "https://www.example.com", placeholder: "https://www.firma.com", width: 38 },
      { key: "btkZone", label: "BTK Bölgesi", required: false, format: "BTK bölge adı veya kodu", example: "İstanbul", placeholder: "BTK bölge kodu", width: 25 },
    ],
  },
  SHORT: {
    label: "Kısa Form",
    templateFilename: "ornek-kisa-form.xlsx",
    fields: [company, address, phone, email, person,
      { key: "sector", label: "Sektör", required: false, format: "Sektör adı (metin)", example: "Sağlık", placeholder: "Örn: Sağlık, Lojistik", width: 30 },
      { key: "province", label: "İl", required: false, format: "İl adı", example: "İstanbul", placeholder: "Örn: İstanbul", width: 20 },
      { key: "instagramUrl", label: "Instagram adresi", required: false, format: "Instagram profil bağlantısı veya @kullanıcı adı", example: "https://www.instagram.com/ornek.firma/", placeholder: "@firma veya profil bağlantısı", width: 45 },
    ],
  },
};

export const businessFormTypes = ["TRAVEL_AGENCY", "SHORT"] as const satisfies readonly BusinessFormType[];

export function isBusinessFormType(value: unknown): value is BusinessFormType {
  return value === "TRAVEL_AGENCY" || value === "SHORT";
}

export function fieldHeader(field: BusinessField) {
  return field.label + (field.required ? " *" : "");
}

export function formValues(formType: BusinessFormType, input: BusinessFormValues): BusinessFormValues {
  return Object.fromEntries(businessForms[formType].fields.map(({ key }) => [
    key, typeof input[key] === "string" ? input[key].trim() : "",
  ]));
}

export function missingRequiredFields(formType: BusinessFormType, values: BusinessFormValues) {
  return businessForms[formType].fields
    .filter(field => field.required && !values[field.key]?.trim())
    .map(field => field.label);
}
