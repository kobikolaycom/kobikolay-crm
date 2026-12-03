import { PageHeader } from "@/components/layout/PageHeader";

export default function Loading() {
  return <div aria-busy="true" aria-label="Takvim yükleniyor" className="min-w-0 p-3 md:p-6 xl:p-8 space-y-5">
    <PageHeader title="Takvim" description="Mevcut görevlerinizi, hatırlatıcıları ve işletme işlemlerini gün gün takip edin." />
    <div className="h-14 w-full max-w-sm rounded-xl bg-slate-200/70 animate-pulse" />
    <div className="rounded-2xl border bg-white overflow-hidden">
      <div className="h-28 border-b border-slate-200 bg-slate-50 animate-pulse" />
      <div className="grid grid-cols-7">{Array.from({ length: 42 }, (_, index) => <div key={index} className="min-h-[62px] sm:min-h-[80px] xl:min-h-[124px] border-b border-r border-slate-100 p-2"><div className="w-6 h-6 rounded-full bg-slate-100 animate-pulse" /></div>)}</div>
    </div>
  </div>;
}
