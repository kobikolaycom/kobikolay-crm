"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { CategoryMailingStatus } from "@/services/category-mailing-status";

const labels = { closed: "Gönderim kapalı", sending: "Gönderiliyor", waiting: "Sırada", idle: "Gönderim yok", unknown: "Durum belirsiz" };
const colors = { closed: "bg-red-100 text-red-800", sending: "bg-green-100 text-green-800", waiting: "bg-amber-100 text-amber-800", idle: "bg-slate-100 text-slate-700", unknown: "bg-slate-100 text-slate-700" };

export function CategoryMailingIndicator({ categoryId, initial }: { categoryId: string; initial: CategoryMailingStatus }) {
  const [status, setStatus] = useState(initial);
  const router = useRouter();
  const reportPath = usePathname() === "/activities" ? "/activities" : "/dashboard";
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const query = new URLSearchParams({ category_id: categoryId, section: "mailing" });
        const res = await fetch("/api/dashboard?" + query, { cache: "no-store", signal: controller.signal });
        if (res.status === 401 || res.status === 403) { router.replace(reportPath + "?kategoriDurum=erisim"); return; }
        if (!res.ok) throw new Error();
        const data: CategoryMailingStatus = await res.json();
        if (!controller.signal.aborted) setStatus(data);
      } catch {
        if (!controller.signal.aborted) setStatus({ state: "unknown", reason: "Gönderim durumu güncellenemedi." });
      } finally { loading = false; }
    }
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [categoryId, reportPath, router]);
  return <div role="status" className="flex min-w-0 min-h-9 xl:min-h-0 flex-wrap items-center gap-2 text-sm xl:text-xs" data-testid="category-mailing-state" data-state={status.state}>
    <span className={"inline-flex items-center gap-2 rounded-full px-3 py-1.5 xl:px-2 xl:py-1 font-medium " + colors[status.state]}>
      <span aria-hidden="true" className={"size-2.5 xl:size-2 shrink-0 rounded-full bg-current " + (status.state === "sending" ? "motion-safe:animate-pulse" : "")} />
      {labels[status.state]}
    </span>
    <span className="min-w-0 break-words text-muted-foreground">{status.reason}</span>
  </div>;
}
