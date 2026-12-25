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

describe("v0.16.17 send by email UI", () => {
  it("sends the portal link and NDA signing link, and keeps copy actions", async () => {
    const sent: Array<{ kind: string; email: string; role: string }> = [];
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
        sendPortalEmail: async (input) => {
          sent.push({ kind: input.kind, email: input.email, role: input.role });
          return { ok: true, to: input.email, url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, messageId: `msg-${input.kind}` };
        },
        copyClientLink: async () => ({ ok: true, data: true }),
        copyClientLinkDraft: async () => ({ ok: true, data: true }),
        openClientLink: async () => ({ ok: true, data: true }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await openPortal(host);
    expect(host.textContent).toContain(CLIENT_LINK_COPY.sendYourself);
    expect(host.textContent).toContain("Copy link");
    expect(host.textContent).toContain("Open client view");
    expect(host.textContent).toContain("Copy email text");
    expect(host.textContent).toContain("Send portal link");
    expect(host.textContent).toContain("Send NDA signing link");
    const sendPortal = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send portal link");
    await act(async () => { sendPortal?.click(); });
    await flush();
    await flush();
    expect(sent[0]).toEqual({ kind: "portal_link", email: "owner@acmehvac.example", role: "client" });
    expect(host.textContent).toContain("Sent to owner@acmehvac.example");
    const ndaEmail = host.querySelector('input[aria-label="Buyer or client email"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(ndaEmail, "buyer@acmehvac.example");
      ndaEmail.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendNda = [...host.querySelectorAll("button")].find((node) => node.textContent === "Send NDA link");
    await act(async () => { sendNda?.click(); });
    await flush();
    await flush();
    expect(sent[1]).toEqual({ kind: "nda_signing", email: "buyer@acmehvac.example", role: "buyer" });
    expect(host.textContent).toContain("Sent to buyer@acmehvac.example");
  });

  it("creates a document request and emails it from Request from client", async () => {
    let requested = false;
    let emailed: { kind: string; email: string; itemTitle?: string } | null = null;
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        templates: async () => ({
          ok: true,
          data: [{ id: "tpl-1", kind: "template", category: "form", title: "Example buyer NDA", description: "Example data", fileName: "nda.pdf", updatedAt: null }],
        }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        engagement: async () => ({ ok: true, data: detail }),
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
        requestTemplateFromClient: async () => {
          requested = true;
          return { ok: true, data: { checklistTitle: "Example buyer NDA", document: { id: "doc-1", name: "nda.pdf", folder: "Requested forms", mimeType: "application/pdf", byteSize: 12, version: 1, createdAt: null, storagePath: "demo/nda.pdf" }, portalNote: "Requested." } };
        },
        sendPortalEmail: async (input) => {
          emailed = { kind: input.kind, email: input.email, itemTitle: input.itemTitle };
          return { ok: true, to: input.email, url: `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`, messageId: "msg-request-1" };
        },
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Forms & Templates");
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    const request = [...host.querySelectorAll("button")].find((node) => node.textContent === "Request from client");
    await act(async () => { request?.click(); });
    await flush();
    await flush();
    const email = host.querySelector('input[aria-label="Client email for request"]') as HTMLInputElement;
    expect(email.value).toBe("owner@acmehvac.example");
    const send = [...host.querySelectorAll("button")].find((node) => node.textContent === "Create & Send Email");
    await act(async () => { send?.click(); });
    await flush();
    await flush();
    expect(requested).toBe(true);
    expect(emailed).toEqual({ kind: "document_request", email: "owner@acmehvac.example", itemTitle: "Example buyer NDA" });
    expect(host.textContent).toContain("Sent to owner@acmehvac.example");
  });
});
