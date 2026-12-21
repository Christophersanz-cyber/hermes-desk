import { randomUUID } from "node:crypto";
import type { FinancialWorkbook } from "./workbook";
import { computeAllMetrics } from "./workbook";
import { formatMoneyForExport } from "./export-helpers";

export type CimSectionStatus = "draft" | "review" | "approved";

export type CimSection = {
  id: string;
  slug: string;
  title: string;
  sortOrder: number;
  status: CimSectionStatus;
  bodyMarkdown: string;
};

export const DEFAULT_CIM_SECTIONS: Array<{ slug: string; title: string }> = [
  { slug: "executive_summary", title: "Executive Summary" },
  { slug: "company_overview", title: "Company Overview" },
  { slug: "market_industry", title: "Market & Industry" },
  { slug: "products_services", title: "Products & Services" },
  { slug: "operations_team", title: "Operations & Team" },
  { slug: "financial_overview", title: "Financial Overview" },
  { slug: "growth_opportunities", title: "Growth Opportunities" },
  { slug: "transaction_overview", title: "Transaction Overview" },
];

export function defaultCimSections(): CimSection[] {
  return DEFAULT_CIM_SECTIONS.map((section, index) => ({
    id: randomUUID(),
    slug: section.slug,
    title: section.title,
    sortOrder: index,
    status: "draft",
    bodyMarkdown: "",
  }));
}

export function reorderCimSections(sections: CimSection[], orderedIds: string[]): CimSection[] {
  const map = new Map(sections.map((row) => [row.id, row]));
  const next: CimSection[] = [];
  orderedIds.forEach((id, index) => {
    const row = map.get(id);
    if (row) next.push({ ...row, sortOrder: index });
  });
  for (const row of sections) {
    if (!orderedIds.includes(row.id)) next.push(row);
  }
  return next.sort((a, b) => a.sortOrder - b.sortOrder);
}

export function financialSummaryMarkdown(workbook: FinancialWorkbook, engagementName: string): string {
  const metrics = computeAllMetrics(workbook);
  const lines: string[] = [
    `### Financial summary · ${engagementName}`,
    "",
    "| Period | Revenue | Gross margin | EBITDA | Adj. EBITDA | SDE | DSCR |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const row of metrics) {
    const period = workbook.periods.find((p) => p.id === row.periodId)?.label ?? row.periodId;
    lines.push(
      `| ${period} | ${formatMoneyForExport(row.revenue)} | ${formatPct(row.grossMarginPct)} | ${formatMoneyForExport(row.ebitda)} | ${formatMoneyForExport(row.adjustedEbitda)} | ${formatMoneyForExport(row.sde)} | ${formatRatio(row.dscr)} |`,
    );
  }
  if (workbook.addBacks.length) {
    lines.push("", "#### EBITDA add-backs", "");
    lines.push("| Item | " + workbook.periods.map((p) => p.label).join(" | ") + " |");
    lines.push("| --- | " + workbook.periods.map(() => "---:").join(" | ") + " |");
    for (const item of workbook.addBacks) {
      const cells = workbook.periods.map((p) => formatMoneyForExport(item.values[p.id] ?? null));
      lines.push(`| ${item.label} | ${cells.join(" | ")} |`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatRatio(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2) + "x";
}

export function injectFinancialSummary(section: CimSection, markdown: string): CimSection {
  const marker = "### Financial summary";
  const body = section.bodyMarkdown.trim();
  if (!body || !body.includes(marker)) {
    return { ...section, bodyMarkdown: body ? `${body}\n\n${markdown}` : markdown };
  }
  const before = body.split(marker)[0]?.trimEnd() ?? "";
  return { ...section, bodyMarkdown: before ? `${before}\n\n${markdown}` : markdown };
}

export function cimDocumentTitle(engagementName: string): string {
  return `Confidential Information Memorandum · ${engagementName}`;
}