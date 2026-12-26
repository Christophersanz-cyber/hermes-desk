/** CSV and spreadsheet import helpers (no Electron deps). */

export type ImportStagingRow = {
  rowIndex: number;
  label: string;
  values: number[];
};

export type ImportStagingPreview = {
  sourceName: string;
  sourceKind: "csv" | "xlsx" | "xls" | "pdf" | "unknown";
  periodLabels: string[];
  rows: ImportStagingRow[];
  pdfStatus?: "text" | "ocr" | "needs_ocr";
  pdfTextSample?: string;
  rawText?: string;
  ocrConfidence?: number | null;
  ocrPages?: number[];
  handwritten?: boolean;
  heldFigures?: Array<{ label: string; amount: number; reason: string; confidence: "low" | "medium" }>;
  reviewNote?: string;
};

const LABEL_ALIASES: Record<string, string> = {
  sales: "revenue",
  "total revenue": "revenue",
  "net sales": "revenue",
  "total sales": "revenue",
  "gross sales": "revenue",
  revenue: "revenue",
  "cost of goods sold": "cogs",
  "cost of sales": "cogs",
  "cost of goods": "cogs",
  cogs: "cogs",
  "gross profit": "gross_profit",
  "gross margin": "gross_profit",
  "operating expenses": "operating_expenses",
  "operating expense": "operating_expenses",
  "total operating expenses": "operating_expenses",
  opex: "operating_expenses",
  "sg&a": "operating_expenses",
  sga: "operating_expenses",
  ebitda: "ebitda",
  "adjusted ebitda": "ebitda",
  depreciation: "depreciation",
  "depreciation & amortization": "depreciation",
  "depreciation and amortization": "depreciation",
  "d&a": "depreciation",
  interest: "interest",
  "interest expense": "interest",
  taxes: "taxes",
  "income taxes": "taxes",
  "income tax": "taxes",
  "net income": "net_income",
  "net profit": "net_income",
  "owner compensation": "owner_compensation",
  "owner comp": "owner_compensation",
  "officer compensation": "owner_compensation",
  cash: "cash",
  "cash and cash equivalents": "cash",
  "current assets": "current_assets",
  "total current assets": "current_assets",
  "current liabilities": "current_liabilities",
  "total current liabilities": "current_liabilities",
  "working capital": "working_capital",
  "total debt": "total_debt",
  "long term debt": "total_debt",
  "long-term debt": "total_debt",
  "cash from operations": "cfo",
  "cash from operating activities": "cfo",
  "net cash from operations": "cfo",
  capex: "capex",
  "capital expenditures": "capex",
  "capital expenditure": "capex",
  "free cash flow": "fcf",
  principal: "principal",
  "scheduled principal": "principal",
  "scheduled interest": "interest",
  "total debt service": "total_debt_service",
  "debt service": "total_debt_service",
};

const PERIOD_HEADER = /^(?:(?:fy|cy)\s*)?(?:19|20)\d{2}(?:\s*(?:a|e|p|actual|budget|forecast))?$|^(?:ttm|ltm|ytd|ntm)(?:\s*(?:fy\s*)?(?:19|20)\d{2})?$|^(?:q[1-4]\s+)?(?:fy\s*)?(?:19|20)\d{2}$|^(?:year|period|fy)\s*(?:ended\s*)?(?:19|20)\d{2}$|^(?:twelve months|trailing twelve months|year ended).*(?:19|20)\d{2}$/i;

export function looksLikePeriodHeader(value: string): boolean {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) return false;
  if (PERIOD_HEADER.test(text)) return true;
  if (/\b(?:19|20)\d{2}\b/.test(text) && /\b(?:fy|year|ended|ttm|ltm|ytd|q[1-4]|period)\b/i.test(text)) return true;
  if (/^(?:19|20)\d{2}$/.test(text)) return true;
  return false;
}

export function detectPeriodHeaders(cells: string[]): string[] {
  const labels: string[] = [];
  for (const cell of cells) {
    const text = cell.trim();
    if (!text) continue;
    if (looksLikePeriodHeader(text)) labels.push(text.replace(/\s+/g, " "));
  }
  return labels;
}

