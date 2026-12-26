import type { ElevationStatementType } from "./elevation";

export type HaloSpreadConfidence = "high" | "medium" | "low";

export type HaloSpreadStatement = ElevationStatementType | "sde";

export type HaloSpreadRow = {
  statement: HaloSpreadStatement;
  lineKey: string;
  label: string;
  period: string;
  value: number;
  confidence: HaloSpreadConfidence;
  note?: string;
};

export type HaloSpreadSkipped = {
  label: string;
  reason?: string;
};

export type HaloDocumentFact = {
  label: string;
  value: string;
};

export type HaloDocumentIssue = {
  label: string;
  detail: string;
};

export type HaloSpreadPayload = {
  rows: HaloSpreadRow[];
  skipped: HaloSpreadSkipped[];
  documentKind?: "financial" | "non-financial" | "unknown";
  message?: string;
  documentType?: string;
  summary?: string;
  facts: HaloDocumentFact[];
  issues: HaloDocumentIssue[];
};

export type HaloSpreadParseResult =
  | { ok: true; payload: HaloSpreadPayload }
  | { ok: false; message: string };

export type HaloSpreadSummary = {
  countsByStatement: Record<string, number>;
  periods: string[];
  flagged: HaloSpreadRow[];
  skipped: HaloSpreadSkipped[];
  brain: string;
  appliedCount: number;
};

const STATEMENTS = new Set(["income", "balance", "cashflow", "debt", "addbacks", "sde"]);
const CONFIDENCE = new Set(["high", "medium", "low"]);

export const WORKBOOK_LINE_TARGETS: Array<{ statement: ElevationStatementType; key: string; label: string }> = [
  { statement: "income", key: "revenue", label: "Income · Revenue" },
  { statement: "income", key: "cogs", label: "Income · Cost of Goods Sold" },
  { statement: "income", key: "gross_profit", label: "Income · Gross Profit" },
  { statement: "income", key: "operating_expenses", label: "Income · Operating Expenses" },
  { statement: "income", key: "ebitda", label: "Income · EBITDA" },
  { statement: "income", key: "depreciation", label: "Income · Depreciation & Amortization" },
  { statement: "income", key: "interest", label: "Income · Interest Expense" },
  { statement: "income", key: "taxes", label: "Income · Income Taxes" },
  { statement: "income", key: "net_income", label: "Income · Net Income" },
  { statement: "income", key: "owner_compensation", label: "Income · Owner Compensation" },
  { statement: "balance", key: "cash", label: "Balance · Cash" },
  { statement: "balance", key: "current_assets", label: "Balance · Current Assets" },
  { statement: "balance", key: "current_liabilities", label: "Balance · Current Liabilities" },
  { statement: "balance", key: "working_capital", label: "Balance · Working Capital" },
  { statement: "balance", key: "total_debt", label: "Balance · Total Debt" },
  { statement: "cashflow", key: "cfo", label: "Cash flow · Cash from Operations" },
  { statement: "cashflow", key: "capex", label: "Cash flow · Capital Expenditures" },
  { statement: "cashflow", key: "fcf", label: "Cash flow · Free Cash Flow" },
  { statement: "debt", key: "principal", label: "Debt · Scheduled Principal" },
  { statement: "debt", key: "interest", label: "Debt · Scheduled Interest" },
  { statement: "debt", key: "total_debt_service", label: "Debt · Total Debt Service" },
  { statement: "addbacks", key: "addback", label: "SDE / add-backs · Itemized add-back" },
];

export function workbookStatementFromHalo(statement: HaloSpreadStatement): ElevationStatementType {
  return statement === "sde" ? "addbacks" : statement;
}

function extractJsonCandidate(text: string): string | null {
  const fenced = [...text.matchAll(/```(?:halo-spread|json)\s*([\s\S]*?)```/gi)];
  for (const match of fenced) {
    const body = match[1]?.trim();
    if (body) return body;
  }
  const start = text.indexOf("{");
  const arrayStart = text.indexOf("[");
  if (start < 0 && arrayStart < 0) return null;
  const from = start >= 0 && (arrayStart < 0 || start < arrayStart) ? start : arrayStart;
  const slice = text.slice(from).trim();
  return slice || null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/[$,]/g, "").replace(/\(([^)]+)\)/, "-$1");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseRow(value: unknown): HaloSpreadRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const statement = String(row.statement ?? "").trim().toLowerCase();
  const lineKey = String(row.lineKey ?? row.line_key ?? "").trim();
  const label = String(row.label ?? lineKey).trim();
  const period = String(row.period ?? "").trim();
  const amount = asNumber(row.value);
  const confidence = String(row.confidence ?? "medium").trim().toLowerCase();
  if (!STATEMENTS.has(statement) || !lineKey || !period || amount === null) return null;
  if (!CONFIDENCE.has(confidence)) return null;
  return {
    statement: statement as HaloSpreadStatement,
    lineKey,
    label: label || lineKey,
    period,
    value: amount,
    confidence: confidence as HaloSpreadConfidence,
    note: typeof row.note === "string" && row.note.trim() ? row.note.trim().slice(0, 400) : undefined,
  };
}

