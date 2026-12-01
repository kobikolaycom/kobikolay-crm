import Link from "next/link";
import prisma from "@/lib/prisma";

export async function DeliveryHistory({ page = "1", categoryIds }: { page?: string; categoryIds: string[] | undefined }) {
  const requested = Number(page);
  const where = categoryIds === undefined ? {} : { mailLog: { agency: { categoryId: { in: categoryIds } } } };
  const total = await prisma.smtpDelivery.count({ where });
  const last = Math.max(1, Math.ceil(total / 50));
  const current = Number.isSafeInteger(requested) && requested >= 1 && requested <= last ? requested : 1;
  const href = (n: number) => "/offers?" + new URLSearchParams({ mailPage: String(n) });
  const rows = await prisma.smtpDelivery.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50, skip: (current - 1) * 50,
    select: { id: true, recipient: true, subject: true, accountName: true, fromEmail: true, createdAt: true, status: true } });
  return <section className="bg-white min-w-0 rounded-xl border p-4 xl:p-5 space-y-3">
    <h2 className="font-semibold">E-posta gönderim geçmişi</h2>
    {rows.length ? <div className="crm-operation-list overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{["Tarih", "Gönderici hesabı", "Alıcı", "Konu", "Durum"].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.id} className="border-t">
        <td className="p-2" data-field="date">{r.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
        <td className="p-2" data-label="Gönderici">{r.accountName} · {r.fromEmail}</td><td className="p-2" data-label="Alıcı">{r.recipient}</td><td className="p-2" data-field="business">{r.subject}</td>
        <td className="p-2" data-field="type">{r.status === "SENT" ? "Gönderildi" : r.status === "FAILED" ? "Başarısız" : "Sonuç bekleniyor"}</td>
      </tr>)}</tbody></table></div> : <p>Henüz gönderici hesabıyla kaydedilmiş e-posta yok.</p>}
    {last > 1 && <nav aria-label="Gönderim geçmişi sayfaları" className="flex gap-4 text-sm">
      {current > 1 && <Link className="underline" href={href(current - 1)}>Önceki</Link>}
      <span>{current} / {last}</span>{current < last && <Link className="underline" href={href(current + 1)}>Sonraki</Link>}
    </nav>}
  </section>;
}
