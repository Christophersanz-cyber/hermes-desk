import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { headlinePeriod, multipleRange, rollup, type WorkbookRollup } from "./compute";
import { formatPlain } from "./format";
import { WORKBOOK_PAGES } from "./pages";
import { buildTextPdf } from "./pdf-text";
import { advisorNoteLine, assumptionDisplay, assumptionLine, debtDisplayedCents } from "./statements";
import type { WorkbookAuditEntry, WorkbookCompany, WorkbookFile, WorkbookLine, WorkbookPagesSnapshot } from "./types";

export type CoverExportKind = "xlsx" | "cim" | "audit-csv" | "audit-json";

export function coverExportFileName(kind: CoverExportKind, businessName: string): string {
  const safe = businessName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workbook";
  if (kind === "cim") return `${safe}-CIM.pdf`;
  if (kind === "audit-csv") return `${safe}-audit.csv`;
  if (kind === "audit-json") return `${safe}-audit.json`;
  return `${safe}-workbook.xlsx`;
}

export function auditCsv(entries: readonly WorkbookAuditEntry[]): string {
  const header = ["When", "Who", "Page", "Field", "Action", "Old", "New", "Detail"];
  const rows = entries.map((entry) => [entry.createdAt, entry.actorName, entry.page, entry.fieldLabel, entry.action, entry.oldValue, entry.newValue, entry.detail]);
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
}

export function auditJson(entries: readonly WorkbookAuditEntry[]): string {
  return JSON.stringify(
    entries.map((entry) => ({
      id: entry.id,
      when: entry.createdAt,
      who: entry.actorName,
      page: entry.page,
      field: entry.fieldLabel,
      action: entry.action,
      oldValue: entry.oldValue,
      newValue: entry.newValue,
      detail: entry.detail,
      seq: entry.seq,
    })),
    null,
    2,
  );
}

export function buildCimPdf(snapshot: WorkbookPagesSnapshot): Buffer {
  const period = headlinePeriod(snapshot.lines);
  const totals = rollup(snapshot.companies, snapshot.lines, period);
  const range = multipleRange(snapshot.lines.find((line) => line.lineKey === "sde_multiple")?.textValue);
  const lines = [
    snapshot.businessName,
    `Contact: ${snapshot.contactName}`,
    `Deal summary for ${period}`,
    `Revenue ${formatPlain(totals.revenue)}`,
    `EBITDA ${formatPlain(totals.ebitda)}`,
    `Accepted add-backs ${formatPlain(totals.acceptedAddbacks)}`,
    `Operating SDE ${formatPlain(totals.operatingSde)}`,
    `Global SDE ${formatPlain(totals.globalSde)}`,
    range ? `Value at ${range.low} to ${range.high} x SDE` : "SDE multiple is not set",
    range ? `${formatPlain(Math.round(totals.globalSde * range.low))} to ${formatPlain(Math.round(totals.globalSde * range.high))}` : "",
    "Companies in the combined total:",
    ...totals.companies.filter((row) => row.company.included).map((row) => `${row.company.code} ${row.company.name} SDE ${formatPlain(row.sde)}`),
    ...totals.companies.filter((row) => !row.company.included).map((row) => `${row.company.code} ${row.company.name} excluded`),
    "Figures come from the live workbook pages.",
  ].filter(Boolean);
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += 32) pages.push(lines.slice(index, index + 32));
  return buildTextPdf(pages.length > 0 ? pages : [["Workbook summary"]]);
}

export function workbookSheetRows(snapshot: WorkbookPagesSnapshot): { name: string; rows: string[][] }[] {
  const period = headlinePeriod(snapshot.lines);
  const totals = rollup(snapshot.companies, snapshot.lines, period);
  return [
    { name: "Cover", rows: coverRows(snapshot) },
    { name: "Summary", rows: summaryRows(totals) },
    { name: "SDE", rows: lineRows(snapshot.lines.filter((line) => line.page === "sde" || line.bucket === "ebitda" || line.bucket === "revenue")) },
    { name: "Balance", rows: lineRows(snapshot.lines.filter((line) => line.page === "balance")) },
    { name: "Cash flow", rows: lineRows(snapshot.lines.filter((line) => line.page === "cashflow")) },
    { name: "Add-backs", rows: lineRows(snapshot.lines.filter((line) => line.bucket === "addback")) },
    { name: "Assumptions", rows: assumptionRows(snapshot.lines, totals) },
    { name: "Loan", rows: lineRows(snapshot.lines.filter((line) => line.page === "loan")) },
    { name: "Debt", rows: debtRows(snapshot.lines.filter((line) => line.page === "debt" || line.bucket === "debt"), snapshot.lines) },
    { name: "Real estate", rows: lineRows(snapshot.lines.filter((line) => line.page === "real-estate")) },
    { name: "Monthly", rows: lineRows(snapshot.lines.filter((line) => line.bucket === "monthly")) },
    { name: "Audit", rows: auditRows(snapshot.audit) },
  ];
}

