import * as XLSX from "xlsx";
import { businessForms, fieldHeader, type BusinessFormType, type BusinessFormValues } from "./business-forms";

export class BusinessSpreadsheetError extends Error {}

export function businessHeaders(formType: BusinessFormType) {
  return businessForms[formType].fields.map(fieldHeader);
}

function writeWorkbook(formType: BusinessFormType, records: BusinessFormValues[], example: boolean) {
  const fields = businessForms[formType].fields;
  const sheet = XLSX.utils.aoa_to_sheet([
    businessHeaders(formType),
    ...records.map(record => fields.map(field => record[field.key] ?? "")),
  ]);
  sheet["!cols"] = fields.map(field => ({ wch: field.width }));
  // Document numbers, phones and the other form fields are textual values.
  for (const [cell, value] of Object.entries(sheet)) {
    if (!cell.startsWith("!") && value.t === "s") value.z = "@";
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Veri");
  if (example) {
    const explanation = XLSX.utils.aoa_to_sheet([
      ["Alan", "Zorunluluk", "Beklenen biçim", "Örnek değer"],
      ...fields.map(field => [
        field.label, field.required ? "Zorunlu" : "Opsiyonel", field.format, field.example,
      ]),
    ]);
    explanation["!cols"] = [34, 20, 62, 45].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(workbook, explanation, "Açıklama");
  }
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
}

export function exampleBusinessWorkbook(formType: BusinessFormType) {
  const sample = Object.fromEntries(businessForms[formType].fields.map(field => [field.key, field.example]));
  return writeWorkbook(formType, [sample], true);
}

export function exportBusinessWorkbook(formType: BusinessFormType, rows: BusinessFormValues[]) {
  return writeWorkbook(formType, rows, false);
}

export function readBusinessWorkbook(buffer: Buffer, formType: BusinessFormType) {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer" });
  } catch {
    throw new BusinessSpreadsheetError("Excel dosyası okunamadı.");
  }
  const sheet = workbook.Sheets.Veri || workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new BusinessSpreadsheetError("Excel'de veri sayfası bulunamadı.");

  // Read actual populated cells, including data under a missing/extra header.
  // Formatting alone does not turn an otherwise empty column into a field.
  const grid = new Map<number, Map<number, string>>();
  let columnCount = 0;
  for (const [address, cell] of Object.entries(sheet)) {
    if (address.startsWith("!") || cell == null || cell.t === "z") continue;
    const value = XLSX.utils.format_cell(cell).normalize("NFC");
    if (!value.trim()) continue;
    const { r, c } = XLSX.utils.decode_cell(address);
    if (!grid.has(r)) grid.set(r, new Map());
    grid.get(r)!.set(c, r === 0 ? value.trim() : value);
    columnCount = Math.max(columnCount, c + 1);
  }

  const fields = businessForms[formType].fields;
  const expected = businessHeaders(formType);
  const actual = Array.from({ length: columnCount }, (_, index) => grid.get(0)?.get(index) || "");
  // Accept the exact previous short-form template without the newly added
  // optional city column. All other missing, extra or reordered headers fail.
  const legacyShort = formType === "SHORT" && actual.length === expected.length - 1 &&
    actual.every((header, index) => header === expected[index]);
  if (!legacyShort && (actual.length !== expected.length || expected.some((header, index) => actual[index] !== header))) {
    const missing = expected.filter(header => !actual.includes(header));
    const unexpected = actual.flatMap((header, index) =>
      !header ? [`Sütun ${index + 1} (boş başlık)`] : !expected.includes(header) ? [header] : []);
    const duplicate = [...new Set(actual.filter((header, index) => header && actual.indexOf(header) !== index))];
    const problems: string[] = [];
    if (missing.length) problems.push("Eksik sütunlar: " + missing.join(", "));
    if (unexpected.length) problems.push("Fazla veya geçersiz sütunlar: " + unexpected.join(", "));
    if (duplicate.length) problems.push("Tekrarlanan sütunlar: " + duplicate.join(", "));
    if (!problems.length) problems.push("Sütun sırası hatalı.");
    problems.push("Beklenen başlıklar ve sıra: " + expected.join(" | "));
    throw new BusinessSpreadsheetError(problems.join("\n"));
  }

  const rows = [...grid.entries()].filter(([row]) => row > 0).sort(([a], [b]) => a - b).map(([index, cells]) => ({
    rowNumber: index + 1,
    example: (cells.get(0) || "").trim().startsWith("ÖRNEK"),
    values: Object.fromEntries(fields.map((field, column) => [field.key, cells.get(column) || ""])) as BusinessFormValues,
  }));
  return { rows, mapping: fields.map((field, index) => ({ field: field.label, source: actual[index] || null, required: field.required })) };
}

export function parseBusinessWorkbook(buffer: Buffer, formType: BusinessFormType) {
  return readBusinessWorkbook(buffer, formType).rows;
}

type ExportContact = { phone: string | null; email: string | null; address: string | null; province: string | null; district: string | null };
export function businessExportValues(formType: BusinessFormType, agency: {
  companyName: string;
  documentNo: string | null;
  authorizedPerson: string | null;
  website: string | null;
  btkZone: string | null;
  sector: string | null;
  contacts: ExportContact[];
}): BusinessFormValues {
  const joined = (key: keyof ExportContact) => agency.contacts.map(contact => contact[key] ?? "").join("\n");
  return {
    companyName: agency.companyName, documentNo: agency.documentNo || "",
    authorizedPerson: agency.authorizedPerson || "", website: agency.website || "", btkZone: agency.btkZone || "",
    sector: agency.sector || "",
    phone: joined("phone"), email: joined("email"),
    address: formType === "SHORT"
      ? agency.contacts.map(c => [c.address, c.district].filter(Boolean).join(", ")).join("\n")
      : joined("address"),
    province: joined("province"), district: joined("district"),
  };
}
