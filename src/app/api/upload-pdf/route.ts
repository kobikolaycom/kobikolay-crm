import { errorMessage } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { crmBlobToken } from "@/lib/crm-blob";
import { put } from "@vercel/blob";
import { crmResetPaused, crmResetResponse } from "@/lib/crm-reset-maintenance";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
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
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file || file.size === 0) {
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

    // Upload to Vercel Blob
    if (await crmResetPaused()) return crmResetResponse();
    const blob = await put(blobPath, buffer, {
      access: "public", token: crmBlobToken(),
      addRandomSuffix: false,
    });

    return NextResponse.json({ url: blob.url, success: true });
  } catch (error) {
    console.error("[upload-pdf] Error:", error);
    
    let message = "Dosya yüklenemedi";
    const errMsg = errorMessage(error, "").toLowerCase();
    if (errMsg.includes("no token found") || errMsg.includes("token")) {
      message = "Vercel Blob token geçersiz veya bulunamadı! Lütfen Vercel Dashboard -> Settings -> Environment Variables sayfasından BLOB_READ_WRITE_TOKEN değişkeninin doğru şekilde tanımlandığından emin olun.";
    }
    
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}

