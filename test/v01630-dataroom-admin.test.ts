import { describe, expect, it } from "vitest";
import { dataRoomShareLabels, groupDataRoomDocuments } from "../src/shared/data-room";
import { engagementDeleteReady } from "../src/renderer/components/ElevationDeleteModal";

describe("data room grouping and sharing", () => {
  it("groups deal documents by engagement and folder", () => {
    const groups = groupDataRoomDocuments([
      { id: "1", engagementId: "a", engagementName: "Acme HVAC Services", name: "T12.pdf", folder: "Tax", mimeType: "application/pdf", byteSize: 1, version: 1, createdAt: null, storagePath: "", clientShare: "Shared", buyerShare: "Not shared" },
      { id: "2", engagementId: "a", engagementName: "Acme HVAC Services", name: "PL.pdf", folder: "Financials", mimeType: "application/pdf", byteSize: 1, version: 1, createdAt: null, storagePath: "", clientShare: "Shared", buyerShare: "Not shared" },
      { id: "3", engagementId: "b", engagementName: "Summit Plumbing Group", name: "Teaser.pdf", folder: "Outreach", mimeType: "application/pdf", byteSize: 1, version: 1, createdAt: null, storagePath: "", clientShare: "Not shared", buyerShare: "Not shared" },
    ]);
    expect(groups.map((group) => group.engagementName)).toEqual(["Acme HVAC Services", "Summit Plumbing Group"]);
    expect(groups[0]?.folders.map((folder) => folder.folder)).toEqual(["Financials", "Tax"]);
  });

  it("shows client sharing from current portal access and leaves buyers unshared", () => {
    const labels = dataRoomShareLabels(
      { folder: "Financials", name: "T12.pdf" },
      [{ role: "owner", tier: "client", ndaSignedAt: "2026-12-01T00:00:00.000Z", revoked: false }],
    );
    expect(labels.clientShare).toBe("Shared");
    expect(labels.buyerShare).toBe("Not shared");
  });

  it("requires the exact engagement name before delete", () => {
    expect(engagementDeleteReady("Acme HVAC Services", "Acme HVAC Services")).toBe(true);
    expect(engagementDeleteReady("Acme", "Acme HVAC Services")).toBe(false);
  });
});
