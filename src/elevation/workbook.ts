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
  { key: "net_income", label: "Net Income", editable: false },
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

export function applyImportToWorkbook(
  workbook: FinancialWorkbook,
  periodLabels: string[],
  mapped: Array<{ lineKey: string; values: number[] }>,
): FinancialWorkbook {
  let next: FinancialWorkbook = { ...workbook };
  if (periodLabels.length) {
    next = {
      ...next,
      periods: periodLabels.map((label, index) => ({
        id: randomUUID(),
        label,
        kind: index === periodLabels.length - 1 ? "ltm" : "historical",
        sortOrder: index,
      })),
    };
  }
  for (const row of mapped) {
    row.values.forEach((value, index) => {
      const periodId = next.periods[index]?.id;
      if (!periodId) return;
      next = setCellValue(next, "income", row.lineKey, periodId, value);
    });
  }
  return next;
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