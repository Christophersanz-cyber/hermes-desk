import { describe, expect, it } from "vitest";
import {
  ELEVATION_DEAL_TABS,
  ELEVATION_TOP_TABS,
  clearEngagementNav,
  haloDealTab,
  haloNavigateClearsEngagement,
  haloTopTab,
} from "../src/renderer/elevation-nav";

describe("elevation top-tab navigation", () => {
  it("lists Knowledge beside Forms & Templates and names the deal tab Portals & NDAs", () => {
    expect(ELEVATION_TOP_TABS.map((row) => row.label)).toEqual([
      "Home",
      "Clients",
      "Engagements",
      "Pipeline",
      "Inbox",
      "Workbook",
      "Data Room",
      "Forms & Templates",
      "Knowledge",
      "Approvals",
      "Audit Log",
    ]);
    expect(ELEVATION_DEAL_TABS.map((row) => row.label)).toContain("Portals & NDAs");
    expect(ELEVATION_DEAL_TABS.map((row) => row.label)).toContain("Client Questions");
  });

  it("clears the open engagement when any top tab is chosen", () => {
    const next = clearEngagementNav({
      tab: "engagements",
      openEngagementId: "deal-1",
      detail: { id: "deal-1" },
      dealInitialTab: "portal",
    }, "knowledge");
    expect(next).toEqual({
      tab: "knowledge",
      openEngagementId: null,
      detail: null,
      dealInitialTab: "overview",
    });
  });

  it("lets Halo leave an engagement for a top tab and stay inside a deal tab", () => {
    expect(haloTopTab("command-center")).toBe("command");
    expect(haloTopTab("knowledge")).toBe("knowledge");
    expect(haloNavigateClearsEngagement("clients")).toBe(true);
    expect(haloNavigateClearsEngagement("documents", "deal-1")).toBe(false);
    expect(haloDealTab("portal")).toBe("portal");
    expect(haloDealTab("cim")).toBe("workbook");
  });
});
