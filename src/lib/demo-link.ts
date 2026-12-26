import { randomUUID } from "node:crypto";

// Only this call to action is a demo click. The redirect does not accept a destination.
export const demoDestination = "https://www.acentemuhasebe.com/#am-demo-1804";
export const demoTrackingIdPattern = /^amdemo_[0-9a-f-]{36}$/;
export const isDemoTrackingId = (id: string) => demoTrackingIdPattern.test(id);

export function trackDemoLink(body: string, origin: string) {
  let trackingId: string | undefined;
  let textUrl = "";
  const html = body.replace(/<a\b[^>]*>/gi, tag =>
    tag.replace(/(\s+href\s*=\s*)(["'])([^"']*)\2/i, (attr, prefix, quote, href) => {
      if (href.trim() !== demoDestination) return attr;
      trackingId ??= "amdemo_" + randomUUID();
      textUrl = origin + "/api/track?type=demo&tid=" + trackingId;
      return prefix + quote + textUrl.replace("&", "&amp;") + quote;
    })
  );
  return { html, trackingId, textUrl };
}

