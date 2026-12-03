"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCompactLayout } from "@/components/layout/MobileViewport";
import { foldTurkish, reportHref, type ReportPagePath } from "@/lib/report-params";

export type CategoryOption = { id: string; name: string; firms: number };

export function CategorySelector({ categories, selectedId, path, notice }: {
  categories: CategoryOption[]; selectedId?: string; path: ReportPagePath; notice?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [offlineMessage, setOfflineMessage] = useState("");
  const [navigating, setNavigating] = useState(false);
  const compact = useCompactLayout();
  const block = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const selected = categories.find(category => category.id === selectedId);
  const matches = useMemo(() => categories.filter(category => foldTurkish(category.name).includes(foldTurkish(search.trim()))), [categories, search]);
  const format = (category: CategoryOption) => `${category.name} – ${category.firms.toLocaleString("tr-TR")} firma`;

  useEffect(() => {
    if (!open || compact) return;
    input.current?.focus();
    const outside = (event: PointerEvent) => { if (block.current && !block.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, compact]);

  function choose(id?: string) {
    if (!navigator.onLine) {
      setOfflineMessage("Bağlantı yok. Seçiminiz değişmedi. Tekrar deneyin.");
      return;
    }
    setNavigating(true);
    setOfflineMessage("");
    setOpen(false);
    setSearch("");
    // Category changes reset all activity filters and pagination.
    // Fetch a fresh server-authorized report on every category change, including a revoked grant.
    // The URL is the shared state; do not reuse the browser's previous RSC payload for a category.
    window.location.assign(reportHref(path, id));
  }

  const choices = <div className="space-y-2">
    <div className="flex items-center gap-2 px-3 border rounded-lg"><Search size={16} className="text-slate-400 shrink-0" />
      <input ref={input} aria-label="Kategori ara" type="search" placeholder="Kategori ara..." value={search}
        className="min-w-0 w-full p-2 text-sm outline-none bg-transparent" onChange={event => { setSearch(event.target.value); setHighlight(0); }} onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
          if (event.key === "ArrowDown") { event.preventDefault(); setHighlight(n => Math.min(n + 1, Math.max(matches.length - 1, 0))); }
          if (event.key === "ArrowUp") { event.preventDefault(); setHighlight(n => Math.max(0, n - 1)); }
          if (event.key === "Enter" && matches[highlight]) { event.preventDefault(); choose(matches[highlight].id); }
        }} />
      {search && <button type="button" aria-label="Kategori aramasını temizle" onClick={() => { setSearch(""); setHighlight(0); }} className="text-slate-500"><X size={16} /></button>}
    </div>
    <div role="listbox" aria-label="İşletme kategorileri" className="max-h-[50dvh] xl:max-h-72 overflow-y-auto overscroll-contain space-y-1">
      {matches.map((category, index) => <button type="button" key={category.id} role="option" aria-selected={category.id === selectedId}
        className={`w-full text-left flex justify-between items-center gap-3 px-3 py-2 text-sm rounded-lg ${highlight === index ? "bg-slate-100" : "hover:bg-slate-50"}`}
        onMouseEnter={() => setHighlight(index)} onClick={() => choose(category.id)}><span className="min-w-0 break-words">{format(category)}</span>{category.id === selectedId && <Check size={16} className="shrink-0" />}</button>)}
      {!matches.length && <p role="status" className="text-sm text-muted-foreground p-3">Kategori bulunamadı.</p>}
    </div>
    {offlineMessage && <p role="alert" className="text-sm text-amber-800">{offlineMessage}</p>}
    {compact && selected && <Button variant="outline" className="w-full gap-2" onClick={() => choose()}><X size={16} /> Seçimi kaldır</Button>}
  </div>;

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-md" ref={block}>
        <Button data-testid="category-picker" aria-label="İşletme kategorisi seç" aria-haspopup={compact ? "dialog" : "listbox"} aria-expanded={open}
          disabled={!categories.length || navigating} variant="outline" className="w-full justify-between gap-2 bg-white min-h-11 h-auto text-left py-3" onClick={() => { setSearch(""); setHighlight(0); setOfflineMessage(""); setOpen(v => !v); }}>
          <span className="min-w-0 break-words">{navigating ? "Kategori yükleniyor…" : selected ? format(selected) : "Kategori seçin"}</span><ChevronDown className="shrink-0" size={16} />
        </Button>
        {compact ? <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.focus(); }}>
            <DialogHeader><DialogTitle>İşletme kategorisi</DialogTitle><DialogDescription>Görüntülenecek kategoriyi seçin.</DialogDescription></DialogHeader>
            {choices}
          </DialogContent>
        </Dialog> : open && <div className="absolute z-30 top-full mt-1 left-0 right-0 rounded-lg border shadow-lg bg-white p-2">{choices}</div>}
      </div>
      {selected && <Button variant="ghost" disabled={navigating} onClick={() => choose()} className="gap-1"><X size={16} /> Seçimi kaldır</Button>}
    </div>
    {!categories.length && <p className="text-sm text-muted-foreground">Erişebildiğiniz bir işletme kategorisi bulunmuyor.</p>}
    {notice && <p role="alert" className="text-sm text-amber-700">{notice}</p>}
    {!open && offlineMessage && <p role="alert" className="text-sm text-amber-800">{offlineMessage}</p>}
  </div>;
}
