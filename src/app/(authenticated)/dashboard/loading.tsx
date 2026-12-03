import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return <div className="min-w-0 space-y-5 p-4 md:p-6 xl:p-8" role="status" aria-busy="true">
    <div className="space-y-2"><h2 className="text-xl xl:text-2xl font-bold">Dashboard</h2><p className="text-sm text-muted-foreground">Kategori raporu yükleniyor…</p></div>
    <Skeleton className="h-12 w-full max-w-md rounded-xl" />
    <Skeleton className="h-16 w-full rounded-xl" />
    <div className="grid grid-cols-1 min-[375px]:grid-cols-2 xl:grid-cols-4 gap-3">
      {[1, 2, 3, 4].map(index => <Skeleton key={index} className="h-[136px] rounded-2xl" />)}
    </div>
    <div className="grid gap-4 xl:grid-cols-2"><Skeleton className="h-[370px] rounded-2xl"/><Skeleton className="h-[370px] rounded-2xl"/></div>
  </div>;
}
