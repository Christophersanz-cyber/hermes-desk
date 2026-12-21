import type { FinancialWorkbook, PeriodMetrics } from "./workbook";
import { computeAllMetrics } from "./workbook";

export function formatMoneyForExport(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const neg = value < 0;
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return neg ? `($${formatted})` : `$${formatted}`;
}

export function workbookExportRows(workbook: FinancialWorkbook): {
  periods: string[];
  incomeRows: string[][];
  metrics: PeriodMetrics[];
} {
  const ordered = [...workbook.periods].sort((a, b) => a.sortOrder - b.sortOrder);
  const periods = ordered.map((p) => p.label);
  const metrics = computeAllMetrics(workbook);
  const incomeRows: string[][] = [
    ["Line item", ...periods],
    ["Revenue", ...metrics.map((m) => formatMoneyForExport(m.revenue))],
    ["Gross profit", ...metrics.map((m) => formatMoneyForExport(m.grossProfit))],
    ["EBITDA", ...metrics.map((m) => formatMoneyForExport(m.ebitda))],
    ["Adjusted EBITDA", ...metrics.map((m) => formatMoneyForExport(m.adjustedEbitda))],
    ["SDE", ...metrics.map((m) => formatMoneyForExport(m.sde))],
    ["Net income", ...metrics.map((m) => formatMoneyForExport(m.netIncome))],
    ["Debt / EBITDA", ...metrics.map((m) => (m.debtToEbitda === null ? "—" : m.debtToEbitda.toFixed(2) + "x"))],
    ["DSCR", ...metrics.map((m) => (m.dscr === null ? "—" : m.dscr.toFixed(2) + "x"))],
  ];
  return { periods, incomeRows, metrics };
}