"use client";

import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { Check, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useCompactLayout } from "@/components/layout/MobileViewport";
import { foldTurkish } from "@/lib/report-params";
import { cn } from "@/lib/utils";

export type MenuAction = {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  separator?: boolean;
  selected?: boolean;
  onSelect: () => void;
};

export function ActionMenu({ title, trigger, items, align = "end" }: {
  title: string;
  trigger: ReactElement;
  items: MenuAction[];
  align?: "start" | "center" | "end";
}) {
  const compact = useCompactLayout();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const activating = useRef(false);
  if (!compact) return <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align={align} className="min-w-48">
      {items.map(item => <div key={item.label}>
        {item.separator && <DropdownMenuSeparator />}
        <DropdownMenuItem disabled={item.disabled} onSelect={item.onSelect} className={cn(item.destructive && "text-red-700")}>
          {item.icon}{item.label}{item.selected && <Check className="ml-auto size-4 text-blue-600" />}
        </DropdownMenuItem>
      </div>)}
    </DropdownMenuContent>
  </DropdownMenu>;

  const visible = query ? items.filter(item => foldTurkish(item.label).includes(foldTurkish(query.trim()))) : items;
  return <Dialog open={open} onOpenChange={next => {
    setOpen(next);
    if (next) {
      setQuery("");
      activating.current = false;
    }
  }}>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    <DialogContent onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.focus(); }}
      onCloseAutoFocus={event => { if (activating.current) event.preventDefault(); }}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Bir işlem seçin.</DialogDescription></DialogHeader>
      {items.length > 8 && <div className="flex items-center gap-2 border rounded-lg px-3">
        <Search className="size-4 shrink-0 text-slate-400" />
        <input aria-label="Seçenek ara" type="search" className="min-w-0 flex-1 outline-none" value={query} onChange={event => setQuery(event.target.value)} placeholder="Ara..." />
      </div>}
      <div className="space-y-2">
        {visible.map(item => <div key={item.label}>
          {item.separator && <hr className="my-2" />}
          <Button type="button" variant="ghost" disabled={item.disabled} className={cn(
            "w-full h-auto min-h-11 rounded-xl border justify-start gap-3 px-3 py-3 text-left",
            item.destructive ? "text-red-700 border-red-100 bg-red-50/50" : "text-slate-700",
            item.selected && "border-blue-200 bg-blue-50 text-blue-700",
          )} onClick={() => { activating.current = true; setOpen(false); item.onSelect(); }}>
            {item.icon}<span className="min-w-0 flex-1 break-words">{item.label}</span>{item.selected && <Check className="size-4 shrink-0" />}
          </Button>
        </div>)}
        {!visible.length && <p role="status" className="p-3 text-sm text-muted-foreground">Seçenek bulunamadı.</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
