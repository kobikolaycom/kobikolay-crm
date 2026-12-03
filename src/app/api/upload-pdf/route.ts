import { NextRequest, NextResponse } from "next/server";
import { agencyActor } from "@/lib/agency-access";
import { crmBlobToken } from "@/lib/crm-blob";
import { put } from "@vercel/blob";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";

export async function POST(request: NextRequest) {
  const actor = await agencyActor();
  if (!actor) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
  }
  if (!actor.canView || !actor.canViewOffers) {
    return NextResponse.json({ error: "Dosya yükleme yetkiniz yok." }, { status: 403 });
  }

  // Check if BLOB_READ_WRITE_TOKEN is configured
  if (!crmBlobToken()) {
    return NextResponse.json(
      { 
        error: "Vercel Blob token bulunamadı! Lütfen Vercel Dashboard -> Settings -> Environment Variables sayfasından BLOB_READ_WRITE_TOKEN değişkenini tanımlayın. (Değer olarak size verilen tokenı eklemelisiniz)" 
      }, 
      { status: 500 }
    );
  }

  try {
    if (await crmResetPaused()) return crmResetResponse();
    if (Number(request.headers.get("content-length")) > 11 * 1024 * 1024) {
      return NextResponse.json({ error: "Dosya boyutu 10MB'ı geçemez" }, { status: 413 });
    }
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Dosya seçilmedi" }, { status: 400 });
    }

    // Validate file type
    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "Sadece PDF dosyası yüklenebilir" }, { status: 400 });
    }

    // Validate file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "Dosya boyutu 10MB'ı geçemez" }, { status: 400 });
    }

    // Generate a clean filename
    const timestamp = Date.now();
    const safeName = file.name
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_+/g, "_");
    const blobPath = `crm-yeni/categories/${timestamp}_${safeName}`;

    // Convert file to Buffer for robust compatibility in serverless environments
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return NextResponse.json({ error: "Geçerli bir PDF dosyası seçin." }, { status: 400 });
    }

    // Upload to Vercel Blob
    if (await crmResetPaused()) return crmResetResponse();
    const blob = await put(blobPath, buffer, {
      access: "public", token: crmBlobToken(),
      addRandomSuffix: true, contentType: "application/pdf",
    });

    return NextResponse.json({ url: blob.url, success: true });
  } catch {
    console.error("[upload-pdf] Dosya yüklenemedi.");
    return NextResponse.json(
      { error: "Dosya yüklenemedi. Ayarları kontrol edin." },
      { status: 500 }
    );
  }
}

