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
  clientName: "Acme Owner LLC",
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

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("v0.16.18 send button status UI", () => {
  it("shows Sending then Sent on the portal button and keeps the payload wiring", async () => {
    let resolveSend: ((value: { ok: true; to: string; url: string; messageId: string }) => void) | null = null;
    const sent: Array<{ kind: string; email: string; role: string; dealId: string }> = [];
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
            draft: { to: "owner@acmehvac.example", subject: "Upload", body: "Example draft" },
          },
        }),
        sendPortalEmail: (input) => {
          sent.push({ kind: input.kind, email: input.email, role: input.role, dealId: input.dealId });
          return new Promise((resolve) => { resolveSend = resolve; });
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const sendPortal = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send portal link") as HTMLButtonElement;
    await act(async () => { sendPortal.click(); });
    await flush();
    expect(sendPortal.textContent).toBe("Sending...");
    expect(sendPortal.disabled).toBe(true);
    expect(host.textContent).toContain("Sending email to owner@acmehvac.example...");
    expect(sent[0]).toEqual({ kind: "portal_link", email: "owner@acmehvac.example", role: "client", dealId: "deal-1" });
    await act(async () => { resolveSend?.({ ok: true, to: "owner@acmehvac.example", url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, messageId: "msg-1" }); });
    await flush();
    await flush();
    const sentButton = [...host.querySelectorAll("button")].find((node) => node.textContent === "Sent");
    expect(sentButton).toBeTruthy();
    expect(host.textContent).toContain("Sent to owner@acmehvac.example");
  });

  it("shows an inline error when send fails or the email is blank", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: { ...detail, contactEmail: "" } }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
            draft: null,
          },
        }),
        sendPortalEmail: async () => ({ ok: false, code: "error", websiteCode: "error", message: "Resend is not configured. The email was not sent.", retryable: true }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const email = host.querySelector('input[aria-label="Client email"]') as HTMLInputElement;
    await act(async () => { setInput(email, ""); });
    const sendPortal = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send portal link") as HTMLButtonElement;
    expect(sendPortal.disabled).toBe(false);
    await act(async () => { sendPortal.click(); });
    await flush();
    expect(host.textContent).toContain(CLIENT_LINK_COPY.needEmail);
    expect(sendPortal.disabled).toBe(false);
    await act(async () => { setInput(email, "owner@acmehvac.example"); });
    await act(async () => { sendPortal.click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Resend is not configured. The email was not sent.");
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Send portal link")).toBe(true);
  });

  it("shows Sending then Sent for NDA and document request buttons", async () => {
    let resolveNda: ((value: { ok: true; to: string; url: string; messageId: string }) => void) | null = null;
    let resolveRequest: ((value: { ok: true; to: string; url: string; messageId: string }) => void) | null = null;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        portalState: async () => ({ ok: true, data: { liveUrl: CLIENT_LINK_ORIGIN, access: [], invitationsPending: 0 } }),
        clientLink: async () => ({
          ok: true,
          data: {
            link: { url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
            draft: null,
          },
        }),
        templates: async () => ({
          ok: true,
          data: [{ id: "tpl-1", kind: "template", category: "form", title: "Example buyer NDA", description: "Example data", fileName: "nda.pdf", updatedAt: null }],
        }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        requestTemplateFromClient: async () => ({ ok: true, data: { checklistTitle: "Example buyer NDA", document: { id: "doc-1", name: "nda.pdf", folder: "Requested forms", mimeType: "application/pdf", byteSize: 12, version: 1, createdAt: null, storagePath: "demo/nda.pdf" }, portalNote: "Requested." } }),
        sendPortalEmail: (input) => new Promise((resolve) => {
          if (input.kind === "nda_signing") resolveNda = resolve;
          else resolveRequest = resolve;
        }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    const ndaEmail = host.querySelector('input[aria-label="Buyer or client email"]') as HTMLInputElement;
    await act(async () => { setInput(ndaEmail, "buyer@acmehvac.example"); });
    const sendNda = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send NDA link") as HTMLButtonElement;
    await act(async () => { sendNda.click(); });
    await flush();
    expect(sendNda.textContent).toBe("Sending...");
    expect(host.textContent).toContain("Sending email to buyer@acmehvac.example...");
    await act(async () => { resolveNda?.({ ok: true, to: "buyer@acmehvac.example", url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, messageId: "msg-nda" }); });
    await flush();
    expect(host.textContent).toContain("Sent to buyer@acmehvac.example");
    await act(async () => { ([...host.querySelectorAll("button")].find((node) => (node.textContent || "").startsWith("← Engagements")) as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Forms & Templates");
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    await act(async () => { ([...host.querySelectorAll("button")].find((node) => node.textContent === "Request from client") as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const send = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create & Send Email") as HTMLButtonElement;
    await act(async () => { send.click(); });
    await flush();
    await flush();
    expect(send.textContent).toBe("Sending...");
    expect(host.textContent).toContain("Sending email to owner@acmehvac.example...");
    await act(async () => { resolveRequest?.({ ok: true, to: "owner@acmehvac.example", url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, messageId: "msg-request" }); });
    await flush();
    expect(host.textContent).toContain("Sent to owner@acmehvac.example");
  });
});
