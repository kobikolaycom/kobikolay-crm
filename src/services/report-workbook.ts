import * as XLSX from "xlsx";
import type { Prisma } from "@prisma/client";
import { emptyReportFilters, periodLabels, typeLabels, statusLabels, callStatusLabels, ReportInputError, type ReportFilters, type ReportKind } from "@/lib/report-params";
import { getDashboardStats, getOperationPage, getRepresentativeOptions, type OperationRow } from "./category-report";
import { getDashboardSummary, getDashboardStaff, dashboardStages, dashboardStageLabels } from "./dashboard-operations";
import { agencyFocusLabels, type AgencyFocus } from "@/lib/agency-list-params";

export const operationHeaders = ["Tür", "İşletme", "İçerik / Konu", "Şehir", "Kategori", "Durum", "Arama Detayı", "İşlem Yapan", "Temsilci", "Gönderici Hesabı", "Alıcı", "Tamamlama Notu", "Tarih"];
const cell = (value: string | null | undefined) => (value || "").slice(0, 32767); // Excel cell character limit; always write text, never formulas.
const date = (value: string) => new Date(value).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
function rowValues(row: OperationRow) {
  return [typeLabels[row.type], cell(row.companyName), cell(row.content), cell(row.province), cell(row.categoryName), statusLabels[row.status] || row.status,
    cell(row.callStatus ? callStatusLabels[row.callStatus] || row.callStatus : ""), cell(row.actorName), cell(row.representativeName), cell(row.sender), cell(row.recipient), cell(row.completionNote), date(row.createdAt)];
}

export async function createReportWorkbook(db: Prisma.TransactionClient, category: { id: string; name: string }, kind: ReportKind, filters: ReportFilters, expectedRows: number, now = new Date(), ownerId?: string, personalOwnerId = ownerId) {
  const applied = kind === "dashboard" ? emptyReportFilters : filters;
  const batchSize = 1000;
  const first = await getOperationPage(category.id, { ...applied, page: 1 }, db, batchSize, now, ownerId);
  if (first.total !== expectedRows) throw new ReportInputError("Rapor kayıt sayısı değişti. Ekranı yenileyip Excel'i tekrar hazırlayın.");
  const workbook = XLSX.utils.book_new();
  const stats = kind === "dashboard" ? await getDashboardStats(category.id, db, personalOwnerId) : null;
  const representative = applied.representativeId === "all" ? "Tümü" : applied.representativeId === "unassigned" ? "Atanmamış" :
    (await getRepresentativeOptions(category.id, db)).find(rep => rep.id === applied.representativeId)?.name || "Bu kategoride temsilci yok";
  const summaryRows: (string | number)[][] = [["Kategori", category.name], ["Kayıt tarihi filtresi", periodLabels[applied.period]], ["İşlem türü", typeLabels[applied.type]], ["Temsilci", representative], ["İşlem sayısı", first.total]];
  if (stats) summaryRows.push(["Toplam İşletme", stats.totalAgencies], ...(stats.activeConversations === undefined ? [] : [["Aktif Sohbetler", stats.activeConversations]]), ["Bekleyen Görev", stats.pendingTasks], ["Gönderilen Tanıtım", stats.sentPromotions], ["Yapılan Arama", stats.totalCalls]);
  if (kind === "dashboard") {
    const operational = await getDashboardSummary(category.id, db, now, ownerId, personalOwnerId);
    summaryRows.push(["Gün (Türkiye)",operational.day],["Bugün yeni kayıt",operational.newToday],
      ["Bugünkü aramalar",operational.callsToday],["Bugünkü olumlu görüşme",operational.positiveToday],
      ["Bugünkü e-posta (SMTP kabulü)",operational.sentToday],["Gecikmiş görev",operational.overdueTasks],
      ["Bugün bekleyen görev",operational.dueToday],["Bugün tamamlanan planlı görev",operational.completedToday],
      ["Bugün iptal edilen planlı görev",operational.cancelledToday],
      ["Kalan kategori kotası",operational.categoryRemaining],["İşlem görme oranı (%)",operational.totalAgencies?Math.round(operational.worked/operational.totalAgencies*1000)/10:0],
      ...Object.entries(operational.priority).map(([focus,count])=>["Firma: "+agencyFocusLabels[focus as AgencyFocus],count]),
      ...dashboardStages.map(stage=>["Satış aşaması: "+dashboardStageLabels[stage],operational.stages[stage]]));
  }
  const summary = XLSX.utils.aoa_to_sheet(summaryRows);
  summary["!cols"] = [{ wch: 28 }, { wch: 45 }];
  let sheet = XLSX.utils.aoa_to_sheet([operationHeaders]);
  let sheetNumber = 1;
  let sheetRows = 0;
  let written = 0;
  function finishSheet() {
    sheet["!cols"] = operationHeaders.map((_, i) => ({ wch: i === 1 ? 34 : i === 2 || i === 11 ? 65 : i === 4 || i === 9 || i === 10 ? 30 : 21 }));
    sheet["!autofilter"] = { ref: sheet["!ref"]! };
    XLSX.utils.book_append_sheet(workbook, sheet, sheetNumber === 1 ? "İşlemler" : `İşlemler ${sheetNumber}`);
  }
  function append(rows: OperationRow[]) {
    if (rows.some(row => row.categoryId !== category.id)) throw new Error("Kategori dışı kayıt reddedildi.");
    let offset = 0;
    while (offset < rows.length) {
      if (sheetRows === 1_048_575) { finishSheet(); sheetNumber++; sheetRows = 0; sheet = XLSX.utils.aoa_to_sheet([operationHeaders]); }
      const chunk = rows.slice(offset, offset + 1_048_575 - sheetRows);
      XLSX.utils.sheet_add_aoa(sheet, chunk.map(rowValues), { origin: -1 });
      written += chunk.length; sheetRows += chunk.length; offset += chunk.length;
    }
  }
  append(first.rows);
  for (let page = 2; page <= first.totalPages; page++) {
    const part = await getOperationPage(category.id, { ...applied, page }, db, batchSize, now, ownerId);
    if (part.total !== first.total || part.page !== page) throw new Error("Rapor sayfalama doğrulaması başarısız.");
    append(part.rows);
  }
  if (written !== expectedRows) throw new Error("Excel satır sayısı doğrulanamadı.");
  finishSheet();
  XLSX.utils.book_append_sheet(workbook, summary, "Özet");
  if (kind === "dashboard") {
    const staff = await getDashboardStaff(category.id,db,now,ownerId);
    const team = XLSX.utils.aoa_to_sheet([["Personel","Bugünkü arama","Bugünkü mail","Bugünkü olumlu","Açık görev"],...staff.map(p=>[cell(p.name),p.calls,p.sent,p.positive,p.pending])]);
    team["!cols"]=[{wch:32},{wch:20},{wch:20},{wch:20},{wch:18}];
    XLSX.utils.book_append_sheet(workbook,team,"Bugünkü Ekip");
  }
  const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "buffer", compression: true }) as Buffer;
  return { bytes: new Uint8Array(bytes), rowCount: written };
}
