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
    expect(document.body.textContent).toContain("Contact: Example Owner");
    expect(document.body.textContent).toContain("Combined view:");
    expect(document.body.textContent).toContain("Unassigned: Sales export.xlsx");
    expect(document.body.textContent).toContain("NPS · Northshore Pump Services, Inc.");
    const debt = [...document.querySelectorAll("button")].find((button) => button.textContent === "Debt Schedule");
    await act(async () => { debt?.click(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Harbor Bank equipment loan");
    expect(document.body.textContent).toContain("186,500");
    expect(document.body.textContent).toContain("Loan balances for included companies 228,500");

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

  it("opens Cover exports and the original source document", async () => {
    const store = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner");
    const exported = vi.fn(async () => ({ ok: true as const, data: { folder: "C:\\Exports", filePath: "C:\\Exports\\Example-workbook.xlsx" } }));
    const source = vi.fn(async () => ({
      ok: true as const,
      data: { documentId: "demo-nps-2025-1120", name: "NPS 2025 1120.pdf", mimeType: "application/pdf", bytesBase64: Buffer.from("%PDF-1.4 invented").toString("base64") },
    }));
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookCoverExport: exported as never,
        workbookSourceDocument: source as never,
      }),
    } as never;
    await render(
      <ElevationWorkbookPages snapshot={store.load()} onNotice={() => undefined} onReload={() => undefined} />,
    );
    const cover = [...document.querySelectorAll("button")].find((button) => button.textContent === "Cover");
    await act(async () => { cover?.click(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Excel workbook");
    expect(document.body.textContent).toContain("CIM and deal summary");
    expect(document.body.textContent).toContain("Audit CSV");
    expect(document.body.textContent).toContain("Audit JSON");
    const excel = [...document.querySelectorAll("button")].find((button) => button.textContent === "Excel workbook");
    await act(async () => { excel?.click(); await Promise.resolve(); });
    expect(exported).toHaveBeenCalledWith("deal-example", "xlsx");

    const sde = [...document.querySelectorAll("button")].find((button) => button.textContent === "SDE Bridge");
    await act(async () => { sde?.click(); await Promise.resolve(); });
    const figure = [...document.querySelectorAll("button")].find((button) => button.textContent === "1,905,000");
    await act(async () => { figure?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(source).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Source of 1,905,000");
    expect(document.body.textContent).toContain("NPS 2025 1120.pdf");
  });
});
