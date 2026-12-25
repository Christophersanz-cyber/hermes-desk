// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { CLIENT_LINK_COPY, CLIENT_LINK_ORIGIN } from "../src/shared/client-link";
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

const detail = {
  id: "deal-1",
  name: "Acme HVAC Services",
  stage: "Diligence",
  value: 1,
  nextStep: "",
  side: "sell",
  summary: "Example data",
  clientName: "Primary contact",
  updatedAt: null,
  workspaceId: "ws",
  contactPhone: "",
  contactEmail: "owner@acmehvac.example",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

const signedIn = {
  signedIn: true,
  email: "advisor@elevationhfc.com",
  userId: "u1",
  mfaRequired: false,
  factorId: null,
  detail: "Signed in",
  projectRef: "demo",
};

async function openPortal(host: HTMLElement) {
  await flush();
  await flush();
  const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
  await act(async () => { (row as HTMLTableRowElement).click(); });
  await flush();
  await flush();
  const tab = [...host.querySelectorAll(".elevation-subtabs button")].find((node) => node.textContent === "Portals & NDAs");
  await act(async () => { (tab as HTMLButtonElement).click(); });
  await flush();
  await flush();
}

describe("v0.16.11 client upload link UI", () => {
  it("shows no link yet, skips the Primary contact placeholder, and can create a link", async () => {
    let created = false;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async (input) => {
          if (input.action === "create") {
            created = true;
            return {
              ok: true,
              data: {
                link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: input.email ?? "", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
                draft: { to: input.email ?? "", subject: "Upload", body: `Use ${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload` },
              },
            };
          }
          if (created) {
            return {
              ok: true,
              data: {
                link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
                draft: { to: "owner@acmehvac.example", subject: "Upload", body: `Use ${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload` },
              },
            };
          }
          return { ok: true, data: { link: null, draft: null } };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain("Client upload link");
    expect(host.textContent).toContain(CLIENT_LINK_COPY.anyone);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.sendYourself);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.none);
    expect(host.textContent).toContain("Refresh");
    const name = host.querySelector('input[aria-label="Contact name"]') as HTMLInputElement;
    expect(name.value).toBe("");
    const create = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create link");
    await act(async () => { create?.click(); });
    await flush();
    await flush();
    expect(created).toBe(true);
    expect(host.textContent).toContain("Copy link");
    expect(host.textContent).toContain("Status · Active");
  });

  it("shows an active link and copies without sending", async () => {
    let copied = "";
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [{ id: "a1", email: "owner@acmehvac.example", organization: "Acme", contactName: "Acme Owner LLC", tier: "client", role: "owner", revoked: false, ndaSignedAt: null }], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
            draft: { to: "owner@acmehvac.example", subject: "Upload", body: "Example draft" },
          },
        }),
        copyClientLink: async (url) => { copied = url; return { ok: true, data: true }; },
        copyClientLinkDraft: async () => ({ ok: true, data: true }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain("Link for owner@acmehvac.example");
    expect(host.textContent).toContain("Status · Active");
    const name = host.querySelector('input[aria-label="Contact name"]') as HTMLInputElement;
    expect(name.value).toBe("Acme Owner LLC");
    const copy = [...host.querySelectorAll("button")].find((node) => node.textContent === "Copy link");
    await act(async () => { copy?.click(); });
    await flush();
    expect(copied).toContain("/portal/");
    expect(host.textContent).toContain("Copy email text");
    expect(host.textContent).not.toContain("Send email");
  });

  it("asks before replacing an expired link", async () => {
    let replaced = false;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async (input) => {
          if (input.action === "replace") replaced = true;
          return {
            ok: true,
            data: {
              link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2026-12-01T17:00:00.000Z", status: replaced ? "active" : "expired" },
              draft: null,
            },
          };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain("Status · Expired");
    const replace = [...host.querySelectorAll("button")].find((node) => node.textContent === "Replace link");
    await act(async () => { replace?.click(); });
    expect(host.textContent).toContain(CLIENT_LINK_COPY.replaceConfirm);
    const confirm = [...host.querySelectorAll(".elevation-dialog button")].find((node) => node.textContent === "Replace link");
    await act(async () => { confirm?.click(); });
    await flush();
    await flush();
    expect(replaced).toBe(true);
  });

  it("shows a revoked link and asks before replacing it", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2026-12-15T17:00:00.000Z", status: "revoked" },
            draft: null,
          },
        }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain("Status · Revoked");
    const replace = [...host.querySelectorAll("button")].find((node) => node.textContent === "Replace link");
    await act(async () => { replace?.click(); });
    expect(host.textContent).toContain(CLIENT_LINK_COPY.replaceConfirm);
  });

  it("shows a plain-English error and a Documents Refresh", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({ ok: false, code: "error", websiteCode: null, message: CLIENT_LINK_COPY.missing, retryable: true }),
        documents: async () => ({ ok: true, data: [] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.missing);
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Create link")).toBe(true);
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Replace link")).toBe(false);
    const docs = [...host.querySelectorAll(".elevation-subtabs button")].find((node) => node.textContent === "Documents");
    await act(async () => { (docs as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Refresh")).toBe(true);
  });

  it("fills the email from the loaded link and shows Replace only after the advisor edits it", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC", contactEmail: "" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "other@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
            draft: null,
          },
        }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const email = host.querySelector('input[aria-label="Client email"]') as HTMLInputElement;
    expect(email.value).toBe("other@acmehvac.example");
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Replace link")).toBe(false);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(email, "new@acmehvac.example");
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Replace link")).toBe(true);
  });

  it("matches the email field to the new link after replace", async () => {
    let currentEmail = "owner@acmehvac.example";
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async (input) => {
          if (input.action === "replace") currentEmail = "replaced@acmehvac.example";
          return {
            ok: true,
            data: {
              link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: currentEmail, expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
              draft: null,
            },
          };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const email = host.querySelector('input[aria-label="Client email"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(email, "next@acmehvac.example");
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const replace = [...host.querySelectorAll("button")].find((node) => node.textContent === "Replace link");
    await act(async () => { replace?.click(); });
    const confirm = [...host.querySelectorAll(".elevation-dialog button")].find((node) => node.textContent === "Replace link");
    await act(async () => { confirm?.click(); });
    await flush();
    await flush();
    const after = host.querySelector('input[aria-label="Client email"]') as HTMLInputElement;
    expect(after.value).toBe("replaced@acmehvac.example");
    expect(host.textContent).toContain("Link for replaced@acmehvac.example");
  });

  it("disables Create while a request is running and ignores a result after leaving the deal", async () => {
    let createCalls = 0;
    let finish: ((value: { ok: true; data: { link: { url: string; email: string; expiresAt: string; status: "active" }; draft: null } }) => void) | null = null;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async (input) => {
          if (input.action === "create") {
            createCalls += 1;
            return await new Promise((resolve) => { finish = resolve; });
          }
          return { ok: true, data: { link: null, draft: null } };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const create = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create link") as HTMLButtonElement;
    await act(async () => { create.click(); create.click(); });
    expect(createCalls).toBe(1);
    expect(create.disabled).toBe(true);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.creating);
    const back = [...host.querySelectorAll("button")].find((node) => (node.textContent || "").includes("← Engagements"));
    await act(async () => { back?.click(); });
    await flush();
    await flush();
    await act(async () => {
      finish?.({
        ok: true,
        data: {
          link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
          draft: null,
        },
      });
    });
    await flush();
    await flush();
    expect(host.textContent).not.toContain(CLIENT_LINK_COPY.created);
    const engagements = [...host.querySelectorAll(".elevation-tabs button")].find((node) => (node.textContent || "").includes("Engagements"));
    await act(async () => { (engagements as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    expect(row).toBeTruthy();
    await act(async () => { (row as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).not.toContain(CLIENT_LINK_COPY.created);
  });

  it("offers Replace when get returns exists for a link that cannot be shown again", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({ ok: false, code: "error", websiteCode: "exists", message: CLIENT_LINK_COPY.exists, retryable: false }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.exists);
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Create link")).toBe(false);
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Replace link")).toBe(true);
  });

  it("offers Replace when create returns exists, then shows the new link after replace", async () => {
    let replaced = false;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, clientName: "Acme Owner LLC" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async (input) => {
          if (input.action === "replace") {
            replaced = true;
            return {
              ok: true,
              data: {
                link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: input.email ?? "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
                draft: null,
              },
            };
          }
          if (replaced) {
            return {
              ok: true,
              data: {
                link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
                draft: null,
              },
            };
          }
          if (input.action === "create") {
            return { ok: false, code: "error", websiteCode: "exists", message: CLIENT_LINK_COPY.exists, retryable: false };
          }
          return { ok: true, data: { link: null, draft: null } };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.none);
    const create = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create link");
    await act(async () => { create?.click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain(CLIENT_LINK_COPY.exists);
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Create link")).toBe(false);
    const replace = [...host.querySelectorAll("button")].find((node) => node.textContent === "Replace link");
    await act(async () => { replace?.click(); });
    expect(host.textContent).toContain(CLIENT_LINK_COPY.replaceConfirm);
    const confirm = [...host.querySelectorAll(".elevation-dialog button")].find((node) => node.textContent === "Replace link");
    await act(async () => { confirm?.click(); });
    await flush();
    await flush();
    expect(replaced).toBe(true);
    expect(host.textContent).toContain("Status · Active");
    expect(host.textContent).toContain("Copy link");
  });
});
