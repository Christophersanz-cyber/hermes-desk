import type { WorkbookCompany, WorkbookLine } from "./types";

export type StatementLineDef = {
  key: string;
  label: string;
  calculated: boolean;
};

export const BALANCE_LINES: StatementLineDef[] = [
  { key: "current_assets", label: "Current Assets", calculated: false },
  { key: "current_liabilities", label: "Current Liabilities", calculated: false },
  { key: "working_capital", label: "Working Capital", calculated: true },
  { key: "total_debt", label: "Total Debt", calculated: false },
  { key: "cash", label: "Cash", calculated: false },
];

export const CASHFLOW_LINES: StatementLineDef[] = [
  { key: "cfo", label: "Cash from Operations", calculated: false },
  { key: "capex", label: "Capital Expenditures", calculated: false },
  { key: "fcf", label: "Free Cash Flow", calculated: true },
];

export const ADVISOR_NOTE_KEY = "advisor_note";
export const ANNUAL_DEBT_SERVICE_KEY = "annual_debt_service";
export const VALUATION_MULTIPLE_LOW_KEY = "valuation_multiple_low";
export const VALUATION_MULTIPLE_HIGH_KEY = "valuation_multiple_high";

export function advisorNoteLine(lines: readonly WorkbookLine[]): WorkbookLine | null {
  return lines.find((line) => line.page === "cover" && line.lineKey === ADVISOR_NOTE_KEY) ?? null;
}

export function assumptionLine(lines: readonly WorkbookLine[], key: string): WorkbookLine | null {
  return lines.find((line) => line.page === "assumptions" && line.lineKey === key) ?? lines.find((line) => line.lineKey === key) ?? null;
}

export function assumptionDisplay(line: WorkbookLine | null): string {
  if (!line) return "";
  if (line.textValue) return line.textValue;
  if (line.amountCents == null) return "";
  return String(line.amountCents / 100);
}

export function statementPeriods(lines: readonly WorkbookLine[], pages: readonly string[]): string[] {
  const periods = [...new Set(lines.filter((line) => pages.includes(line.page) && line.period).map((line) => line.period))];
  const fy = periods.filter((period) => /^FY\d{4}$/.test(period)).sort().reverse();
  const other = periods.filter((period) => !/^FY\d{4}$/.test(period)).sort();
  return [...fy, ...other];
}

export function statementLine(
  lines: readonly WorkbookLine[],
  companyId: string | null,
  page: string,
  key: string,
  period: string,
): WorkbookLine | null {
  return (
    lines.find((line) => line.companyId === companyId && line.page === page && line.lineKey === key && line.period === period) ??
    lines.find((line) => line.companyId === companyId && line.lineKey === key && line.period === period && (line.page === page || line.bucket === "display" || line.bucket === "debt")) ??
    null
  );
}

export function displayedStatementCents(
  lines: readonly WorkbookLine[],
  companyId: string | null,
  page: string,
  key: string,
  period: string,
): { cents: number | null; line: WorkbookLine | null; calculated: boolean } {
  const stored = statementLine(lines, companyId, page, key, period);
  if (stored) return { cents: stored.amountCents, line: stored, calculated: false };
  const calculated = calculatedStatementCents(lines, companyId, page, key, period);
  return { cents: calculated, line: null, calculated: calculated != null };
}

export function combinedStatementCents(
  companies: readonly WorkbookCompany[],
  lines: readonly WorkbookLine[],
  page: string,
  key: string,
  period: string,
): number | null {
  const included = companies.filter((company) => company.included);
  let total = 0;
  let any = false;
  for (const company of included) {
    const shown = displayedStatementCents(lines, company.id, page, key, period);
    if (shown.cents == null) continue;
    total += shown.cents;
    any = true;
  }
  return any ? total : null;
}

export const DEBT_PAYMENT_KEYS = ["principal", "interest", "total_debt_service"] as const;

export type DebtScheduleTotals = {
  loanBalances: number;
  scheduledPrincipal: number;
  scheduledInterest: number;
  totalDebtService: number;
};

export function isDebtPaymentKey(key: string): boolean {
  return (DEBT_PAYMENT_KEYS as readonly string[]).includes(key);
}

