import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyWorkbookCells } from "../src/elevation/halo-actions";
import {
  buildUnifiedHaloContext,
  formatHaloHistoryBlock,
  formatHaloMemoryBlock,
  formatHaloSkillsBlock,
} from "../src/elevation/halo-context";
import { snapshotToPromptBlock } from "../src/elevation/halo-workspace-context";
import {
  buildHaloEngagementContext,
  mergeHaloSkills,
} from "../src/elevation/halo";
import {
  applyHaloSpreadToWorkbook,
  applyImportToWorkbook,
  emptyWorkbook,
  setCellValue,
} from "../src/elevation/workbook";
import {
  detectPeriodHeaders,
  parseCsvFinancial,
  parsePdfFinancialText,
  parseSpreadsheetMatrix,
} from "../src/elevation/workbook-parse";
import { parseHaloSpreadJson, summarizeHaloSpread } from "../src/shared/halo-spread";
import { parseHaloWorkspaceReply } from "../src/shared/halo-workspace";
import { formatHaloKnowledgeBlock } from "../src/shared/web-os-desktop";
import type { ElevationEngagementDetail } from "../src/shared/elevation";

const detail: ElevationEngagementDetail = {
  id: "deal-1",
  name: "Example HVAC",
  stage: "Diligence",
  value: 1_000_000,
  nextStep: "Collect statements",
  side: "sell",
  summary: "Example data only",
  clientName: "Example Owner",
  updatedAt: null,
  workspaceId: "ws-1",
  contactPhone: "",
  contactEmail: "owner@example.com",
  closingDate: null,
  closingStatus: "On track",
  milestones: "",
};

describe("v0.16.23 period header parsing", () => {
  it("reads year, TTM, YTD, and FY headers from CSV, Excel, and PDF text", () => {
    expect(detectPeriodHeaders(["Line", "2022", "2023", "TTM", "YTD"])).toEqual(["2022", "2023", "TTM", "YTD"]);
    const csv = parseCsvFinancial("Line,2022,2023,2024,TTM\nRevenue,100,200,300,320\nCash,10,12,14,15\n", "example.csv");
    expect(csv.periodLabels).toEqual(["2022", "2023", "2024", "TTM"]);
    expect(csv.rows[0]?.values).toEqual([100, 200, 300, 320]);
    const excel = parseSpreadsheetMatrix([
      ["Example P&L", "", "", ""],
      ["Line", "FY2023", "FY2024", "YTD"],
      ["Revenue", "400", "500", "260"],
    ], "example.xlsx", "xlsx");
    expect(excel.periodLabels).toEqual(["FY2023", "FY2024", "YTD"]);
    const pdf = parsePdfFinancialText([
      "Example HVAC income statement",
      "Line  2022  2023  2024  TTM",
      "Revenue  1,000  1,200  1,400  1,450",
      "Cost of goods sold  400  480  520  540",
      "Cash  50  70  90  95",
    ].join("\n"), "example.pdf");
    expect(pdf.periodLabels).toEqual(["2022", "2023", "2024", "TTM"]);
    expect(pdf.periodLabels.join(" ")).not.toMatch(/Column /);
    expect(pdf.rows.some((row) => /revenue/i.test(row.label))).toBe(true);
  });
});

