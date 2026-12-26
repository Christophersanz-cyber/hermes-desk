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
  contactPhone: "(555) 214-8820",
  contactEmail: "owner@acmehvac.example",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

describe("v0.16.25 Elevation inbox, clients, and restore", () => {
  it("opens a pending invitation on Portals & NDAs and highlights that invitation", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        inbox: async () => ({
          ok: true,
          data: [{
            id: "invite:inv-client",
            title: "Elevate Web OS client invitation pending",
            subtitle: "Acme HVAC Services · Acme Owner LLC · owner@acmehvac.example · client",
            createdAt: "2026-12-22T11:00:00.000Z",
            status: "pending",
            source: "invitation",
            engagementId: "deal-1",
            engagementName: "Acme HVAC Services",
          }],
        }),
        listQuestions: async () => ({ ok: true, data: [] }),
        portalState: async () => ({
          ok: true,
          data: {
            liveUrl: "https://elevation-web-os.example",
            access: [],
            invitationsPending: 1,
            invitations: [{
              id: "inv-client",
              dealId: "deal-1",
              email: "owner@acmehvac.example",
              organization: "Acme Owner LLC",
              contactName: "Acme Owner LLC",
              role: "client",
              tier: "teaser",
              status: "pending",
              expiresAt: "2027-01-21T17:00:00.000Z",
              createdAt: "2026-12-22T11:00:00.000Z",
              consumedAt: null,
            }],
          },
        }),
        clientLink: async () => ({ ok: true, data: { dealId: "deal-1", link: null, draft: null } }),
        listNdaEnvelopes: async () => ({ ok: true, data: { envelopes: [], legacySignedAccesses: [] } }),
        contacts: async () => ({ ok: true, data: [] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const inbox = [...host.querySelectorAll(".elevation-tabs button")].find((node) => (node.textContent || "").startsWith("Inbox"));
    await act(async () => { (inbox as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const item = [...host.querySelectorAll(".elevation-inbox-item")].find((node) => (node.textContent || "").includes("client invitation"));
    await act(async () => { (item as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Portals & NDAs");
    expect(host.querySelector(".elevation-invitation-focus")?.textContent).toContain("owner@acmehvac.example");
    expect(host.textContent).toContain("pending invitation");
    expect(host.textContent).not.toContain("No summary yet");
  });

  it("searches clients and opens a dashboard with linked engagement records", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
        clients: async () => ({
          ok: true,
          data: [
            { id: "c1", name: "Acme Owner LLC", company: "Acme HVAC Services", email: "owner@acmehvac.example", phone: "(555) 214-8820", kind: "owner", businessName: "Acme HVAC Services" },
            { id: "c2", name: "Summit Plumbing Group", company: "Summit Plumbing Group", email: "hello@summitplumbing.example", phone: "(555) 310-4410", kind: "business", businessName: "Summit Plumbing Group" },
          ],
        }),
        clientDashboard: async (id) => ({
          ok: true,
          data: id === "c1" ? {
            client: { id: "c1", name: "Acme Owner LLC", company: "Acme HVAC Services", email: "owner@acmehvac.example", phone: "(555) 214-8820", kind: "owner", businessName: "Acme HVAC Services" },
            engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }],
            documents: [{ id: "d1", name: "Tax return.pdf", folder: "Client portal", kind: "Financial", createdAt: null, engagementId: "deal-1", engagementName: "Acme HVAC Services" }],
            invitations: [],
            access: [{
              id: "a1",
              email: "owner@acmehvac.example",
              organization: "Acme Owner LLC",
              contactName: "Acme Owner LLC",
              tier: "client",
              role: "owner",
              revoked: false,
              ndaSignedAt: "2026-12-01T00:00:00.000Z",
              engagementId: "deal-1",
              engagementName: "Acme HVAC Services",
            }],
            questions: [],
            activity: [{
              id: "act-1",
              kind: "Portal",
              title: "Portal invitation",
              detail: "Acme Owner LLC is linked to Acme HVAC Services.",
              createdAt: "2026-12-22T11:00:00.000Z",
              engagementId: "deal-1",
              engagementName: "Acme HVAC Services",
              source: "activity",
            }],
          } : null,
        }),
        engagement: async () => ({ ok: true, data: detail }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const clients = [...host.querySelectorAll(".elevation-tabs button")].find((node) => (node.textContent || "").startsWith("Clients"));
    await act(async () => { (clients as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const search = host.querySelector("[aria-label='Search clients']") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(search, "214-8820");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(host.textContent).toContain("Acme Owner LLC");
    expect(host.textContent).not.toContain("Summit Plumbing Group");
    const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme Owner LLC"));
    await act(async () => { (row as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("← Clients / Acme Owner LLC");
    expect(host.textContent).toContain("owner@acmehvac.example");
    expect(host.textContent).toContain("Tax return.pdf");
    const accessRow = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("NDA signed"));
    expect(accessRow?.textContent).toContain("owner");
    expect(accessRow?.textContent).not.toContain("owner · NDA signed");
    expect(host.textContent).not.toContain("2026-12-22T11:00:00.000Z");
    expect(host.textContent).toMatch(/2026/);
    const engagement = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC Services"));
    await act(async () => { (engagement as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeTruthy();
  });
});
