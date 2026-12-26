/**
 * Split a packet into separate tax returns, parse page-1 lines with OCR
 * tolerance, and tie the figures out. Failed or uncertain figures are held.
 */

export type ReturnForm = "1120" | "1120-S" | "1065" | "schedule_c";

export type ReturnLine = {
  line: string;
  key: string;
  label: string;
  amount: number;
  page: number | null;
};

export type ReturnExtract = {
  ok: boolean;
  form: ReturnForm | null;
  formLabel: string;
  taxYear: number | null;
  lines: ReturnLine[];
};

export type TieOutCheck = {
  id: string;
  label: string;
  ok: boolean;
  expected: number;
  actual: number;
  lines: string[];
  message: string;
};

export type HeldFigure = {
  line: string;
  label: string;
  amount: number;
  reason: string;
  confidence: "low" | "medium";
};

const RETURN_FIRST_PAGE =
  /u\.?\s*s\.?\s+(?:income\s+tax\s+return\s+for\s+an\s+s\s+corporation|corporation\s+income\s+tax\s+return|return\s+of\s+partnership\s+income)|(?:^|\n)\s*schedule\s+c\b/i;

const FORM_LABEL: Record<ReturnForm, string> = {
  "1120": "Form 1120",
  "1120-S": "Form 1120-S",
  "1065": "Form 1065",
  schedule_c: "Schedule C",
};

type Layout = {
  gross: string;
  returns: string;
  net: string;
  cogs: string;
  grossProfit: string;
  otherIncome: string[];
  totalIncome: string;
  deductions: string[];
  totalDeductions: string;
  bottom: string;
};

const range = (from: number, to: number, extra: string[] = []) => [
  ...Array.from({ length: to - from + 1 }, (_, index) => String(from + index)),
  ...extra,
];

const LAYOUTS: Record<ReturnForm, Layout> = {
  "1120-S": {
    gross: "1a", returns: "1b", net: "1c", cogs: "2", grossProfit: "3",
    otherIncome: ["4", "5"], totalIncome: "6",
    deductions: range(7, 20), totalDeductions: "21", bottom: "22",
  },
  "1120": {
    gross: "1a", returns: "1b", net: "1c", cogs: "2", grossProfit: "3",
    otherIncome: range(4, 10), totalIncome: "11",
    deductions: range(12, 26), totalDeductions: "27", bottom: "28",
  },
  "1065": {
    gross: "1a", returns: "1b", net: "1c", cogs: "2", grossProfit: "3",
    otherIncome: range(4, 7), totalIncome: "8",
    deductions: [...range(9, 15), "16c", ...range(17, 21)], totalDeductions: "22", bottom: "23",
  },
  schedule_c: {
    gross: "1", returns: "2", net: "3", cogs: "4", grossProfit: "5",
    otherIncome: ["6"], totalIncome: "7",
    deductions: [...range(8, 23), "24a", "24b", "25", "26", "27a", "27b"], totalDeductions: "28", bottom: "29",
  },
};

const LINE_KEYS: Record<string, string> = {
  "1a": "gross_receipts",
  "1c": "gross_receipts",
  "1": "gross_receipts",
  "2": "cogs",
  "3": "gross_profit",
  "22": "ordinary_business_income",
  "21": "total_deductions",
  "6": "total_income",
};

export function groupReturnPages(pages: readonly string[]): number[][] {
  const groups: number[][] = [];
  pages.forEach((page, index) => {
    const starts = RETURN_FIRST_PAGE.test(page) && !/comparison/i.test(page.slice(0, 400));
    if (starts || groups.length === 0) groups.push([index]);
    else groups[groups.length - 1].push(index);
  });
  if (groups.length > 1 && !RETURN_FIRST_PAGE.test(pages[groups[0][0]] ?? "")) {
    const [lead, ...rest] = groups;
    rest[0] = [...(lead ?? []), ...(rest[0] ?? [])];
    return rest;
  }
  return groups;
}

export function splitReturnPages(pages: readonly string[]): string[] {
  return groupReturnPages(pages).map((group) => group.map((index) => pages[index]).join("\n"));
}

