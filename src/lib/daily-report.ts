import { escapeHtml } from "./utils";

export type DailyReportCategory = {
  name: string;
  calls: number;
  newBusinesses: number;
  sent: number;
  positive: number;
  staff: {
    name: string;
    calls: number;
    sent: number;
    contacts: { company: string; result: string; note?: string }[];
  }[];
  attention: { waiting: string[]; bounced: string[]; limits: string[] };
  periodic?: {
    opened: number; clicked: number; demoClicked: number; tasksCreated: number; tasksCompleted: number; notes: number;
    previous: { calls: number; sent: number; newBusinesses: number; tasksCompleted: number; opened: number; clicked: number; demoClicked: number };
    hotLeads: string[]; overdue: string[];
  };
};
export type ReportPeriod = "daily" | "weekly" | "monthly";
export type DailyReport = { dateLabel: string; categories: DailyReportCategory[]; period?: ReportPeriod };

const format = new Intl.NumberFormat("tr-TR");
const oneLine = (text: string) => text.replace(/\s+/gu, " ").trim();
const htmlText = (text: string) => escapeHtml(oneLine(text));
const heading = "margin:0;color:#152d48;font-size:16px;line-height:23px;font-weight:700";
const muted = "margin:0;color:#4b6074;font-size:13px;line-height:20px";
const padding = "padding:16px 20px";
const topBorder = "border-top:1px solid #e0e7ed";
const categoriesAttention = [
  ["waiting", "Yanıt bekleyen önemli görüşmeler"],
  ["bounced", "Geri dönen adresler"],
  ["limits", "Günlük mail limiti dolanlar"],
] as const;

function shortNote(value = "") {
  const note = Array.from(oneLine(value));
  return note.length > 80 ? note.slice(0, 79).join("").trimEnd() + "…" : note.join("");
}

