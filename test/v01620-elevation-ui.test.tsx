// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ElevationWorkspace } from "../src/renderer/components/ElevationWorkspace";
import { ElevationNdaPanel } from "../src/renderer/components/ElevationNdaPanel";
import { SignInNotice } from "../src/renderer/components/SignInNotice";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { signInPrompt } from "../src/shared/fallback";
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
  clientName: "Primary contact",
  updatedAt: null,
  workspaceId: "ws",
  contactPhone: "",
  contactEmail: "owner@acmehvac.example",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

describe("v0.16.20 Elevation navigation and Web OS parity UI", () => {
  it("leaves an open engagement when a top tab is clicked", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 1, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }], uploads: [] } }),
        engagement: async () => ({ ok: true, data: detail }),
        engagements: async () => ({ ok: true, data: [{ id: "deal-1", name: "Acme HVAC Services", stage: "Diligence", value: 1, nextStep: "", side: "sell" }] }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const row = [...host.querySelectorAll("tbody tr")].find((node) => (node.textContent || "").includes("Acme HVAC"));
    await act(async () => { (row as HTMLTableRowElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("← Engagements / Acme HVAC Services");
    const knowledge = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Knowledge");
    await act(async () => { (knowledge as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.querySelector(".elevation-deal-room")).toBeNull();
    expect(host.textContent).toContain("SBA SOP 50 10 8.1 Search");
  });

  it("shows built-in and workspace templates with Save to C:\\ and Open in Elevate Web OS", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        templates: async () => ({
          ok: true,
          data: [
            { id: "builtin:nda", kind: "template", category: "form", title: "Example Florida NDA Blank Form", description: "Example data", fileName: "nda.pdf", updatedAt: null, source: "builtin" },
            { id: "tpl-1", kind: "template", category: "checklist", title: "Example workspace checklist", description: "Example data", fileName: "check.md", updatedAt: null, source: "workspace" },
          ],
        }),
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 0, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Forms & Templates");
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Example Florida NDA Blank Form");
    expect(host.textContent).toContain("Web OS built-in");
    expect(host.textContent).toContain("Example workspace checklist");
    expect(host.textContent).toContain("Download / Save to C:\\");
    expect(host.textContent).toContain("Open in Elevate Web OS");
  });

  it("searches Knowledge SOP and industry rows from the desktop API", async () => {
    window.hermesDesk = {
      subscriptionStatus: async () => ({ claude: "signed-in", chatgpt: "signed-in", grok: "missing" }),
      elevation: elevationDeskStub({
        authStatus: async () => signedIn,
        searchSop: async (query) => ({ ok: true, data: { query: query ?? "", summary: query ? "Example data summary" : "Example browse summary", hits: [{ citation: "Example SOP · A", sectionId: "A", heading: "Example", excerpt: "Example data excerpt" }] } }),
        searchIndustry: async () => ({ ok: true, data: [{ industry: "Example HVAC services", naics: "000001", sdeMultipleLow: 2.1, sdeMultipleHigh: 3.4, sdeCostPct: 42, edition: "Example data" }] }),
        webOsLibrary: async () => ({ ok: true, data: [{ id: "res-1", kind: "resource", category: "valuation", title: "Example valuation notes", description: "Example data", fileName: "valuation.md", updatedAt: null, source: "builtin" }] }),
        commandCenter: async () => ({ ok: true, data: { kpis: { activeEngagements: 0, activeEngagementsNote: "", pipelineValue: 0, pipelineOpportunities: 0, newPortalUploads: 0, awaitingApproval: 0 }, engagements: [], uploads: [] } }),
      }),
    } as never;
    const host = mount(<ElevationWorkspace config={defaultElevationWorkspaceConfig()} onOpenSettings={() => undefined} />);
    await flush();
    await flush();
    const tab = [...host.querySelectorAll(".elevation-tabs button")].find((node) => node.textContent === "Knowledge");
    await act(async () => { (tab as HTMLButtonElement).click(); });
    await flush();
    await flush();
    expect(host.textContent).toContain("Example SOP · A");
    expect(host.textContent).toContain("Example browse summary");
    const industry = [...host.querySelectorAll(".elevation-view-toggle button")].find((node) => node.textContent === "Industry Benchmarks");
    await act(async () => { (industry as HTMLButtonElement).click(); });
    await flush();
    expect(host.textContent).toContain("Example HVAC services");
    expect(host.textContent).toContain("000001");
    const resources = [...host.querySelectorAll(".elevation-view-toggle button")].find((node) => node.textContent === "Resources Library");
    await act(async () => { (resources as HTMLButtonElement).click(); });
    await flush();
    expect(host.textContent).toContain("Example valuation notes");
    expect(host.textContent).toContain("Open");
  });

  it("renders the live NDA envelope tracker with next-signer and signed PDF actions", async () => {
    window.hermesDesk = {
      elevation: elevationDeskStub({
        downloadBlankNda: async () => ({ ok: true, data: { folder: "C:\\Elevation HFC\\Deals\\NDA", file: "C:\\Elevation HFC\\Deals\\NDA\\blank.pdf" } }),
      }),
    } as never;
    const host = mount(
      <ElevationNdaPanel
        dealId="deal-1"
        businessName="Acme HVAC Services"
        contacts={[{ id: "c1", entityId: "e1", name: "Acme Owner LLC", role: "Primary contact", phone: "", email: "owner@acmehvac.example", notes: "Example data" }]}
        envelopes={[{
          envelopeId: "env-1",
          status: "partial",
          dealId: "deal-1",
          sendBlank: false,
          prefillFields: { effectiveDate: "2026-12-21", partyName: "Example Buyer LLC", partyLocation: "Example City, FL", title: "Member" },
          signers: [
            { signerId: "s1", slot: 1, name: "Example Buyer LLC", email: "buyer@examplehvac.test", title: "Member", role: "Buyer", status: "signed", signedAt: "2026-12-21T16:10:00.000Z", sentAt: "2026-12-21T15:00:00.000Z", viewedAt: "2026-12-21T15:40:00.000Z", accessId: "access-1" },
            { signerId: "s2", slot: 2, name: "Acme Owner LLC", email: "owner@acmehvac.example", title: "", role: "Client", status: "viewed", signedAt: null, sentAt: "2026-12-21T16:12:00.000Z", viewedAt: "2026-12-21T16:20:00.000Z", accessId: null },
          ],
          createdAt: "2026-12-21T15:00:00.000Z",
          updatedAt: "2026-12-21T16:20:00.000Z",
        }]}
        loading={false}
        error={null}
        onReload={() => undefined}
        onNotice={() => undefined}
      />,
    );
    expect(host.textContent).toContain("Live Document Envelope Tracker");
    expect(host.textContent).toContain("Example Buyer LLC");
    expect(host.textContent).toContain("Signed");
    expect(host.textContent).toContain("Viewed");
    expect(host.textContent).toContain("Add / Send to Next Signer");
    expect(host.textContent).toContain("Download Signed NDA (PDF)");
    expect(host.querySelector("[aria-label='Deal contact picker']")).toBeTruthy();
    expect(host.textContent).toContain("Blank NDA");
    expect(host.textContent).toContain("Prefilled NDA");
    expect(host.textContent).toContain("Send NDA");
    expect(host.textContent).toContain("Copy Signing Link");
    expect(host.textContent).toContain("Download Blank PDF");
  });

  it("makes Claude signed out — Sign in a real button that starts login and shows live status", async () => {
    const logins: string[] = [];
    window.hermesDesk = {
      subscriptionLogin: async (provider: "claude" | "chatgpt" | "grok") => {
        logins.push(provider);
        return { ok: true, signedIn: false, openedUrl: "https://claude.ai/oauth/authorize", message: "Opening Claude sign-in…" };
      },
      subscriptionStatus: async () => ({ claude: "signed-out", chatgpt: "missing", grok: "missing" }),
    } as Window["hermesDesk"];
    const host = mount(<SignInNotice text={signInPrompt("claude")} />);
    const button = host.querySelector("button.sign-in-banner-btn") as HTMLButtonElement;
    expect(button).toBeTruthy();
    expect(button.type).toBe("button");
    expect(button.textContent).toContain("Claude signed out — Sign in");
    await act(async () => { button.click(); });
    await flush();
    expect(logins).toEqual(["claude"]);
    expect(host.textContent).toMatch(/Opening Claude sign-in|Finish sign-in|Claude signed in/);
  });
});
