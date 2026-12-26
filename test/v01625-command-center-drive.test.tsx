// @vitest-environment happy-dom
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { ElevationWorkbookCim } from "../src/renderer/components/ElevationWorkbookCim";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { elevationDeskStub } from "./elevation-stub";
import { classifyImportedDocument } from "../src/elevation/financial-document";
import { parseHaloSpreadJson } from "../src/shared/halo-spread";
import { mapUpload } from "../src/elevation/row-map";
import { applyWorkbookLines, loadFinancialWorkbook } from "../src/elevation/data-workbook";
import { emptyWorkbook } from "../src/elevation/workbook";
import { WorkbookCacheStore, mergeCachedWorkbook } from "../src/elevation/workbook-cache";
import { DocumentReviewCacheStore } from "../src/elevation/document-review-cache";
import type { ElevationEngagementDetail, ElevationWorkbookBundle } from "../src/shared/elevation";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function mount(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

const signedIn = {
  signedIn: true,
  email: "advisor@example.com",
  userId: "u1",
  mfaRequired: false,
  factorId: null,
  detail: "Signed in",
  projectRef: "demo",
  workspaceError: null,
};

const engagements = [
  { id: "d1", name: "Example HVAC", stage: "Diligence", value: 1, nextStep: "" },
  { id: "d2", name: "Example Plumbing", stage: "Diligence", value: 1, nextStep: "" },
];

function commandCenter() {
  return {
    ok: true as const,
    data: {
      kpis: {
        activeEngagements: 2,
        activeEngagementsNote: "",
        pipelineValue: 0,
        pipelineOpportunities: 0,
        newPortalUploads: 1,
        awaitingApproval: 0,
      },
      engagements,
      uploads: [{ id: "u1", fileName: "Example_Tax_Return.pdf", clientName: "Example Owner", kind: "PDF", createdAt: null }],
    },
  };
}

describe("v0.16.25 Command Center Drive and workbook routing", () => {
  it("opens a Drive file picker and does not import until a file is chosen", async () => {
    const importDocumentFromGdrive = vi.fn();
    const workbookImportFromGdrive = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        sourceName: "Example_PL_2024.pdf",
        sourceKind: "pdf",
        periodLabels: ["2024"],
        rows: [{ rowIndex: 1, label: "Revenue", values: [100] }],
        mappings: [],
        rawText: "Income statement 2024 Revenue 100",
      },
    });
    window.hermesDesk = {
      openSettings: async () => undefined,
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => commandCenter(),
        engagements: async () => ({ ok: true, data: engagements }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
        gdriveStatus: async () => ({ connected: true, oauthConnected: true, account: "advisor@elevationhfc.com", detail: "Connected" }),
        listGdriveFiles: async () => ({
          ok: true,
          data: [
            { id: "file-1", name: "Example Appraisal Review.pdf" },
            { id: "file-2", name: "Example_PL_2024.pdf" },
          ],
        }),
        importDocumentFromGdrive,
        workbookImportFromGdrive,
      }),
    } as never;

    await mount(
      <ElevationWorkspace
        config={defaultElevationWorkspaceConfig()}
        onOpenSettings={() => undefined}
        active
      />,
    );
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const gdriveBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Elevation Google Drive");
    await act(async () => { gdriveBtn?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Choose one or more files. Nothing is imported until you confirm the selection.");
    expect(document.body.textContent).toContain("Example Appraisal Review.pdf");
    expect(document.querySelectorAll('.elevation-drive-file-row input[type="checkbox"]').length).toBe(2);
    expect(importDocumentFromGdrive).not.toHaveBeenCalled();
    expect(workbookImportFromGdrive).not.toHaveBeenCalled();
    const appraisal = document.querySelector('input[aria-label="Select Example Appraisal Review.pdf"]') as HTMLInputElement | null;
    expect(appraisal).toBeTruthy();
    await act(async () => { appraisal?.click(); });
    const useBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Use selected files");
    await act(async () => { useBtn?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Confirm destination engagement");
    expect(workbookImportFromGdrive).not.toHaveBeenCalled();
    const confirm = [...document.querySelectorAll("button")].find((button) => button.textContent === "Confirm destination");
    await act(async () => { confirm?.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(workbookImportFromGdrive).toHaveBeenCalledWith("d1", "file-1");
  });

  it("lets Home Import from C:\\ pick files and confirm the destination before Halo", async () => {
    const workbookImportLocalFiles = vi.fn().mockResolvedValue({
      ok: true,
      data: [{
        sourceName: "Example_PL_2024.pdf",
        sourceKind: "pdf",
        periodLabels: ["2024"],
        rows: [{ rowIndex: 1, label: "Revenue", values: [100] }],
        mappings: [],
        rawText: "Income statement 2024 Revenue 100",
      }],
    });
    window.hermesDesk = {
      openSettings: async () => undefined,
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => commandCenter(),
        engagements: async () => ({ ok: true, data: engagements }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
        workbookImportLocalFiles,
      }),
    } as never;
    await mount(
      <ElevationWorkspace
        config={defaultElevationWorkspaceConfig()}
        onOpenSettings={() => undefined}
        active
      />,
    );
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const importBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from C:\\");
    await act(async () => { importBtn?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(workbookImportLocalFiles).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Confirm destination engagement");
    expect(document.body.textContent).not.toContain("Income statement");
  });

  it("keeps Workbook in the sidebar and removes the Home Workbook & CIM button", async () => {
    window.hermesDesk = {
      openSettings: async () => undefined,
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => commandCenter(),
        engagements: async () => ({ ok: true, data: engagements }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
      }),
    } as never;
    await mount(
      <ElevationWorkspace
        config={defaultElevationWorkspaceConfig()}
        onOpenSettings={() => undefined}
        active
      />,
    );
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const homeButtons = [...document.querySelectorAll(".elevation-command-head .text-btn")].map((button) => button.textContent);
    expect(homeButtons).not.toContain("Workbook & CIM");
    const workbookBtn = [...document.querySelectorAll(".elevation-sidebar-nav button")].find((button) => button.textContent === "Workbook" || button.getAttribute("aria-label") === "Workbook");
    await act(async () => { workbookBtn?.click(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Financial Workbook & CIM");
    expect(document.body.textContent).toContain("Example HVAC");
    expect(document.body.textContent).toContain("Example Plumbing");
    expect(document.body.textContent).not.toContain("Income statement");
  });

  it("shows a short PDF badge instead of an overlapping MIME type", async () => {
    window.hermesDesk = {
      openSettings: async () => undefined,
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => commandCenter(),
        engagements: async () => ({ ok: true, data: engagements }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
      }),
    } as never;
    await mount(
      <ElevationWorkspace
        config={defaultElevationWorkspaceConfig()}
        onOpenSettings={() => undefined}
        active
      />,
    );
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    const badge = document.querySelector(".elevation-file-kind");
    expect(badge?.textContent).toBe("PDF");
    expect(document.body.textContent).toContain("Example_Tax_Return.pdf");
    expect(mapUpload({ id: "u1", name: "Example_Tax_Return.pdf", mime_type: "application/pdf" }).kind).toBe("PDF");
    expect(mapUpload({ id: "u2", name: "Example_Tax_Return.pdf", mime_type: "application/pdf" }).kind).not.toContain("/");
  });
});

describe("v0.16.25 workbook persistence and non-financial imports", () => {
  it("classifies an appraisal as non-financial and accepts an empty Halo spread", () => {
    const classified = classifyImportedDocument({
      sourceName: "Example Appraisal Review.pdf",
      rawText: "Appraisal Review. Market value 8400000. Address Example Street.",
      rows: [{ rowIndex: 1, label: "Market value", values: [8400000] }],
      periodLabels: [],
    });
    expect(classified.kind).toBe("non-financial");
    const parsed = parseHaloSpreadJson([
      "```halo-spread",
      JSON.stringify({
        rows: [],
        skipped: [{ label: "Example Appraisal Review.pdf", reason: "This is an appraisal, not a financial statement." }],
        documentKind: "non-financial",
        message: "No workbook figures were written.",
      }),
      "```",
    ].join("\n"));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.payload.rows).toHaveLength(0);
    const reviewed = parseHaloSpreadJson([
      "```halo-spread",
      JSON.stringify({
        rows: [],
        documentKind: "non-financial",
        documentType: "Appraisal",
        summary: "Example commercial appraisal for 100 Example Street.",
        facts: [
          { label: "Property", value: "100 Example Street" },
          { label: "Appraised value", value: "$1,250,000" },
        ],
        issues: [{ label: "Missing environmental report", detail: "Confirm the missing attachment." }],
      }),
      "```",
    ].join("\n"));
    expect(reviewed.ok).toBe(true);
    if (reviewed.ok) {
      expect(reviewed.payload.facts).toHaveLength(2);
      expect(reviewed.payload.issues[0]?.label).toBe("Missing environmental report");
    }
  });

  it("does not treat a line label as a period name", () => {
    const next = applyWorkbookLines(emptyWorkbook("deal-2"), [{
      statement_type: "income",
      line_key: "gross_profit",
      label: "Gross profit",
      period_id: "fy24",
      period_label: "FY2024",
      amount: 8_400_000,
    }]);
    expect(next.periods.map((period) => period.label)).toEqual(["FY2024"]);
    expect(next.cells.income?.gross_profit?.fy24).toBe(8_400_000);
  });

  it("loads the shared web workbook lines for the deal", async () => {
    const client = {
      from(table: string) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          range: () => chain.limit(),
          limit: () => {
            if (table === "workbook_companies") {
              return Promise.resolve({ data: [{ id: "co-1", workspace_id: "ws-1", deal_id: "deal-1", kind: "operating", included: true }], error: null });
            }
            if (table === "workbook_lines") {
              return Promise.resolve({
                data: [{ id: "line-rev", company_id: "co-1", page: "sde", line_key: "revenue", period: "FY2024", amount_cents: 50000 }],
                error: null,
              });
            }
            return Promise.resolve({ data: [{ id: "probe" }], error: null });
          },
        };
        return chain;
      },
    } as unknown as SupabaseClient;
    const loaded = await loadFinancialWorkbook(client, {}, "ws-1", "deal-1");
    expect(loaded?.periods.map((period) => period.label)).toEqual(["FY2024"]);
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(500);
  });

  it("rewrites the local cache after a successful save so pending sync can clear", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wb-cache-"));
    const store = new WorkbookCacheStore(dir, undefined);
    const pending = { ...emptyWorkbook("deal-1"), syncPending: true, updatedAt: "2026-12-26T12:00:00.000Z" };
    store.write(pending);
    expect(store.read("deal-1")?.syncPending).toBe(true);
    store.write({ ...pending, syncPending: false });
    expect(store.read("deal-1")?.syncPending).toBe(false);
  });

  it("keeps a pending desk workbook even when the web copy looks newer", () => {
    const cached = {
      ...emptyWorkbook("deal-1"),
      cells: { income: { revenue: { fy24: 500 } } },
      syncPending: true,
      updatedAt: "2026-12-26T10:00:00.000Z",
    };
    const remote = {
      ...emptyWorkbook("deal-1"),
      cells: { income: { revenue: { FY2024: 100 } } },
      syncPending: false,
      updatedAt: "2026-12-26T12:00:00.000Z",
    };
    const merged = mergeCachedWorkbook("deal-1", remote, cached);
    expect(merged.syncPending).toBe(true);
    expect(merged.cells.income?.revenue?.fy24).toBe(500);
  });

  it("persists Halo document reviews for an engagement", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "doc-review-"));
    const store = new DocumentReviewCacheStore(dir, undefined);
    store.write("deal-1", [{
      id: "review-1",
      engagementId: "deal-1",
      documentId: "doc-appraisal",
      documentName: "Example Appraisal Review.pdf",
      folder: "Appraisals",
      documentType: "Appraisal",
      summary: "Example commercial appraisal for 100 Example Street.",
      facts: [{ label: "Appraised value", value: "$1,250,000" }],
      issues: [{ label: "Missing environmental report", detail: "Confirm the missing attachment." }],
      brain: "Codex",
      createdAt: "2026-12-26T12:00:00.000Z",
    }]);
    expect(store.read("deal-1")[0]?.facts[0]?.value).toBe("$1,250,000");
  });
});