function renderCategory(category: DailyReportCategory, period: ReportPeriod) {
  const idleMessage = period === "daily" ? "Bugün işlem yok" : "Bu dönemde işlem yok";
  const metrics = [
    [category.calls, "görüşme"], [category.newBusinesses, "yeni kayıt"],
    [category.sent, "mail"], [category.positive, "olumlu"],
  ] as const;
  const summary = metrics.map(([value, label]) => format.format(value) + " " + label).join(" · ");
  const text = [oneLine(category.name), summary];

  text.push("", "Personel");
  const staffBlocks = category.staff.map((person, index) => {
    const active = person.calls || person.sent;
    const activity = active ? format.format(person.calls) + " görüşme · " + format.format(person.sent) + " mail" : idleMessage;
    text.push(oneLine(person.name), activity);
    const contacts = person.contacts.slice(0, 10);
    const items = contacts.map(contact => {
      const label = [oneLine(contact.company), oneLine(contact.result)].filter(Boolean).join(" — ");
      const note = shortNote(contact.note);
      text.push("  " + label + (note ? "\n    " + note : ""));
      return `<li style="margin:5px 0;color:#253f56">${escapeHtml(label)}${note ? `<div style="${muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(note)}</div>` : ""}</li>`;
    }).join("");
    const remaining = Math.max(person.calls, person.contacts.length) - contacts.length;
    const more = remaining > 0 ? "+" + format.format(remaining) + " diğer" : "";
    if (more) text.push("  " + more);
    return `<div style="${index ? topBorder + ";padding-top:12px;margin-top:12px" : ""}">
      <p style="margin:0;font-size:15px;line-height:22px;font-weight:700;color:#20394f">${htmlText(person.name)}</p>
      <p style="${muted}">${activity}</p>
      ${items ? `<ul style="margin:6px 0 0;padding:0 0 0 17px;font-size:14px;line-height:20px">${items}</ul>` : ""}
      ${more ? `<p style="${muted};margin-top:5px">${more}</p>` : ""}</div>`;
  });
  if (!staffBlocks.length) {
    const message = category.calls || category.sent ? "Personel bazında kayıt yok." : idleMessage;
    text.push(message);
    staffBlocks.push(`<p style="${muted}">${message}</p>`);
  }

  text.push("", "Dikkat gerekenler");
  const attentionEntries: [string, string[]][] = categoriesAttention.map(([key, label]) => [
    key === "limits" && period !== "daily" ? "Kategori günlük limiti dolan günler" : label,
    category.attention[key],
  ]);
  if (category.periodic) attentionEntries.push(["Bağlantı tıklaması kaydedilen işletmeler (doğrulanmamış)", category.periodic.hotLeads], ["Geciken görevler", category.periodic.overdue]);
  const attention = attentionEntries.map(([label, entries]) => {
    const items = entries.slice(0, 5).map(oneLine).filter(Boolean);
    text.push(label, ...(items.length ? items.map(item => "  " + item) : ["  Yok"]));
    const values = items.length ? `<ul style="margin:3px 0 0;padding-left:17px">${items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : '<span style="color:#566a79">Yok</span>';
    return `<div style="margin-top:10px;font-size:13px;line-height:20px;color:#334a5f"><strong>${label}</strong>${items.length ? values : " · " + values}</div>`;
  }).join("");

  let comparison = "";
  if (category.periodic) {
    const p = category.periodic;
    const extra = `${format.format(p.opened)} açılan mail · ${format.format(p.clicked)} mailde ilk bağlantı tıklaması · ${format.format(p.demoClicked)} yeni demo tıklaması (tekil acente) · ${format.format(p.tasksCreated)} yeni görev · ${format.format(p.tasksCompleted)} tamamlanan görev · ${format.format(p.notes)} not`;
    const rows = [
      ["Görüşme", category.calls, p.previous.calls], ["Mail", category.sent, p.previous.sent],
      ["Açılan mail", p.opened, p.previous.opened], ["Bağlantısı tıklanan mail", p.clicked, p.previous.clicked],
      ["İlk demo tıklaması (acente)", p.demoClicked, p.previous.demoClicked], ["Yeni kayıt", category.newBusinesses, p.previous.newBusinesses],
      ["Tamamlanan görev", p.tasksCompleted, p.previous.tasksCompleted],
    ] as const;
    const engagementNote = "Açılma ve tıklamalar kayıt tarihine göre, gönderimden bağımsız sayılır. Demo sayısı, ilk kayıt tarihi bu dönemde olan tekil acentelerdir. Güvenlik taramaları olabilir; doğrulanmış demo talebi değildir.";
    text.push("", extra, engagementNote, "Önceki dönem → Bu dönem", ...rows.map(([label, current, previous]) => `${label}: ${format.format(previous)} → ${format.format(current)}`));
    comparison = `<tr><td style="${padding};${topBorder}"><h3 style="${heading}">Dönem karşılaştırması</h3>
      <p style="${muted};margin-top:5px">${extra}</p>
      <p style="${muted};margin-top:5px">${engagementNote}</p>
      <p style="${muted};margin-top:8px">Önceki dönem → Bu dönem</p>${rows.map(([label, current, previous]) => `<p style="${muted}">${label}: <strong>${format.format(previous)} → ${format.format(current)}</strong></p>`).join("")}</td></tr>`;
  }

  const html = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed;border:1px solid #d6e0e8;border-collapse:separate;border-spacing:0;border-radius:12px;background:#fff">
    <tr><td style="${padding}"><h2 style="margin:0;font-size:20px;line-height:26px;color:#183d59">${htmlText(category.name)}</h2>
      <p style="margin:5px 0 0;color:#3f5364;font-size:14px;line-height:21px">${summary}</p></td></tr>
    <tr><td style="${padding};${topBorder}"><h3 style="${heading};margin-bottom:10px">Personel</h3>${staffBlocks.join("")}</td></tr>
    <tr><td style="${padding};${topBorder}"><h3 style="${heading}">Dikkat gerekenler</h3>${attention}</td></tr>
    ${comparison}
  </table>`;
  return { html, text: text.join("\n") };
}

export function renderDailyReport(report: DailyReport) {
  const period = report.period ?? "daily";
  const title = { daily: "Günlük Rapor", weekly: "Haftalık Rapor", monthly: "Aylık Rapor" }[period];
  const date = oneLine(report.dateLabel);
  const calls = report.categories.reduce((total, item) => total + item.calls, 0);
  const sent = report.categories.reduce((total, item) => total + item.sent, 0);
  const subject = `${title} – ${date} | ${format.format(calls)} görüşme, ${format.format(sent)} mail`;
  const sections = report.categories.map(category => renderCategory(category, period));
  const emptyDay = !report.categories.some(item => item.calls || item.newBusinesses || item.sent || item.positive || item.periodic?.opened || item.periodic?.clicked || item.periodic?.demoClicked || item.periodic?.tasksCreated || item.periodic?.tasksCompleted || item.periodic?.notes);
  const message = emptyDay ? (period === "daily" ? "Bugün işlem yok" : "Bu dönemde işlem yok") : "";
  const text = [title, date, message, ...sections.map(item => item.text)].filter(Boolean).join("\n\n");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
  <body style="margin:0;padding:0;background:#ffffff;color:#20394f;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse"><tr><td align="center" style="padding:16px 10px">
      <!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
      <table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;table-layout:fixed;border-collapse:collapse;text-align:left;overflow-wrap:anywhere;word-wrap:break-word">
        <tr><td style="padding:10px 20px 18px;background:#ffffff;border-bottom:1px solid #c8d3dc">
          <p style="margin:0 0 14px;color:#456073;font-size:13px;font-weight:700">KobiKolay CRM</p>
          <h1 style="margin:0;color:#152d48;font-size:28px;line-height:34px">${title}</h1>
          <p style="margin:4px 0 0;color:#4b6074;font-size:14px;line-height:21px">${escapeHtml(date)}</p></td></tr>
        ${message ? `<tr><td style="${padding};font-size:15px">${message}</td></tr>` : ""}
        ${sections.map(item => `<tr><td style="padding-top:14px">${item.html}</td></tr>`).join("")}
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr></table>
  </body></html>`;
  return { subject, html, text };
}

export function exampleDailyReport(dateLabel: string, period: ReportPeriod = "daily"): DailyReport {
  const report: DailyReport = { dateLabel, categories: [
    { name: "Örnek Seyahat Acenteleri", calls: 2, newBusinesses: 1, sent: 4, positive: 1,
      staff: [
        { name: "Örnek Temsilci A", calls: 2, sent: 4, contacts: [
          { company: "Örnek Tur Ofisi", result: "Olumlu görüşme", note: "Teklif için dönüş bekleniyor." },
          { company: "Örnek Bilet Acentesi", result: "Ulaşılamadı" },
        ] },
      ],
      attention: { waiting: ["Örnek Tur Ofisi"], bounced: ["iletisim@ornek-acente.invalid"], limits: [] } },
    { name: "Örnek Oteller", calls: 0, newBusinesses: 0, sent: 0, positive: 0,
      staff: [{ name: "Örnek Temsilci B", calls: 0, sent: 0, contacts: [] }],
      attention: { waiting: [], bounced: [], limits: [] } },
  ] };
  if (period !== "daily") {
    report.period = period;
    report.categories.forEach((category, index) => {
      category.periodic = {
        opened: index ? 0 : 2, clicked: index ? 0 : 1, demoClicked: index ? 0 : 1, tasksCreated: index ? 0 : 2, tasksCompleted: index ? 0 : 1, notes: index ? 0 : 1,
        previous: { calls: index ? 0 : 1, sent: index ? 0 : 3, newBusinesses: 0, tasksCompleted: 0, opened: index ? 0 : 1, clicked: 0, demoClicked: 0 },
        hotLeads: index ? [] : ["Örnek Tur Ofisi"], overdue: index ? [] : ["Örnek Tur Ofisi — Teklif takibi"],
      };
    });
  }
  return report;
}
