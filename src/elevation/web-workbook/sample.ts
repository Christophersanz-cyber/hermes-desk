import { DEMO_SOURCE_DOCUMENT_ID } from "./demo-source";
import { MONTH_KEYS } from "./pages";
import type { WorkbookAuditEntry, WorkbookCompany, WorkbookFile, WorkbookLine, WorkbookLineStatus, WorkbookPagesSnapshot } from "./types";

const PUMP_RETURN = [
  "Form 1120-S",
  "Northshore Pump Services, Inc.",
  "Fiscal year 2025",
  "Gross receipts 1,905,000",
  "Net income per books 210,000",
  "Compensation of officers 180,000",
  "Rents 180,000",
  "Charitable contributions 7,500",
  "Depreciation 51,500",
  "Interest expense 22,100",
].join("\n");

const DEWATER_RETURN = [
  "Form 1065",
  "Northshore Dewatering, LLC",
  "Fiscal year 2025",
  "Gross receipts 702,000",
  "Ordinary income 62,000",
  "Guaranteed payments 95,000",
  "Rents 24,000",
  "Depreciation 33,400",
].join("\n");

const HOLDINGS = [
  "Northshore Holdings, LLC",
  "Real estate company, fiscal year 2025",
  "Normalized cash flow 177,000",
  "Intercompany rent 180,000",
  "Real-estate depreciation 44,000",
  "Real-estate interest 29,000",
].join("\n");

