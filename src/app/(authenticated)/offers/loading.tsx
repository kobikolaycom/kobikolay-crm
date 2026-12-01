export default function OffersLoading() {
  return (
    <div className="min-w-0 space-y-5 animate-pulse p-4 md:p-6 xl:p-8">
      {/* Page Header skeleton */}
      <div className="space-y-2">
        <div className="h-8 bg-slate-200 rounded-xl w-64" />
        <div className="h-4 bg-slate-200 rounded-lg w-full max-w-[480px]" />
      </div>

      {/* Stats and filter bar skeleton */}
      <div className="bg-white p-5 rounded-2xl border shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="h-10 bg-slate-100 rounded-xl w-full sm:w-64" />
          <div className="flex gap-2 w-full sm:w-auto">
            <div className="h-10 bg-slate-100 rounded-xl w-24 flex-1 sm:flex-initial" />
            <div className="h-10 bg-slate-100 rounded-xl w-24 flex-1 sm:flex-initial" />
          </div>
        </div>
      </div>

      {/* Offers timeline list skeleton */}
      <div className="bg-white rounded-2xl border shadow-sm overflow-hidden">
        {/* Table Head */}
        <div className="hidden xl:grid bg-slate-50 border-b px-6 py-4 grid-cols-5 gap-4">
          <div className="h-4 bg-slate-200 rounded w-24" />
          <div className="h-4 bg-slate-200 rounded w-28" />
          <div className="h-4 bg-slate-200 rounded w-20" />
          <div className="h-4 bg-slate-200 rounded w-16" />
          <div className="h-4 bg-slate-200 rounded w-20 ml-auto" />
        </div>

        {/* Rows */}
        <div className="divide-y divide-slate-100">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="px-4 xl:px-6 py-5 grid grid-cols-2 xl:grid-cols-5 gap-4 items-center min-w-0">
              <div className="space-y-1.5 col-span-1">
                <div className="h-4 bg-slate-200 rounded w-40 max-w-full" />
                <div className="h-3 bg-slate-100 rounded w-24 max-w-full" />
              </div>
              <div className="h-4 bg-slate-100 rounded w-36 max-w-full" />
              <div className="h-5 bg-slate-200 rounded-full w-24" />
              <div className="h-4 bg-slate-200 rounded w-20" />
              <div className="h-8 bg-slate-100 rounded-lg w-20 ml-auto" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