describe("v0.16.23 multi-statement period-preserving import", () => {
  it("routes rows to the target statement and keeps existing periods", () => {
    let workbook = emptyWorkbook("deal-1");
    const fy = workbook.periods[0]!;
    workbook = setCellValue(workbook, "income", "revenue", fy.id, 111);
    const existingLabels = workbook.periods.map((period) => period.label);
    const next = applyImportToWorkbook(workbook, ["2022", "2023", fy.label], [
      { lineKey: "revenue", values: [10, 20, 30], statement: "income" },
      { lineKey: "cash", values: [1, 2, 3], statement: "balance" },
      { lineKey: "cfo", values: [4, 5, 6], statement: cashflowStatement() },
    ]);
    expect(next.periods.map((period) => period.label)).toEqual(expect.arrayContaining(existingLabels));
    expect(next.periods.some((period) => period.label === "2022")).toBe(true);
    expect(next.cells.income?.revenue?.[fy.id]).toBe(30);
    const cashPeriod = next.periods.find((period) => period.label === "2022")!;
    expect(next.cells.balance?.cash?.[cashPeriod.id]).toBe(1);
    expect(next.cells.cashflow?.cfo?.[cashPeriod.id]).toBe(4);
    expect(next.cells.income?.revenue?.[fy.id]).not.toBe(111);
  });

  it("applies Halo spread rows across statements and add-backs", () => {
    const workbook = emptyWorkbook("deal-1");
    const next = applyHaloSpreadToWorkbook(workbook, [
      { statement: "income", lineKey: "revenue", label: "Revenue", period: "2024", value: 900 },
      { statement: "balance", lineKey: "cash", label: "Cash", period: "2024", value: 80 },
      { statement: "sde", lineKey: "owner_addback", label: "Owner add-back", period: "2024", value: 25 },
    ]);
    const period = next.periods.find((row) => /2024/.test(row.label))!;
    expect(next.cells.income?.revenue?.[period.id]).toBe(900);
    expect(next.cells.balance?.cash?.[period.id]).toBe(80);
    expect(next.addBacks[0]?.values[period.id]).toBe(25);
  });
});

function cashflowStatement(): "cashflow" {
  return "cashflow";
}