export function buildInventedWorkbook(input: {
  workspaceId: string;
  dealId: string;
  businessName: string;
  contactName: string;
  actorName?: string;
  now?: string;
}): WorkbookPagesSnapshot {
  const now = input.now ?? "2026-12-20T18:00:00.000Z";
  const actorName = input.actorName ?? "Avery Lang";
  const companies: WorkbookCompany[] = [
    company(input, "NPS", "Northshore Pump Services, Inc.", "operating", true, 0, now),
    company(input, "ND", "Northshore Dewatering, LLC", "operating", true, 1, now),
    company(input, "NH", "Northshore Holdings, LLC", "real_estate", false, 2, now),
  ];
  const id = Object.fromEntries(companies.map((row) => [row.code, row.id])) as Record<string, string>;
  const lines: WorkbookLine[] = [];
  const add = (row: WorkbookLine) => lines.push(row);

  bridge(input, add, id.NPS, "NPS", "FY2025", "NPS 2025 1120.pdf", PUMP_RETURN, {
    revenue: 190_500_000, net: 21_000_000, tax: 1_840_000, interest: 2_210_000, depreciation: 5_150_000, other: 750_000,
  });
  bridge(input, add, id.ND, "ND", "FY2025", "NDW 2025 1065.pdf", DEWATER_RETURN, {
    revenue: 70_200_000, net: 6_200_000, tax: 420_000, interest: 840_000, depreciation: 3_340_000, other: 0,
  });
  summaryYear(input, add, id.NPS, "NPS", "FY2024", 174_000_000, 26_000_000);
  summaryYear(input, add, id.NPS, "NPS", "FY2023", 151_000_000, 22_100_000);
  summaryYear(input, add, id.ND, "ND", "FY2024", 64_000_000, 9_600_000);
  summaryYear(input, add, id.ND, "ND", "FY2023", 58_000_000, 8_400_000);

  addback(input, add, id.NPS, "officers", "Compensation of officers", 18_000_000, "accepted", "NPS 2025 1120.pdf", "page 1 line 7", "180,000", PUMP_RETURN, 0);
  addback(input, add, id.NPS, "rents", "Rents (to Northshore Holdings, LLC)", 18_000_000, "accepted", "NPS 2025 1120.pdf", "page 1 line 11", "180,000", PUMP_RETURN, 1);
  addback(input, add, id.NPS, "charity", "Charitable contributions", 750_000, "suggested", "NPS 2025 1120.pdf", "page 3", "7,500", PUMP_RETURN, 2, 3);
  addback(input, add, id.ND, "guaranteed", "Guaranteed payments to partners", 9_500_000, "suggested", "NDW 2025 1065.pdf", "page 1", "95,000", DEWATER_RETURN, 3);
  addback(input, add, id.ND, "rents", "Rents (to Northshore Holdings, LLC)", 2_400_000, "suggested", "NDW 2025 1065.pdf", "page 1 line 13", "24,000", DEWATER_RETURN, 4);
  addback(input, add, id.NH, "management", "Management fee to affiliates", 1_200_000, "suggested", "Holdings 2025.pdf", "page 1", "12,000", HOLDINGS, 5);

  estate(input, add, id.NH);
  months(input, add, id.NPS, "NPS", 15_875_000);
  months(input, add, id.ND, "ND", 5_850_000);

  add(textLine(input, null, "cover", "advisor_note", "", "Advisor note", "Invented sample note: confirm officer compensation support before the lender package goes out.", "Advisor workbook note", 0, "display"));
  add(textLine(input, null, "assumptions", "sde_multiple", "FY2025", "SDE multiple", "2.4 to 3.1", "Industry benchmark", 0));
  add(textLine(input, null, "assumptions", "own_multiple", "FY2025", "Companies with their own multiple", "None", "Optional override per company", 1));
  add(textLine(input, null, "assumptions", "valuation_multiple_low", "", "Valuation multiple low", "2.4", "Desktop valuation multiple", 2));
  add(textLine(input, null, "assumptions", "valuation_multiple_high", "", "Valuation multiple high", "3.1", "Desktop valuation multiple", 3));
  add(amountLine(input, null, "deal", "assumptions", "assumption", "annual_debt_service", "", "Annual debt service", 7_420_000, "Desktop assumptions", "Annual debt service", true, 4));
  add(amountLine(input, null, "deal", "loan", "loan", "request", "FY2025", "Requested amount", 120_000_000, "Loan request", "Entered on this page", true, 0));

  add(amountLine(input, id.NPS, "NPS", "debt", "debt", "equipment", "FY2025", "Harbor Bank equipment loan", 18_650_000, "Harbor Bank statement", "page 1", true, 0));
  add(amountLine(input, id.NPS, "NPS", "debt", "debt", "revolver", "FY2025", "Harbor Bank line of credit", 4_200_000, "Harbor Bank statement", "page 2", true, 1));
  statementLines(input, add, id.NPS, "NPS", "FY2025", {
    current_assets: 41_200_000, current_liabilities: 18_650_000, working_capital: 22_550_000, total_debt: 22_850_000, cash: 9_420_000,
    cfo: 26_800_000, capex: 4_100_000, fcf: 22_700_000, principal: 3_600_000, interest: 2_210_000, total_debt_service: 5_810_000,
  });
  statementLines(input, add, id.ND, "ND", "FY2025", {
    current_assets: 16_400_000, current_liabilities: 7_250_000, working_capital: 9_150_000, total_debt: 6_800_000, cash: 3_180_000,
    cfo: 8_900_000, capex: 1_450_000, fcf: 7_450_000, principal: 1_200_000, interest: 410_000, total_debt_service: 1_610_000,
  });
  statementLines(input, add, id.NPS, "NPS", "FY2024", {
    current_assets: 38_600_000, current_liabilities: 17_900_000, working_capital: 20_700_000, total_debt: 24_100_000, cash: 8_150_000,
    cfo: 24_200_000, capex: 3_800_000, fcf: 20_400_000, principal: 3_600_000, interest: 2_480_000, total_debt_service: 6_080_000,
  });
  statementLines(input, add, id.ND, "ND", "FY2024", {
    current_assets: 14_900_000, current_liabilities: 6_800_000, working_capital: 8_100_000, total_debt: 7_400_000, cash: 2_640_000,
    cfo: 7_600_000, capex: 1_200_000, fcf: 6_400_000, principal: 1_200_000, interest: 460_000, total_debt_service: 1_660_000,
  });

  const files: WorkbookFile[] = [{
    id: `${input.dealId}-file-sales`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    companyId: null,
    name: "Sales export.xlsx",
    period: "YTD Jan-Sep 2026",
    note: "Officer compensation of 135,000 and meals of 9,900. These stay out of every total until you assign the file to a company.",
    createdAt: now,
  }];

  const audit: WorkbookAuditEntry[] = [
    auditRow(input, "cover", "Sample workbook", "loaded", "", "Sample", "Loaded the sample multi-company workbook. Figures are invented and marked as sample data.", now, actorName, 2),
    auditRow(input, "summary", "NH · Northshore Holdings, LLC", "excluded", "Included", "Excluded", "Northshore Holdings, LLC starts excluded. Its real-estate figures stay visible and are left out of combined totals.", now, actorName, 1),
  ];

  return {
    dealId: input.dealId,
    businessName: input.businessName,
    contactName: input.contactName,
    companies,
    lines,
    files,
    audit,
    lock: { workspaceId: input.workspaceId, dealId: input.dealId, locked: true, updatedBy: null, updatedAt: now },
  };
}

function company(
  input: { workspaceId: string; dealId: string },
  code: string,
  name: string,
  kind: WorkbookCompany["kind"],
  included: boolean,
  position: number,
  now: string,
): WorkbookCompany {
  return {
    id: `${input.dealId}-${code}`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    code,
    name,
    kind,
    included,
    sample: true,
    position,
    createdAt: now,
  };
}

