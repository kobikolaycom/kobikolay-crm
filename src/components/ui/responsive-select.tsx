"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useCompactLayout } from "@/components/layout/MobileViewport";
import { foldTurkish } from "@/lib/report-params";
import { cn } from "@/lib/utils";

export type SelectChoice = { value: string; label: string; disabled?: boolean };

export function ResponsiveSelect({ label, value, choices, onChange, disabled, required, className, id, name, layerClassName, describedBy, hasError }: {
  label: string;
  value: string;
  choices: readonly SelectChoice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  id?: string;
  name?: string;
  layerClassName?: string;
  describedBy?: string;
  hasError?: boolean;
}) {
  const compact = useCompactLayout();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [invalid, setInvalid] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = choices.find(choice => choice.value === value);
  const matches = query ? choices.filter(choice => foldTurkish(choice.label).includes(foldTurkish(query.trim()))) : choices;
  function choose(next: string) {
    setInvalid(false);
    onChange(next);
    setOpen(false);
  }
  return <>
    <select
      className={cn(className, "hidden xl:block")}
      id={compact && id ? id + "-native" : id}
      name={name}
      aria-label={compact ? undefined : label}
      aria-hidden={compact || undefined}
      aria-describedby={describedBy}
      aria-invalid={hasError || undefined}
      value={value}
      disabled={disabled}
      required={required}
      onChange={event => choose(event.target.value)}
      onInvalid={event => {
        if (!compact) return;
        event.preventDefault();
        setInvalid(true);
        trigger.current?.focus();
      }}
      tabIndex={compact ? -1 : undefined}
    >
      {choices.map(choice => <option key={choice.value} disabled={choice.disabled} value={choice.value}>{choice.label}</option>)}
    </select>
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (next) setQuery(""); }}>
      <DialogTrigger asChild><Button
        ref={trigger}
        id={compact ? id : undefined}
        type="button"
        variant="outline"
        className={cn("flex xl:hidden w-full min-w-0 min-h-11 h-auto justify-between gap-2 py-2.5 text-left shadow-none font-normal rounded-lg", invalid && "border-red-400")}
        disabled={disabled}
        aria-label={compact ? label : undefined}
        aria-hidden={!compact || undefined}
        aria-invalid={hasError || invalid && !value || undefined}
        aria-describedby={describedBy}
      >
        <span className="min-w-0 break-words">{selected?.label || "Seçin"}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
      </Button></DialogTrigger>
      <DialogContent layerClassName={layerClassName} onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.focus(); }}>
        <DialogHeader><DialogTitle>{label}</DialogTitle><DialogDescription>Bir seçenek belirleyin.</DialogDescription></DialogHeader>
        {choices.length > 8 && <div className="flex items-center gap-2 rounded-lg border px-3">
          <Search className="size-4 shrink-0 text-slate-400" />
          <input type="search" aria-label={label + " ara"} value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" placeholder="Ara..." />
          {query && <button type="button" aria-label="Aramayı temizle" onClick={() => setQuery("")}><X className="mx-auto size-4 text-slate-500" /></button>}
        </div>}
        <div role="listbox" aria-label={label + " seçenekleri"} className="space-y-1 max-h-[52dvh] overflow-y-auto overscroll-contain">
          {matches.map(choice => <button
            key={choice.value}
            type="button"
            role="option"
            disabled={choice.disabled}
            aria-selected={choice.value === value}
            onClick={() => choose(choice.value)}
            className={cn("flex w-full min-w-0 justify-between items-center gap-3 rounded-lg px-3 py-3 text-left text-sm", choice.value === value ? "bg-blue-50 text-blue-800 font-semibold" : "text-slate-700 bg-slate-50")}
          >
            <span className="min-w-0 break-words">{choice.label}</span>
            {choice.value === value && <Check className="size-4 shrink-0" />}
          </button>)}
          {!matches.length && <p role="status" className="p-4 text-sm text-slate-500">Seçenek bulunamadı.</p>}
        </div>
      </DialogContent>
    </Dialog>
    {compact && invalid && required && !value && <span role="alert" className="text-xs text-red-700">Bir seçenek seçin.</span>}
  </>;
}
