// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ElevationWorkbookPages } from "../src/renderer/components/ElevationWorkbookPages";
import { MemoryWorkbookPages } from "../src/elevation/web-workbook/memory";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

describe("v0.16.31 desktop web workbook pages", () => {
  it("shows debt schedule pages, filters, lock, and unassigned files", async () => {
    const store = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner");
    const snapshot = store.load();
    const update = vi.fn(async (_deal: string, lineId: string, patch: { amountCents?: number | null }) => {
      const pages = store.updateLine(lineId, patch, "Avery Lang", "user");
      return { ok: true as const, data: { workbook: { locked: pages.lock.locked }, metrics: [], pages } };
    });
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookSetLock: async (_id, locked) => {
          const pages = store.setLock(locked, "Avery Lang", "user");
          return { ok: true as const, data: { workbook: { locked: pages.lock.locked }, metrics: [], pages } as never };
        },
        workbookUpdateLine: update as never,
        workbookAssignFile: async (_deal, fileId, companyId) => {
          const pages = store.assignFile(fileId, companyId, "Avery Lang", "user");
          return { ok: true as const, data: { workbook: { locked: pages.lock.locked }, metrics: [], pages } as never };
        },
      }),
    } as never;

    let current = snapshot;
    const reload = (next: typeof snapshot) => { current = next; };
    await render(
      <ElevationWorkbookPages snapshot={current} onNotice={() => undefined} onReload={reload} />,
    );
    expect(document.body.textContent).toContain("Debt Schedule");
    expect(document.body.textContent).toContain("Consolidated Summary");
    expect(document.body.textContent).toContain("SDE Bridge");
    expect(document.body.textContent).toContain("Month-by-Month");
    expect(document.body.textContent).toContain("This page is locked.");
    expect(document.body.textContent).toContain("Harbor Bank equipment loan");
    expect(document.body.textContent).toContain("186,500");
    expect(document.body.textContent).toContain("Loan balances for included companies 228,500");
    expect(document.body.textContent).toContain("Unassigned: Sales export.xlsx");
    expect(document.body.textContent).toContain("NPS · Northshore Pump Services, Inc.");

    const unlock = [...document.querySelectorAll("button")].find((button) => button.textContent === "Locked");
    await act(async () => { unlock?.click(); await Promise.resolve(); });
    await render(
      <ElevationWorkbookPages snapshot={store.load()} onNotice={() => undefined} onReload={reload} />,
    );
    expect(document.body.textContent).toContain("Editing is on.");

    const assign = [...document.querySelectorAll("button")].find((button) => button.textContent === "Assign file");
    await act(async () => { assign?.click(); await Promise.resolve(); });
    await render(
      <ElevationWorkbookPages snapshot={store.load()} onNotice={() => undefined} onReload={reload} />,
    );
    const unassigned = [...document.querySelectorAll("button")].find((button) => button.textContent?.startsWith("Unassigned"));
    await act(async () => { unassigned?.click(); await Promise.resolve(); });
    await render(
      <ElevationWorkbookPages snapshot={store.load()} onNotice={() => undefined} onReload={reload} />,
    );
    expect(document.body.textContent).toContain("Unassigned files");
  });
});
