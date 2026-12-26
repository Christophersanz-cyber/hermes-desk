// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { ElevationDealBuilder } from "../src/renderer/components/ElevationDealBuilder";
import { ElevationDeleteModal } from "../src/renderer/components/ElevationDeleteModal";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { elevationDeskStub } from "./elevation-stub";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

describe("v0.16.16 Halo deal builder and archive UI", () => {
  it("shows New Deal with Halo on Command Center", async () => {
    window.hermesDesk = {
      ...window.hermesDesk,
      elevation: elevationDeskStub({
        authStatus: async () => ({
          signedIn: true,
          email: "advisor@elevationhfc.example",
          userId: "u1",
          mfaRequired: false,
          factorId: null,
          detail: "Signed in",
          projectRef: "demo",
          workspaceError: null,
        }),
        commandCenter: async () => ({
          ok: true,
          data: {
            kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 },
            engagements: [{ id: "d1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }],
            uploads: [],
          },
        }),
        engagements: async () => ({ ok: true, data: [{ id: "d1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
        inbox: async () => ({ ok: true, data: [] }),
        approvalGates: async () => ({ ok: true, data: [] }),
        library: async () => ({ ok: true, data: [] }),
        auditLog: async () => ({ ok: true, data: [] }),
      }),
    } as typeof window.hermesDesk;

    mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} active />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(document.body.textContent).toContain("New Deal with Halo");
    const open = [...document.querySelectorAll("button")].find((button) => button.textContent === "New Deal with Halo");
    await act(async () => { open?.click(); });
    expect(document.body.textContent).toContain("Drop PDFs, Excel, Word, text, or images here");
  });

  it("renders the deal builder with a synthetic K-1 and type selector", () => {
    window.hermesDesk = {
      ...window.hermesDesk,
      elevation: elevationDeskStub(),
    } as typeof window.hermesDesk;
    mount(
      <ElevationDealBuilder
        open
        seedFiles={[{ name: "Elena_Voss_K-1.txt", path: "/tmp/Elena_Voss_K-1.txt" }]}
        seedInstructions="Create a sell-side engagement"
        onClose={() => undefined}
        onOpenEngagement={() => undefined}
        onNotice={() => undefined}
      />,
    );
    expect(document.body.textContent).toContain("Elena_Voss_K-1.txt");
    expect(document.body.textContent).toContain("Auto-detect");
    expect(document.body.textContent).toContain("Sell-Side");
    expect(document.body.textContent).toContain("Buy-Side");
    expect(document.body.textContent).toContain("Loan Origination");
  });

  it("keeps the delete button disabled until the exact engagement name is typed", async () => {
    mount(
      <ElevationDeleteModal
        engagementName="Harborlight Manufacturing LLC"
        onCancel={() => undefined}
        onConfirm={() => undefined}
      />,
    );
    const button = [...document.querySelectorAll("button")].find((row) => row.textContent === "Delete engagement") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const input = document.querySelector("input[aria-label='Type the exact engagement name']") as HTMLInputElement;
    await act(async () => {
      input.value = "Harborlight Manufacturing LLC";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // React onChange needs a change event with the value set through the native setter in some environments.
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Harborlight Manufacturing LLC");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Portal links for this engagement stop working");
  });
});
