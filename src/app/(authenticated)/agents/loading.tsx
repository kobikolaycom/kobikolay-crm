export default function Loading() {
  return <div className="p-4 lg:p-6" aria-busy="true">
    <p role="status" className="text-sm text-slate-500">İşletmeler yükleniyor…</p>
    <div className="mt-4 rounded-lg border bg-white p-4 space-y-3 animate-pulse">
      <div className="h-9 w-48 rounded bg-slate-100"/>
      {Array.from({length:9},(_,i)=><div key={i} className="h-12 rounded bg-slate-100"/>)}
    </div>
  </div>;
}
