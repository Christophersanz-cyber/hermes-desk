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
import { WorkbookCacheStore } from "../src/elevation/workbook-cache";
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
    expect(importDocumentFromGdrive).not.toHaveBeenCalled();
    expect(workbookImportFromGdrive).not.toHaveBeenCalled();
    const appraisal = [...document.querySelectorAll("button")].find((button) => button.textContent === "Example Appraisal Review.pdf");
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

  it("loads the desktop workbook JSON even when workbook_companies exists", async () => {
    const payload = {
      ...emptyWorkbook("deal-1"),
      periods: [{ id: "p2024", label: "2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { p2024: 500 }, cogs: { p2024: 200 } } },
      updatedAt: "2026-12-26T12:00:00.000Z",
    };
    const client = {
      from(table: string) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => {
            if (table === "financial_workbooks") {
              return Promise.resolve({ data: [{ id: "wb-1", payload: JSON.stringify(payload), updated_at: payload.updatedAt }], error: null });
            }
            if (table === "workbook_companies") {
              return Promise.resolve({ data: [{ id: "co-1", deal_id: "deal-1", updated_at: "2026-12-01T00:00:00.000Z" }], error: null });
            }
            if (table === "workbook_lines") {
              return Promise.resolve({
                data: [{ statement_type: "income", line_key: "gross_profit", period_id: "c1", period_label: "Column 1", amount: 8400000 }],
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
    expect(loaded?.periods.map((period) => period.label)).toEqual(["2024"]);
    expect(loaded?.cells.income?.revenue?.p2024).toBe(500);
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
            skipped: [{ label: "Example Appraisal Review.pdf", reason: "Appraisal, not a financial statement." }],
            documentKind: "non-financial",
            message: "This document is an appraisal. No workbook figures were written.",
          }) + "\n```",
          provider: "Codex",
          skillId: "financial-extraction",
          draftOnlyEmail: false,
          brainLabel: "Codex",
        }),
        workbookApplyHaloSpread: apply,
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
    await act(async () => { importBtn?.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(apply).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("appraisal");
    expect(document.body.textContent).toContain("Filed in Appraisals");
  });
});
