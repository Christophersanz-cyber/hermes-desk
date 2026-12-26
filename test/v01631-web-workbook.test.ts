import { describe, expect, it } from "vitest";
import { rollup } from "../src/elevation/web-workbook/compute";
import { debtScheduleTotals } from "../src/elevation/web-workbook/statements";
import { MemoryWorkbookPages } from "../src/elevation/web-workbook/memory";
import { WORKBOOK_PAGES } from "../src/elevation/web-workbook/pages";
import { WorkbookLockedError } from "../src/elevation/web-workbook/errors";

describe("v0.16.31 shared web workbook calculations", () => {
  it("lists the same pages as Elevate Web OS", () => {
    expect(WORKBOOK_PAGES.map((page) => page.label)).toEqual([
      "Cover",
      "Consolidated Summary",
      "SDE Bridge",
      "Balance Sheet",
      "Cash Flow",
      "Add-backs",
      "Assumptions",
      "Loan Request",
      "Debt Schedule",
      "Real Estate",
      "Month-by-Month",
    ]);
  });

  it("keeps excluded real estate and unassigned files out of combined SDE", () => {
    const store = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner");
    const before = store.load();
    const totals = rollup(before.companies, before.lines, "FY2025");
    expect(totals.revenue).toBe(260_700_000);
    expect(totals.operatingSde).toBe(76_250_000);
    expect(totals.globalSde).toBe(76_250_000);
    expect(totals.acceptedAddbacks).toBe(36_000_000);
    const pump = totals.companies.find((row) => row.company.code === "NPS");
    expect(pump?.sde).toBe(65_450_000);
    expect(pump?.suggestedAddbacks).toBe(750_000);
    expect(before.files.some((file) => file.companyId === null && file.name.includes("Sales export"))).toBe(true);
    const debt = debtScheduleTotals(before.lines, before.companies, "FY2025");
    expect(debt.loanBalances).toBe(22_850_000);
    expect(debt.scheduledPrincipal).toBe(4_800_000);
    expect(debt.scheduledInterest).toBe(2_620_000);
    expect(debt.totalDebtService).toBe(7_420_000);

    const holdings = before.companies.find((company) => company.code === "NH");
    expect(holdings?.included).toBe(false);
    expect(() => store.setIncluded(holdings!.id, true, "Avery Lang", "user")).toThrow(WorkbookLockedError);

    store.setLock(false, "Avery Lang", "user");
    store.setIncluded(holdings!.id, true, "Avery Lang", "user");
    const included = rollup(store.load().companies, store.load().lines, "FY2025");
    expect(included.operatingSde).toBe(76_250_000);
    expect(included.globalSde).toBe(65_550_000);
    expect(included.intercompanyRentRemoved).toBe(18_000_000);

    const loose = store.load().files.find((file) => file.companyId === null)!;
    store.assignFile(loose.id, pump!.company.id, "Avery Lang", "user");
    const afterAssign = rollup(store.load().companies, store.load().lines, "FY2025");
    expect(afterAssign.operatingSde).toBe(included.operatingSde);
    expect(afterAssign.globalSde).toBe(included.globalSde);
    expect(store.load().audit[0]?.action).toBe("assigned");
  });
});