describe("v0.16.25 Halo refuses appraisal figures", () => {
  it("does not apply workbook cells when Halo marks the document non-financial", async () => {
    const detail: ElevationEngagementDetail = {
      id: "deal-1",
      name: "Example HVAC",
      stage: "Diligence",
      value: 1,
      nextStep: "",
      side: "sell",
      summary: "",
      clientName: "Owner",
      updatedAt: null,
      workspaceId: "ws",
      contactPhone: "",
      contactEmail: "",
      closingDate: null,
      closingStatus: "",
      milestones: "",
    };
    const bundle: ElevationWorkbookBundle = {
      workbook: {
        engagementId: "deal-1",
        workbookId: null,
        updatedAt: null,
        periods: [{ id: "p1", label: "FY2024", kind: "historical", sortOrder: 0 }],
        cells: {},
        addBacks: [],
        assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
        syncPending: false,
        source: "cache",
      },
      metrics: [],
    };
    const apply = vi.fn();
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookImportLocalFiles: async () => ({
          ok: true,
          data: [{
            sourceName: "Example Appraisal Review.pdf",
            sourceKind: "pdf",
            periodLabels: [],
            rows: [{ rowIndex: 1, label: "Market value", values: [8400000] }],
            mappings: [],
            rawText: "Appraisal Review market value 8400000",
            sourcePath: "C:\\Elevation HFC\\Deals\\Example Appraisal Review.pdf",
          }],
        }),
        fileImportedDocument: async () => ({
          ok: true,
          data: {
            id: "doc-appraisal",
            name: "Example Appraisal Review.pdf",
            folder: "Appraisals",
            mimeType: "application/pdf",
            byteSize: 12,
            version: 1,
            createdAt: "2026-12-26T12:00:00.000Z",
            storagePath: "demo/appraisal.pdf",
          },
        }),
        haloRun: async () => ({
          ok: true,
          text: "```halo-spread\n" + JSON.stringify({
            rows: [],
            skipped: [],
            documentKind: "non-financial",
            documentType: "Appraisal",
            summary: "Example commercial appraisal for 100 Example Street.",
            facts: [
              { label: "Property", value: "Example commercial building, 100 Example Street" },
              { label: "Appraised value", value: "$1,250,000" },
              { label: "Effective date", value: "15 November 2026" },
              { label: "Notable findings", value: "Roof replacement noted in 2024." },
            ],
            issues: [{ label: "Missing environmental report", detail: "Confirm the missing attachment." }],
            message: "This document is an appraisal. No workbook figures were written.",
          }) + "\n```",
          provider: "Codex",
          skillId: "financial-extraction",
          draftOnlyEmail: false,
          brainLabel: "Codex",
        }),
        workbookApplyHaloSpread: apply,
        saveDocumentReview: async (_engagementId, review) => ({ ok: true, data: review }),
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    const importBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from C:\\");
    await act(async () => { importBtn?.click(); await new Promise((resolve) => setTimeout(resolve, 40)); });
    expect(apply).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Halo document reviews");
    expect(document.body.textContent).toContain("100 Example Street");
    expect(document.body.textContent).toContain("$1,250,000");
    expect(document.body.textContent).toContain("15 November 2026");
    expect(document.body.textContent).toContain("Missing environmental report");
    expect(document.body.textContent).not.toContain("Halo populated 0 cell");
    expect(document.body.textContent).not.toContain("Halo Spread Summary");
  });

  it("keeps every imported file visible when a batch mixes an appraisal and a P&L", async () => {
    const detail: ElevationEngagementDetail = {
      id: "deal-1",
      name: "Example HVAC",
      stage: "Diligence",
      value: 1,
      nextStep: "",
      side: "sell",
      summary: "",
      clientName: "Owner",
      updatedAt: null,
      workspaceId: "ws",
      contactPhone: "",
      contactEmail: "",
      closingDate: null,
      closingStatus: "",
      milestones: "",
    };
    const bundle: ElevationWorkbookBundle = {
      workbook: {
        engagementId: "deal-1",
        workbookId: null,
        updatedAt: null,
        periods: [{ id: "p1", label: "FY2024", kind: "historical", sortOrder: 0 }],
        cells: {},
        addBacks: [],
        assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
        syncPending: false,
        source: "cache",
      },
      metrics: [],
    };
    const apply = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        bundle,
        summary: {
          countsByStatement: { income: 1 },
          periods: ["FY2024"],
          flagged: [],
          skipped: [],
          brain: "Codex",
          appliedCount: 1,
        },
      },
    });
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookImportLocalFiles: async () => ({
          ok: true,
          data: [
            {
              sourceName: "Example Appraisal Review.pdf",
              sourceKind: "pdf",
              periodLabels: [],
              rows: [],
              mappings: [],
              rawText: "Appraisal Review. Property 100 Example Street.",
              sourcePath: "C:\\Elevation HFC\\Deals\\Example Appraisal Review.pdf",
            },
            {
              sourceName: "Example_PL_2024.pdf",
              sourceKind: "pdf",
              periodLabels: ["FY2024"],
              rows: [{ rowIndex: 1, label: "Revenue", values: [100] }],
              mappings: [],
              rawText: "Income statement FY2024 Revenue 100",
              sourcePath: "C:\\Elevation HFC\\Deals\\Example_PL_2024.pdf",
            },
          ],
        }),
        fileImportedDocument: async () => ({
          ok: true,
          data: {
            id: "doc-appraisal",
            name: "Example Appraisal Review.pdf",
            folder: "Appraisals",
            mimeType: "application/pdf",
            byteSize: 12,
            version: 1,
            createdAt: "2026-12-26T12:00:00.000Z",
            storagePath: "demo/appraisal.pdf",
          },
        }),
        haloRun: async (_engagementId, request) => {
          const name = request.importPreview?.sourceName ?? "";
          if (/appraisal/i.test(name)) {
            return {
              ok: true,
              text: "```halo-spread\n" + JSON.stringify({
                rows: [],
                documentKind: "non-financial",
                documentType: "Appraisal",
                summary: "Example commercial appraisal for 100 Example Street.",
                facts: [{ label: "Property", value: "100 Example Street" }],
                issues: [{ label: "Missing environmental report", detail: "Confirm the missing attachment." }],
              }) + "\n```",
              provider: "Codex",
              skillId: "financial-extraction",
              draftOnlyEmail: false,
              brainLabel: "Codex",
            };
          }
          return {
            ok: true,
            text: "```halo-spread\n" + JSON.stringify({
              rows: [{ statement: "income", lineKey: "revenue", label: "Revenue", period: "FY2024", value: 100, confidence: "high" }],
              skipped: [],
              documentKind: "financial",
            }) + "\n```",
            provider: "Codex",
            skillId: "financial-extraction",
            draftOnlyEmail: false,
            brainLabel: "Codex",
          };
        },
        workbookApplyHaloSpread: apply,
        saveDocumentReview: async (_engagementId, review) => ({ ok: true, data: review }),
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    const importBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from C:\\");
    await act(async () => { importBtn?.click(); await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Example Appraisal Review.pdf");
    expect(document.body.textContent).toContain("100 Example Street");
    expect(document.body.textContent).toContain("Halo populated 1 cell");
    expect(document.body.textContent).not.toContain("Halo populated 0 cell");
  });
});
