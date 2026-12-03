import Link from "next/link";
import { ArrowUpRight, Bell, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Clock3, Mail, PhoneCall, StickyNote, UserRound } from "lucide-react";
import { callLabels, mailStateLabels } from "@/lib/agency-labels";
import { CALENDAR_DAY_SIZE, calendarDayLabel, calendarHref, calendarMonthLabel, shiftMonth, type CalendarParams } from "@/lib/calendar-params";
import { statusLabels, type OperationKind, type OperationType } from "@/lib/report-params";
import type { CalendarEntry, CalendarCount } from "@/services/calendar";

const kinds = {
  TASK_ASSIGNMENT: { label: "Görev", icon: ClipboardList, color: "bg-amber-50 text-amber-900 border-amber-200", dot: "bg-amber-500" },
  SELF_REMINDER: { label: "Hatırlatıcı", icon: Bell, color: "bg-violet-50 text-violet-800 border-violet-200", dot: "bg-violet-500" },
  CALL_LOG: { label: "Görüşme", icon: PhoneCall, color: "bg-blue-50 text-blue-800 border-blue-200", dot: "bg-blue-500" },
  MANUAL_NOTE: { label: "Not", icon: StickyNote, color: "bg-emerald-50 text-emerald-800 border-emerald-200", dot: "bg-emerald-500" },
  EMAIL: { label: "E-posta", icon: Mail, color: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-500" },
} satisfies Record<OperationType, { label: string; icon: typeof Mail; color: string; dot: string }>;
const weekdays = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const shortDays = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const buttonClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-primary";
const formatNumber = (n: number) => n.toLocaleString("tr-TR");

function entryTime(entry: CalendarEntry) {
  if (entry.allDay) return "Tüm gün";
  if (entry.undated) return "Tarih belirtilmedi";
  return new Date(entry.occurredAt).toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" });
}
function agencyHref(entry: CalendarEntry) { return `/agents/${encodeURIComponent(entry.agencyId)}`; }
function entryStatus(entry: CalendarEntry) {
  if (entry.kind === "CALL_LOG") return callLabels[entry.callStatus || "unknown"] || callLabels.unknown;
  if (entry.kind === "EMAIL") return mailStateLabels[entry.status] || statusLabels[entry.status] || entry.status;
  if (entry.kind === "MANUAL_NOTE") return null;
  return statusLabels[entry.status] || entry.status;
}

export function CalendarBoard({ categoryId, categoryName, today, params, days, month, agenda }: {
  categoryId: string; categoryName: string; today: string; params: CalendarParams; days: string[];
  month: { counts: CalendarCount[]; entries: CalendarEntry[] };
  agenda: { total: number; page: number; totalPages: number; entries: CalendarEntry[] };
}) {
  const counts = new Map(month.counts.map(item => [item.day, item.total]));
  const byDay = new Map<string, CalendarEntry[]>();
  for (const entry of month.entries) {
    const entries = byDay.get(entry.day) || [];
    entries.push(entry);
    byDay.set(entry.day, entries);
  }
  const monthCount = month.counts.filter(item => item.day.startsWith(params.month)).reduce((total, item) => total + item.total, 0);
  const dayHref = (day: string) => calendarHref(categoryId, { ...params, month: day.slice(0, 7), day, page: 1 });
  const monthHref = (direction: number) => {
    const next = shiftMonth(params.month, direction);
    return dayHref(next === today.slice(0, 7) ? today : next + "-01");
  };
  const kindHref = (kind: OperationKind) => calendarHref(categoryId, { ...params, kind, page: 1 });
  const pageHref = (page: number) => calendarHref(categoryId, { ...params, page }) + "#takvim-gun";
  return <section data-testid="calendar" data-category-id={categoryId} className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-base font-semibold break-words text-slate-800">{categoryName}</h3>
        <p className="text-xs text-slate-500 mt-1">Salt okunur · Türkiye saati (UTC+3)</p>
      </div>
      <span className="inline-flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800"><CalendarDays size={15} /> {formatNumber(monthCount)} kayıt / ay</span>
    </div>
    <div className="grid min-w-0 items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(300px,340px)]">
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden max-[374px]:-mx-3 max-[374px]:rounded-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link prefetch={false} href={monthHref(-1)} aria-label="Önceki ay" className={buttonClass + " w-11 px-0"}><ChevronLeft size={19} /></Link>
          <Link prefetch={false} href={monthHref(1)} aria-label="Sonraki ay" className={buttonClass + " w-11 px-0"}><ChevronRight size={19} /></Link>
          <h3 className="text-lg font-bold text-slate-900 ml-1 sm:ml-2" data-testid="calendar-month">{calendarMonthLabel(params.month)}</h3>
        </div>
        <Link prefetch={false} href={dayHref(today)} className={buttonClass}>Bugün</Link>
      </div>
      <div className="flex flex-wrap gap-2 p-3 sm:px-4 border-b border-slate-200" aria-label="Takvim kayıt türleri">
        <Link prefetch={false} href={kindHref("all")} aria-current={params.kind === "all" ? "true" : undefined}
          className={`inline-flex min-h-11 xl:min-h-9 items-center rounded-full px-3 text-xs font-semibold border ${params.kind === "all" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>Tüm kayıtlar</Link>
        {(Object.keys(kinds) as OperationType[]).map(kind => <Link key={kind} prefetch={false} href={kindHref(kind)} aria-current={params.kind === kind ? "true" : undefined}
          className={`inline-flex min-h-11 xl:min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${params.kind === kind ? kinds[kind].color + " ring-1 ring-current" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${kinds[kind].dot}`} />{kinds[kind].label}
        </Link>)}
      </div>
      <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
        {weekdays.map((weekday, index) => <div key={weekday} className="min-w-0 py-2.5 text-center text-[11px] sm:text-xs font-semibold text-slate-500">
          <span className="xl:hidden">{shortDays[index]}</span><span className="hidden xl:inline">{weekday}</span>
        </div>)}
      </div>
      <div className="grid grid-cols-7" aria-label="Aylık takvim">
        {days.map((day, index) => {
          const inMonth = day.startsWith(params.month);
          const chosen = day === params.day;
          const total = counts.get(day) || 0;
          const entries = byDay.get(day) || [];
          return <div key={day} data-testid="calendar-cell" data-day={day} data-total={total}
            className={`relative min-w-0 min-h-[62px] sm:min-h-[80px] xl:min-h-[124px] border-b border-slate-200 ${index % 7 < 6 ? "border-r" : ""} ${chosen ? "bg-blue-50/70 ring-1 ring-inset ring-blue-400" : inMonth ? "bg-white" : "bg-slate-50/80"}`}>
            <Link prefetch={false} href={dayHref(day) + "#takvim-gun"} aria-label={`${calendarDayLabel(day)}, ${total} kayıt`} aria-current={chosen ? "date" : undefined}
              className="flex min-h-[62px] sm:min-h-[80px] xl:min-h-9 flex-col xl:flex-row items-center xl:justify-between justify-start gap-1 px-0.5 pt-1.5 xl:p-1.5 hover:bg-blue-50/50 focus-visible:outline-primary">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${day === today ? "bg-blue-600 text-white" : chosen ? "text-blue-700 bg-blue-100" : inMonth ? "text-slate-800" : "text-slate-400"}`}>{Number(day.slice(-2))}</span>
              {total > 0 && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums bg-slate-100 text-slate-700">{formatNumber(total)}<span className="hidden sm:inline xl:hidden"> kayıt</span></span>}
            </Link>
            <div className="hidden xl:block min-w-0 px-1.5 pb-1.5 space-y-1">
              {entries.map(entry => <Link key={entry.source + entry.id} prefetch={false} href={agencyHref(entry)} title={`${kinds[entry.kind].label} · ${entry.companyName} · ${entry.content}`}
                className={`flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-[10px] border font-medium hover:brightness-95 ${kinds[entry.kind].color}`}>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${kinds[entry.kind].dot}`} /><span className="truncate">{entry.companyName}</span>
              </Link>)}
              {total > entries.length && <Link prefetch={false} href={dayHref(day) + "#takvim-gun"} className="block px-1.5 pt-0.5 min-w-0 text-[11px] font-semibold text-blue-700 hover:underline">+{formatNumber(total - entries.length)} kayıt</Link>}
            </div>
          </div>;
        })}
      </div>
      <p className="px-4 py-3 text-xs text-slate-500">Bir günü seçerek tüm kayıtları, işletme adına dokunarak işletme kartını açabilirsiniz.</p>
    </div>
    <section id="takvim-gun" className="min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" data-testid="calendar-agenda" data-day={params.day} data-total={agenda.total}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5 border-b border-slate-100">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Günlük kayıtlar</p>
          <h3 className="text-lg font-bold text-slate-900 mt-1">{calendarDayLabel(params.day)}</h3>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{formatNumber(agenda.total)} kayıt</span>
      </div>
      {!agenda.entries.length ? <div className="py-12 px-5 text-center"><CalendarDays size={28} className="mx-auto mb-3 text-slate-400" /><p className="font-medium text-slate-600">Bu gün için kayıt yok</p><p className="text-sm text-slate-500 mt-1">Başka bir gün veya kayıt türü seçebilirsiniz.</p></div> :
        <div className="divide-y divide-slate-100">
          {agenda.entries.map(entry => {
            const kind = kinds[entry.kind];
            const Icon = kind.icon;
            const status = entryStatus(entry);
            return <Link key={entry.source + entry.id} prefetch={false} href={agencyHref(entry)} data-testid="calendar-entry" data-kind={entry.kind} data-event-id={entry.id}
              className="group flex gap-3 sm:gap-4 min-h-16 items-start p-3.5 sm:px-5 sm:py-4 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
              <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${kind.color}`}><Icon size={18} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`text-[11px] font-semibold rounded-md border px-1.5 py-0.5 ${kind.color}`}>{kind.label}</span>
                  {status && <span className="text-xs text-slate-600 font-medium">{status}</span>}
                </div>
                <h4 className="text-sm sm:text-base font-bold break-words text-slate-900 mt-1">{entry.companyName}</h4>
                <p className="mt-0.5 line-clamp-2 break-words text-sm text-slate-600">{entry.content}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><Clock3 size={13} />{entryTime(entry)}</span>
                  {entry.personName && <span className="inline-flex min-w-0 items-center gap-1"><UserRound size={13} className="shrink-0" /><span className="break-words">{entry.personName}</span></span>}
                </div>
                {entry.undated && <p className="mt-1 text-[11px] text-slate-500">Kayıt oluşturulduğu gün gösteriliyor.</p>}
              </div>
              <ArrowUpRight size={17} className="mt-1 shrink-0 text-slate-400 group-hover:text-blue-600" aria-hidden="true" />
            </Link>;
          })}
        </div>}
      {agenda.totalPages > 1 && <div className="flex flex-wrap gap-2 items-center justify-between border-t border-slate-100 p-3 sm:p-4">
        <span className="text-xs text-slate-500">{formatNumber((agenda.page - 1) * CALENDAR_DAY_SIZE + 1)}–{formatNumber(Math.min(agenda.page * CALENDAR_DAY_SIZE, agenda.total))} / {formatNumber(agenda.total)}</span>
        <div className="flex gap-2">
          {agenda.page > 1 && <Link prefetch={false} href={pageHref(agenda.page - 1)} className={buttonClass}><ChevronLeft size={16} />Önceki</Link>}
          {agenda.page < agenda.totalPages && <Link prefetch={false} href={pageHref(agenda.page + 1)} className={buttonClass}>Sonraki<ChevronRight size={16} /></Link>}
        </div>
      </div>}
    </section>
    </div>
  </section>;
}
