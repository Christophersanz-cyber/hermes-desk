import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryWorkbookPages } from "../src/elevation/web-workbook/memory";
import { emptyWorkbook, setCellValue } from "../src/elevation/workbook";
import { auditCsv, auditJson, buildCimPdf, workbookSheetRows, writeCoverExport } from "../src/elevation/web-workbook/export";
import { demoSourceDocument } from "../src/elevation/web-workbook/demo-source";
import { figureSpan } from "../src/elevation/web-workbook/source-crop";

describe("v0.16.31 workbook cover exports and source figures", () => {
  it("writes Excel, CIM, Audit CSV, and Audit JSON from the shared pages", async () => {
    const snapshot = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner").load();
    const folder = await mkdtemp(path.join(os.tmpdir(), "workbook-export-"));
    await writeCoverExport(snapshot, "xlsx", path.join(folder, "book.xlsx"));
    await writeCoverExport(snapshot, "cim", path.join(folder, "cim.pdf"));
    await writeCoverExport(snapshot, "audit-csv", path.join(folder, "audit.csv"));
    await writeCoverExport(snapshot, "audit-json", path.join(folder, "audit.json"));
    expect(workbookSheetRows(snapshot).map((sheet) => sheet.name)).toEqual([
      "Cover", "Summary", "SDE", "Balance", "Cash flow", "Add-backs", "Assumptions", "Loan", "Debt", "Real estate", "Monthly", "Audit",
    ]);
    expect(auditCsv(snapshot.audit)).toContain("Sample workbook");
    expect(auditJson(snapshot.audit)).toContain("loaded");
    expect((await readFile(path.join(folder, "cim.pdf"))).subarray(0, 5).toString()).toBe("%PDF-");
    expect(buildCimPdf(snapshot).toString("latin1")).toContain("Contact: Example Owner");
    expect((await readFile(path.join(folder, "audit.csv"), "utf8")).length).toBeGreaterThan(20);
    expect(JSON.parse(await readFile(path.join(folder, "audit.json"), "utf8"))).toHaveLength(snapshot.audit.length);
    expect((await readFile(path.join(folder, "book.xlsx"))).length).toBeGreaterThan(100);
  });

  it("builds an invented source PDF whose cited figure can be found", () => {
    const pdf = demoSourceDocument();
    expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.bytes.toString("latin1")).toContain("1,905,000");
    expect(figureSpan("Gross receipts 1,905,000", "1,905,000")).toEqual({ start: 15, length: 9 });
  });

  it("writes an unlocked import onto the matching shared company line", () => {
    const store = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner");
    store.setLock(false, "Avery Lang", "user");
    const nps = store.load().companies.find((company) => company.code === "NPS")!;
    let workbook = emptyWorkbook("deal-example");
    const fy2025 = workbook.periods.find((period) => period.label === "FY2025") ?? workbook.periods[1]!;
    workbook = { ...setCellValue(workbook, "income", "revenue", fy2025.id, 1_111_000), importCompanyId: nps.id };
    const next = store.applyImportedWorkbook(workbook, "Avery Lang", "user");
    const revenue = next.lines.find((line) => line.companyId === nps.id && line.lineKey === "revenue" && line.period === fy2025.label);
    expect(revenue?.amountCents).toBe(111_100_000);
  });
});
