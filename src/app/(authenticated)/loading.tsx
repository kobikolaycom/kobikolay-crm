export default function WorkspaceLoading() {
  return (
    <div role="status" aria-label="Ekran yükleniyor" className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8">
      <div className="space-y-2 motion-safe:animate-pulse">
        <div className="h-7 w-48 max-w-full rounded-lg bg-slate-200" />
        <div className="h-4 w-72 max-w-full rounded bg-slate-200" />
      </div>
      <div aria-hidden="true" className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 motion-safe:animate-pulse">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-36 min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            <div className="h-5 w-36 max-w-full rounded bg-slate-200" />
            <div className="h-4 w-4/5 rounded bg-slate-100" />
            <div className="h-4 w-2/3 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <span className="sr-only">Ekran yükleniyor…</span>
    </div>
  );
}
