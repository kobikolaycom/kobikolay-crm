import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ClipboardList } from "lucide-react";
import { callStatusLabels, statusLabels, typeLabels } from "@/lib/report-params";
import type { OperationRow } from "@/services/category-report";

const typeStyles: Record<string, string> = {
  CALL_LOG: "bg-blue-50 text-blue-700 border-blue-200", TASK_ASSIGNMENT: "bg-purple-50 text-purple-700 border-purple-200",
  SELF_REMINDER: "bg-amber-50 text-amber-700 border-amber-200", MANUAL_NOTE: "bg-teal-50 text-teal-700 border-teal-200",
  EMAIL: "bg-indigo-50 text-indigo-700 border-indigo-200",
};

export function OperationTable({ rows, emptyText = "Bu kategori için henüz işlem kaydı yok" }: { rows: OperationRow[]; emptyText?: string }) {
  if (!rows.length) return <div className="rounded-2xl border bg-white text-center py-16" role="status"><ClipboardList className="mx-auto text-muted-foreground/30 mb-3" size={36} /><p>{emptyText}</p></div>;
  return <div className="crm-operation-list rounded-2xl border bg-white overflow-x-auto">
    <table className="w-full text-left text-sm" aria-label="Kategori işlem listesi">
      <thead><tr className="bg-slate-50 text-muted-foreground text-xs border-b">
        {['Tür','İşletme','İçerik / Konu','Şehir','Kategori','Durum','İşlem Yapan','Temsilci','Gönderici Hesabı','Alıcı','Tarih'].map(title => <th key={title} className="px-4 py-3 whitespace-nowrap font-medium">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y">{rows.map(row => <tr key={`${row.source}:${row.id}`} className="hover:bg-slate-50" data-testid="report-operation-row" data-category-id={row.categoryId}>
        <td className="p-4" data-field="type"><Badge variant="outline" className={typeStyles[row.type]}>{typeLabels[row.type]}</Badge>{row.callStatus && <div className="text-xs text-muted-foreground mt-1">{callStatusLabels[row.callStatus] || row.callStatus}</div>}</td>
        <td className="p-4 whitespace-nowrap" data-field="business"><Link prefetch={false} className="font-medium hover:underline" href={`/agents/${encodeURIComponent(row.agencyId)}`}>{row.companyName}</Link></td>
        <td className="p-4 max-w-[260px] min-w-[180px] break-words" data-field="content"><p className="line-clamp-2" title={row.content}>{row.content}</p>{row.completionNote && <p className="line-clamp-2 text-xs text-emerald-700">✓ {row.completionNote}</p>}</td>
        <td className="p-4" data-label="Şehir">{row.province || "—"}</td><td className="p-4 whitespace-nowrap" data-label="Kategori">{row.categoryName}</td>
        <td className="p-4 whitespace-nowrap" data-label="Durum">{statusLabels[row.status] || row.status}</td><td className="p-4" data-label="İşlem yapan">{row.actorName || "—"}{(row.type==="TASK_ASSIGNMENT"||row.type==="SELF_REMINDER")&&<div className="text-xs text-slate-500">Atanan: {row.assignedName||"—"}</div>}</td>
        <td className="p-4" data-label="Temsilci">{row.representativeName || "—"}</td><td className="p-4 text-xs" data-label="Gönderici">{row.sender || "—"}</td><td className="p-4 text-xs" data-label="Alıcı">{row.recipient || "—"}</td>
        <td className="p-4 whitespace-nowrap text-xs" data-field="date">{new Date(row.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
