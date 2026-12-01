"use client";

import { useEffect, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

export const compactLayoutQuery = "(max-width: 1279px)";

function subscribeLayout(callback: () => void) {
  const query = window.matchMedia(compactLayoutQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
export function useCompactLayout() {
  return useSyncExternalStore(subscribeLayout, () => window.matchMedia(compactLayoutQuery).matches, () => false);
}

function subscribeConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function ConnectionStatus() {
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => true);
  return <div role="status" aria-live="polite" className="crm-connection-status">
    {!online && <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
      <WifiOff className="size-4 shrink-0" aria-hidden="true" /> Bağlantı yok
    </span>}
  </div>;
}

export function MobileViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    let normalHeight = viewport.height;
    let previousWidth = viewport.width;
    let previousHeight = viewport.height;
    function update() {
      if (!viewport) return;
      const target = document.activeElement;
      const editing = target instanceof HTMLElement && target.matches("textarea, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]):not([type=submit]), [contenteditable=true]");
      const compact = window.matchMedia(compactLayoutQuery).matches;
      if (!editing || Math.abs(previousWidth - viewport.width) > 40) normalHeight = viewport.height;
      previousWidth = viewport.width;
      const keyboard = compact && editing && Math.max(normalHeight, window.innerHeight) - viewport.height > 100;
      // The visual viewport is smaller than the layout viewport when the mobile
      // keyboard is visible (including Safari's offset while focusing a field).
      root.toggleAttribute("data-crm-keyboard", keyboard);
      root.style.setProperty("--crm-visual-height", Math.round(viewport.height) + "px");
      const offset = keyboard ? Math.max(0, viewport.offsetTop) : 0;
      root.style.setProperty("--crm-visual-top", Math.round(offset) + "px");
      root.style.setProperty("--crm-visual-bottom", keyboard ? Math.max(0, Math.round(window.innerHeight - viewport.height - offset)) + "px" : "0px");
      if (keyboard && Math.abs(previousHeight - viewport.height) > 8 && target instanceof HTMLElement) {
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      previousHeight = viewport.height;
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    update();
    return () => {
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      cancelAnimationFrame(frame);
      root.removeAttribute("data-crm-keyboard");
      ["--crm-visual-height", "--crm-visual-top", "--crm-visual-bottom"].forEach(property => root.style.removeProperty(property));
    };
  }, []);
  return null;
}
