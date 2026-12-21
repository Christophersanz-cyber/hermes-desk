import { describe, expect, it } from "vitest";
import {
  computePeriodMetrics,
  emptyWorkbook,
  safeDivide,
  safePctChange,
  setCellValue,
} from "../src/elevation/workbook";

describe("elevation workbook calculations", () => {
  it("computes EBITDA, SDE, margins, DSCR, and valuation without divide-by-zero", () => {
    const wb = emptyWorkbook("eng-1");
    const [p1, p2] = wb.periods.slice(0, 2);
    let next = wb;
    next = setCellValue(next, "income", "revenue", p1!.id, 1_000_000);
    next = setCellValue(next, "income", "cogs", p1!.id, 400_000);
    next = setCellValue(next, "income", "operating_expenses", p1!.id, 300_000);
    next = setCellValue(next, "income", "owner_compensation", p1!.id, 120_000);
    next = setCellValue(next, "balance", "total_debt", p1!.id, 500_000);
    next = { ...next, assumptions: { annualDebtService: 100_000, valuationMultipleLow: 4, valuationMultipleHigh: 6 } };
    next = setCellValue(next, "income", "revenue", p2!.id, null);
    const m1 = computePeriodMetrics(next, p1!.id, null);
    const m2 = computePeriodMetrics(next, p2!.id, p1!.id);
    expect(m1.ebitda).toBe(300_000);
    expect(m1.grossMarginPct).toBeCloseTo(60, 5);
    expect(m1.sde).toBeGreaterThan(m1.ebitda!);
    expect(m1.dscr).toBeCloseTo(3, 5);
    expect(m1.debtToEbitda).toBeCloseTo(500_000 / 300_000, 5);
    expect(m1.valuationLow).toBe(1_200_000);
    expect(m2.revenueGrowthPct).toBeNull();
    expect(safeDivide(10, 0)).toBeNull();
    expect(safePctChange(10, 0)).toBeNull();
  });
});