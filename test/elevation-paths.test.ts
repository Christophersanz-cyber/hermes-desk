import { describe, expect, it } from "vitest";
import { elevationLocalFilePath, engagementDealFolder } from "../src/elevation/paths";

describe("elevation local paths", () => {
  it("rejects J:\\ paths for local file operations", () => {
    expect(() => elevationLocalFilePath("J:\\Deals\\file.pdf")).toThrow(/J:\\/);
    expect(elevationLocalFilePath("C:\\Elevation HFC\\Deals\\file.pdf")).toContain("C:\\");
  });

  it("builds per-engagement folders under the configured C:\\ base", () => {
    const folder = engagementDealFolder("C:\\Elevation HFC\\Deals", "Acme Manufacturing");
    expect(folder).toBe("C:\\Elevation HFC\\Deals\\Acme Manufacturing");
  });
});