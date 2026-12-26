// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  document.body.innerHTML = "";
  window.localStorage.clear();
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

const signedIn = {
  signedIn: true,
  email: "advisor@elevationhfc.com",
  userId: "u1",
  mfaRequired: false,
  factorId: null,
  detail: "Signed in",
  projectRef: "demo",
};

const detail = {
  id: "deal-1",
  name: "Acme HVAC Services",
  stage: "Diligence",
  value: 1,
  nextStep: "",
  side: "sell",
  summary: "Example data",
  clientName: "Acme Owner LLC",
  updatedAt: null,
  workspaceId: "ws",
  contactPhone: "",
  contactEmail: "owner@acmehvac.example",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

const thread = {
  id: "q1",
  dealId: "deal-1",
  businessName: "Acme HVAC Services",
  contactName: "Acme Owner LLC",
  clientEmail: "owner@acmehvac.example",
  needsReply: true,
  updatedAt: "2026-12-21T16:40:00.000Z",
  messages: [{ id: "m1", role: "client" as const, body: "Can you confirm the working-capital peg?", createdAt: "2026-12-21T16:40:00.000Z", authorName: "Acme Owner LLC" }],
};

describe("v0.16.21 Elevation sidebar, deal hubs, and client questions", () => {
  it("resets to Workspace Home from the Elevation HFC brand and keeps a collapse toggle", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        listQuestions: async () => ({ ok: true, data: [thread] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    expect(host.querySelector(".elevation-sidebar")).toBeTruthy();
    expect(host.querySelector("[aria-label='Collapse Elevation sidebar']")).toBeTruthy();
    expect(host.querySelectorAll(".elevation-sidebar-nav .elevation-nav-icon svg").length).toBeGreaterThanOrEqual(11);
    expect(host.querySelector("[aria-label='Home'] svg")).toBeTruthy();
    expect(host.textContent).not.toContain("WORKSPACE");
    expect(host.textContent).not.toContain("rqlvfntrijwxxhufzffi");
    const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    await act(async () => { (row as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeTruthy();
    await act(async () => { (host.querySelector(".elevation-home-reset") as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeNull();
    expect(host.textContent).toContain("Command Center");
    const again = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    await act(async () => { (again as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeTruthy();
    await act(async () => {
      root!.render(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} homeNonce={1} />);
    });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeNull();
    expect(host.textContent).toContain("Command Center");
  });

  it("shows six deal hubs, a single header, and the actions menu", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        listQuestions: async () => ({ ok: true, data: [thread] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    await act(async () => { (row as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    const hubs = [...host.querySelectorAll(".elevation-subtabs button")].map((node) => node.textContent);
    expect(hubs).toEqual(["Overview", "Documents", "Portals & NDAs", "Contacts & Q&A", "Workbook & Halo", "Loans & Underwriting"]);
    expect(host.textContent).toContain("← Engagements / Acme HVAC Services");
    expect(host.textContent).not.toContain("← Back");
    await act(async () => { (host.querySelector("[aria-label='Deal actions']") as HTMLButtonElement).click(); });
    expect(host.textContent).toContain("Open local deal folder");
    expect(host.textContent).toContain("C:\\Elevation HFC\\Deals\\Acme HVAC Services");
    expect(host.textContent).toContain("Delete engagement");
  });

  it("lists client questions in Inbox and can send an advisor reply", async () => {
    const replies: string[] = [];
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 0, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
        inbox: async () => ({ ok: true, data: [] }),
        listQuestions: async () => ({ ok: true, data: [thread] }),
        replyQuestion: async (_dealId, reply) => {
          replies.push(reply);
          return { ok: true, data: { thread: { ...thread, needsReply: false }, emailed: true } };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const inbox = [...host.querySelectorAll(".elevation-tabs button")].find((node) => (node.textContent || "").startsWith("Inbox"));
    await act(async () => { (inbox as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Client questions");
    expect(host.textContent).toContain("Awaiting reply");
    expect(host.textContent).toContain("Can you confirm the working-capital peg?");
    const box = host.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(box, "The peg stays at the example working-capital figure.");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const send = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send reply") as HTMLButtonElement;
    await act(async () => { send.click(); });
    await flush();
    expect(replies).toEqual(["The peg stays at the example working-capital figure."]);
  });
});
