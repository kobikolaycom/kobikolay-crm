import { z } from "zod";
import type { BusinessFormType } from "@prisma/client";

export const DISCOVERY_LIMIT = 100;
export const OSM_CREDIT = "© OpenStreetMap contributors";
export const OSM_LICENSE = "https://www.openstreetmap.org/copyright";
export const OVERTURE_CREDIT = "Overture Maps Foundation ve veri katkıcıları";
export const OVERTURE_LICENSE = "https://docs.overturemaps.org/attribution/";
export const discoverySources = ["auto", "overture", "osm"] as const;
export type DiscoverySourceChoice = typeof discoverySources[number];
export const discoveryTransferFilters = ["unimported", "imported", "all"] as const;
export type DiscoveryTransferFilter = typeof discoveryTransferFilters[number];
export const OSM_TURKEY_PROVIDER_TERMS = "https://ovp.dresel.systems/faq.html";
export const OSM_WORLD_PROVIDER_TERMS = "https://overpass.private.coffee/";
export const GOOGLE_SETTINGS_PATH = "/settings/integrations/google-places";

const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const countryNames = new Intl.DisplayNames(["tr"], { type: "region" });
export const countryOptions = countryCodes.map(code => ({ code, name: countryNames.of(code) || code }))
  .sort((a, b) => a.name.localeCompare(b.name, "tr"));
export const countryName = (code: string) => countryNames.of(code) || code;

// IDs are the Turkish provincial (plate) codes used by the administrative API.
export const turkeyProvinces = "Adana|Adıyaman|Afyonkarahisar|Ağrı|Amasya|Ankara|Antalya|Artvin|Aydın|Balıkesir|Bilecik|Bingöl|Bitlis|Bolu|Burdur|Bursa|Çanakkale|Çankırı|Çorum|Denizli|Diyarbakır|Edirne|Elazığ|Erzincan|Erzurum|Eskişehir|Gaziantep|Giresun|Gümüşhane|Hakkari|Hatay|Isparta|Mersin|İstanbul|İzmir|Kars|Kastamonu|Kayseri|Kırklareli|Kırşehir|Kocaeli|Konya|Kütahya|Malatya|Manisa|Kahramanmaraş|Mardin|Muğla|Muş|Nevşehir|Niğde|Ordu|Rize|Sakarya|Samsun|Siirt|Sinop|Sivas|Tekirdağ|Tokat|Trabzon|Tunceli|Şanlıurfa|Uşak|Van|Yozgat|Zonguldak|Aksaray|Bayburt|Karaman|Kırıkkale|Batman|Şırnak|Bartın|Ardahan|Iğdır|Yalova|Karabük|Kilis|Osmaniye|Düzce"
  .split("|").map((name, index) => ({ id: index + 1, name })).sort((a,b)=>a.name.localeCompare(b.name,"tr"));
export type LocationChoice = { id: number; name: string };