export function normalizeImportLabel(label: string): string {
  const key = label.trim().toLowerCase().replace(/\s+/g, " ");
  return LABEL_ALIASES[key] ?? key.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export function detectStatementFromLabel(label: string): "income" | "balance" | "cashflow" | "debt" | "addbacks" {
  const key = normalizeImportLabel(label);
  const text = label.trim().toLowerCase();
  if (["cash", "current_assets", "current_liabilities", "working_capital", "total_debt"].includes(key)
    || /\b(asset|liabilit|equity|receivable|payable|inventory|balance sheet)\b/.test(text)) {
    return "balance";
  }
  if (["cfo", "capex", "fcf"].includes(key) || /\b(cash flow|cash from|capex|free cash)\b/.test(text)) {
    return "cashflow";
  }
  if (["principal", "total_debt_service"].includes(key) || /\b(debt service|scheduled principal)\b/.test(text)) {
    return "debt";
  }
  if (/\b(add[- ]?backs?|sde|seller.?s discretionary)\b/.test(text)) return "addbacks";
  return "income";
}

function parseMoneyCell(text: string, ocr = false): number | null {
  let cleaned = text.trim().replace(/[$,]/g, "").replace(/\(([^)]+)\)/, "-$1");
  if (ocr) cleaned = cleaned.replace(/^(\d{1,3})\.(\d{3})$/, "$1$2");
  if (!cleaned || cleaned === "-" || /^n\/?a$/i.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function findHeaderRow(matrix: string[][]): { index: number; periodLabels: string[]; startCol: number } {
  const scan = Math.min(matrix.length, 12);
  for (let r = 0; r < scan; r += 1) {
    const row = matrix[r] ?? [];
    const detected = detectPeriodHeaders(row);
    if (detected.length >= 1) {
      const startCol = row.findIndex((cell) => looksLikePeriodHeader(cell));
      return { index: r, periodLabels: detected, startCol: startCol >= 0 ? startCol : 1 };
    }
  }
  const header = matrix[0] ?? [];
  const periodLabels: string[] = [];
  for (let col = 1; col < header.length; col += 1) {
    const label = header[col]?.trim();
    if (label) periodLabels.push(label);
  }
  return { index: 0, periodLabels, startCol: 1 };
}

export function parseCsvFinancial(text: string, sourceName = "import.csv"): ImportStagingPreview {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) {
    return { sourceName, sourceKind: "csv", periodLabels: [], rows: [], rawText: text };
  }
  const delimiter = lines[0]!.includes("\t") ? "\t" : ",";
  const matrix = lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));
  return { ...matrixToStaging(matrix, sourceName, "csv"), rawText: text.slice(0, 20_000) };
}

function matrixToStaging(matrix: string[][], sourceName: string, kind: ImportStagingPreview["sourceKind"]): ImportStagingPreview {
  if (!matrix.length) return { sourceName, sourceKind: kind, periodLabels: [], rows: [] };
  const header = findHeaderRow(matrix);
  const periodLabels = header.periodLabels;
  const rows: ImportStagingRow[] = [];
  for (let r = header.index + 1; r < matrix.length; r += 1) {
    const line = matrix[r] ?? [];
    const label = (line[0] ?? "").trim() || (line.find((cell) => cell && !parseMoneyCell(cell) && !looksLikePeriodHeader(cell)) ?? "").trim();
    if (!label || looksLikePeriodHeader(label)) continue;
    const values: number[] = [];
    const valueStart = header.startCol > 0 ? header.startCol : 1;
    for (let c = valueStart; c < Math.max(line.length, valueStart + periodLabels.length); c += 1) {
      if (periodLabels.length && values.length >= periodLabels.length) break;
      values.push(parseMoneyCell(line[c] ?? "") ?? 0);
    }
    while (values.length < periodLabels.length) values.push(0);
    if (!periodLabels.length && values.every((value) => value === 0) && line.length <= 1) continue;
    rows.push({ rowIndex: r, label, values });
  }
  const rawText = matrix.map((row) => row.join("\t")).join("\n").slice(0, 20_000);
  return { sourceName, sourceKind: kind, periodLabels, rows, rawText };
}

export function parseSpreadsheetMatrix(matrix: string[][], sourceName: string, kind: "xlsx" | "xls"): ImportStagingPreview {
  return matrixToStaging(matrix, sourceName, kind);
}