function bridge(
  input: { workspaceId: string; dealId: string },
  add: (row: WorkbookLine) => void,
  companyId: string,
  code: string,
  period: string,
  source: string,
  sourceText: string,
  figures: { revenue: number; net: number; tax: number; interest: number; depreciation: number; other: number },
) {
  add(amountLine(input, companyId, code, "sde", "revenue", "revenue", period, "Revenue", figures.revenue, source, "Gross receipts", true, 0, sourceText, figures.revenue));
  add(amountLine(input, companyId, code, "sde", "ebitda", "net_income", period, "Net income (book)", figures.net, source, "Net income per books", true, 1, sourceText, figures.net, 1));
  add(amountLine(input, companyId, code, "sde", "ebitda", "taxes", period, "Income taxes", figures.tax, source, "Tax", false, 2, sourceText, figures.tax, 1));
  add(amountLine(input, companyId, code, "sde", "ebitda", "interest", period, "Interest expense", figures.interest, source, "Interest", true, 3, sourceText, figures.interest, 1));
  add(amountLine(input, companyId, code, "sde", "ebitda", "depreciation", period, "Depreciation", figures.depreciation, source, "Depreciation", true, 4, sourceText, figures.depreciation, 1));
  add(amountLine(input, companyId, code, "sde", "ebitda", "amortization", period, "Amortization", 0, source, "Amortization", true, 5, sourceText, 0, 1));
  add(amountLine(input, companyId, code, "sde", "ebitda", "other_income", period, "Other income (excluded)", figures.other, source, "Other income", true, 6, sourceText, figures.other, -1));
}

function summaryYear(
  input: { workspaceId: string; dealId: string },
  add: (row: WorkbookLine) => void,
  companyId: string,
  code: string,
  period: string,
  revenue: number,
  ebitda: number,
) {
  add(amountLine(input, companyId, companyId, "sde", "revenue", "revenue", period, "Revenue", revenue, `${code} ${period} return`, "Gross receipts", false, 0, "", revenue));
  add(amountLine(input, companyId, companyId, "sde", "ebitda", "ebitda", period, "EBITDA", ebitda, `${code} ${period} return`, "EBITDA", false, 1, "", ebitda, 1));
}

function addback(
  input: { workspaceId: string; dealId: string },
  add: (row: WorkbookLine) => void,
  companyId: string,
  key: string,
  label: string,
  cents: number,
  status: WorkbookLineStatus,
  source: string,
  sourceLine: string,
  highlight: string,
  sourceText: string,
  position: number,
  sourcePage = 1,
) {
  add({
    id: `${input.dealId}-${companyId}-${key}-FY2025`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    companyId,
    page: "addbacks",
    lineKey: key,
    period: "FY2025",
    label,
    amountCents: cents,
    textValue: null,
    status,
    sourceLabel: source,
    sourcePage,
    sourceLine,
    highlight,
    sourceText,
    documentId: source === "NPS 2025 1120.pdf" ? DEMO_SOURCE_DOCUMENT_ID : null,
    bucket: "addback",
    sign: 1,
    editable: true,
    position,
  });
}

function estate(input: { workspaceId: string; dealId: string }, add: (row: WorkbookLine) => void, companyId: string) {
  const rows: { key: string; label: string; cents: number; bucket: WorkbookLine["bucket"]; position: number }[] = [
    { key: "normalized_cash_flow", label: "Real-estate company normalized cash flow", cents: 17_700_000, bucket: "display", position: 0 },
    { key: "intercompany_rent", label: "Intercompany rent", cents: 18_000_000, bucket: "elimination", position: 1 },
    { key: "re_depreciation", label: "Real-estate depreciation", cents: 4_400_000, bucket: "elimination", position: 2 },
    { key: "re_interest", label: "Real-estate interest", cents: 2_900_000, bucket: "elimination", position: 3 },
  ];
  for (const row of rows) {
    add({
      id: `${input.dealId}-NH-${row.key}`,
      workspaceId: input.workspaceId,
      dealId: input.dealId,
      companyId,
      page: "real-estate",
      lineKey: row.key,
      period: "FY2025",
      label: row.label,
      amountCents: row.cents,
      textValue: null,
      status: null,
      sourceLabel: "Holdings 2025.pdf",
      sourcePage: 1,
      sourceLine: row.label,
      highlight: formatHighlight(row.cents),
      sourceText: HOLDINGS,
      documentId: null,
      bucket: row.bucket,
      sign: 1,
      editable: true,
      position: row.position,
    });
  }
}

function months(input: { workspaceId: string; dealId: string }, add: (row: WorkbookLine) => void, companyId: string, code: string, cents: number) {
  MONTH_KEYS.forEach((month, index) => {
    add(amountLine(input, companyId, code, "monthly", "monthly", month, "FY2025", month, cents, `${code} sales register`, month, false, index));
  });
}