export async function writeCoverExport(snapshot: WorkbookPagesSnapshot, kind: CoverExportKind, targetPath: string): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  if (kind === "cim") {
    await writeFile(targetPath, buildCimPdf(snapshot));
    return;
  }
  if (kind === "audit-csv") {
    await writeFile(targetPath, `${auditCsv(snapshot.audit)}\n`, "utf8");
    return;
  }
  if (kind === "audit-json") {
    await writeFile(targetPath, `${auditJson(snapshot.audit)}\n`, "utf8");
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const XLSX = require("xlsx") as typeof import("xlsx");
  const book = XLSX.utils.book_new();
  for (const sheet of workbookSheetRows(snapshot)) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name);
  }
  XLSX.writeFile(book, targetPath);
}

function coverRows(snapshot: WorkbookPagesSnapshot): string[][] {
  const note = advisorNoteLine(snapshot.lines);
  return [
    ["Engagement", snapshot.businessName],
    ["Contact", snapshot.contactName],
    ["Pages", WORKBOOK_PAGES.map((page) => page.label).join("; ")],
    ["Advisor note", note?.textValue ?? ""],
    ...snapshot.companies.map((company) => [company.code, `${company.name} ${company.included ? "Included" : "Excluded"}`]),
    ...snapshot.files.filter((file) => !file.companyId).map((file) => ["Unassigned", file.name]),
  ];
}

function summaryRows(totals: WorkbookRollup): string[][] {
  const header = ["Line", ...totals.companies.map((row) => row.company.code), "Combined"];
  const cells = (pick: (row: WorkbookRollup["companies"][number]) => number, total: number) => [
    ...totals.companies.map((row) => (row.company.included || row.company.kind === "operating" ? formatPlain(pick(row)) : "Excluded")),
    formatPlain(total),
  ];
  return [
    header,
    ["Revenue", ...cells((row) => row.revenue, totals.revenue)],
    ["EBITDA", ...cells((row) => row.ebitda, totals.ebitda)],
    ["Accepted add-backs", ...cells((row) => row.acceptedAddbacks, totals.acceptedAddbacks)],
    ["SDE", ...cells((row) => row.sde, totals.operatingSde)],
    ["Global SDE", ...totals.companies.map(() => ""), formatPlain(totals.globalSde)],
  ];
}

function assumptionRows(lines: readonly WorkbookLine[], totals: WorkbookRollup): string[][] {
  const multiple = assumptionLine(lines, "sde_multiple");
  const range = multipleRange(multiple?.textValue);
  const annualDebt = assumptionLine(lines, "annual_debt_service");
  return [
    ["Line", "Value"],
    ["Base revenue", formatPlain(totals.revenue)],
    ["Base SDE", formatPlain(totals.globalSde)],
    ["SDE multiple", multiple?.textValue ?? ""],
    ["Value low", range ? formatPlain(Math.round(totals.globalSde * range.low)) : ""],
    ["Value high", range ? formatPlain(Math.round(totals.globalSde * range.high)) : ""],
    ["Valuation multiple low", assumptionDisplay(assumptionLine(lines, "valuation_multiple_low"))],
    ["Valuation multiple high", assumptionDisplay(assumptionLine(lines, "valuation_multiple_high"))],
    ["Annual debt service", annualDebt?.amountCents != null ? formatPlain(annualDebt.amountCents) : assumptionDisplay(annualDebt)],
    ["Companies with their own multiple", assumptionLine(lines, "own_multiple")?.textValue ?? ""],
  ];
}

function lineRows(lines: readonly WorkbookLine[]): string[][] {
  return [
    ["Page", "Period", "Label", "Amount", "Status", "Source"],
    ...lines.map((line) => [line.page, line.period, line.label, line.textValue ?? formatPlain(line.amountCents), line.status ?? "", line.sourceLabel]),
  ];
}

function debtRows(lines: readonly WorkbookLine[], allLines: readonly WorkbookLine[]): string[][] {
  return [
    ["Page", "Period", "Label", "Amount", "Status", "Source"],
    ...lines.map((line) => [line.page, line.period, line.label, formatPlain(debtDisplayedCents(line, allLines)), line.status ?? "", line.sourceLabel]),
  ];
}

function auditRows(entries: readonly WorkbookAuditEntry[]): string[][] {
  return [["When", "Who", "Page", "Field", "Old", "New"], ...entries.map((entry) => [entry.createdAt, entry.actorName, entry.page, entry.fieldLabel, entry.oldValue, entry.newValue])];
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export type { WorkbookCompany, WorkbookFile };