const location = z.string().trim().min(1).max(120).refine(s => !/[\u0000-\u001f\u007f]/.test(s));
export const discoverySearchSchema = z.object({
  country: z.string().refine(code => countryCodes.includes(code)),
  province: location,
  district: location,
  neighborhood: z.string().trim().max(120).refine(s => !/[\u0000-\u001f\u007f]/.test(s)).default(""),
  query: z.string().trim().min(2).max(120).refine(s => !/[\u0000-\u001f\u007f]/.test(s)),
  limit: z.number().int().min(1).max(DISCOVERY_LIMIT),
});
export type DiscoverySearch = z.infer<typeof discoverySearchSchema>;
export type WebsiteState = "pending" | "checked" | "not_allowed" | "unavailable" | "no_website" | "not_requested";
const osmSource = z.object({
  provider: z.literal("openstreetmap"),
  sourceId: z.string().regex(/^osm:(node|way|relation):[1-9][0-9]{0,17}$/),
  sourceUrl: z.string().max(300), attribution: z.literal(OSM_CREDIT), licenseUrl: z.literal(OSM_LICENSE),
});
const overtureSource = z.object({
  provider: z.literal("overture"),
  sourceId: z.string().regex(/^overture:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  sourceUrl: z.string().max(300), attribution: z.literal(OVERTURE_CREDIT), licenseUrl: z.literal(OVERTURE_LICENSE),
});
const sourceReferenceSchema = z.discriminatedUnion("provider", [osmSource, overtureSource]);
const discoveryRecordFields = z.object({
  sourceUrl: z.string().max(300),
  observedAt: z.iso.datetime(),
  companyName: z.string().min(1).max(300),
  address: z.string().max(1000),
  country: z.string().max(120), province: z.string().max(120), district: z.string().max(120), neighborhood: z.string().max(120),
  sector: z.string().max(160),
  phone: z.string().max(60), email: z.string().max(320), website: z.string().max(1000),
  instagramUsername: z.string().max(30), instagramUrl: z.string().max(150),
  phoneSource: z.string().max(1000), emailSource: z.string().max(1000), instagramSource: z.string().max(1000),
  addressSource: z.string().max(1000).optional(), websiteSource: z.string().max(1000).optional(),
  relatedSources: z.array(sourceReferenceSchema).max(4).optional(),
  websiteState: z.enum(["pending", "checked", "not_allowed", "unavailable", "no_website", "not_requested"]),
});
export const openDiscoveryRecordSchema = z.discriminatedUnion("provider", [discoveryRecordFields.extend(osmSource.shape), discoveryRecordFields.extend(overtureSource.shape)]);
export type OpenDiscoveryRecord = z.infer<typeof openDiscoveryRecordSchema>;
export type DiscoverySourceReference = z.infer<typeof sourceReferenceSchema>;
export type DiscoveryRow = OpenDiscoveryRecord & { token: string; alreadyImported?: boolean };
export function discoverySourceLabel(source: Pick<DiscoverySourceReference,"provider">) {
  return source.provider === "overture" ? "Overture Maps" : "OpenStreetMap";
}
export function discoveryRecordSources(record: OpenDiscoveryRecord): DiscoverySourceReference[] {
  const reference = sourceReferenceSchema.parse(record);
  return [reference, ...(record.relatedSources || []).filter(source => source.sourceId !== reference.sourceId)];
}
export type GooglePlacePreview = { name: string; address: string; mapsUrl: string; attributions: {name:string;url:string}[] };
export type DiscoveryImportOutcome = { sourceId:string; status:"new"|"linked"|"existing"|"error"; message:string };

export function foldDiscovery(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/ı/g,"i").normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g," ");
}

export function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0,max) : "";
}

export function phoneValue(value: unknown) {
  for (const candidate of cleanText(value, 400).split(/[;,\n]/)) {
    const text = candidate.trim();
    const length = text.replace(/\D/g,"").length;
    if (/^\+?[0-9 ()/.-]+$/.test(text) && length >= 7 && length <= 15) return text.slice(0,60);
  }
  return "";
}

