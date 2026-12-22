import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ElevationService } from "../src/elevation/service";
import { drivesStatus } from "../src/main/drives";
import { memoryCipher } from "../src/hermes/secret-box";
import { cleanDrivePath, isElevationDriveAccount } from "../src/shared/drives";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";
import { settingsHashForTab, settingsPageFromHash } from "../src/shared/settings-route";
import { updateRailTitle } from "../src/shared/updates";

function host(over: Partial<ConstructorParameters<typeof ElevationService>[3]> = {}) {
  return {
    pickFiles: async () => [],
    pickFinancialFiles: async () => [],
    readFile: async () => Buffer.from(""),
    gdriveToken: async () => null,
    gdriveSearch: async () => [],
    gdriveDownload: async () => null,
    printHtmlToPdf: async () => undefined,
    ...over,
  };
}

describe("v0.16.7 drives and Elevation Google Drive", () => {
  it("never stores Christopher's personal J: drive", () => {
    expect(cleanDrivePath("J:\\My Drive")).toBe("");
    expect(cleanDrivePath("j:/My Drive")).toBe("");
    expect(cleanDrivePath("  G:\\My Drive  ")).toBe("G:\\My Drive");
    expect(settingsPageFromHash(settingsHashForTab("drives"))).toBe("Drives");
  });

  it("treats only Elevation accounts as Elevation Google Drive", () => {
    expect(isElevationDriveAccount({ identity: "chris@indexrealestate.com", label: "Index" })).toBe(false);
    expect(isElevationDriveAccount({ identity: "advisor@elevationhfc.com", label: "Work" })).toBe(true);
    expect(isElevationDriveAccount({ identity: "", label: "Elevation" })).toBe(true);
  });

  it("reports Not connected when the configured laptop path does not exist", () => {
    const missing = path.join(tmpdir(), "my-bot-missing-elevation-drive-folder");
    const status = drivesStatus(missing, missing);
    expect(status.elevationDrive.connected).toBe(false);
    expect(status.elevationDrive.reason).toBe("Folder not found");
    expect(status.localWorking.connected).toBe(false);
    expect(status.localWorking.reason).toBe("Folder not found");
  });

  it("returns Not connected when only an Index Drive account would have been used", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-gdrive-"));
    const service = new ElevationService(
      dir,
      memoryCipher(),
      () => defaultElevationWorkspaceConfig(),
      host({ gdriveToken: async () => null }),
    );
    const status = await service.gdriveStatus();
    expect(status.connected).toBe(false);
    expect(status.oauthConnected).toBe(false);
    expect(status.detail.toLowerCase()).toContain("not connected");
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns Not connected when a stored token returns HTTP 401", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "elev-gdrive-401-"));
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 401 }));
    const service = new ElevationService(
      dir,
      memoryCipher(),
      () => defaultElevationWorkspaceConfig(),
      host({
        gdriveToken: async () => "stored-token",
        gdriveFetch: fetchImpl as unknown as typeof fetch,
      }),
    );
    const status = await service.gdriveStatus();
    expect(status.connected).toBe(false);
    expect(status.oauthConnected).toBe(false);
    expect(status.reason).toBe("Not connected — sign in again");
    expect(fetchImpl).toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });

  it("never labels the left-rail icon Restart to install", () => {
    expect(updateRailTitle({ phase: "ready", latest: "0.16.7", percent: 100 })).toBe("Update available — open Updates");
    expect(updateRailTitle({ phase: "available", latest: "0.16.7", percent: null })).toBe("Update available — open Updates");
  });
});
