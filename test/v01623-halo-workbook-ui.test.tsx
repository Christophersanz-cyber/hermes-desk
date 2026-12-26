// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ElevationHaloPanel } from "../src/renderer/components/ElevationHaloPanel";
import { ElevationWorkbookCim } from "../src/renderer/components/ElevationWorkbookCim";
import { elevationDeskStub } from "./elevation-stub";
import type { ElevationEngagementDetail, ElevationWorkbookBundle } from "../src/shared/elevation";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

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

function emptyBundle(): ElevationWorkbookBundle {
  return {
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
}

describe("v0.16.23 Halo workbook navigation", () => {
  it("shows Back to Financial Workbook and auto-runs the SDE review skill", async () => {
    const haloRun = vi.fn(async () => ({
      ok: true as const,
      text: "Example SDE review",
      provider: "Codex",
      skillId: "sde-ebitda-review" as const,
      draftOnlyEmail: false,
      brainLabel: "Codex",
      fallbackUsed: false,
    }));
    window.hermesDesk = {
      elevation: elevationDeskStub({
        haloSkills: async () => ({
          ok: true,
          data: {
            skills: [{ id: "sde-ebitda-review", name: "SDE review", description: "", enabled: true, systemPrompt: "", userPromptTemplate: "", draftOnlyEmail: false }],
            source: "merged",
          },
        }),
        haloRun,
      }),
    } as never;
    const onBack = vi.fn();
    await render(
      <ElevationHaloPanel
        detail={detail}
        launch={{ skillId: "sde-ebitda-review", returnToTab: "workbook", autoRun: true }}
        cimSections={[]}
        onApplyCim={() => undefined}
        onNotice={() => undefined}
        onBackToWorkbook={onBack}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("← Back to Financial Workbook");
    expect(haloRun).toHaveBeenCalled();
    expect(haloRun.mock.calls[0]?.[1]).toMatchObject({ skillId: "sde-ebitda-review" });
    await act(async () => {
      document.querySelector<HTMLButtonElement>(".elevation-halo-back")?.click();
    });
    expect(onBack).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Codex");
  });
});

describe("v0.16.23 Halo spread summary UI", () => {
  it("auto-spreads an import, shows the review summary, and can undo", async () => {
    const bundle = emptyBundle();
    const haloRun = vi.fn(async () => ({
      ok: true as const,
      text: "```halo-spread\n" + JSON.stringify({
        rows: [{ statement: "income", lineKey: "revenue", label: "Revenue", period: "FY2024", value: 500, confidence: "medium", note: "Confirm" }],
        skipped: [{ label: "Misc", reason: "Unmapped" }],
      }) + "\n```",
      provider: "Claude Code",
      skillId: "financial-extraction" as const,
      draftOnlyEmail: false,
      brainLabel: "Claude Code",
    }));
    const apply = vi.fn(async () => ({
      ok: true as const,
      data: {
        bundle: {
          ...bundle,
          workbook: {
            ...bundle.workbook,
            cells: { income: { revenue: { p1: 500 } } },
          },
        },
        summary: {
          countsByStatement: { income: 1 },
          periods: ["FY2024"],
          flagged: [{ statement: "income", lineKey: "revenue", label: "Revenue", period: "FY2024", value: 500, confidence: "medium", note: "Confirm" }],
          skipped: [{ label: "Misc", reason: "Unmapped" }],
          brain: "Claude Code",
          appliedCount: 1,
        },
      },
    }));
    const undo = vi.fn(async () => ({ ok: true as const, data: bundle }));
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookImportLocalFiles: async () => ({
          ok: true,
          data: [{
            sourceName: "example.csv",
            sourceKind: "csv",
            periodLabels: ["FY2024"],
            rows: [{ rowIndex: 1, label: "Revenue", values: [500] }],
            mappings: [{ rowIndex: 1, lineKey: "revenue", enabled: true, statement: "income" }],
            rawText: "Revenue,500",
          }],
        }),
        haloRun,
        workbookApplyHaloSpread: apply,
        workbookUndoImport: undo,
      }),
      openSettings: async () => undefined,
    } as never;
    await render(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    const importBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from C:\\");
    await act(async () => { importBtn?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(haloRun).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Halo Spread Summary — Review & Edit");
    expect(document.body.textContent).toContain("Claude Code");
    expect(document.body.textContent).toContain("Misc");
    expect(document.body.textContent).toContain("Manual row mapping");
    const undoBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Undo import");
    await act(async () => { undoBtn?.click(); await Promise.resolve(); });
    expect(undo).toHaveBeenCalled();
  });
});