describe("v0.16.23 Halo spread JSON", () => {
  it("validates fenced halo-spread JSON and summarizes review items", () => {
    const parsed = parseHaloSpreadJson([
      "Mapped the example P&L.",
      "```halo-spread",
      JSON.stringify({
        rows: [
          { statement: "income", lineKey: "revenue", label: "Revenue", period: "2023", value: 200, confidence: "high" },
          { statement: "income", lineKey: "cogs", label: "COGS", period: "2023", value: 80, confidence: "low", note: "Check freight" },
        ],
        skipped: [{ label: "Misc", reason: "Unmapped" }],
      }),
      "```",
    ].join("\n"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const summary = summarizeHaloSpread(parsed.payload, "Codex");
    expect(summary.appliedCount).toBe(2);
    expect(summary.countsByStatement.income).toBe(2);
    expect(summary.flagged).toHaveLength(1);
    expect(summary.skipped[0]?.label).toBe("Misc");
    expect(summary.brain).toBe("Codex");
    expect(parseHaloSpreadJson("no json here").ok).toBe(false);
  });
});

describe("v0.16.23 set_workbook_cells", () => {
  it("parses and applies set_workbook_cells actions", () => {
    const reply = parseHaloWorkspaceReply([
      "Updated the example workbook.",
      "```halo-actions",
      JSON.stringify([{
        type: "set_workbook_cells",
        engagementId: "deal-1",
        cells: [{ statement: "income", lineKey: "revenue", periodId: "p1", value: 42 }],
      }]),
      "```",
    ].join("\n"));
    expect(reply.actions[0]?.type).toBe("set_workbook_cells");
    const workbook = emptyWorkbook("deal-1");
    const periodId = workbook.periods[0]!.id;
    const next = applyWorkbookCells(workbook, [{ statement: "income", lineKey: "revenue", periodId, value: 42 }]);
    expect(next.cells.income?.revenue?.[periodId]).toBe(42);
  });
});

describe("v0.16.23 unified Halo context", () => {
  it("keeps custom skills and injects knowledge, memory, history, and workbook snapshot", () => {
    const merged = mergeHaloSkills(
      [{ id: "custom-qoe-review", enabled: true, systemPrompt: "Custom QoE prompt" }],
      [{ id: "financial-extraction", enabled: true }],
    );
    expect(merged.some((row) => row.id === "custom-qoe-review")).toBe(true);
    expect(merged.find((row) => row.id === "custom-qoe-review")?.systemPrompt).toBe("Custom QoE prompt");
    const dataDir = mkdtempSync(path.join(tmpdir(), "halo-mem-"));
    const knowledge = formatHaloKnowledgeBlock({
      sop: { query: "equity", summary: "Example SOP summary", hits: [{ citation: "Example SOP · B", sectionId: "B", heading: "Example", excerpt: "Example SOP excerpt" }] },
      industry: [{ industry: "Example HVAC", naics: "000001", sdeMultipleLow: 2, sdeMultipleHigh: 3, sdeCostPct: 40, edition: "Example" }],
      libraryItems: [{ title: "Example NDA", description: "Blank NDA excerpt", category: "form" }],
      knowledgeNotes: ["Example Knowledge note"],
      diagnostics: [],
    });
    expect(knowledge).toContain("Example SOP excerpt");
    expect(knowledge).toContain("Blank NDA excerpt");
    expect(knowledge).toContain("Example Knowledge note");
    const unavailable = formatHaloKnowledgeBlock({ sop: null, industry: [], diagnostics: ["SOP search is unavailable."] });
    expect(unavailable).toContain("SOP search is unavailable.");
    const context = buildHaloEngagementContext({
      detail,
      workbook: { periods: [{ id: "p1", label: "2024" }], cells: { income: { revenue: { p1: 10 } } }, addBacks: [] },
      cimSections: [{ id: "c1", slug: "cover", title: "Cover", sortOrder: 0, status: "draft", bodyMarkdown: "" }],
      haloSkills: merged,
      checklist: [{ id: "k1", title: "Tax returns", group: "Financial", status: "requested", notes: "" }],
      documents: [{ id: "d1", name: "Example-PL.pdf", folder: "Financial", mimeType: "application/pdf", byteSize: 10, version: 1, createdAt: null, storagePath: "" }],
    });
    expect(context.workbookLines).toContain("revenue");
    expect(context.cimSections).toContain("Cover (draft)");
    const snapshot = snapshotToPromptBlock({
      view: { area: "engagement", tab: "halo", engagementId: "deal-1" },
      engagementsSummary: [{ id: "deal-1", name: "Example HVAC", stage: "Diligence" }],
      workbook: { periods: ["2024"], kpis: { revenue: 10 }, lines: [{ statement: "income", lineKey: "revenue", label: "Revenue", values: { "2024": 10 } }] },
      cimSections: [{ id: "c1", title: "Cover", status: "draft" }],
      haloSkills: merged,
    });
    expect(snapshot).toContain("halo-actions");
    expect(snapshot).toContain("set_workbook_cells");
    const unified = buildUnifiedHaloContext({
      skills: merged,
      hermesSkills: [{ name: "filing-notes", description: "File notes", excerpt: "Keep notes short.", profile: "default" }],
      knowledge,
      memory: formatHaloMemoryBlock({ dataDir, dealMemory: ["Example advisor note"] }),
      history: [{ role: "user", text: "What was 2023 revenue?" }, { role: "assistant", text: "Example 2023 revenue is 200." }],
      snapshot: {
        view: { area: "engagement", tab: "halo", engagementId: "deal-1" },
        engagementsSummary: [{ id: "deal-1", name: "Example HVAC", stage: "Diligence" }],
        cimSections: [{ id: "c1", title: "Cover", status: "draft" }],
        haloSkills: merged,
      },
    });
    expect(formatHaloSkillsBlock(merged)).toContain("custom-qoe-review");
    expect(unified).toContain("filing-notes");
    expect(unified).toContain("Example SOP excerpt");
    expect(unified).toContain("Example advisor note");
    expect(formatHaloHistoryBlock([{ role: "user", text: "Follow up" }])).toContain("Follow up");
    expect(unified).toContain("What was 2023 revenue?");
    expect(unified).toContain("halo-actions");
  });
});
