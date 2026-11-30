import { NextRequest } from "next/server";
import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import * as XLSX from "xlsx";

export const maxDuration = 300; // 5 minutes max

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return new Response(JSON.stringify({ error: "Yetkisiz erişim" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Role check: only admins can import
  const role = session.user.role;
  const permissions = (session.user as any).permissions;
  if (role !== "Super Admin" && !(Array.isArray(permissions) && permissions.includes("*"))) {
    return new Response(JSON.stringify({ error: "Import için yetkiniz yok" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawCategory = formData.get("categoryId");
    const categoryId = typeof rawCategory === "string" ? rawCategory.trim() : "";
    if (!categoryId || categoryId === "all" || categoryId === "none") {
      return Response.json({ error: "İçe aktarmak için bir kategori seçin." }, { status: 400 });
    }
    const category = await prisma.businessCategory.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!category) {
      return Response.json({ error: "Kategori bulunamadı." }, { status: 404 });
    }

    if (!file) {
      return new Response(JSON.stringify({ error: "Dosya yüklenmedi" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // File validation: size (max 10MB) and type
    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
    if (file.size > MAX_FILE_SIZE) {
      return new Response(JSON.stringify({ error: "Dosya boyutu 10MB'ı aşamaz" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const allowedExtensions = [".xlsx", ".xls"];
    const fileName = file.name?.toLowerCase() || "";
    if (!allowedExtensions.some(ext => fileName.endsWith(ext))) {
      return new Response(JSON.stringify({ error: "Sadece .xlsx ve .xls dosyaları kabul edilir" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Read Excel file
    const buffer = Buffer.from(await file.arrayBuffer());
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    if (rows.length === 0) {
      return new Response(JSON.stringify({ error: "Excel dosyası boş" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Detect column mappings
    const keys = Object.keys(rows[0]);
    const normalizeHeader = (value: string) => value.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLocaleLowerCase("tr-TR")
      .normalize("NFKD").replace(/\p{M}/gu, "").replace(/ı/g, "i")
      .replace(/[^a-z0-9]+/g, " ").trim();
    const columns = keys.map(key => ({ key, label: normalizeHeader(key) }));
    const findCol = (aliases: string[]) => {
      const labels = aliases.map(normalizeHeader);
      for (const label of labels) {
        const exact = columns.find(column => column.label === label);
        if (exact) return exact.key;
      }
      for (const label of labels) {
        const match = columns.find(column => {
          if (["adres", "adresi"].includes(label) && /mail|posta/.test(column.label)) return false;
          return ` ${column.label} `.includes(` ${label} `);
        });
        if (match) return match.key;
      }
    };

    const companyCol = findCol(["İşletme adı", "firma adı", "şirket adı", "acente adı", "ticaret unvanı", "firma", "şirket", "company name", "company", "unvan", "ünvan", "işletme", "acente", "ad"]);
    const docCol = findCol(["belge no", "belge numarası", "document no", "belge", "document", "türsab", "sicil"]);
    const phoneCol = findCol(["telefon", "telefonu", "tel", "phone"]);
    const emailCol = findCol(["e-posta", "e-mail", "eposta", "email", "mail"]);
    const addressCol = findCol(["adres", "açık adres", "adresi", "address"]);
    const provinceCol = findCol(["il", "ili", "şehir", "province", "city"]);
    const districtCol = findCol(["ilçe", "ilçesi", "district"]);
    const websiteCol = findCol(["web sitesi", "website", "web", "site"]);
    const authorizedCol = findCol(["yetkili kişi adı", "yetkili kişi", "yetkili", "authorized", "kişi", "sorumlu"]);
    const btkCol = findCol(["btk bölgesi", "btk", "bölge", "bölgesi", "zone"]);

    if (!companyCol) {
      return new Response(
        JSON.stringify({
          error: "Excel'de firma adı sütunu bulunamadı. Sütun başlığında 'firma', 'şirket', 'acente' veya 'unvan' olmalı.",
          columns: keys,
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    if (!emailCol) {
      return new Response(
        JSON.stringify({
          error: "Excel'de e-posta sütunu bulunamadı. Sütun başlığında 'mail', 'email' veya 'e-posta' olmalı.",
          columns: keys,
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // ─── STREAMING RESPONSE ───
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const total = rows.length;
        let created = 0;
        let skipped = 0;
        let errors: string[] = [];
        const BATCH_SIZE = 50;

        // Send initial info
        controller.enqueue(
          encoder.encode(
            JSON.stringify({ type: "start", total, columns: keys }) + "\n"
          )
        );

        // Get existing documentNos for fast duplicate check
        const existingDocs = new Set<string>();
        const allExisting = await prisma.agency.findMany({
          select: { documentNo: true },
        });
        allExisting.forEach((a) => existingDocs.add(a.documentNo));

        for (let i = 0; i < total; i += BATCH_SIZE) {
          const batch = rows.slice(i, i + BATCH_SIZE);
          const agenciesToCreate: any[] = [];
          const contactsToCreate: any[] = [];

          for (const row of batch) {
            
            const companyName = String(row[companyCol] || "").trim();
            if (!companyName) {
              skipped++;
              continue;
            }

            const email = emailCol ? String(row[emailCol] || "").trim() : "";
            if (!email) {
              skipped++;
              continue;
            }

            let documentNo = docCol ? String(row[docCol] || "").trim() : "";

            if (!documentNo) {
              documentNo = `AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            }

            if (existingDocs.has(documentNo)) {
              skipped++;
              continue;
            }

            // Mark as seen
            existingDocs.add(documentNo);

            const agencyId = crypto.randomUUID();
            agenciesToCreate.push({
              id: agencyId,
              companyName,
              documentNo,
              categoryId,
              website: websiteCol ? String(row[websiteCol] || "").trim() || null : null,
              authorizedPerson: authorizedCol ? String(row[authorizedCol] || "").trim() || null : null,
              btkZone: btkCol ? String(row[btkCol] || "").trim() || null : null,
              status: "PASSIVE",
            });

            // Build contact data
            const phone = phoneCol ? String(row[phoneCol] || "").trim() : "";
            // email is already defined
            const address = addressCol ? String(row[addressCol] || "").trim() : "";
            const province = provinceCol ? String(row[provinceCol] || "").trim() : "";
            const district = districtCol ? String(row[districtCol] || "").trim() : "";

            if (phone || email || address || province || district) {
              contactsToCreate.push({
                agencyId,
                phone: phone || null,
                email: email || null,
                address: address || null,
                province: province || null,
                district: district || null,
              });
            }
          }

          // Batch insert agencies
          if (agenciesToCreate.length > 0) {
            try {
              await prisma.agency.createMany({
                data: agenciesToCreate,
                skipDuplicates: true,
              });

              // Batch insert contacts
              if (contactsToCreate.length > 0) {
                await prisma.contact.createMany({
                  data: contactsToCreate,
                  skipDuplicates: true,
                });
              }

              created += agenciesToCreate.length;
            } catch (err: any) {
              errors.push(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: ${err.message}`);
            }
          }

          // Send progress update
          const processed = Math.min(i + BATCH_SIZE, total);
          const percent = Math.round((processed / total) * 100);
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "progress",
                processed,
                total,
                percent,
                created,
                skipped,
              }) + "\n"
            )
          );
        }

        // Send final result
        controller.enqueue(
          encoder.encode(
            JSON.stringify({
              type: "done",
              success: true,
              created,
              skipped,
              total,
              errors: errors.slice(0, 10),
            }) + "\n"
          )
        );

        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Transfer-Encoding": "chunked",
        "Cache-Control": "no-cache",
      },
    });
  } catch (error: any) {
    console.error("Excel import error:", error);
    return new Response(
      JSON.stringify({ error: "Import işlemi başarısız oldu" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
