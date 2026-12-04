import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { CategorySelector } from "@/components/reports/CategorySelector";
import { reportPageSelection } from "@/lib/report-access";
import { calendarGrid, parseCalendarParams } from "@/lib/calendar-params";
import { istanbulDayKey } from "@/lib/turkey-date";
import { getCalendarDay, getCalendarMonth } from "@/services/calendar";
import { CalendarBoard } from "./CalendarBoard";

export const dynamic = "force-dynamic";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const { access, categories, selected, notice } = await reportPageSelection(query.kategori, "calendar", query.kategoriDurum === "erisim");
  const params = parseCalendarParams(query);
  const grid = calendarGrid(params.month);
  const data = selected && access ? await Promise.all([
    getCalendarMonth(selected.id, grid.start, grid.until, params.kind, undefined, access.taskOwnerId),
    getCalendarDay(selected.id, params.day, params.kind, params.page, undefined, access.taskOwnerId),
  ]) : null;
  return <div className="min-w-0 space-y-5 p-3 md:p-6 xl:p-8">
    <PageHeader title="Takvim" description="Mevcut görevlerinizi, hatırlatıcıları ve işletme işlemlerini gün gün takip edin." />
    <CategorySelector categories={categories} selectedId={selected?.id} path="/calendar" notice={notice} />
    {selected && data ? <CalendarBoard categoryId={selected.id} categoryName={selected.name} today={istanbulDayKey()} params={params}
      days={grid.days} month={data[0]} agenda={data[1]} /> : <div role="status" className="rounded-2xl border bg-white px-5 py-12 text-center">
      <CalendarDays size={28} className="mx-auto text-slate-400 mb-3" />
      <p className="font-semibold text-slate-700">Devam etmek için bir kategori seçin</p>
      <p className="mt-1 text-sm text-slate-500">Takvim yalnızca seçili kategorinin kayıtlarını gösterir.</p>
    </div>}
  </div>;
}
