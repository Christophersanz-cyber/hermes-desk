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
  pdfStatus?: "text" | "needs_ocr";
  pdfTextSample?: string;
};

const LABEL_ALIASES: Record<string, string> = {
  sales: "revenue",
  "total revenue": "revenue",
  revenue: "revenue",
  "cost of goods sold": "cogs",
  cogs: "cogs",
  "gross profit": "gross_profit",
  "operating expenses": "operating_expenses",
  opex: "operating_expenses",
  ebitda: "ebitda",
  "net income": "net_income",
  "owner compensation": "owner_compensation",
  "owner comp": "owner_compensation",
};

export function normalizeImportLabel(label: string): string {
  const key = label.trim().toLowerCase().replace(/\s+/g, " ");
  return LABEL_ALIASES[key] ?? key.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function parseMoneyCell(text: string): number | null {
  const cleaned = text.trim().replace(/[$,]/g, "").replace(/\(([^)]+)\)/, "-$1");
  if (!cleaned || cleaned === "-" || /^n\/?a$/i.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function parseCsvFinancial(text: string, sourceName = "import.csv"): ImportStagingPreview {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) {
    return { sourceName, sourceKind: "csv", periodLabels: [], rows: [] };
  }
  const delimiter = lines[0]!.includes("\t") ? "\t" : ",";
  const matrix = lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));
  return matrixToStaging(matrix, sourceName, "csv");
}

function matrixToStaging(matrix: string[][], sourceName: string, kind: ImportStagingPreview["sourceKind"]): ImportStagingPreview {
  if (!matrix.length) return { sourceName, sourceKind: kind, periodLabels: [], rows: [] };
  const header = matrix[0] ?? [];
  const periodLabels: string[] = [];
  for (let col = 1; col < header.length; col += 1) {
    const label = header[col]?.trim();
    if (label) periodLabels.push(label);
  }
  const rows: ImportStagingRow[] = [];
  for (let r = 1; r < matrix.length; r += 1) {
    const line = matrix[r] ?? [];
    const label = line[0]?.trim() ?? "";
    if (!label) continue;
    const values: number[] = [];
    for (let c = 1; c < line.length; c += 1) {
      values.push(parseMoneyCell(line[c] ?? "") ?? 0);
    }
    while (values.length < periodLabels.length) values.push(0);
    rows.push({ rowIndex: r, label, values });
  }
  return { sourceName, sourceKind: kind, periodLabels, rows };
}

export function parseSpreadsheetMatrix(matrix: string[][], sourceName: string, kind: "xlsx" | "xls"): ImportStagingPreview {
  return matrixToStaging(matrix, sourceName, kind);
}

export function applyImportMapping(
  preview: ImportStagingPreview,
  mappings: Array<{ rowIndex: number; lineKey: string; enabled: boolean }>,
): { lineKey: string; values: number[] }[] {
  const out: { lineKey: string; values: number[] }[] = [];
  for (const map of mappings) {
    if (!map.enabled || !map.lineKey.trim()) continue;
    const row = preview.rows.find((item) => item.rowIndex === map.rowIndex);
    if (!row) continue;
    out.push({ lineKey: map.lineKey.trim(), values: [...row.values] });
  }
  return out;
}

export function suggestImportMappings(preview: ImportStagingPreview): Array<{ rowIndex: number; lineKey: string; enabled: boolean }> {
  return preview.rows.map((row) => ({
    rowIndex: row.rowIndex,
    lineKey: normalizeImportLabel(row.label),
    enabled: Boolean(normalizeImportLabel(row.label)),
  }));
}

/** Heuristic: extract numeric rows from PDF text lines. */
export function parsePdfFinancialText(text: string, sourceName: string): ImportStagingPreview {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 40) {
    return { sourceName, sourceKind: "pdf", periodLabels: [], rows: [], pdfStatus: "needs_ocr", pdfTextSample: trimmed.slice(0, 400) };
  }
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const periodLabels = ["Column 1", "Column 2", "Column 3"];
  const rows: ImportStagingRow[] = [];
  let rowIndex = 0;
  for (const line of lines) {
    const match = line.match(/^(.+?)\s+([\d,$().-]+\s+){1,}[\d,$().-]+$/);
    if (!match) continue;
    const label = match[1]?.trim() ?? "";
    const numbers = [...line.matchAll(/-?\$?[\d,]+(?:\.\d+)?|\([\d,]+\.?\d*\)/g)].map((m) => parseMoneyCell(m[0] ?? "") ?? 0);
    if (label && numbers.length >= 1) {
      rows.push({ rowIndex: rowIndex += 1, label, values: numbers });
    }
  }
  const pdfStatus = rows.length ? "text" : "needs_ocr";
  return {
    sourceName,
    sourceKind: "pdf",
    periodLabels: rows[0] ? periodLabels.slice(0, rows[0].values.length) : [],
    rows,
    pdfStatus,
    pdfTextSample: trimmed.slice(0, 600),
  };
}