import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";

// 0.15.6 / Android 1.3.2: the app icons are the Elevate OS Halo.
const root = process.cwd();
const read = (p: string) => readFileSync(path.join(root, p));

function pngSize(p: string): { width: number; height: number; png: PNG } {
  const png = PNG.sync.read(read(p));
  return { width: png.width, height: png.height, png };
}

/** Sizes stored in a Windows .ico directory. */
function icoSizes(p: string): number[] {
  const b = read(p);
  expect(b.readUInt16LE(0)).toBe(0);
  expect(b.readUInt16LE(2)).toBe(1);
  const n = b.readUInt16LE(4);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) {
    const w = b[6 + 16 * i];
    sizes.push(w === 0 ? 256 : w);
  }
  return sizes.sort((a, b) => a - b);
}

/** Share of visible pixels that are Halo blue (blue clearly above red), and corner alpha. */
function look(png: PNG): { blueShare: number; cornerAlpha: number } {
  let visible = 0;
  let blue = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i];
    const b = png.data[i + 2];
    const a = png.data[i + 3];
    if (a < 40) continue;
    visible++;
    if (b > r + 30) blue++;
  }
  return { blueShare: blue / Math.max(1, visible), cornerAlpha: png.data[3] };
}

describe("Halo app icons", () => {
  it("ships the Windows icon, tray icon and extra icon at the paths electron-builder uses", () => {
    const builder = read("electron-builder.yml").toString("utf8");
    expect(builder).toContain("icon: public/icon.ico");
    expect(builder).toContain("from: public/icon.png");
    expect(builder).toContain("from: public/tray.ico");
    expect(builder).toContain("from: public/tray.png");
    for (const f of ["public/icon.ico", "public/icon.png", "public/tray.ico", "public/tray.png"]) {
      expect(existsSync(path.join(root, f)), f).toBe(true);
    }
    expect(icoSizes("public/icon.ico")).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
    expect(icoSizes("public/tray.ico")).toEqual(expect.arrayContaining([16, 24, 32]));
    expect(pngSize("public/icon.png").width).toBeGreaterThanOrEqual(256);
    expect(pngSize("public/tray.png").width).toBeGreaterThanOrEqual(64);
  });

  it("writes the icon into MyBot.exe (unsigned, but resources edited)", () => {
    const builder = read("electron-builder.yml").toString("utf8").split(/\r?\n/).filter((l) => !l.trim().startsWith("#")).join("\n");
    // signAndEditExecutable: false also skipped the icon, leaving the stock Electron atom on shortcuts.
    expect(builder).not.toMatch(/signAndEditExecutable:\s*false/);
    expect(builder).toMatch(/signExecutable:\s*false/);
  });

  it("uses the Halo blue on a dark tile, not the old white H", () => {
    for (const f of ["public/icon.png", "public/tray.png", "mobile/icon.png", "mobile/icon-192.png", "mobile/icon-512.png"]) {
      const { png } = pngSize(f);
      const { blueShare, cornerAlpha } = look(png);
      expect(blueShare, f).toBeGreaterThan(0.7);
      expect(cornerAlpha, f).toBe(0); // rounded tile, transparent corners
    }
  });

  it("ships the phone web companion icons named in its manifest", () => {
    const manifest = JSON.parse(read("mobile/manifest.webmanifest").toString("utf8")) as { icons: { src: string; sizes: string }[] };
    for (const icon of manifest.icons) {
      const p = path.join("mobile", icon.src);
      expect(existsSync(path.join(root, p)), p).toBe(true);
      const [w] = icon.sizes.split("x").map(Number);
      expect(pngSize(p).width, p).toBe(w);
    }
  });

  it("ships Android launcher icons for every density, including the adaptive icon", () => {
    const manifest = read("android/app/src/main/AndroidManifest.xml").toString("utf8");
    expect(manifest).toContain('android:icon="@mipmap/ic_launcher"');
    expect(manifest).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
    const res = "android/app/src/main/res";
    const dens: Record<string, number> = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
    for (const [d, k] of Object.entries(dens)) {
      for (const n of ["ic_launcher.png", "ic_launcher_round.png"]) {
        const p = res + "/mipmap-" + d + "/" + n;
        expect(existsSync(path.join(root, p)), p).toBe(true);
        expect(pngSize(p).width, p).toBe(Math.round(48 * k));
        expect(look(pngSize(p).png).blueShare, p).toBeGreaterThan(0.7);
      }
      for (const n of ["ic_launcher_foreground.png", "ic_launcher_background.png", "ic_launcher_monochrome.png"]) {
        const p = res + "/mipmap-" + d + "/" + n;
        expect(existsSync(path.join(root, p)), p).toBe(true);
        expect(pngSize(p).width, p).toBe(Math.round(108 * k));
      }
      // adaptive foreground keeps the Halo inside the safe zone: corners are transparent
      expect(pngSize(res + "/mipmap-" + d + "/ic_launcher_foreground.png").png.data[3]).toBe(0);
    }
    for (const n of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
      const xml = read(res + "/mipmap-anydpi-v26/" + n).toString("utf8");
      expect(xml).toContain("<adaptive-icon");
      expect(xml).toContain("@mipmap/ic_launcher_background");
      expect(xml).toContain("@mipmap/ic_launcher_foreground");
    }
  });

  it("matches the configured versions: desktop 0.16.25, Android 1.4.25 (54)", () => {
    const pkg = JSON.parse(read("package.json").toString("utf8")) as { version: string };
    const lock = JSON.parse(read("package-lock.json").toString("utf8")) as { version: string };
    const types = read("src/shared/types.ts").toString("utf8");
    const gradle = read("android/app/build.gradle.kts").toString("utf8");
    expect(pkg.version).toBe("0.16.25");
    expect(lock.version).toBe(pkg.version);
    expect(types).toContain('APP_VERSION = "' + pkg.version + '"');
    expect(gradle).toContain('versionName = "1.4.25"');
    expect(gradle).toContain("versionCode = 54");
  });
});
