import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { isCrmOrigin } from "@/lib/utils";
import { demoDestination, isDemoTrackingId } from "@/lib/demo-link";

/**
 * ═══════════════════════════════════════════════════════════════
 *  E-posta Tracking API
 * ═══════════════════════════════════════════════════════════════
 *
 *  Bu endpoint açılma, genel bağlantı ve demo formu tıklamalarını izler.
 *
 *  1. OPEN (Pixel Tracking):
 *     GET /api/track?tid=xxx&type=open
 *     E-postanın içine gömülü 1x1 şeffaf piksel. Alıcı e-postayı
 *     açtığında tarayıcısı bu URL'yi çağırır → openedAt güncellenir.
 *
 *  2. CLICK (Link Redirect):
 *     GET /api/track?tid=xxx&type=click&url=https://...
 *     E-postadaki linkler bu URL üzerinden sarmalanır. Tıklandığında
 *     clickedAt güncellenir → kullanıcı orijinal URL'ye yönlendirilir.
 *
 * ═══════════════════════════════════════════════════════════════
 */

// 1x1 transparent GIF pixel
const TRACKING_PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

function trackingDestination(value: string): URL | null {
  try {
    const url = new URL(value);
    const trusted = ["kobikolay.com", "acenteyazilim.com", "api.whatsapp.com", "wa.me", "web.whatsapp.com"];
    const crmOrigin = isCrmOrigin(url.origin);
    const allowed = crmOrigin || trusted.some(domain => url.hostname === domain || url.hostname.endsWith("." + domain));
    return allowed && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password &&
      (!url.port || crmOrigin) ? url : null;
  } catch {
    return null;
  }
}

function pixelResponse() {
  return new NextResponse(TRACKING_PIXEL, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-cache, no-store, must-revalidate, private",
      "Pragma": "no-cache",
      "Expires": "0",
    },
  });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const trackingId = searchParams.get("tid");
  const type = searchParams.get("type") || "open";
  const redirectUrl = searchParams.get("url");

  if (!trackingId || !/^[A-Za-z0-9_-]{1,128}$/.test(trackingId)) {
    return new NextResponse("Missing tracking ID", { status: 400 });
  }
  if (type !== "open" && type !== "click" && type !== "demo")
    return new NextResponse("Invalid type", { status: 400 });
  // A generic click must never register against a demo token, or vice versa.
  if ((type === "demo" && (!isDemoTrackingId(trackingId) || redirectUrl !== null)) ||
      (type === "click" && isDemoTrackingId(trackingId)))
    return new NextResponse("Invalid tracking link", { status: 400 });
  const destination = type === "demo" ? new URL(demoDestination)
    : type === "click" && redirectUrl ? trackingDestination(redirectUrl) : null;
  if (type === "click" && redirectUrl && !destination) return new NextResponse("Invalid redirect URL", { status: 400 });

  try {
    if (type === "open") {
      // Record email open
      await prisma.mailLog.updateMany({
        where: {
          trackingId,
          openedAt: null, // Only record first open
        },
        data: {
          openedAt: new Date(),
        },
      });

      // Return 1x1 transparent pixel
      return pixelResponse();
    }

    if (type === "click" || type === "demo") {
      // Record link click (only first click)
      await prisma.mailLog.updateMany({
        where: {
          trackingId,
          clickedAt: null,
        },
        data: {
          clickedAt: new Date(),
        },
      });

      // Also mark as opened if not already opened
      await prisma.mailLog.updateMany({
        where: {
          trackingId,
          openedAt: null,
        },
        data: {
          openedAt: new Date(),
        },
      });

      // Redirect to original URL (validate to prevent open redirect)
      if (destination) return NextResponse.redirect(destination, 302);

      return new NextResponse("Link tracked", { status: 200 });
    }

    return new NextResponse("Invalid type", { status: 400 });
  } catch {
    console.error("[Track API] Etkileşim kaydedilemedi.");
    // Always return a valid response even on error
    if (type === "open") {
      return pixelResponse();
    }
    if (destination) return NextResponse.redirect(destination, 302);
    return new NextResponse("Error", { status: 500 });
  }
}
