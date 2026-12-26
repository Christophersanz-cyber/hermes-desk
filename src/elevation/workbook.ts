import { randomUUID } from "node:crypto";

export type FinancialPeriodKind = "historical" | "ytd" | "ltm";

export type FinancialPeriod = {
  id: string;
  label: string;
  kind: FinancialPeriodKind;
  sortOrder: number;
};

export type StatementType = "income" | "balance" | "cashflow" | "debt" | "addbacks";

export type FinancialLineDef = {
  key: string;
  label: string;
  editable: boolean;
};

export type FinancialWorkbook = {
  engagementId: string;
  workbookId: string | null;
  updatedAt: string | null;
  periods: FinancialPeriod[];
  /** statement type -> line key -> period id -> amount */
  cells: Partial<Record<StatementType, Record<string, Record<string, number | null>>>>;
  addBacks: Array<{ id: string; label: string; values: Record<string, number | null> }>;
  assumptions: {
    annualDebtService: number | null;
    valuationMultipleLow: number | null;
    valuationMultipleHigh: number | null;
  };
  advisorNote?: string;
  syncPending: boolean;
  /** False when this desk save did not update the shared web workbook. */
  sharedWorkbookSynced?: boolean;
  /** Last web amount_cents by workbook_lines.id, used to detect newer web edits. */
  lineBaselines?: Record<string, number | null>;
  /** Honest save or conflict message for the desk UI. */
  syncMessage?: string;
  /** True when a newer web edit was kept and the desk copy is waiting for a choice. */
  syncConflict?: boolean;
  /** Shared workbook lock. Missing lock rows are treated as locked, matching Elevate Web OS. */
  locked?: boolean;
  /** Last web text_value by workbook_lines.id, used for notes and assumptions. */
  textBaselines?: Record<string, string | null>;
  /** Included operating companies on the shared workbook, used when an import needs a company. */
  companies?: Array<{ id: string; code: string; name: string; kind: string; included: boolean }>;
  /** Company that new imported lines should be written to. */
  importCompanyId?: string | null;
  /** True when more than one operating company could receive a new imported line. */
  needsCompanyChoice?: boolean;
  /** Document name or other hint used to match an import to a company. */
  importSourceName?: string;
};

export type PeriodMetrics = {
  periodId: string;
  revenue: number | null;
  revenueGrowthPct: number | null;
  cogs: number | null;
  grossProfit: number | null;
  grossMarginPct: number | null;
  operatingExpenses: number | null;
  ebitda: number | null;
  ebitdaMarginPct: number | null;
  ownerCompensation: number | null;
  addBacksTotal: number | null;
  sde: number | null;
  adjustedEbitda: number | null;
  netIncome: number | null;
  totalDebt: number | null;
  workingCapital: number | null;
  debtToEbitda: number | null;
  dscr: number | null;
  valuationLow: number | null;
  valuationHigh: number | null;
};

const INCOME_LINES: FinancialLineDef[] = [
  { key: "revenue", label: "Revenue", editable: true },
  { key: "cogs", label: "Cost of Goods Sold", editable: true },
  { key: "gross_profit", label: "Gross Profit", editable: false },
  { key: "operating_expenses", label: "Operating Expenses", editable: true },
  { key: "ebitda", label: "EBITDA", editable: true },
  { key: "depreciation", label: "Depreciation & Amortization", editable: true },
  { key: "interest", label: "Interest Expense", editable: true },
  { key: "taxes", label: "Income Taxes", editable: true },
  { key: "net_income", label: "Net Income", editable: true },
  { key: "owner_compensation", label: "Owner Compensation", editable: true },
];

const BALANCE_LINES: FinancialLineDef[] = [
  { key: "current_assets", label: "Current Assets", editable: true },
  { key: "current_liabilities", label: "Current Liabilities", editable: true },
  { key: "working_capital", label: "Working Capital", editable: false },
  { key: "total_debt", label: "Total Debt", editable: true },
  { key: "cash", label: "Cash", editable: true },
];

const CASHFLOW_LINES: FinancialLineDef[] = [
  { key: "cfo", label: "Cash from Operations", editable: true },
  { key: "capex", label: "Capital Expenditures", editable: true },
  { key: "fcf", label: "Free Cash Flow", editable: false },
];

