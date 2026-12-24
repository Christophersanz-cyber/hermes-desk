import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BACKDROPS, cleanBackdrop, cleanBackdropImage } from "../src/shared/backdrop";
import { defaultSettings, loadSettings, patchSettings, saveSettings } from "../src/hermes/settings";
import { pictureFromBytes, pictureFromDataUrl, readBackdropDataUrl, saveBackdropFile } from "../src/hermes/backdrop";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("atmospheric backgrounds", () => {
  it("defaults to Clean Solid and keeps a saved pick", () => {
    expect(defaultSettings().backdrop).toBe("solid");
    expect(defaultSettings().backdropImage).toBe("");
    expect(cleanBackdrop(undefined)).toBe("solid");
    expect(cleanBackdrop("dusk")).toBe("dusk");
    expect(cleanBackdrop("nope")).toBe("solid");
    expect(BACKDROPS.map((item) => item.id)).toEqual(["solid", "dusk", "coastal", "aurora", "custom"]);
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-backdrop-"));
    saveSettings(dir, patchSettings(defaultSettings(), { backdrop: "aurora" }));
    expect(loadSettings(dir).backdrop).toBe("aurora");
    expect(cleanBackdropImage("backdrop/custom.jpg")).toBe("backdrop/custom.jpg");
    expect(cleanBackdropImage("../secret.png")).toBe("");
  });

  it("stores a copied PNG and reads it back as a data URL", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-backdrop-file-"));
    const relative = saveBackdropFile(dir, pictureFromBytes(PNG));
    expect(relative).toBe("backdrop/custom.png");
    const url = await readBackdropDataUrl(dir, relative);
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    expect(pictureFromDataUrl(url).mime).toBe("image/png");
    const css = readFileSync("src/renderer/backdrop.css", "utf8");
    expect(css).toContain(':root[data-backdrop="dusk"]');
    expect(css).toContain(':root[data-backdrop="coastal"]');
    expect(css).toContain(':root[data-backdrop="aurora"]');
    expect(css).toContain(':root[data-backdrop="custom"]');
    expect(css).toContain("backdrop-filter: blur(22px)");
  });
});