export function applyImportMapping(
  preview: ImportStagingPreview,
  mappings: Array<{ rowIndex: number; lineKey: string; enabled: boolean; statement?: string }>,
): { lineKey: string; values: number[]; statement: "income" | "balance" | "cashflow" | "debt" | "addbacks" }[] {
  const out: { lineKey: string; values: number[]; statement: "income" | "balance" | "cashflow" | "debt" | "addbacks" }[] = [];
  for (const map of mappings) {
    if (!map.enabled || !map.lineKey.trim()) continue;
    const row = preview.rows.find((item) => item.rowIndex === map.rowIndex);
    if (!row) continue;
    const statement = (map.statement as "income" | "balance" | "cashflow" | "debt" | "addbacks" | undefined)
      ?? detectStatementFromLabel(row.label);
    out.push({ lineKey: map.lineKey.trim(), values: [...row.values], statement });
  }
  return out;
}

export function suggestImportMappings(preview: ImportStagingPreview): Array<{ rowIndex: number; lineKey: string; enabled: boolean; statement: "income" | "balance" | "cashflow" | "debt" | "addbacks" }> {
  return preview.rows.map((row) => ({
    rowIndex: row.rowIndex,
    lineKey: normalizeImportLabel(row.label),
    enabled: Boolean(normalizeImportLabel(row.label)),
    statement: detectStatementFromLabel(row.label),
  }));
}

function periodLabelsFromPdfLines(lines: string[]): string[] {
  for (const line of lines.slice(0, 20)) {
    const tokens = line.split(/\s{2,}|\t+|\s+\|\s+/).map((part) => part.trim()).filter(Boolean);
    const detected = detectPeriodHeaders(tokens.length > 1 ? tokens : line.split(/\s+/));
    if (detected.length >= 2) return detected;
    const inline = [...line.matchAll(/\b(?:FY\s*)?(?:19|20)\d{2}\b|\b(?:TTM|LTM|YTD|NTM)(?:\s*(?:FY\s*)?(?:19|20)\d{2})?\b/gi)].map((match) => match[0]!.replace(/\s+/g, " "));
    if (inline.length >= 2) return inline;
  }
  return [];
}

/** Heuristic: extract numeric rows from PDF text lines. OCR text also accepts lost commas and dot leaders. */
export function parsePdfFinancialText(text: string, sourceName: string, options: { ocr?: boolean } = {}): ImportStagingPreview {
  const ocr = Boolean(options.ocr);
  const trimmed = (ocr ? text.replace(/\b(\d{1,3})\.(\d{3})(?![\d.,])/g, "$1,$2") : text).trim();
  if (!trimmed || trimmed.length < 40) {
    return { sourceName, sourceKind: "pdf", periodLabels: [], rows: [], pdfStatus: "needs_ocr", pdfTextSample: trimmed.slice(0, 400), rawText: trimmed };
  }
  const lines = trimmed.split(/\r?\n/).map((line) => line.replace(/[.·…]{2,}/g, " ").trim()).filter(Boolean);
  const detectedPeriods = periodLabelsFromPdfLines(lines);
  const rows: ImportStagingRow[] = [];
  let rowIndex = 0;
  let maxValues = 0;
  for (const line of lines) {
    if (detectPeriodHeaders(line.split(/\s{2,}|\t+/)).length >= 2) continue;
    const match = line.match(/^(.+?)\s+([\d,$().-]+\s+){1,}[\d,$().-]+$/);
    if (!match) continue;
    const label = match[1]?.trim() ?? "";
    const numbers = [...line.matchAll(/-?\$?[\d,]+(?:\.\d+)?|\([\d,]+\.?\d*\)/g)].map((m) => parseMoneyCell(m[0] ?? "", ocr) ?? 0);
    if (label && numbers.length >= 1 && !looksLikePeriodHeader(label)) {
      maxValues = Math.max(maxValues, numbers.length);
      rows.push({ rowIndex: rowIndex += 1, label, values: numbers });
    }
  }
  const periodLabels = detectedPeriods.length
    ? detectedPeriods
    : (rows[0] ? Array.from({ length: rows[0].values.length }, (_, index) => `Period ${index + 1}`) : []);
  const aligned = rows.map((row) => {
    const values = [...row.values];
    while (values.length < periodLabels.length) values.push(0);
    return { ...row, values: values.slice(0, Math.max(periodLabels.length, values.length)) };
  });
  void maxValues;
  const pdfStatus = aligned.length ? (ocr ? "ocr" : "text") : (ocr && trimmed.length >= 40 ? "ocr" : "needs_ocr");
  return {
    sourceName,
    sourceKind: "pdf",
    periodLabels,
    rows: aligned,
    pdfStatus,
    pdfTextSample: trimmed.slice(0, 600),
    rawText: trimmed.slice(0, 20_000),
  };
}
