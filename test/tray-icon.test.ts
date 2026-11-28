import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveTrayIconPath, trayIconCandidates, TRAY_FALLBACK_DATA_URL, TRAY_ICON_FILES } from "../src/main/tray-icon";

describe("tray icon", () => {
  it("uses a dedicated Electron atom asset, not the window Hermes H", () => {
    expect(existsSync("public/tray.ico")).toBe(true);
    expect(existsSync("public/tray.png")).toBe(true);
    expect(existsSync("public/icon.ico")).toBe(true);
    expect(readFileSync("public/tray.png")).not.toEqual(readFileSync("public/icon.png"));
    expect(TRAY_ICON_FILES).toEqual(["tray.ico", "tray.png"]);

    const packaged = trayIconCandidates("/res", "/app");
    expect(packaged[0]).toBe(path.join("/res", "tray.ico"));
    expect(packaged).toContain(path.join("/res", "tray.png"));
    expect(packaged).toContain(path.join("/app", "public", "tray.ico"));
    expect(packaged.join("\n")).not.toMatch(/icon\.(png|ico)/);

    expect(resolveTrayIconPath("/missing", process.cwd())).toBe(path.join(process.cwd(), "public", "tray.ico"));
    expect(resolveTrayIconPath("/res", "/app", (file) => file.endsWith("tray.png"))).toMatch(/tray\.png$/);
    expect(resolveTrayIconPath("/res", "/app", () => false)).toBe("");

    const ico = readFileSync("public/tray.ico");
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(2);
    expect(ico[6] === 16 || ico[6] === 0).toBe(true);

    expect(TRAY_FALLBACK_DATA_URL.startsWith("data:image/png;base64,")).toBe(true);
    const png = Buffer.from(TRAY_FALLBACK_DATA_URL.slice("data:image/png;base64,".length), "base64");
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(32);
    expect(png.readUInt32BE(20)).toBe(32);

    const main = readFileSync("src/main/index.ts", "utf8");
    expect(main).toContain("resolveTrayIconPath");
    expect(main).toContain("TRAY_FALLBACK_DATA_URL");
    expect(main).toContain("new Tray");
    expect(main).not.toContain('process.resourcesPath, "icon.png"');

    const builder = readFileSync("electron-builder.yml", "utf8");
    expect(builder).toContain("from: public/tray.ico");
    expect(builder).toContain("to: tray.ico");
    expect(builder).toContain("from: public/tray.png");
    expect(builder).toContain("to: tray.png");
    expect(builder).toContain("icon: public/icon.ico");
  });
});
