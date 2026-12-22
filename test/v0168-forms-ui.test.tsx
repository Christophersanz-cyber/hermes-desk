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

describe("v0.16.8 Forms and Deal Package UI", () => {
  it("shows Forms and Templates separately from the Data Room", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "advisor@elevationhfc.com",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
        }),
        templates: async () => ({
          ok: true,
          data: [{ id: "tpl-1", kind: "template", category: "form", title: "Example buyer NDA", description: "Example data", fileName: "nda.pdf", updatedAt: null }],
        }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Forms & Templates");
    expect(tab).toBeTruthy();
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Forms & Templates");
    expect(host.textContent).toContain("Example buyer NDA");
    expect(host.textContent).toContain("Upload from laptop");
    const add = [...host.querySelectorAll("button")].find((node) => node.textContent === "Add to deal");
    await act(async () => { add?.click(); });
    expect(host.textContent).toContain("The original stays in Forms & Templates");
    const cancel = [...host.querySelectorAll("button")].find((node) => node.textContent === "Cancel");
    await act(async () => { cancel?.click(); });
    const request = [...host.querySelectorAll("button")].find((node) => node.textContent === "Request from client");
    await act(async () => { request?.click(); });
    expect(host.textContent).toContain("No email is sent");
  });

  it("shows a missing library_items message and does not list deal documents", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "advisor@elevationhfc.com",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
        }),
        templates: async () => ({
          ok: false,
          code: "missing-table",
          message: "Supabase table \"library_items\" is missing or not in the API schema yet. Your session is still valid; check the project schema or try again after a deploy.",
          retryable: true,
        }),
        library: async () => ({
          ok: true,
          data: [{ id: "doc-1", kind: "resource", category: "General", title: "Deal CIM draft", description: "", fileName: "cim.pdf", updatedAt: null }],
        }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Forms & Templates");
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("library_items");
    expect(host.textContent).toContain("Deal documents from the Data Room are not used as a fallback");
    expect(host.textContent).not.toContain("Deal CIM draft");
  });
});
