import { describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { cleanLocalFolder, defaultElevationWorkspaceConfig, elevationOpenFolderPath } from "../src/shared/elevation";

describe("elevation workspace settings", () => {
  it("defaults elevationWorkspaceEnabled to false", () => {
    expect(defaultSettings().elevationWorkspaceEnabled).toBe(false);
    expect(defaultSettings().elevation?.haloEngine).toBe("default");
    expect(defaultSettings().elevation).toEqual(defaultElevationWorkspaceConfig());
  });

  it("rejects J:\\ folders when saving", () => {
    expect(() => cleanLocalFolder("J:\\Personal\\Deals", true)).toThrow(/J:\\/);
    expect(cleanLocalFolder("J:\\Personal\\Deals")).toBe("C:\\Elevation HFC\\Deals");
  });

  it("rejects J:\\ folders when opening in the shell", () => {
    expect(() => elevationOpenFolderPath("J:\\Deals")).toThrow(/J:\\/);
    expect(elevationOpenFolderPath("C:\\Elevation HFC\\Deals")).toBe("C:\\Elevation HFC\\Deals");
    expect(elevationOpenFolderPath("  ")).toBeNull();
  });
});