export function debtScheduleRows(lines: readonly WorkbookLine[], companies: readonly WorkbookCompany[], period: string): WorkbookLine[] {
  const ids = new Set(companies.map((company) => company.id));
  return lines
    .filter((line) => (line.page === "debt" || line.bucket === "debt") && line.period === period && (line.companyId == null || ids.has(line.companyId)))
    .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
}

/** Desktop 0.16.29 stores total debt service with an empty amount and the dollar figure in text and Source. Earlier saves used amount_cents. */
export function debtDisplayedCents(line: WorkbookLine, lines: readonly WorkbookLine[]): number | null {
  if (line.amountCents != null) return line.amountCents;
  const fromText = dollarsTextToCents(line.textValue);
  if (fromText != null) return fromText;
  if (line.lineKey === "total_debt_service") {
    const fromSource = dollarsTextToCents(line.sourceLabel);
    if (fromSource != null) return fromSource;
    if (line.companyId) return calculatedStatementCents(lines, line.companyId, "debt", "total_debt_service", line.period);
  }
  return null;
}

export function debtScheduleTotals(lines: readonly WorkbookLine[], companies: readonly WorkbookCompany[], period: string): DebtScheduleTotals {
  const included = new Set(companies.filter((company) => company.included).map((company) => company.id));
  const rows = debtScheduleRows(lines, companies, period).filter((line) => line.companyId != null && included.has(line.companyId));
  const sumKeys = (keys: readonly string[]) =>
    rows.filter((line) => keys.includes(line.lineKey)).reduce((sum, line) => sum + (debtDisplayedCents(line, lines) ?? 0), 0);
  const loanBalances = rows
    .filter((line) => !isDebtPaymentKey(line.lineKey))
    .reduce((sum, line) => sum + (line.amountCents ?? 0), 0);
  const scheduledPrincipal = sumKeys(["principal"]);
  const scheduledInterest = sumKeys(["interest"]);
  let totalDebtService = 0;
  for (const companyId of included) {
    const stored = rows.find((line) => line.companyId === companyId && line.lineKey === "total_debt_service");
    if (stored) {
      totalDebtService += debtDisplayedCents(stored, lines) ?? 0;
      continue;
    }
    const principal = rows.find((line) => line.companyId === companyId && line.lineKey === "principal");
    const interest = rows.find((line) => line.companyId === companyId && line.lineKey === "interest");
    totalDebtService += (principal ? debtDisplayedCents(principal, lines) ?? 0 : 0) + (interest ? debtDisplayedCents(interest, lines) ?? 0 : 0);
  }
  return { loanBalances, scheduledPrincipal, scheduledInterest, totalDebtService };
}

function dollarsTextToCents(text: string | null | undefined): number | null {
  if (!text) return null;
  const cleaned = text.replace(/[$,\s]/g, "").trim();
  if (!cleaned || cleaned === "—") return null;
  const dollars = Number(cleaned);
  if (!Number.isFinite(dollars)) return null;
  return Math.round(dollars * 100);
}

function calculatedStatementCents(
  lines: readonly WorkbookLine[],
  companyId: string | null,
  page: string,
  key: string,
  period: string,
): number | null {
  if (page === "balance" && key === "working_capital") {
    return subtract(
      statementLine(lines, companyId, "balance", "current_assets", period)?.amountCents ?? null,
      statementLine(lines, companyId, "balance", "current_liabilities", period)?.amountCents ?? null,
    );
  }
  if (page === "cashflow" && key === "fcf") {
    return subtract(
      statementLine(lines, companyId, "cashflow", "cfo", period)?.amountCents ?? null,
      statementLine(lines, companyId, "cashflow", "capex", period)?.amountCents ?? null,
    );
  }
  if (page === "debt" && key === "total_debt_service") {
    return add(
      statementLine(lines, companyId, "debt", "principal", period)?.amountCents ?? null,
      statementLine(lines, companyId, "debt", "interest", period)?.amountCents ?? null,
    );
  }
  return null;
}

function subtract(left: number | null, right: number | null): number | null {
  if (left == null && right == null) return null;
  return (left ?? 0) - (right ?? 0);
}

function add(left: number | null, right: number | null): number | null {
  if (left == null && right == null) return null;
  return (left ?? 0) + (right ?? 0);
}
