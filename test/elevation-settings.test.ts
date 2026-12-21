import { describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { cleanLocalFolder, defaultElevationWorkspaceConfig } from "../src/shared/elevation";

describe("elevation workspace settings", () => {
  it("defaults elevationWorkspaceEnabled to false", () => {
    expect(defaultSettings().elevationWorkspaceEnabled).toBe(false);
    expect(defaultSettings().elevation).toEqual(defaultElevationWorkspaceConfig());
  });

  it("rejects J:\\ folders when saving", () => {
    expect(() => cleanLocalFolder("J:\\Personal\\Deals", true)).toThrow(/J:\\/);
    expect(cleanLocalFolder("J:\\Personal\\Deals")).toBe("C:\\Elevation HFC\\Deals");
  });
});