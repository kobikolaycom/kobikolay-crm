import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";
import { businessHeaders, BusinessSpreadsheetError, parseBusinessWorkbook } from "@/lib/business-excel";
import { missingRequiredFields, type BusinessFormValues } from "@/lib/business-forms";

export const maxDuration = 300;

function importContacts(agencyId: string, values: BusinessFormValues): Prisma.ContactCreateManyInput[] {
  const phones = (values.phone || "").split(/\r?\n/);
  const emails = (values.email || "").split(/\r?\n/);
  const count = Math.max(phones.length, emails.length);
  // The export keeps multiple contacts in one enterprise row with line breaks.
  // A multiline street address in a single contact stays intact.
  function part(key: "address" | "province" | "district", index: number) {
    const value = values[key] || "";
    const lines = value.split(/\r?\n/);
    return (count > 1 && lines.length === count ? lines[index] : index === 0 ? value : "").trim() || null;
  }
  return Array.from({ length: count }, (_, index) => ({
    agencyId,
    phone: phones[index]?.trim() || null,
    email: emails[index]?.trim() || null,
    address: part("address", index), province: part("province", index), district: part("district", index),
  })).filter(contact => contact.phone || contact.email || contact.address || contact.province || contact.district);
}

export async function POST(req: NextRequest) {
  const user = (await auth())?.user;
  if (!user) return Response.json({ error: "Yetkisiz erişim." }, { status: 401 });
  if (user.isActive === false || (user.role !== "Super Admin" && !user.permissions?.includes("*"))) {
    return Response.json({ error: "İçe aktarım için yetkiniz yok." }, { status: 403 });
  }

  try {
    if (await crmResetPaused()) return crmResetResponse();
    const form = await req.formData();
    const file = form.get("file");
    const rawCategory = form.get("categoryId");
    const categoryId = typeof rawCategory === "string" ? rawCategory.trim() : "";
    if (!categoryId) return Response.json({ error: "İçe aktarmak için bir kategori seçin." }, { status: 400 });
    const category = await prisma.businessCategory.findUnique({
      where: { id: categoryId }, select: { id: true, formType: true },
    });
    if (!category) return Response.json({ error: "Kategori bulunamadı." }, { status: 404 });
    if (!file || typeof file === "string") return Response.json({ error: "Dosya yüklenmedi." }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return Response.json({ error: "Dosya boyutu 10 MB'ı aşamaz." }, { status: 400 });
    if (!/\.(xlsx|xls)$/i.test(file.name)) return Response.json({ error: "Sadece .xlsx ve .xls dosyaları kabul edilir." }, { status: 400 });

    // Validate the complete sheet before writing any database row.
    const rows = parseBusinessWorkbook(Buffer.from(await file.arrayBuffer()), category.formType);
    const columns = businessHeaders(category.formType);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const total = rows.length;
        let created = 0;
        let skipped = 0;
        let examplesSkipped = 0;
        const errors: string[] = [];
        const send = (data: object) => controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
        send({ type: "start", total, columns });

        const batchSize = 50;
        try {
          for (let index = 0; index < total; index += batchSize) {
            const batch = rows.slice(index, index + batchSize);
            const candidates: { agency: Prisma.AgencyCreateManyInput; contacts: Prisma.ContactCreateManyInput[]; rowNumber: number }[] = [];
            for (const row of batch) {
              if (row.example) {
                skipped++;
                examplesSkipped++;
                continue;
              }
              const values = row.values;
              const missing = missingRequiredFields(category.formType, values);
              if (missing.length) {
                skipped++;
                errors.push(`Satır ${row.rowNumber}: zorunlu alanlar eksik (${missing.join(", ")}).`);
                continue;
              }
              const agencyId = randomUUID();
              candidates.push({
                agency: {
                  id: agencyId,
                  companyName: values.companyName!.trim(),
                  documentNo: values.documentNo?.trim() || `AUTO-${randomUUID()}`,
                  categoryId: category.id,
                  authorizedPerson: values.authorizedPerson?.trim() || null,
                  website: values.website?.trim() || null,
                  btkZone: values.btkZone?.trim() || null,
                  sector: values.sector?.trim() || null,
                  status: "PASSIVE",
                },
                contacts: importContacts(agencyId, values),
                rowNumber: row.rowNumber,
              });
            }

            if (candidates.length) {
              try {
                const inserted = await prisma.$transaction(async tx => {
                  const agencies = await tx.agency.createManyAndReturn({
                    data: candidates.map(row => row.agency),
                    skipDuplicates: true,
                    select: { id: true },
                  });
                  const ids = new Set(agencies.map(agency => agency.id));
                  const contacts = candidates.filter(row => ids.has(row.agency.id!)).flatMap(row => row.contacts);
                  if (contacts.length) await tx.contact.createMany({ data: contacts });
                  return ids;
                });
                created += inserted.size;
                for (const row of candidates) {
                  if (!inserted.has(row.agency.id!)) {
                    skipped++;
                    errors.push(`Satır ${row.rowNumber}: belge numarası seçili kategoride zaten kayıtlı.`);
                  }
                }
              } catch {
                skipped += candidates.length;
                errors.push(`Satır ${batch[0].rowNumber}–${batch[batch.length - 1].rowNumber}: kayıt grubu kaydedilemedi.`);
              }
            }

            const processed = Math.min(index + batchSize, total);
            send({ type: "progress", processed, total, percent: Math.round(processed / total * 100), created, skipped });
          }
          send({ type: "done", success: created > 0, created, skipped, examplesSkipped, total, errors: errors.slice(0, 20) });
        } catch {
          send({ type: "error", error: "İçe aktarım tamamlanamadı. Eklenen kayıtları kontrol edin." });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" } });
  } catch (error) {
    if (error instanceof BusinessSpreadsheetError) return Response.json({ error: error.message }, { status: 400 });
    console.error("[Agencies] Excel import failed");
    return Response.json({ error: "İçe aktarım başarısız." }, { status: 500 });
  }
}
