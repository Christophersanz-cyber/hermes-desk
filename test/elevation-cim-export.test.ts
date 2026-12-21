import { describe, expect, it } from "vitest";
import { buildCimPrintHtml, defaultExportFileName } from "../src/elevation/export";
import { financialSummaryMarkdown, injectFinancialSummary, defaultCimSections } from "../src/elevation/cim";
import { emptyWorkbook, setCellValue } from "../src/elevation/workbook";

describe("elevation CIM export formatting", () => {
  it("builds printable HTML and financial summary markdown", () => {
    const sections = defaultCimSections();
    const html = buildCimPrintHtml(sections, "Acme Co");
    expect(html).toContain("Elevation HFC");
    expect(html).toContain("Executive Summary");
    const wb = setCellValue(emptyWorkbook("e1"), "income", "revenue", emptyWorkbook("e1").periods[0]!.id, 500_000);
    const md = financialSummaryMarkdown(wb, "Acme Co");
    expect(md).toContain("Financial summary");
    expect(md).toContain("Revenue");
    const financial = sections.find((row) => row.slug === "financial_overview")!;
    const injected = injectFinancialSummary(financial, md);
    expect(injected.bodyMarkdown).toContain("Financial summary");
    expect(defaultExportFileName("cim-pdf", "Acme/Co")).toContain("_CIM_");
  });
});