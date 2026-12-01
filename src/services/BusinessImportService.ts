import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { BusinessFormType, Prisma } from "@prisma/client";
import { readBusinessWorkbook } from "@/lib/business-excel";
import {
  BusinessInputError, prepareBusiness, identityMatches, findIdentityCandidates,
  toSharedBusiness, businessCreateData, membershipData, writeSharedBusiness, type SharedBusiness,
} from "@/services/BusinessIdentityService";

type Tx = Prisma.TransactionClient;
type PlanStatus = "new" | "linked" | "existing" | "error" | "example";
type PlanRow = {
  rowNumber: number; name: string; result: PlanStatus; reason?: string; reference?: string;
  business?: SharedBusiness;
};

async function eachBatch<T>(rows: T[], size: number, work: (batch: T[]) => Promise<unknown>) {
  for (let start = 0; start < rows.length; start += size) await work(rows.slice(start, start + size));
}

export async function planBusinessImport(db: Tx, file: Buffer, category: { id: string; formType: BusinessFormType }, allowedCategoryIds?:string[]) {
  const { rows, mapping } = readBusinessWorkbook(file, category.formType);
  if (rows.length > 50000) throw new BusinessInputError("Bir dosyada en fazla 50.000 satır aktarılabilir.");
  const plans: PlanRow[] = [];
  const prepared = new Map<number, SharedBusiness>();
  for (const row of rows) {
    const base = { rowNumber: row.rowNumber, name: row.values.companyName || "" };
    if (row.example) plans.push({ ...base, result: "example", reason: "Örnek satır" });
    else {
      try {
        prepared.set(row.rowNumber, prepareBusiness(category.formType, row.values));
        plans.push({ ...base, result: "new" });
      } catch (error) {
        plans.push({ ...base, result: "error", reason: error instanceof BusinessInputError ? error.message : "Satır okunamadı." });
      }
    }
  }

  const businesses = new Map<string, SharedBusiness>();
  const byDocument = new Map<string, Set<string>>();
  const byContact = new Map<string, Set<string>>();
  const references = new Map<string, string>();
  const alreadyLinked = new Set<string>();
  const retired = new Set<string>();
  const inaccessible = new Set<string>();
  const newBusinesses = new Map<string, SharedBusiness>();
  const documentUpdates = new Map<string, SharedBusiness>();
  function index(business: SharedBusiness, reference: string) {
    businesses.set(business.id, business);
    references.set(business.id, reference);
    for (const [map, key] of [[byDocument, business.documentNo], [byContact, business.matchKey]] as const) {
      if (!key) continue;
      const ids = map.get(key) || new Set<string>();
      ids.add(business.id);
      map.set(key, ids);
    }
  }
  await eachBatch([...prepared.values()], 500, async batch => {
    for (const row of await findIdentityCandidates(db, batch)) {
      index(toSharedBusiness(row), row.id);
      if (row.memberships.some(member => member.categoryId === category.id&&member.status!=="DELETED")) alreadyLinked.add(row.id);
      if (row.memberships.some(member => member.categoryId === category.id&&member.status==="DELETED")) retired.add(row.id);
      if(allowedCategoryIds&&!row.memberships.some(member=>member.categoryId&&allowedCategoryIds.includes(member.categoryId)&&member.status!=="DELETED")) inaccessible.add(row.id);
    }
  });

  // Resolve duplicates in the same file against the same maps, including rows
  // classified as newly created earlier in this preview.
  for (const row of plans) {
    const input = prepared.get(row.rowNumber);
    if (!input) continue;
    try {
      const ids = new Set([
        ...(byDocument.get(input.documentNo || "") || []),
        ...(byContact.get(input.matchKey || "") || []),
      ]);
      let shared = identityMatches(input, [...ids].map(id => businesses.get(id)!));
      if(shared&&inaccessible.has(shared.id))throw new BusinessInputError("Eşleşen ortak kayıt yönetici incelemesi gerektiriyor.");
      if(shared&&retired.has(shared.id))throw new BusinessInputError("Bu kategoride daha önce silinmiş bir kayıt var. Yönetici incelemesi gerekli.");
      if (!shared) {
        shared = input;
        index(shared, "new:" + row.rowNumber);
        newBusinesses.set(shared.id, shared);
        row.result = "new";
      } else if (alreadyLinked.has(shared.id)) {
        row.result = "existing";
        row.reason = "İşletme bu kategoride zaten kayıtlı.";
      } else {
        row.result = "linked";
        row.reason = "Ortak işletmenin mevcut bilgileri korunur.";
        if (input.documentNo && !shared.documentNo) {
          shared = { ...shared, documentNo: input.documentNo };
          index(shared, references.get(shared.id)!);
          if (newBusinesses.has(shared.id)) newBusinesses.set(shared.id, shared);
          else documentUpdates.set(shared.id, shared);
        }
      }
      row.reference = references.get(shared.id);
      row.business = shared;
      alreadyLinked.add(shared.id);
    } catch (error) {
      row.result = "error";
      row.reason = error instanceof BusinessInputError ? error.message : "Eşleştirme tamamlanamadı.";
    }
  }
  const counts = { new: 0, linked: 0, existing: 0, error: 0, example: 0 };
  for (const row of plans) counts[row.result]++;
  return { plans, mapping, counts, newBusinesses: [...newBusinesses.values()], documentUpdates: [...documentUpdates.values()] };
}