export function parseHaloSpreadJson(text: string): HaloSpreadParseResult {
  const candidate = extractJsonCandidate(text);
  if (!candidate) return { ok: false, message: "Halo did not return a halo-spread JSON block." };
  try {
    const parsed = JSON.parse(candidate) as unknown;
    const rowsRaw = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { rows?: unknown }).rows)
        ? (parsed as { rows: unknown[] }).rows
        : null;
    if (!rowsRaw) return { ok: false, message: "Halo spread JSON must include a rows array." };
    const rows = rowsRaw.flatMap((item) => {
      const row = parseRow(item);
      return row ? [row] : [];
    });
    const skippedRaw = parsed && typeof parsed === "object" && Array.isArray((parsed as { skipped?: unknown }).skipped)
      ? (parsed as { skipped: unknown[] }).skipped
      : [];
    const skipped = skippedRaw.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { label?: unknown; reason?: unknown };
      const label = String(row.label ?? "").trim();
      if (!label) return [];
      return [{ label, reason: typeof row.reason === "string" ? row.reason : undefined }];
    });
    const documentKindRaw = parsed && typeof parsed === "object"
      ? String((parsed as { documentKind?: unknown }).documentKind ?? "").trim().toLowerCase()
      : "";
    const documentKind = documentKindRaw === "financial" || documentKindRaw === "non-financial" || documentKindRaw === "unknown"
      ? documentKindRaw
      : undefined;
    const message = parsed && typeof parsed === "object" && typeof (parsed as { message?: unknown }).message === "string"
      ? (parsed as { message: string }).message.trim().slice(0, 600)
      : undefined;
    const documentType = parsed && typeof parsed === "object" && typeof (parsed as { documentType?: unknown }).documentType === "string"
      ? (parsed as { documentType: string }).documentType.trim().slice(0, 120)
      : undefined;
    const summary = parsed && typeof parsed === "object" && typeof (parsed as { summary?: unknown }).summary === "string"
      ? (parsed as { summary: string }).summary.trim().slice(0, 1200)
      : undefined;
    const factsRaw = parsed && typeof parsed === "object" && Array.isArray((parsed as { facts?: unknown }).facts)
      ? (parsed as { facts: unknown[] }).facts
      : [];
    const facts = factsRaw.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { label?: unknown; value?: unknown };
      const label = String(row.label ?? "").trim();
      const value = String(row.value ?? "").trim();
      if (!label || !value) return [];
      return [{ label: label.slice(0, 120), value: value.slice(0, 400) }];
    });
    const issuesRaw = parsed && typeof parsed === "object" && Array.isArray((parsed as { issues?: unknown }).issues)
      ? (parsed as { issues: unknown[] }).issues
      : [];
    const issues = issuesRaw.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { label?: unknown; detail?: unknown; reason?: unknown };
      const label = String(row.label ?? "").trim();
      const detail = String(row.detail ?? row.reason ?? "").trim();
      if (!label) return [];
      return [{ label: label.slice(0, 120), detail: detail.slice(0, 400) }];
    });
    if (!rows.length && !skipped.length && documentKind !== "non-financial" && !summary && !facts.length) {
      return { ok: false, message: "Halo spread JSON did not include any valid rows." };
    }
    return { ok: true, payload: { rows, skipped, documentKind, message, documentType, summary, facts, issues } };
  } catch {
    return { ok: false, message: "Halo spread JSON could not be parsed." };
  }
}

export function summarizeHaloSpread(payload: HaloSpreadPayload, brain: string): HaloSpreadSummary {
  const countsByStatement: Record<string, number> = {};
  const periods = new Set<string>();
  for (const row of payload.rows) {
    const statement = workbookStatementFromHalo(row.statement);
    countsByStatement[statement] = (countsByStatement[statement] ?? 0) + 1;
    periods.add(row.period);
  }
  return {
    countsByStatement,
    periods: [...periods],
    flagged: payload.rows.filter((row) => row.confidence !== "high" || Boolean(row.note)),
    skipped: payload.skipped,
    brain,
    appliedCount: payload.rows.filter((row) => row.confidence !== "low").length,
  };
}

