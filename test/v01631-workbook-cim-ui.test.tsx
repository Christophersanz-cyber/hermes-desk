// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ElevationWorkbookCim } from "../src/renderer/components/ElevationWorkbookCim";
import { MemoryWorkbookPages } from "../src/elevation/web-workbook/memory";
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
  clientName: "Example Owner",
  updatedAt: null,
  workspaceId: "ws",
  contactPhone: "",
  contactEmail: "",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

function bundle(pages?: ElevationWorkbookBundle["pages"], pagesError?: string): ElevationWorkbookBundle {
  return {
    workbook: {
      engagementId: "deal-1",
      workbookId: null,
      updatedAt: null,
      periods: [{ id: "p1", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { p1: 999 } } },
      addBacks: [],
      assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      syncPending: false,
      source: "cache",
      locked: true,
    },
    metrics: [],
    pages,
    pagesError,
  };
}

describe("v0.16.31 workbook shell", () => {
  it("hides the old grid when shared pages load and keeps import tools", async () => {
    const pages = MemoryWorkbookPages.invented("deal-1", "Example HVAC", "Example Owner").load();
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle(pages) }),
        cimLoad: async () => ({ ok: true, data: [] }),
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
    expect(document.body.textContent).toContain("Consolidated summary");
    expect(document.body.textContent).toContain("Import from C:\\");
    expect(document.body.textContent).toContain("Import from Elevation Google Drive");
    expect(document.body.textContent).toContain("Review spreads with Halo");
    expect(document.body.textContent).toContain("Export Excel");
    expect(document.body.textContent).not.toContain("Derived metrics");
    expect(document.querySelector(".elevation-fin-input")).toBeNull();
  });

  it("shows a retry when shared pages fail to load", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle(undefined, "The shared workbook pages could not be loaded.") }),
        cimLoad: async () => ({ ok: true, data: [] }),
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
    expect(document.body.textContent).toContain("The shared workbook pages could not be loaded.");
    expect([...document.querySelectorAll("button")].some((button) => button.textContent === "Retry")).toBe(true);
    expect(document.body.textContent).not.toContain("Derived metrics");
  });

  it("keeps the local income grid when no shared pages are stored", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: bundle() }),
        cimLoad: async () => ({ ok: true, data: [] }),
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
    expect(document.body.textContent).toContain("Derived metrics");
    expect(document.body.textContent).toContain("Revenue");
  });
});
