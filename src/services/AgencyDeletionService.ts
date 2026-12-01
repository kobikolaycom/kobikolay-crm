import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { lockPolicy } from "@/services/BulkMailing";
import { ensureBusinessForAgency, lockBusinessIdentities } from "@/services/BusinessIdentityService";

type Tx = Prisma.TransactionClient;
type Membership = { id:string; businessId:string|null; categoryId:string|null; companyName:string };
export type DeletionIssue = { id:string; name:string; reasons:string[] };

async function historyReasons(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map<string,string[]>();
  const rows = await tx.$queryRaw<{id:string;reasons:string[]}[]>`
    WITH legacy_recipients AS MATERIALIZED (
      SELECT DISTINCT item->>'id' AS id FROM campaigns r
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.recipients)='array' THEN r.recipients ELSE '[]'::jsonb END) item
      WHERE item->>'id'=ANY(${ids}::text[])
    ), offered AS MATERIALIZED (
      SELECT DISTINCT x.id FROM offers o CROSS JOIN LATERAL unnest(o.agency_ids) x(id) WHERE x.id=ANY(${ids}::text[])
    )
    SELECT a.id, array_remove(ARRAY[
      CASE WHEN EXISTS(SELECT 1 FROM activities v WHERE v.agency_id=a.id) THEN 'Arama veya görev geçmişi' END,
      CASE WHEN EXISTS(SELECT 1 FROM conversations c WHERE c.agency_id=a.id) THEN 'Not veya yazışma geçmişi' END,
      CASE WHEN EXISTS(SELECT 1 FROM mail_logs m WHERE m.agency_id=a.id) THEN 'E-posta geçmişi' END,
      CASE WHEN EXISTS(SELECT 1 FROM campaign_logs l WHERE l.agency_id=a.id) THEN 'Kampanya gönderim geçmişi' END,
      CASE WHEN EXISTS(SELECT 1 FROM offers o WHERE o.agency_id=a.id) OR a.id IN (SELECT id FROM offered) THEN 'Teklif kaydı' END,
      CASE WHEN EXISTS(SELECT 1 FROM bulk_jobs j WHERE j."agencyId"=a.id) THEN 'Mailing veya kuyruk kaydı' END,
      CASE WHEN a.id IN (SELECT id FROM legacy_recipients) THEN 'Kampanya alıcı kaydı' END,
      CASE WHEN a.is_unsubscribed THEN 'İletişim ret kaydı' END,
      CASE WHEN a.last_interaction_at IS NOT NULL OR a.last_call_at IS NOT NULL THEN 'İşlem tarihi kaydı' END,
      CASE WHEN a.sales_stage IS NOT NULL AND a.sales_stage <> 'NEW' THEN 'Satış aşaması kaydı' END
    ]::text[],NULL) AS reasons FROM agencies a WHERE a.id=ANY(${ids}::text[])
  `;
  return new Map(rows.map(row => [row.id,row.reasons]));
}

// Called after the shared identity and mailing locks are held. All membership
// rows are locked before consulting histories, including in other categories.
export async function inspectDeletion(tx: Tx, categoryId: string, ids: string[], mode: "remove"|"delete", lock = false) {
  if (mode === "remove" && categoryId === "all") throw new Error("Kategoriden çıkarmak için bir kategori seçin.");
  const requested = [...new Set(ids)];
  const selected = categoryId === "all" ? [] : await tx.$queryRaw<Membership[]>`
    SELECT id,business_id AS "businessId",category_id AS "categoryId",company_name AS "companyName"
    FROM agencies WHERE category_id=${categoryId} AND id=ANY(${requested}::text[])
  `;
  const targets = categoryId === "all" ? requested : selected.map(row => row.businessId || row.id);
  const members = await tx.$queryRaw<Membership[]>`
    SELECT id,business_id AS "businessId",category_id AS "categoryId",company_name AS "companyName"
    FROM agencies WHERE COALESCE(business_id,id)=ANY(${targets}::text[])
    ORDER BY id ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}
  `;
  const grouped = new Map<string,Membership[]>();
  for (const member of members) {
    const key = member.businessId || member.id;
    const rows = grouped.get(key) || [];
    rows.push(member);
    grouped.set(key,rows);
  }
  const masters = categoryId === "all" ? await tx.$queryRaw<{id:string;companyName:string}[]>`
    SELECT id,company_name AS "companyName" FROM businesses WHERE id=ANY(${requested}::text[])
  ` : [];
  const masterMap = new Map(masters.map(row => [row.id,row.companyName]));
  const selectedMap = new Map(selected.map(row => [row.id,row]));
  const reasons = await historyReasons(tx,members.map(row => row.id));
  const issues: DeletionIssue[] = [];
  const memberIds: string[] = [];
  const businessIds: string[] = [];
  let eligible = 0;
  let missing = 0;
  for (const id of requested) {
    const selectedMember = selectedMap.get(id);
    const identity = categoryId === "all" ? id : selectedMember?.businessId || selectedMember?.id;
    const relationships = identity ? grouped.get(identity) || [] : [];
    const target = categoryId === "all" ? relationships[0] : relationships.find(row => row.id===id && row.categoryId===categoryId);
    if (!identity || (!target && !masterMap.has(identity))) {
      missing++;
      continue;
    }
    const name = target?.companyName || masterMap.get(identity) || "";
    const blocked = mode === "remove" ? reasons.get(target!.id) || [] :
      [...new Set([
        ...(relationships.length > 1 ? ["Başka kategori ilişkileri var"] : []),
        ...relationships.flatMap(row => reasons.get(row.id) || []),
      ])];
    if (blocked.length) issues.push({id,name,reasons:blocked});
    else {
      eligible++;
      if (target) memberIds.push(target.id);
      if (mode === "delete" && (target?.businessId || masterMap.has(identity))) businessIds.push(identity);
    }
  }
  return { eligible,missing,issues,memberIds,businessIds };
}

export async function applyWorkspaceDeletion(tx: Tx, categoryId: string, ids: string[], mode: "remove"|"delete", prepared?:Awaited<ReturnType<typeof inspectDeletion>>) {
  const plan = prepared || await inspectDeletion(tx,categoryId,ids,mode,true);
  if (mode === "remove") {
    const legacy = await tx.$queryRaw<{id:string}[]>`SELECT id FROM agencies WHERE id=ANY(${plan.memberIds}::text[]) AND business_id IS NULL`;
    for (const row of legacy) await ensureBusinessForAgency(tx,row.id);
  }
  if (plan.memberIds.length) await tx.$executeRaw`DELETE FROM agencies WHERE id=ANY(${plan.memberIds}::text[])`;
  if (plan.businessIds.length) await tx.$executeRaw`DELETE FROM businesses WHERE id=ANY(${plan.businessIds}::text[])`;
  return {deletedCount:plan.eligible,protectedCount:plan.issues.length,missingCount:plan.missing,issues:plan.issues};
}

export async function deleteUnworkedAgencies(categoryId: string, ids: string[]) {
  if (!categoryId?.trim() || categoryId === "all") throw new Error("Bir işletme kategorisi seçin.");
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id.trim())) throw new Error("Silinecek işletmeleri seçin.");
  return prisma.$transaction(async tx => {
    await lockPolicy(tx);
    await lockBusinessIdentities(tx);
    const {deletedCount,protectedCount,missingCount} = await applyWorkspaceDeletion(tx,categoryId,ids,"delete");
    return {deletedCount,protectedCount,missingCount};
  },{timeout:30000});
}