const DEBT_LINES: FinancialLineDef[] = [
  { key: "principal", label: "Scheduled Principal", editable: true },
  { key: "interest", label: "Scheduled Interest", editable: true },
  { key: "total_debt_service", label: "Total Debt Service", editable: false },
];

export function statementLineDefs(type: StatementType): FinancialLineDef[] {
  if (type === "income") return INCOME_LINES;
  if (type === "balance") return BALANCE_LINES;
  if (type === "cashflow") return CASHFLOW_LINES;
  if (type === "debt") return DEBT_LINES;
  return [{ key: "addback_placeholder", label: "Itemized add-backs (below)", editable: false }];
}

export function emptyWorkbook(engagementId: string): FinancialWorkbook {
  const y = new Date().getFullYear();
  const periods: FinancialPeriod[] = [
    { id: randomUUID(), label: `FY${y - 2}`, kind: "historical", sortOrder: 0 },
    { id: randomUUID(), label: `FY${y - 1}`, kind: "historical", sortOrder: 1 },
    { id: randomUUID(), label: `FY${y}`, kind: "historical", sortOrder: 2 },
    { id: randomUUID(), label: `YTD ${y}`, kind: "ytd", sortOrder: 3 },
    { id: randomUUID(), label: "LTM", kind: "ltm", sortOrder: 4 },
  ];
  return {
    engagementId,
    workbookId: null,
    updatedAt: null,
    periods,
    cells: {},
    addBacks: [],
    assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
    syncPending: false,
  };
}

export function cellValue(workbook: FinancialWorkbook, statement: StatementType, lineKey: string, periodId: string): number | null {
  const row = workbook.cells[statement]?.[lineKey];
  if (!row) return null;
  const value = row[periodId];
  return typeof value === "number" && Number.isFinite(value) ? value : value === null ? null : null;
}

export function setCellValue(workbook: FinancialWorkbook, statement: StatementType, lineKey: string, periodId: string, value: number | null): FinancialWorkbook {
  const next: FinancialWorkbook = {
    ...workbook,
    cells: { ...workbook.cells },
    syncPending: true,
    updatedAt: new Date().toISOString(),
  };
  const statementCells = { ...(next.cells[statement] ?? {}) };
  const lineCells = { ...(statementCells[lineKey] ?? {}) };
  lineCells[periodId] = value;
  statementCells[lineKey] = lineCells;
  next.cells[statement] = statementCells;
  return next;
}

function num(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value)) return null;
  return value;
}

function sumNullable(...values: Array<number | null>): number | null {
  let total = 0;
  let any = false;
  for (const value of values) {
    if (value === null) continue;
    total += value;
    any = true;
  }
  return any ? total : null;
}

function subNullable(a: number | null, b: number | null): number | null {
  if (a === null && b === null) return null;
  return (a ?? 0) - (b ?? 0);
}

export function safeDivide(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || denominator === 0) return null;
  return numerator / denominator;
}

export function safePctChange(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || prior === 0) return null;
  return ((current - prior) / Math.abs(prior)) * 100;
}