export function phoneIdentity(value: string | null | undefined) {
  const digits = (value || "").replace(/\D/g,"");
  if (digits.length===12 && digits.startsWith("90")) return digits.slice(2);
  if (digits.length===14 && digits.startsWith("0090")) return digits.slice(4);
  if (digits.length===11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function emailValue(value: unknown) {
  const email = cleanText(value,320).toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) && !email.includes("..") ? email : "";
}

// Only public organizational/department addresses are harvested automatically.
export function publicMailbox(value: unknown) {
  const email = emailValue(value);
  if (!email) return "";
  return /^(?:info|iletisim|contact|hello|merhaba|office|ofis|bilgi|satis|sales|support|destek|rezervasyon|reservation[s]?|booking[s]?|randevu|danisma|reception|frontdesk|kurumsal|marketing|pazarlama|export|ihracat|muhasebe|accounting|service|servis|clinic|klinik|enquir(?:y|ies))(?:[._+-][a-z0-9_-]+)?@/.test(email) ? email : "";
}

export function publicHttpUrl(value: unknown) {
  let text = cleanText(value, 1000);
  if (!text || /\s/.test(text)) return "";
  if (!/^[a-z][a-z\d+.-]*:/i.test(text)) text = "https://" + text;
  try {
    const url = new URL(text);
    if (!["https:","http:"].includes(url.protocol) || url.username || url.password || url.port || !url.hostname.includes(".") || url.hostname.endsWith(".")) return "";
    url.hash = "";
    return url.href.length <= 1000 ? url.href : "";
  } catch { return ""; }
}

export function instagramProfile(value: unknown) {
  const raw = cleanText(value, 300);
  let username = raw.replace(/^@/,"");
  if (raw.includes("/")) {
    try {
      const url = new URL(publicHttpUrl(raw));
      if (!["www.instagram.com","instagram.com"].includes(url.hostname.toLowerCase())) return {username:"",url:""};
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length!==1) return {username:"",url:""};
      username=parts[0];
    } catch { return {username:"",url:""}; }
  }
  username=username.toLowerCase();
  if (!/^[a-z0-9_.]{1,30}$/.test(username) || /^(p|reel|reels|tv|stories|explore|accounts|direct|about|share|web|developer|api)$/.test(username)) return {username:"",url:""};
  return { username, url:`https://www.instagram.com/${username}/` };
}

// This is a search link assembled independently from the licensed source,
// not a Google Places result or an assertion of a verified Google listing.
export function mapSearchLink(record: Pick<OpenDiscoveryRecord,"companyName"|"address"|"district"|"province"|"country">) {
  return "https://www.google.com/maps/search/?"+new URLSearchParams({api:"1",query:[record.companyName,record.address,record.district,record.province,record.country].filter(Boolean).join(", ")});
}

export function discoveryEligibility(record: Pick<OpenDiscoveryRecord,"companyName"|"phone"|"email">, form: BusinessFormType, documentNo="") {
  if (!record.companyName.trim()) return "İşletme adı eksik.";
  if (form === "TRAVEL_AGENCY") {
    if (!documentNo.trim() || /^(AUTO|MANUAL)-/i.test(documentNo.trim())) return "TÜRSAB / belge numarasını girin.";
    if (!phoneValue(record.phone) || !emailValue(record.email)) return "Tam form için telefon ve e-posta gereklidir.";
  } else if (!phoneValue(record.phone) && !emailValue(record.email)) return "Telefon veya e-posta bulunamadı.";
  return "";
}

export function sameDiscoveryPlace(a:OpenDiscoveryRecord,b:OpenDiscoveryRecord) {
  if (a.sourceId===b.sourceId) return true;
  if (foldDiscovery(a.companyName)!==foldDiscovery(b.companyName)) return false;
  const bothAddresses = !!a.address && !!b.address;
  if (bothAddresses && foldDiscovery(a.address)!==foldDiscovery(b.address)) return false;
  if (a.phone && b.phone && phoneIdentity(a.phone)!==phoneIdentity(b.phone)) return false;
  if (a.email && b.email && a.email!==b.email) return false;
  const samePhone = !!a.phone && !!b.phone && phoneIdentity(a.phone)===phoneIdentity(b.phone);
  const sameEmail = !!a.email && a.email===b.email;
  return bothAddresses ? samePhone || sameEmail || foldDiscovery(a.address)===foldDiscovery(b.address) : samePhone && sameEmail;
}

// Server-side category matching is applied before the final requested limit.
// Provider caches contain only public source rows, never category decisions.
export type DiscoveryCandidateSelection = { accept:(record:OpenDiscoveryRecord)=>boolean; osmWindow?:number; onOsmWindowFull?:()=>void };
export function selectDiscoveryCandidates(candidates:readonly OpenDiscoveryRecord[],limit:number,accept:(record:OpenDiscoveryRecord)=>boolean=()=>true) {
  const rows:OpenDiscoveryRecord[]=[];
  for(const candidate of candidates){
    if(!accept(candidate)||rows.some(row=>sameDiscoveryPlace(row,candidate)))continue;
    rows.push(candidate);
    if(rows.length>=limit)break;
  }
  return rows;
}
