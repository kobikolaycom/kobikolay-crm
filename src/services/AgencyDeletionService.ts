import prisma from "@/lib/prisma";
import { lockPolicy } from "@/services/BulkMailing";

export async function deleteUnworkedAgencies(categoryId: string, ids: string[]) {
  if (!categoryId?.trim() || categoryId === "all") {
    throw new Error("Bir işletme kategorisi seçin.");
  }
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id.trim())) {
    throw new Error("Silinecek işletmeleri seçin.");
  }
  const requested = [...new Set(ids)];
  return prisma.$transaction(async tx => {
    // Serialize with bulk mailing confirmation before locking the selected rows.
    await lockPolicy(tx);
    const existing = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM agencies WHERE category_id = ${categoryId}
        AND id = ANY(${requested}::text[]) ORDER BY id FOR UPDATE
    `;
    if (!existing.length) {
      return { deletedCount: 0, protectedCount: 0, missingCount: requested.length };
    }
    // Row locks prevent concurrent inserts into FK-backed history tables.
    // Contacts and tax information cascade with the unused business record.
    const deleted = await tx.$queryRaw<{ id: string }[]>`
      DELETE FROM agencies a WHERE a.category_id = ${categoryId}
        AND a.id = ANY(${existing.map(row => row.id)}::text[])
        AND a.last_interaction_at IS NULL AND a.last_call_at IS NULL
        AND NOT a.is_unsubscribed
        AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.agency_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM activities v WHERE v.agency_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM mail_logs m WHERE m.agency_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM campaign_logs l WHERE l.agency_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.agency_id = a.id OR a.id = ANY(o.agency_ids))
        AND NOT EXISTS (SELECT 1 FROM bulk_jobs j WHERE j."agencyId" = a.id)
        AND NOT EXISTS (SELECT 1 FROM campaigns r WHERE r.recipients @> jsonb_build_array(jsonb_build_object('id', a.id)))
      RETURNING a.id
    `;
    return {
      deletedCount: deleted.length,
      protectedCount: existing.length - deleted.length,
      missingCount: requested.length - existing.length,
    };
  }, { timeout: 30000 });
}
