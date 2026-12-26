import type { WorkbookCompany, WorkbookLine } from "./types";

export type CompanyRollup = {
  company: WorkbookCompany;
  revenue: number;
  ebitda: number;
  acceptedAddbacks: number;
  suggestedAddbacks: number;
  sde: number;
  debt: number;
  intercompanyRent: number;
  reDepreciation: number;
  reInterest: number;
  normalizedCashFlow: number;
};

export type WorkbookRollup = {
  period: string;
  companies: CompanyRollup[];
  revenue: number;
  ebitda: number;
  acceptedAddbacks: number;
  operatingSde: number;
  globalSde: number;
  debt: number;
  intercompanyRentRemoved: number;
  reDepreciationAdded: number;
  reInterestAdded: number;
  realEstateIncluded: boolean;
};

export function headlinePeriod(lines: readonly WorkbookLine[]): string {
  const years = [...new Set(lines.map((line) => line.period).filter((period) => /^FY\d{4}$/.test(period)))].sort();
  return years.at(-1) ?? "FY2025";
}

export function periodsOf(lines: readonly WorkbookLine[]): string[] {
  const years = [...new Set(lines.map((line) => line.period).filter((period) => /^FY\d{4}$/.test(period)))].sort().reverse();
  return years.length > 0 ? years : ["FY2025"];
}

export function rollup(companies: readonly WorkbookCompany[], lines: readonly WorkbookLine[], period: string): WorkbookRollup {
  const ordered = [...companies].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const companyRows = ordered.map((company) => rollupCompany(company, lines, period));
  const included = companyRows.filter((row) => row.company.included);
  const operating = included.filter((row) => row.company.kind === "operating");
  const estate = included.filter((row) => row.company.kind === "real_estate");
  const operatingSde = sum(operating.map((row) => row.sde));
  const intercompanyRentRemoved = sum(estate.map((row) => row.intercompanyRent));
  const reDepreciationAdded = sum(estate.map((row) => row.reDepreciation));
  const reInterestAdded = sum(estate.map((row) => row.reInterest));
  const globalSde = estate.length > 0 ? operatingSde - intercompanyRentRemoved + reDepreciationAdded + reInterestAdded : operatingSde;
  return {
    period,
    companies: companyRows,
    revenue: sum(operating.map((row) => row.revenue)),
    ebitda: sum(operating.map((row) => row.ebitda)),
    acceptedAddbacks: sum(operating.map((row) => row.acceptedAddbacks)),
    operatingSde,
    globalSde,
    debt: sum(included.map((row) => row.debt)),
    intercompanyRentRemoved,
    reDepreciationAdded,
    reInterestAdded,
    realEstateIncluded: estate.length > 0,
  };
}

export function rollupCompany(company: WorkbookCompany, lines: readonly WorkbookLine[], period: string): CompanyRollup {
  const mine = lines.filter((line) => line.companyId === company.id && line.period === period);
  const revenue = sum(mine.filter((line) => line.bucket === "revenue").map((line) => line.amountCents ?? 0));
  const ebitda = sum(mine.filter((line) => line.bucket === "ebitda").map((line) => (line.amountCents ?? 0) * line.sign));
  const acceptedAddbacks = sum(
    mine.filter((line) => line.bucket === "addback" && line.status === "accepted").map((line) => line.amountCents ?? 0),
  );
  const suggestedAddbacks = sum(
    mine.filter((line) => line.bucket === "addback" && line.status === "suggested").map((line) => line.amountCents ?? 0),
  );
  const elimination = (key: string) =>
    sum(mine.filter((line) => line.bucket === "elimination" && line.lineKey === key).map((line) => line.amountCents ?? 0));
  const normalizedCashFlow = sum(
    mine.filter((line) => line.bucket === "display" && line.lineKey === "normalized_cash_flow").map((line) => line.amountCents ?? 0),
  );
  return {
    company,
    revenue,
    ebitda,
    acceptedAddbacks,
    suggestedAddbacks,
    sde: ebitda + acceptedAddbacks,
    debt: sum(mine.filter((line) => line.bucket === "debt" && line.lineKey !== "principal" && line.lineKey !== "interest" && line.lineKey !== "total_debt_service").map((line) => line.amountCents ?? 0)),
    intercompanyRent: elimination("intercompany_rent"),
    reDepreciation: elimination("re_depreciation"),
    reInterest: elimination("re_interest"),
    normalizedCashFlow,
  };
}

export function monthlyTotals(
  companies: readonly WorkbookCompany[],
  lines: readonly WorkbookLine[],
  period: string,
): { month: string; byCompany: Record<string, number>; combined: number }[] {
  const months = [...new Set(lines.filter((line) => line.bucket === "monthly" && line.period === period).map((line) => line.lineKey))].sort();
  return months.map((month) => {
    const byCompany: Record<string, number> = {};
    let combined = 0;
    for (const company of companies) {
      const amount = sum(
        lines
          .filter((line) => line.companyId === company.id && line.bucket === "monthly" && line.period === period && line.lineKey === month)
          .map((line) => line.amountCents ?? 0),
      );
      byCompany[company.id] = amount;
      if (company.included && company.kind === "operating") combined += amount;
    }
    return { month, byCompany, combined };
  });
}

export function multipleRange(text: string | null | undefined): { low: number; high: number } | null {
  const match = (text ?? "").match(/(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const low = Number(match[1]);
  const high = Number(match[2]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high <= 0) return null;
  return { low, high };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