export function computePeriodMetrics(workbook: FinancialWorkbook, periodId: string, priorPeriodId: string | null): PeriodMetrics {
  const revenue = num(cellValue(workbook, "income", "revenue", periodId));
  const priorRevenue = priorPeriodId ? num(cellValue(workbook, "income", "revenue", priorPeriodId)) : null;
  const cogs = num(cellValue(workbook, "income", "cogs", periodId));
  const grossStored = num(cellValue(workbook, "income", "gross_profit", periodId));
  const grossProfit = grossStored ?? subNullable(revenue, cogs);
  const operatingExpenses = num(cellValue(workbook, "income", "operating_expenses", periodId));
  const ebitdaStored = num(cellValue(workbook, "income", "ebitda", periodId));
  const ebitda =
    ebitdaStored
    ?? (revenue !== null && cogs !== null && operatingExpenses !== null
      ? revenue - cogs - operatingExpenses
      : null);
  const depreciation = num(cellValue(workbook, "income", "depreciation", periodId));
  const interest = num(cellValue(workbook, "income", "interest", periodId));
  const taxes = num(cellValue(workbook, "income", "taxes", periodId));
  const netStored = num(cellValue(workbook, "income", "net_income", periodId));
  const netIncome =
    netStored
    ?? (ebitda !== null
      ? sumNullable(ebitda, depreciation !== null ? -depreciation : null, interest !== null ? -interest : null, taxes !== null ? -taxes : null)
      : null);
  const ownerCompensation = num(cellValue(workbook, "income", "owner_compensation", periodId));
  let addBacksTotal: number | null = null;
  for (const item of workbook.addBacks) {
    const piece = num(item.values[periodId]);
    if (piece !== null) addBacksTotal = (addBacksTotal ?? 0) + piece;
  }
  const sdeBase = netIncome ?? ebitda;
  const sde =
    sdeBase === null && ownerCompensation === null && addBacksTotal === null
      ? null
      : (sdeBase ?? 0) + (ownerCompensation ?? 0) + (addBacksTotal ?? 0);
  const adjustedEbitda =
    ebitda === null && addBacksTotal === null
      ? null
      : (ebitda ?? 0) + (addBacksTotal ?? 0);
  const currentAssets = num(cellValue(workbook, "balance", "current_assets", periodId));
  const currentLiabilities = num(cellValue(workbook, "balance", "current_liabilities", periodId));
  const wcStored = num(cellValue(workbook, "balance", "working_capital", periodId));
  const workingCapital = wcStored ?? subNullable(currentAssets, currentLiabilities);
  const totalDebt = num(cellValue(workbook, "balance", "total_debt", periodId));
  const debtServiceStored = num(cellValue(workbook, "debt", "total_debt_service", periodId));
  const annualDebtService = num(workbook.assumptions.annualDebtService) ?? debtServiceStored;
  const multipleLow = num(workbook.assumptions.valuationMultipleLow);
  const multipleHigh = num(workbook.assumptions.valuationMultipleHigh);
  const ebitdaForMultiple = adjustedEbitda ?? ebitda;
  return {
    periodId,
    revenue,
    revenueGrowthPct: safePctChange(revenue, priorRevenue),
    cogs,
    grossProfit,
    grossMarginPct: safeDivide(grossProfit, revenue) !== null ? (safeDivide(grossProfit, revenue) as number) * 100 : null,
    operatingExpenses,
    ebitda,
    ebitdaMarginPct: safeDivide(ebitda, revenue) !== null ? (safeDivide(ebitda, revenue) as number) * 100 : null,
    ownerCompensation,
    addBacksTotal,
    sde,
    adjustedEbitda,
    netIncome,
    totalDebt,
    workingCapital,
    debtToEbitda: safeDivide(totalDebt, ebitdaForMultiple),
    dscr: safeDivide(adjustedEbitda ?? ebitda, annualDebtService),
    valuationLow: ebitdaForMultiple !== null && multipleLow !== null ? ebitdaForMultiple * multipleLow : null,
    valuationHigh: ebitdaForMultiple !== null && multipleHigh !== null ? ebitdaForMultiple * multipleHigh : null,
  };
}

export function computeAllMetrics(workbook: FinancialWorkbook): PeriodMetrics[] {
  const ordered = [...workbook.periods].sort((a, b) => a.sortOrder - b.sortOrder);
  return ordered.map((period, index) => {
    const prior = index > 0 ? ordered[index - 1]!.id : null;
    return computePeriodMetrics(workbook, period.id, prior);
  });
}

export function serializeWorkbook(workbook: FinancialWorkbook): string {
  return JSON.stringify(workbook);
}

export function normalizePeriodLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, " ").replace(/^fy\s*/, "").replace(/^fy/, "");
}

