// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ElevationWorkbookPages } from "../src/renderer/components/ElevationWorkbookPages";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { MemoryWorkbookPages } from "../src/elevation/web-workbook/memory";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

describe("v0.16.32 workbook spacing and first-round parity UI", () => {
  it("keeps Source and Real Estate amounts off the figures and labels", async () => {
    const store = MemoryWorkbookPages.invented("deal-example", "Example HVAC", "Example Owner");
    window.hermesDesk = { elevation: elevationDeskStub() } as never;
    await render(<ElevationWorkbookPages snapshot={store.load()} onNotice={() => undefined} onReload={() => undefined} />);
    const sde = [...document.querySelectorAll("button")].find((button) => button.textContent === "SDE Bridge");
    await act(async () => { sde?.click(); await Promise.resolve(); });
    const income = [...document.querySelectorAll("h3")].find((node) => (node.textContent || "").includes("Income statement"));
    expect(income).toBeTruthy();
    const figureSource = document.querySelector(".elevation-web-workbook-figure-source");
    expect(figureSource).toBeTruthy();
    expect(figureSource?.querySelectorAll("button").length).toBeGreaterThanOrEqual(2);
    expect(figureSource?.textContent || "").toMatch(/\d/);
    expect([...figureSource!.querySelectorAll("button")].some((button) => button.textContent === "Source")).toBe(true);

    const estate = [...document.querySelectorAll("button")].find((button) => button.textContent === "Real Estate");
    await act(async () => { estate?.click(); await Promise.resolve(); });
    const row = document.querySelector(".elevation-web-workbook-estate-row");
    expect(row).toBeTruthy();
    expect(row?.querySelector("span")?.textContent || "").toMatch(/cash flow/i);
    expect(row?.querySelector("button")?.textContent || "").toMatch(/\d/);
  });

  it("shows industry fields, Approve on Approvals, and seller intake answers", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "advisor@elevationhfc.com",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
          workspaceError: null,
        }),
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 1 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        searchIndustry: async () => ({
          ok: true,
          data: [{
            industry: "Example HVAC services",
            naics: "000001",
            sdeMultipleLow: 2.1,
            sdeMultipleHigh: 3.4,
            sdeCostPct: 42,
            ebitdaPct: 30,
            netIncomePct: 18,
            costStructure: "SDE 42% of sales · EBITDA 30% · Net income 18%",
            notes: "Example data notes",
            edition: "2026-10",
          }],
        }),
        searchSop: async () => ({ ok: true, data: { query: "", summary: "Example browse summary", hits: [] } }),
        webOsLibrary: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({
          ok: true,
          data: [{ id: "g1", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Diligence", gateName: "QoE scope approval", status: "pending", decidedBy: "", note: "", createdAt: "2026-12-19T12:00:00.000Z" }],
        }),
        decideApprovalGate: async () => ({
          ok: true,
          data: [{ id: "g1", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Diligence", gateName: "QoE scope approval", status: "approved", decidedBy: "advisor@elevationhfc.com", note: "", createdAt: "2026-12-19T12:00:00.000Z" }],
        }),
        auditLog: async () => ({
          ok: true,
          data: [
            { id: "a1", kind: "Workbook audit", title: "Revenue", detail: "Example data", createdAt: "2026-12-21T16:00:00.000Z", engagementId: "deal-1", engagementName: "Acme HVAC Services", source: "workbook" },
            { id: "a2", kind: "Agent session", title: "Example SDE review", detail: "Example data", createdAt: "2026-12-21T17:10:00.000Z", engagementId: "deal-1", engagementName: "Acme HVAC Services", source: "agent", steps: [{ id: "s1", title: "Read workbook", detail: "Opened SDE Bridge" }] },
          ],
        }),
        auditAdminState: async () => ({ ok: true, data: { admin: true, locked: false } }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        engagement: async () => ({
          ok: true,
          data: {
            id: "deal-1",
            name: "Acme HVAC Services",
            stage: "Diligence",
            value: 1,
            nextStep: "Review intake",
            side: "sell",
            summary: "Example data",
            clientName: "Acme Owner LLC",
            updatedAt: "2026-12-22T11:00:00.000Z",
            workspaceId: "ws-1",
            contactPhone: "",
            contactEmail: "owner@acmehvac.example",
            closingDate: null,
            closingStatus: "open",
            milestones: "",
          },
        }),
        sellerIntake: async () => ({
          ok: true,
          data: {
            submittedAt: "2026-12-22T14:00:00.000Z",
            source: "client-intake",
            answers: [{ label: "Company", value: "Acme HVAC Services" }, { label: "Looking for", value: "Sell the business" }],
            detail: "Company: Acme HVAC Services. Looking for: Sell the business.",
          },
        }),
      }),
    } as never;

    await render(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const knowledge = [...document.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Knowledge");
    await act(async () => { (knowledge as HTMLButtonElement).click(); });
    await flush();
    const industry = [...document.querySelectorAll(".elevation-view-toggle button")].find((node) => node.textContent === "Industry Benchmarks");
    await act(async () => { (industry as HTMLButtonElement).click(); });
    await flush();
    expect(document.body.textContent).toContain("EBITDA %");
    expect(document.body.textContent).toContain("Net income %");
    expect(document.body.textContent).toContain("Example data notes");
    expect(document.body.textContent).toContain("SDE 42% of sales · EBITDA 30% · Net income 18%");

    const approvals = [...document.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Approvals");
    await act(async () => { (approvals as HTMLButtonElement).click(); });
    await flush();
    expect(document.body.textContent).toContain("Approve");
    expect(document.body.textContent).toContain("Reject");

    const audit = [...document.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Audit Log");
    await act(async () => { (audit as HTMLButtonElement).click(); });
    await flush();
    expect(document.body.textContent).toContain("Workbook audit");
    expect(document.body.textContent).toContain("Read workbook");

    const engagements = [...document.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Engagements");
    await act(async () => { (engagements as HTMLButtonElement).click(); });
    await flush();
    const deal = [...document.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    await act(async () => { (deal as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(document.body.textContent).toContain("Seller intake answers");
    expect(document.body.textContent).toContain("Sell the business");
  });
});
