import type { ImportStagingPreview } from "./workbook-parse";
import { parseCsvFinancial, parseSpreadsheetMatrix } from "./workbook-parse";

export function readFinancialFileBytes(name: string, bytes: Buffer): ImportStagingPreview {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv")) return parseCsvFinancial(bytes.toString("utf8"), name);
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const XLSX = require("xlsx") as typeof import("xlsx");
    const book = XLSX.read(bytes, { type: "buffer", cellDates: false });
    const sheetName = book.SheetNames[0];
    if (!sheetName) return { sourceName: name, sourceKind: lower.endsWith(".xls") ? "xls" : "xlsx", periodLabels: [], rows: [] };
    const sheet = book.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as string[][];
    const normalized = matrix.map((row) => row.map((cell) => String(cell ?? "").trim()));
    return parseSpreadsheetMatrix(normalized, name, lower.endsWith(".xls") ? "xls" : "xlsx");
  }
  return { sourceName: name, sourceKind: "unknown", periodLabels: [], rows: [] };
}