function samePeriodLabel(left: string, right: string): boolean {
  return normalizePeriodLabel(left) === normalizePeriodLabel(right)
    || left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function periodKindFromLabel(label: string): FinancialPeriodKind {
  const text = label.trim().toLowerCase();
  if (/\bytd\b/.test(text)) return "ytd";
  if (/\b(?:ttm|ltm)\b/.test(text)) return "ltm";
  return "historical";
}

export function mergeWorkbookPeriods(workbook: FinancialWorkbook, periodLabels: string[]): FinancialWorkbook {
  if (!periodLabels.length) return workbook;
  const periods = [...workbook.periods];
  for (const label of periodLabels) {
    const clean = label.trim();
    if (!clean) continue;
    const existing = periods.find((period) => samePeriodLabel(period.label, clean));
    if (existing) continue;
    periods.push({
      id: randomUUID(),
      label: clean,
      kind: periodKindFromLabel(clean),
      sortOrder: periods.length,
    });
  }
  return { ...workbook, periods };
}

export function periodIdForLabel(workbook: FinancialWorkbook, label: string, index?: number): string | null {
  const clean = label.trim();
  if (clean) {
    const match = workbook.periods.find((period) => samePeriodLabel(period.label, clean));
    if (match) return match.id;
  }
  if (typeof index === "number") return workbook.periods[index]?.id ?? null;
  return null;
}

export function applyImportToWorkbook(
  workbook: FinancialWorkbook,
  periodLabels: string[],
  mapped: Array<{ lineKey: string; values: number[]; statement?: StatementType }>,
): FinancialWorkbook {
  let next = mergeWorkbookPeriods(workbook, periodLabels);
  for (const row of mapped) {
    const statement = row.statement ?? "income";
    row.values.forEach((value, index) => {
      const label = periodLabels[index] ?? "";
      const periodId = periodIdForLabel(next, label, index);
      if (!periodId) return;
      if (statement === "addbacks") {
        const existing = next.addBacks.find((item) => item.label.toLowerCase() === row.lineKey.toLowerCase());
        if (existing) {
          next = {
            ...next,
            addBacks: next.addBacks.map((item) => item.id === existing.id
              ? { ...item, values: { ...item.values, [periodId]: value } }
              : item),
          };
        } else {
          next = {
            ...next,
            addBacks: [...next.addBacks, { id: randomUUID(), label: row.lineKey, values: { [periodId]: value } }],
          };
        }
        return;
      }
      next = setCellValue(next, statement, row.lineKey, periodId, value);
    });
  }
  return next;
}

export function pruneGenericPeriods(workbook: FinancialWorkbook): FinancialWorkbook {
  const generic = workbook.periods.filter((period) => /^(?:column|period|imported column)\s*\d+$/i.test(period.label.trim()));
  if (!generic.length) return workbook;
  const keep = workbook.periods.filter((period) => {
    if (!generic.includes(period)) return true;
    const used = Object.values(workbook.cells).some((statement) => (
      Object.values(statement ?? {}).some((line) => line?.[period.id] !== null && line?.[period.id] !== undefined)
    )) || workbook.addBacks.some((item) => item.values[period.id] !== null && item.values[period.id] !== undefined);
    return used;
  });
  if (keep.length === workbook.periods.length) return workbook;
  return { ...workbook, periods: keep.map((period, index) => ({ ...period, sortOrder: index })) };
}

export function applyHaloSpreadToWorkbook(
  workbook: FinancialWorkbook,
  rows: Array<{ statement: string; lineKey: string; label: string; period: string; value: number }>,
): FinancialWorkbook {
  const labels = [...new Set(rows.map((row) => row.period.trim()).filter(Boolean))];
  let next = mergeWorkbookPeriods(workbook, labels);
  for (const row of rows) {
    const periodId = periodIdForLabel(next, row.period);
    if (!periodId) continue;
    const statement = row.statement === "sde" ? "addbacks" : row.statement;
    if (statement === "addbacks") {
      const label = row.label.trim() || row.lineKey;
      const existing = next.addBacks.find((item) => item.label.toLowerCase() === label.toLowerCase());
      if (existing) {
        next = {
          ...next,
          addBacks: next.addBacks.map((item) => item.id === existing.id
            ? { ...item, values: { ...item.values, [periodId]: row.value } }
            : item),
        };
      } else {
        next = {
          ...next,
          addBacks: [...next.addBacks, { id: randomUUID(), label, values: { [periodId]: row.value } }],
        };
      }
      continue;
    }
    if (statement === "income" || statement === "balance" || statement === "cashflow" || statement === "debt") {
      next = setCellValue(next, statement, row.lineKey, periodId, row.value);
    }
  }
  return pruneGenericPeriods(next);
}

export function parseWorkbookJson(raw: string, engagementId: string): FinancialWorkbook {
  try {
    const parsed = JSON.parse(raw) as FinancialWorkbook;
    if (!parsed || typeof parsed !== "object") return emptyWorkbook(engagementId);
    if (parsed.engagementId !== engagementId) parsed.engagementId = engagementId;
    if (!Array.isArray(parsed.periods) || parsed.periods.length === 0) return emptyWorkbook(engagementId);
    return {
      ...emptyWorkbook(engagementId),
      ...parsed,
      engagementId,
    };
  } catch {
    return emptyWorkbook(engagementId);
  }
}