export function reviewFromHaloPayload(
  payload: HaloSpreadPayload,
  fallback: { sourceName: string; reason: string },
): { documentType: string; summary: string; facts: HaloDocumentFact[]; issues: HaloDocumentIssue[] } {
  const documentType = payload.documentType?.trim()
    || (/appraisal/i.test(fallback.sourceName) ? "Appraisal" : "Non-financial document");
  const summary = payload.summary?.trim()
    || payload.message?.trim()
    || fallback.reason;
  const facts = payload.facts.length ? payload.facts : [];
  const issues = payload.issues.length
    ? payload.issues
    : payload.skipped.map((row) => ({ label: row.label, detail: row.reason || "Review this item." }));
  if (!facts.length) {
    issues.unshift({
      label: "Key facts",
      detail: "Halo did not return labeled facts from this document. Open the filed file and confirm the summary.",
    });
  }
  return { documentType, summary, facts, issues };
}

export function buildFinancialExtractionPrompt(input: {
  sourceName: string;
  periodLabels: string[];
  rows: Array<{ label: string; values: number[] }>;
  rawText?: string;
  reviewNote?: string;
  heldFigures?: Array<{ label: string; amount: number; reason: string }>;
  sourcePath?: string;
  handwritten?: boolean;
  workbook: {
    periods: Array<{ id: string; label: string }>;
    cells: unknown;
    addBacks: unknown;
  };
}): string {
  return [
    "Spread this imported document into the live workbook only when it is a financial statement.",
    "Use Halo's built-in skills, knowledge, and memory. Switching the brain should still produce the same figures from this extract.",
    "Never invent a figure. If a scan, OCR line, or handwritten amount is uncertain, mark confidence low and hold it for review.",
    "If the file is an appraisal, inspection, contract, NDA, or any other non-financial document, do not invent or copy figures into the workbook.",
    "For a non-financial document return empty rows and documentKind non-financial.",
    "If the file is a financial statement, or you cannot tell, and you cannot map figures, return empty rows with documentKind financial or unknown and explain what the advisor should review. Do not mark an unread financial or unknown document as non-financial.",
    "Also return documentType, a useful summary of the key facts in that document, facts as [{label,value}], and issues as [{label,detail}] for anything the advisor should review.",
    "For an appraisal, facts must include the property, appraised value, effective date, and notable findings when those items appear in the document.",
    "Do not write non-financial figures into the workbook. Quote values only as review facts.",
    "Return a fenced halo-spread JSON block and nothing that invents numbers.",
    "Use statement keys income, balance, cashflow, sde (add-backs), or debt.",
    "Each row needs statement, lineKey, label, period, value, confidence (high|medium|low), and optional note.",
    "Use the real fiscal periods or years from the document. Never use Column 1, Column 2, or other generic column names.",
    "```halo-spread",
    '{"rows":[],"skipped":[],"documentKind":"non-financial","documentType":"Appraisal","summary":"Example appraisal summary.","facts":[{"label":"Property","value":"Example Street"},{"label":"Appraised value","value":"$1,250,000"},{"label":"Effective date","value":"15 November 2026"}],"issues":[{"label":"Missing report","detail":"Confirm the missing attachment."}]}',
    "```",
    "",
    `Source file: ${input.sourceName}`,
    input.sourcePath ? `Saved on this computer: ${input.sourcePath}` : "",
    input.handwritten ? "This document looks handwritten. Re-read the page image with the current subscription brain if needed, and flag every uncertain figure." : "",
    input.reviewNote ? `Reader note: ${input.reviewNote}` : "",
    `Detected periods: ${input.periodLabels.join(", ") || "none"}`,
    "Extracted rows:",
    JSON.stringify(input.rows.slice(0, 80), null, 2),
    "",
    input.heldFigures?.length ? `Held figures:\n${JSON.stringify(input.heldFigures.slice(0, 40), null, 2)}` : "",
    "Raw extracted text:",
    (input.rawText ?? "").slice(0, 8000) || "(no raw text)",
    "",
    "Current workbook periods, lines, and values:",
    JSON.stringify({
      periods: input.workbook.periods,
      cells: input.workbook.cells,
      addBacks: input.workbook.addBacks,
    }, null, 2),
  ].join("\n");
}