type Plan = Awaited<ReturnType<typeof planBusinessImport>>;
export function importSignature(file: Buffer, categoryId: string, actor: string, plan: Plan) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new BusinessInputError("Aktarım onay anahtarı eksik.");
  return createHmac("sha256", secret).update(JSON.stringify([
    actor, categoryId, createHash("sha256").update(file).digest("hex"),
    plan.plans.map(row => [row.rowNumber, row.result, row.reference, row.reason]),
  ])).digest("hex");
}
export function sameImportSignature(expected: unknown, actual: string) {
  return typeof expected === "string" && /^[0-9a-f]{64}$/.test(expected) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

export function importSummary(plan: Plan) {
  return {
    total: plan.plans.length, createdBusinesses: plan.counts.new, linkedBusinesses: plan.counts.linked,
    existingBusinesses: plan.counts.existing, errors: plan.counts.error, examplesSkipped: plan.counts.example,
    created: plan.counts.new + plan.counts.linked,
    skipped: plan.counts.existing + plan.counts.error + plan.counts.example,
    mapping: plan.mapping,
    examples: plan.plans.filter(row => row.result === "example").map(({ rowNumber, name }) => ({rowNumber, name})),
    sample: plan.plans.slice(0, 25).map(({ rowNumber, name, result, reason }) => ({ rowNumber, name, result, reason })),
    issues: plan.plans.filter(row => row.result === "error").map(({ rowNumber, reason }) => ({ rowNumber, reason })),
  };
}

export async function commitBusinessImport(tx: Tx, categoryId: string, plan: Plan) {
  await eachBatch(plan.newBusinesses, 400, batch => tx.business.createMany({ data: batch.map(businessCreateData) }));
  for (const business of plan.documentUpdates) await writeSharedBusiness(tx, business);
  const accepted = plan.plans.filter(row => row.result === "new" || row.result === "linked");
  await eachBatch(accepted, 400, async batch => {
    const memberships = batch.map(row => ({ row, data: membershipData(row.business!, categoryId) }));
    await tx.agency.createMany({ data: memberships.map(entry => entry.data) });
    const contacts = memberships.flatMap(({ row, data }) => row.business!.contacts.map(contact => ({ ...contact, agencyId: data.id! })));
    await eachBatch(contacts, 500, subset => tx.contact.createMany({ data: subset }));
  });
  return importSummary(plan);
}