function statementLines(
  input: { workspaceId: string; dealId: string },
  add: (row: WorkbookLine) => void,
  companyId: string,
  code: string,
  period: string,
  figures: {
    current_assets: number; current_liabilities: number; working_capital: number; total_debt: number; cash: number;
    cfo: number; capex: number; fcf: number; principal: number; interest: number; total_debt_service: number;
  },
) {
  const balance = [
    { key: "current_assets", label: "Current Assets", cents: figures.current_assets, editable: true },
    { key: "current_liabilities", label: "Current Liabilities", cents: figures.current_liabilities, editable: true },
    { key: "working_capital", label: "Working Capital", cents: figures.working_capital, editable: false },
    { key: "total_debt", label: "Total Debt", cents: figures.total_debt, editable: true },
    { key: "cash", label: "Cash", cents: figures.cash, editable: true },
  ];
  balance.forEach((row, index) => {
    add(amountLine(input, companyId, code, "balance", "display", row.key, period, row.label, row.cents, `${code} ${period} balance sheet`, row.label, row.editable, index));
  });
  const cashflow = [
    { key: "cfo", label: "Cash from Operations", cents: figures.cfo, editable: true },
    { key: "capex", label: "Capital Expenditures", cents: figures.capex, editable: true },
    { key: "fcf", label: "Free Cash Flow", cents: figures.fcf, editable: false },
  ];
  cashflow.forEach((row, index) => {
    add(amountLine(input, companyId, code, "cashflow", "display", row.key, period, row.label, row.cents, `${code} ${period} cash flow`, row.label, row.editable, index));
  });
  add(amountLine(input, companyId, code, "debt", "debt", "principal", period, "Scheduled Principal", figures.principal, `${code} ${period} debt schedule`, "Scheduled Principal", true, 10));
  add(amountLine(input, companyId, code, "debt", "debt", "interest", period, "Scheduled Interest", figures.interest, `${code} ${period} debt schedule`, "Scheduled Interest", true, 11));
  const totalDollars = String(Math.trunc(figures.total_debt_service / 100));
  add({
    ...amountLine(input, companyId, code, "debt", "debt", "total_debt_service", period, "Total Debt Service", figures.total_debt_service, totalDollars, "Total Debt Service", false, 12),
    amountCents: null,
    textValue: totalDollars,
    highlight: totalDollars,
    sourceLabel: totalDollars,
  });
}

function textLine(
  input: { workspaceId: string; dealId: string },
  companyId: string | null,
  page: string,
  key: string,
  period: string,
  label: string,
  text: string,
  sourceLine: string,
  position: number,
  bucket: WorkbookLine["bucket"] = "assumption",
): WorkbookLine {
  return {
    id: `${input.dealId}-${key}`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    companyId,
    page,
    lineKey: key,
    period,
    label,
    amountCents: null,
    textValue: text,
    status: null,
    sourceLabel: "Entered on this page",
    sourcePage: null,
    sourceLine,
    highlight: text,
    sourceText: text,
    documentId: null,
    bucket,
    sign: 1,
    editable: true,
    position,
  };
}

function amountLine(
  input: { workspaceId: string; dealId: string },
  companyId: string | null,
  code: string,
  page: string,
  bucket: WorkbookLine["bucket"],
  key: string,
  period: string,
  label: string,
  cents: number,
  source: string,
  sourceLine: string,
  editable: boolean,
  position: number,
  sourceText = "",
  highlightCents = cents,
  sign = 1,
): WorkbookLine {
  return {
    id: `${input.dealId}-${code}-${page}-${key}-${period}`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    companyId,
    page,
    lineKey: key,
    period,
    label,
    amountCents: cents,
    textValue: null,
    status: null,
    sourceLabel: source,
    sourcePage: 1,
    sourceLine,
    highlight: formatHighlight(highlightCents),
    sourceText: sourceText || `${label} ${formatHighlight(highlightCents)}`,
    documentId: source === "NPS 2025 1120.pdf" ? DEMO_SOURCE_DOCUMENT_ID : null,
    bucket,
    sign,
    editable,
    position,
  };
}

function auditRow(
  input: { workspaceId: string; dealId: string },
  page: string,
  fieldLabel: string,
  action: string,
  oldValue: string,
  newValue: string,
  detail: string,
  now: string,
  actorName: string,
  seq: number,
): WorkbookAuditEntry {
  return {
    id: `${input.dealId}-audit-${seq}`,
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    actorId: null,
    actorName,
    page,
    fieldLabel,
    action,
    oldValue,
    newValue,
    detail,
    seq,
    createdAt: now,
  };
}

function formatHighlight(cents: number): string {
  return Math.trunc(cents / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
