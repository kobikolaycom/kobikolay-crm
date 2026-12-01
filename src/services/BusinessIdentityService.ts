import { randomUUID } from "node:crypto";
import type { Business, Prisma, BusinessFormType } from "@prisma/client";
import { businessForms, formValues, missingRequiredFields, type BusinessFormValues } from "@/lib/business-forms";
import { emailValue, phoneIdentity, phoneValue, instagramProfile } from "@/lib/discovery-data";

export class BusinessInputError extends Error {}
export type SharedContact = {
  phone: string | null; email: string | null; address: string | null;
  province: string | null; district: string | null;
};
export type SharedBusiness = {
  id: string; companyName: string; documentNo: string | null; authorizedPerson: string | null;
  instagramUrl: string | null; website: string | null; btkZone: string | null; sector: string | null;
  contacts: SharedContact[]; matchKey: string | null;
};
type Tx = Prisma.TransactionClient;
const nullable = (value?: string | null) => value?.trim().normalize("NFC") || null;
export const realDocument = (value?: string | null) => {
  const doc = nullable(value);
  return doc && !/^(AUTO|MANUAL)-/i.test(doc) ? doc : null;
};
export const lockBusinessIdentities = (tx: Tx) =>
  tx.$queryRaw`SELECT 1::int FROM (SELECT pg_advisory_xact_lock(461903822)) AS locked`;

function normalizedCompany(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
}

export function identityKey(companyName: string, contact?: SharedContact) {
  const name = normalizedCompany(companyName);
  const email = contact?.email?.trim().toLowerCase() || "";
  const phone = phoneIdentity(contact?.phone);
  return name && !name.includes("\u001f") && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) && phone.length >= 7
    ? [name, email, phone].join("\u001f") : null;
}

export function sharedContacts(raw: Prisma.JsonValue): SharedContact[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(value => value !== null && typeof value === "object" && !Array.isArray(value)).map(value => {
    const item = value as Record<string, unknown>;
    return Object.fromEntries(["phone", "email", "address", "province", "district"].map(key => [key, typeof item[key] === "string" ? item[key] : null])) as SharedContact;
  });
}

export function toSharedBusiness(row: Business): SharedBusiness {
  const contacts = sharedContacts(row.contacts);
  return { ...row, contacts, matchKey: identityKey(row.companyName, contacts[0]) };
}

export function contactsFromValues(values: BusinessFormValues): SharedContact[] {
  const phones = (values.phone || "").split(/\r?\n/);
  const emails = (values.email || "").split(/\r?\n/);
  const count = Math.max(phones.length, emails.length);
  function part(key: "address" | "province" | "district", index: number) {
    const value = values[key] || "";
    const lines = value.split(/\r?\n/);
    return nullable(count > 1 && lines.length === count ? lines[index] : index === 0 ? value : "");
  }
  return Array.from({ length: count }, (_, index) => ({
    phone: nullable(phones[index]), email: nullable(emails[index]),
    address: part("address", index), province: part("province", index), district: part("district", index),
  })).filter(contact => Object.values(contact).some(Boolean));
}

function validateContacts(contacts: SharedContact[]) {
  for (const contact of contacts) {
    if (contact.email && (!emailValue(contact.email) || contact.email.length > 320))
      throw new BusinessInputError("Geçerli bir e-posta adresi girin.");
    if (contact.phone && phoneValue(contact.phone) !== contact.phone)
      throw new BusinessInputError("Geçerli bir telefon numarası girin.");
  }
}

function instagramUrl(value?: string) {
  if (!value?.trim()) return null;
  const { url } = instagramProfile(value);
  if (!url || value.length > 300) throw new BusinessInputError("Geçerli bir Instagram profil bağlantısı veya kullanıcı adı girin.");
  return url;
}

export function prepareBusiness(formType: BusinessFormType, input: BusinessFormValues): SharedBusiness {
  const values = formValues(formType, input);
  const missing = missingRequiredFields(formType, values);
  if (missing.length) throw new BusinessInputError("Zorunlu alanlar: " + missing.join(", "));
  const companyName = values.companyName!.normalize("NFC");
  const documentNo = realDocument(values.documentNo);
  if (formType === "TRAVEL_AGENCY" && !documentNo) throw new BusinessInputError("Geçerli belge numarası gerekli.");
  const contacts = contactsFromValues(values);
  validateContacts(contacts);
  const matchKey = identityKey(companyName, contacts[0]);
  if (!documentNo && !matchKey) throw new BusinessInputError("Eşleştirme için geçerli e-posta ve telefon gerekli.");
  return {
    id: randomUUID(), companyName, documentNo, instagramUrl: instagramUrl(values.instagramUrl),
    authorizedPerson: nullable(values.authorizedPerson), website: nullable(values.website),
    btkZone: nullable(values.btkZone), sector: nullable(values.sector), contacts, matchKey,
  };
}

