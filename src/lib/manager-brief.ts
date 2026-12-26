import { escapeHtml } from "./utils";

export type ManagerBrief = {
  mail: {
    attempted: number; accepted: number; bounced: number; rejected: number;
    uncertain: number; untracked: number; opened: number; clicked: number;
  };
  total: number;
  completed: number;
  cancelled: number;
  assignments: {
    creator: string; assignee: string; content: string;
    status: "PENDING" | "COMPLETED" | "CANCELLED";
  }[];
  backlog: { assignee: string; pending: number; overdue: number }[];
};

const number = new Intl.NumberFormat("tr-TR").format;
const clean = (s: string) => s.replace(/\s+/gu, " ").trim();
const states = { PENDING: "Açık", COMPLETED: "Tamamlandı", CANCELLED: "İptal edildi" };

function campaign(m: ManagerBrief["mail"], when: string) {
  if (!m.attempted) return `${when} Acente Muhasebe tanıtım e-postası göndermedik.`;
  const lines = [
    `${when} ${number(m.attempted)} acenteye Acente Muhasebe tanıtım e-postası ` +
      (m.rejected || m.uncertain ? "göndermeyi denedik." : "gönderdik."),
    `E-posta sunucusu ${number(m.accepted)} acente için gönderimi kabul etti.`,
  ];
  if (m.bounced) lines.push(`${number(m.bounced)} e-posta geri döndü.`);
  if (m.rejected) lines.push(`${number(m.rejected)} gönderim reddedildi.`);
  if (m.uncertain) lines.push(`${number(m.uncertain)} gönderimin sonucu henüz doğrulanamadı.`);
  if (m.accepted && (m.untracked === 0 || m.opened || m.clicked)) {
    lines.push(m.opened ? `${number(m.opened)} acente e-postayı açtı.` : "Henüz açılma kaydedilmedi.");
    lines.push(m.clicked ? `${number(m.clicked)} acente demo formuna tıkladı.` : "Demo formuna henüz tıklanmadı.");
  }
  if (m.untracked) lines.push(`${number(m.untracked)} gönderim için açılma ve demo tıklaması ölçülemiyor.`);
  return lines.join(" ");
}

export function renderManagerBrief(data: ManagerBrief, dateLabel: string, today: boolean, sample = false) {
  const { mail, total, completed, cancelled, assignments, backlog } = data;
  const when = today ? "Bugün" : dateLabel + " günü";
  const outstanding = backlog.reduce((n, item) => n + item.pending, 0);
  const late = backlog.reduce((n, item) => n + item.overdue, 0);
  const highlights = [];
  if (mail.clicked) highlights.push(`${number(mail.clicked)} acente demo formuna tıkladı`);
  if (late) highlights.push(`${number(late)} görev gecikti`);
  if (!highlights.length && total) highlights.push(`${number(total)} yeni görev`);
  if (!highlights.length && outstanding) highlights.push(`${number(outstanding)} görev bekliyor`);
  const subject = dateLabel + " | " + (highlights.join(", ") || "Günlük ekip özeti");
  const parts = ["Murat Bey, Onur Bey merhabalar,", campaign(mail, when)];

  if (total) {
    const status = [];
    if (completed) status.push(`${number(completed)} görev tamamlandı`);
    if (cancelled) status.push(`${number(cancelled)} görev iptal edildi`);
    const open = total - completed - cancelled;
    if (open) status.push(`${number(open)} görev açık`);
    parts.push(`${when} ekip içinde ${number(total)} görev atandı. ${status.join(", ")}.`);
    for (const task of assignments) {
      const chars = Array.from(clean(task.content));
      const note = chars.length > 200 ? chars.slice(0, 199).join("").trimEnd() + "…" : chars.join("");
      parts.push(`${clean(task.creator)} → ${clean(task.assignee)} · ${states[task.status]}\n${note || "Görev açıklaması girilmedi."}`);
    }
    if (total > assignments.length)
      parts.push(`Diğer ${number(total - assignments.length)} görevin ayrıntılarını CRM’de görebilirsiniz.`);
  } else {
    parts.push(`${when} ekip içinde yeni görev ataması olmadı.`);
  }

  if (outstanding) {
    const summary = [late === outstanding
      ? `Önceki günlerden kalan ${number(outstanding)} açık görevin tamamının süresi geçti.`
      : `Önceki günlerden ${number(outstanding)} görev açık kaldı.` +
        (late ? ` Bunlardan ${number(late)} tanesinin süresi geçti.` : " Süresi geçen görev yok.")];
    for (const item of backlog) {
      summary.push(`• ${clean(item.assignee)} · ${number(item.pending)} açık görev` +
        (item.overdue ? `, ${number(item.overdue)} gecikmiş` : ""));
    }
    parts.push(summary.join("\n"));
    parts.push("Tamamladığınız görevleri CRM’de kapatmanızı rica ederim. " +
      (late ? "Bekleyen işlerde önce süresi geçen görevleri ele alalım." : "Kalan işler için bir sonraki adımı planlayalım."));
  } else {
    parts.push("Önceki günlerden açık görev kalmadı.");
  }
  parts.push((today ? "İyi akşamlar," : "İyi çalışmalar,") + "\nKobi Kolay CRM Asistanı");
  if (sample) parts.push("Bu testteki sayılar ve görevler örnektir.");
  const text = parts.join("\n\n");
  const html = '<div lang="tr" style="max-width:620px;font:16px/1.55 Arial,sans-serif;color:#152d48;overflow-wrap:anywhere">' +
    parts.map(part => '<p style="margin:0 0 16px">' + escapeHtml(part).replace(/\n/g, "<br>") + "</p>").join("") + "</div>";
  return { subject, text, html };
}

export function sampleManagerBrief(): ManagerBrief {
  return {
    mail: { attempted: 120, accepted: 117, bounced: 3, rejected: 0, uncertain: 0, untracked: 0, opened: 42, clicked: 8 },
    total: 2, completed: 1, cancelled: 0,
    assignments: [
      { creator: "Deniz", assignee: "Ece", status: "PENDING",
        content: "Demo formuna tıklayan 8 acenteyi arayıp görüşme sonuçlarını CRM’ye kaydedelim." },
      { creator: "Ece", assignee: "Deniz", status: "COMPLETED",
        content: "Geri dönen 3 e-postanın alıcı adresleri kontrol edildi." },
    ],
    backlog: [{ assignee: "Ece", pending: 3, overdue: 1 }, { assignee: "Deniz", pending: 2, overdue: 1 }],
  };
}