function detectForm(text: string): ReturnForm | null {
  if (/income tax return for an s corporation|form\s*1120-?s/i.test(text)) return "1120-S";
  if (/return of partnership income|form\s*1065/i.test(text)) return "1065";
  if (/corporation income tax return|form\s*1120(?!-)/i.test(text)) return "1120";
  if (/schedule\s*c\b|profit or loss from business/i.test(text)) return "schedule_c";
  return null;
}

function taxYearOf(text: string): number | null {
  const match = text.match(/\b(20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function tidyOcr(text: string, ocr: boolean): string {
  let tidy = text.replace(/\s+/g, " ").trim().replace(/^[lI|]([a-c])\b/, "1$1");
  if (ocr) {
    tidy = tidy.replace(/^(?:[^A-Za-z0-9]{0,3}[A-Za-z0-9]{0,2}[^A-Za-z0-9]{0,3}\s+)?(?=\d{1,2}[a-c]?\s+[A-Za-z(])/, "");
    tidy = tidy.replace(/\b(\d{1,3})\.(\d{3})(?![\d.,])/g, "$1,$2");
  }
  return tidy;
}

function lastAmount(line: string): number | null {
  const matches = [...line.matchAll(/\(?-?\$?\d{1,3}(?:,\d{3})+(?:\.\d+)?\)?|\(?-?\$?\d{4,9}(?:\.\d{2})?\)?|\(?-?\$?\d+\.\d{2}\)?/g)];
  const raw = matches.at(-1)?.[0];
  if (!raw) return null;
  const neg = raw.startsWith("(") && raw.endsWith(")");
  const value = Number(raw.replace(/[$,()]/g, ""));
  if (!Number.isFinite(value)) return null;
  if (/^20\d{2}$/.test(String(Math.round(value))) && !raw.includes(",") && !raw.includes("$")) return null;
  return neg ? -value : value;
}

export function parseBusinessReturn(text: string, options: { ocr?: boolean; pages?: Array<{ page: number; text: string }> } = {}): ReturnExtract {
  const ocr = Boolean(options.ocr);
  const paged = options.pages?.length ? options.pages : [{ page: 0, text }];
  const full = paged.map((row) => row.text).join("\n");
  const form = detectForm(full);
  const lines: ReturnLine[] = [];
  for (const { page, text: pageText } of paged) {
    for (const raw of pageText.split(/\r?\n/)) {
      const tidy = tidyOcr(raw, ocr);
      const numbered = tidy.match(/^(?:line\s+)?(\d{1,2}[a-c]?)\s+(?=[A-Za-z(])/i);
      if (!numbered) continue;
      const lineNo = numbered[1]!.toLowerCase();
      const amount = lastAmount(tidy);
      if (amount == null) continue;
      const label = tidy.slice(numbered[0].length).replace(/[.·…_]{2,}.*$/, "").trim() || `Line ${lineNo}`;
      if (!lines.some((row) => row.line === lineNo)) {
        lines.push({
          line: lineNo,
          key: LINE_KEYS[lineNo] ?? `line_${lineNo}`,
          label,
          amount,
          page: page || null,
        });
      }
    }
  }
  return {
    ok: Boolean(form && lines.length),
    form,
    formLabel: form ? FORM_LABEL[form] : "Tax return",
    taxYear: taxYearOf(full),
    lines,
  };
}

function valuesOf(extract: ReturnExtract): Map<string, number> {
  const values = new Map<string, number>();
  for (const row of extract.lines) {
    if (!values.has(row.line)) values.set(row.line, row.amount);
  }
  return values;
}

export function tieOutReturn(extract: ReturnExtract): { checks: TieOutCheck[]; failedLines: string[]; held: HeldFigure[] } {
  const form = extract.form;
  if (!form) return { checks: [], failedLines: [], held: [] };
  const L = LAYOUTS[form];
  const values = valuesOf(extract);
  const has = (line: string) => values.has(line);
  const v = (line: string) => values.get(line) ?? 0;
  const checks: TieOutCheck[] = [];
  const add = (id: string, label: string, lines: string[], expected: number, actual: number, wording: string) => {
    const ok = Math.abs(expected - actual) <= 1;
    checks.push({
      id, label, ok, expected, actual, lines,
      message: ok ? `${label} holds.` : `${label}: ${wording} ${Math.round(expected).toLocaleString("en-US")}, but ${Math.round(actual).toLocaleString("en-US")} was read.`,
    });
  };
  if (has(L.gross) && has(L.net)) {
    add("net", `Line ${L.net} = line ${L.gross} − line ${L.returns}`, [L.gross, L.returns, L.net].filter(has),
      v(L.gross) - Math.abs(v(L.returns)), v(L.net), `line ${L.gross} less line ${L.returns} is`);
  }
  const netValue = has(L.net) ? v(L.net) : has(L.gross) ? v(L.gross) - Math.abs(v(L.returns)) : null;
  if (netValue != null && has(L.grossProfit)) {
    add("gross_profit", `Line ${L.grossProfit} = line ${L.net} − line ${L.cogs}`, [L.net, L.cogs, L.grossProfit].filter(has),
      netValue - v(L.cogs), v(L.grossProfit), `line ${L.net} less line ${L.cogs} is`);
  }
  if (has(L.grossProfit) && has(L.totalIncome)) {
    const others = L.otherIncome.filter(has);
    add("total_income", `Line ${L.totalIncome} = line ${L.grossProfit} + other income`, [L.grossProfit, ...others, L.totalIncome],
      v(L.grossProfit) + others.reduce((sum, line) => sum + v(line), 0), v(L.totalIncome), `line ${L.grossProfit} plus other income is`);
  }
  const deductionLines = L.deductions.filter(has);
  if (has(L.totalDeductions) && deductionLines.length) {
    add("total_deductions", `Line ${L.totalDeductions} = the deduction lines`, [...deductionLines, L.totalDeductions],
      deductionLines.reduce((sum, line) => sum + v(line), 0), v(L.totalDeductions), "the deduction lines read add to");
  }
  if (has(L.totalIncome) && has(L.totalDeductions) && has(L.bottom)) {
    add("bottom", `Line ${L.bottom} = line ${L.totalIncome} − line ${L.totalDeductions}`, [L.totalIncome, L.totalDeductions, L.bottom],
      v(L.totalIncome) - v(L.totalDeductions), v(L.bottom), `line ${L.totalIncome} less line ${L.totalDeductions} is`);
  }
  const failed = checks.filter((check) => !check.ok);
  const failedLines = [...new Set(failed.flatMap((check) => check.lines))];
  const held = failedLines.flatMap((line) => {
    const row = extract.lines.find((item) => item.line === line);
    if (!row) return [];
    const reason = failed.find((check) => check.lines.includes(line))?.message ?? "This figure did not tie out.";
    return [{ line, label: row.label, amount: row.amount, reason, confidence: "low" as const }];
  });
  return { checks, failedLines, held };
}

export function readReturnGroups(pages: Array<{ page: number; text: string }>, ocr: boolean): Array<{
  extract: ReturnExtract;
  tie: ReturnType<typeof tieOutReturn>;
  pages: [number, number] | null;
}> {
  const texts = pages.map((page) => page.text);
  const groups = groupReturnPages(texts);
  return groups.map((indexes) => {
    const body = indexes.map((index) => pages[index]!).filter(Boolean);
    const extract = parseBusinessReturn("", { ocr, pages: body });
    return {
      extract,
      tie: tieOutReturn(extract),
      pages: body.length ? [body[0]!.page, body[body.length - 1]!.page] as [number, number] : null,
    };
  }).filter((group) => group.extract.ok || groups.length === 1);
}

export function pnlTieOut(rows: Array<{ label: string; values: number[] }>): HeldFigure[] {
  const find = (pattern: RegExp) => rows.find((row) => pattern.test(row.label));
  const revenue = find(/revenue|sales|gross receipts/i);
  const cogs = find(/cogs|cost of goods|cost of sales/i);
  const gross = find(/gross profit/i);
  if (!revenue || !cogs || !gross) return [];
  const held: HeldFigure[] = [];
  const count = Math.max(revenue.values.length, cogs.values.length, gross.values.length);
  for (let i = 0; i < count; i += 1) {
    const expected = (revenue.values[i] ?? 0) - (cogs.values[i] ?? 0);
    const actual = gross.values[i] ?? 0;
    if (Math.abs(expected - actual) > 1) {
      held.push({
        line: "gross_profit",
        label: gross.label,
        amount: actual,
        reason: `Gross profit should be revenue less cost of goods (${Math.round(expected).toLocaleString("en-US")}), but ${Math.round(actual).toLocaleString("en-US")} was read.`,
        confidence: "low",
      });
    }
  }
  return held;
}
