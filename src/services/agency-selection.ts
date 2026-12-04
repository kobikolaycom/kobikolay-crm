import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { AgencyAccessError, type AgencyActor } from "@/lib/agency-access";
import { parseAgencyListParams, validateAgencyScope } from "@/lib/agency-list-params";
import { resolveAgencyIds } from "@/services/agency-list";

export const agencySelectionSchema = z.object({
  mode:z.enum(["ids","filtered"]), query:z.string().max(12000),
  ids:z.array(z.string().min(1).max(200)).max(50000).optional(),
  excluded:z.array(z.string().min(1).max(200)).max(50000).optional(),
}).refine(value => value.mode !== "ids" || !!value.ids?.length);

export async function resolveSelection(actor: AgencyActor, categoryId: string, raw: unknown, db: Prisma.TransactionClient = prisma) {
  const selection = agencySelectionSchema.parse(raw);
  const params = new URLSearchParams(selection.query);
  if (params.get("categoryId") !== categoryId) throw new AgencyAccessError(400,"Seçim farklı bir kategoriye ait. Listeyi yenileyin.");
  const filters = parseAgencyListParams(params,categoryId);
  const dateError = validateAgencyScope(filters);
  if (dateError) throw new AgencyAccessError(400,dateError);
  const ids = await resolveAgencyIds({ ...filters,allowedCategoryIds:actor.allowedCategoryIds,taskOwnerId:actor.taskOwnerId,personalTaskOwnerId:actor.id },
    selection.mode === "ids" ? selection.ids : undefined,selection.excluded,db);
  return { ids, filters, missing: selection.mode === "ids" ? new Set(selection.ids).size - ids.length : 0 };
}
export function selectionSignature(actorId: string,categoryId: string,action: string,ids: string[]) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new AgencyAccessError(503,"İşlem onay anahtarı eksik.");
  return createHmac("sha256",secret).update(JSON.stringify([actorId,categoryId,action,[...ids].sort()])).digest("hex");
}
export function verifySelectionSignature(value: unknown,expected: string) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value) || !timingSafeEqual(Buffer.from(value),Buffer.from(expected)))
    throw new AgencyAccessError(409,"Seçim değişti. İşlemi yeniden önizleyin.");
}