export function identityMatches(input: SharedBusiness, candidates: SharedBusiness[]) {
  const exact = candidates.filter(row =>
    (input.documentNo && row.documentNo === input.documentNo) ||
    (input.matchKey && row.matchKey === input.matchKey));
  if (exact.length > 1) throw new BusinessInputError("Birden fazla ortak işletme eşleşiyor. Belge ve iletişim bilgilerini kontrol edin.");
  const match = exact[0];
  if (match && (
    (input.documentNo && match.documentNo && input.documentNo !== match.documentNo) ||
    (input.documentNo && match.documentNo === input.documentNo && normalizedCompany(input.companyName) !== normalizedCompany(match.companyName) && (!input.matchKey || input.matchKey !== match.matchKey))
  )) throw new BusinessInputError("Belge numarası ile işletme kimliği çelişiyor. Eşleşme belirsiz.");
  return match;
}

export async function findIdentityCandidates(db: Tx, inputs: SharedBusiness[]) {
  const docs = [...new Set(inputs.flatMap(row => row.documentNo ? [row.documentNo] : []))];
  const keys = new Set(inputs.flatMap(row => row.matchKey ? [row.matchKey] : []));
  if (!docs.length && !keys.size) return [];
  // Older versions stored the original case and national phone prefix. Retrieve
  // candidates by the indexed email part; only a complete identity can match.
  const emails = [...new Set([...keys].map(key => key.split("\u001f")[1]))];
  const compatible = emails.length ? await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM businesses WHERE split_part(match_key, chr(31), 2) = ANY(${emails}::text[])` : [];
  return db.business.findMany({ where: { OR: [
    { documentNo: { in: docs } }, { id: { in: compatible.map(row => row.id) } },
  ] }, include: { memberships: { select: { id: true, categoryId: true, status: true } } } });
}

export function businessCreateData(business: SharedBusiness): Prisma.BusinessCreateManyInput {
  return {
    id: business.id, companyName: business.companyName, documentNo: business.documentNo, instagramUrl: business.instagramUrl,
    authorizedPerson: business.authorizedPerson, website: business.website, btkZone: business.btkZone,
    sector: business.sector, matchKey: business.matchKey, contacts: business.contacts,
  };
}

export function membershipData(business: SharedBusiness, categoryId: string, status: "ACTIVE" | "PASSIVE" = "PASSIVE"): Prisma.AgencyCreateManyInput {
  return {
    id: randomUUID(), businessId: business.id, categoryId, companyName: business.companyName,
    documentNo: business.documentNo || "AUTO-" + randomUUID(),
    authorizedPerson: business.authorizedPerson, website: business.website, btkZone: business.btkZone,
    sector: business.sector, status, salesStage: "NEW",
  };
}

export async function ensureBusinessForAgency(tx: Tx, id: string): Promise<SharedBusiness> {
  const agency = await tx.agency.findUnique({
    where: { id }, include: { business: true, contacts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  if (!agency) throw new BusinessInputError("İşletme bulunamadı.");
  if (agency.business) return toSharedBusiness(agency.business);
  const contacts = agency.contacts.map(({ phone, email, address, province, district }) => ({ phone, email, address, province, district }));
  const business: SharedBusiness = {
    id: randomUUID(), instagramUrl: null, companyName: agency.companyName, documentNo: realDocument(agency.documentNo),
    authorizedPerson: agency.authorizedPerson, website: agency.website, btkZone: agency.btkZone,
    sector: agency.sector, contacts, matchKey: identityKey(agency.companyName, contacts[0]),
  };
  await tx.business.create({ data: businessCreateData(business) });
  await tx.agency.update({ where: { id }, data: { businessId: business.id } });
  return business;
}

export async function attachBusiness(tx: Tx, business: SharedBusiness, categoryId: string, status: "ACTIVE" | "PASSIVE" = "PASSIVE") {
  const category = await tx.businessCategory.findUnique({ where: { id: categoryId }, select: { formType: true } });
  if (!category) throw new BusinessInputError("Kategori bulunamadı.");
  if (category.formType === "TRAVEL_AGENCY" && !business.documentNo) throw new BusinessInputError("Bu kategori için belge numarası gerekli.");
  const existing = await tx.agency.findUnique({ where: { businessId_categoryId: { businessId: business.id, categoryId } } });
  if (existing?.status==="DELETED") throw new BusinessInputError("Bu kategoride daha önce silinmiş bir kayıt var. Yönetici incelemesi gerekli.");
  if (existing) return { id: existing.id, created: false };
  const data = membershipData(business, categoryId, status);
  await tx.agency.create({ data });
  if (business.contacts.length) await tx.contact.createMany({ data: business.contacts.map(contact => ({ ...contact, agencyId: data.id! })) });
  return { id: data.id!, created: true };
}

// One authoritative write, plus the compatibility projection for existing
// reports, mail templates and activity services. Membership history is untouched.
export async function writeSharedBusiness(tx: Tx, next: SharedBusiness) {
  const previous = await tx.business.findUniqueOrThrow({ where: { id: next.id } });
  next.matchKey = identityKey(next.companyName, next.contacts[0]);
  const matches = await findIdentityCandidates(tx, [next]);
  if (matches.map(toSharedBusiness).some(row => row.id !== next.id && (
    (next.documentNo !== previous.documentNo && row.documentNo === next.documentNo && next.documentNo) ||
    (next.matchKey !== previous.matchKey && row.matchKey === next.matchKey && next.matchKey)
  ))) {
    throw new BusinessInputError("Değişiklik başka bir ortak işletme ile çakışıyor. Kimlik bilgilerini kontrol edin.");
  }
  await tx.business.update({ where: { id: next.id }, data: businessCreateData(next) });
  const memberships = await tx.agency.findMany({ where: { businessId: next.id }, select: { id: true } });
  await tx.agency.updateMany({ where: { businessId: next.id }, data: {
    companyName: next.companyName, authorizedPerson: next.authorizedPerson,
    website: next.website, btkZone: next.btkZone, sector: next.sector,
    ...(next.documentNo && next.documentNo !== previous.documentNo ? { documentNo: next.documentNo } : {}),
  } });
  const primary = next.contacts[0];
  if (primary) for (const membership of memberships) {
    const contact = await tx.contact.findFirst({ where: { agencyId: membership.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
    if (contact) await tx.contact.update({ where: { id: contact.id }, data: primary });
    else await tx.contact.createMany({ data: next.contacts.map(item => ({ ...item, agencyId: membership.id })) });
  }
}

export async function changeBusinessForm(tx: Tx, business: SharedBusiness, formType: BusinessFormType, input: BusinessFormValues) {
  const values = formValues(formType, input);
  const missing = missingRequiredFields(formType, values);
  // New records and regular forms keep their existing required fields. Only
  // previously imported partial short-form discovery contacts may be edited
  // without requiring both channels to be populated at once.
  const partialDiscovery = formType === "SHORT" && (!business.contacts[0]?.phone || !business.contacts[0]?.email)
    && missing.length > 0 && !!await tx.businessDiscoverySource.findFirst({where:{businessId:business.id},select:{id:true}});
  if(partialDiscovery){
    if(!values.companyName || (!phoneValue(values.phone)&&!emailValue(values.email)) || (values.phone&&!phoneValue(values.phone)) || (values.email&&!emailValue(values.email)))
      throw new BusinessInputError("İşletme adı ve en az bir geçerli telefon veya e-posta gereklidir.");
  }else if (missing.length) throw new BusinessInputError("Zorunlu alanlar: " + missing.join(", "));
  const keys = new Set(businessForms[formType].fields.map(field => field.key));
  const current = business.contacts[0] || { phone: null, email: null, address: null, province: null, district: null };
  const next = { ...business, companyName: values.companyName!, authorizedPerson: nullable(values.authorizedPerson) };
  if (keys.has("instagramUrl") && input.instagramUrl !== undefined) next.instagramUrl = instagramUrl(values.instagramUrl);
  if (keys.has("documentNo")) {
    next.documentNo = realDocument(values.documentNo);
    if (!next.documentNo) throw new BusinessInputError("Belge numarası gerekli.");
  }
  for (const field of ["sector", "website", "btkZone"] as const) if (keys.has(field)) next[field] = nullable(values[field]);
  const contact = { ...current };
  for (const field of ["phone", "email", "address", "province", "district"] as const) if (keys.has(field)) contact[field] = nullable(values[field]);
  validateContacts([contact]);
  next.contacts = [contact, ...business.contacts.slice(1)];
  await writeSharedBusiness(tx, next);
  return next;
}
