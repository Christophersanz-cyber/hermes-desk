import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast, defaultSettings, loadSettings, patchSettings } from "../src/hermes/settings";
import { titleBarColors } from "../src/shared/chrome";
import { cleanThemeColors, PALETTES, THEME_COLOR_SETS } from "../src/shared/theme-colors";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function tokens(css: string, selector: string): Record<string, string> {
  const block = css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) found[match[1]] = match[2].toLowerCase();
  return found;
}

describe("theme colors", () => {
  it("defaults to Cortana from 0.14.0 and keeps an explicit pick", () => {
    expect(defaultSettings().themeColors).toBe("cortana");
    expect(defaultSettings().themeColorsMigrated014).toBe(true);
    expect(cleanThemeColors(undefined)).toBe("cortana");
    expect(cleanThemeColors("desktop")).toBe("desktop");
    expect(cleanThemeColors("mybot")).toBe("mybot");
    expect(cleanThemeColors("editorial")).toBe("editorial");
    expect(cleanThemeColors("nope")).toBe("cortana");
    expect(THEME_COLOR_SETS.find((set) => set.default)?.id).toBe("cortana");
    const picked = patchSettings(defaultSettings(), { themeColors: "desktop" });
    expect(picked.themeColors).toBe("desktop");
    expect(picked.themeColorsChosen).toBe(true);
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-theme-"));
    // Before 0.14 an untouched install stored nothing or the old default.
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 1, theme: "dark" }));
    expect(loadSettings(dir).themeColors).toBe("cortana");
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 3, themeColors: "mybot" }));
    expect(loadSettings(dir).themeColors).toBe("cortana");
    // A non-default value in an older file was a real pick and stays.
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 1, themeColors: "desktop" }));
    expect(loadSettings(dir).themeColors).toBe("desktop");
  });

  it("keeps every palette readable and in sync with theme.css", () => {
    const theme = readFileSync("src/renderer/theme.css", "utf8");
    const cssSelectors: Record<string, string> = {
      "desktop:dark": ":root",
      "desktop:light": ':root\\[data-theme="light"\\]',
      "mybot:dark": ':root\\[data-colors="mybot"\\]',
      "mybot:light": ':root\\[data-colors="mybot"\\]\\[data-theme="light"\\]',
      "cortana:dark": ':root\\[data-colors="cortana"\\]',
      "cortana:light": ':root\\[data-colors="cortana"\\]\\[data-theme="light"\\]',
      "editorial:dark": ':root\\[data-colors="editorial"\\]',
      "editorial:light": ':root\\[data-colors="editorial"\\]\\[data-theme="light"\\]',
    };
    for (const [id, modes] of Object.entries(PALETTES)) {
      for (const [mode, palette] of Object.entries(modes)) {
        const set = tokens(theme, cssSelectors[`${id}:${mode}`]);
        expect(set.bg).toBe(palette.bg);
        expect(set.chat).toBe(palette.chat);
        expect(set.text).toBe(palette.text);
        expect(set.accent).toBe(palette.accent);
        expect(set.link).toBe(palette.link);
        expect(contrast(palette.text, palette.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.text, palette.elevated)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.textSoft, palette.elevated)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.link, palette.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.link, palette.elevated)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.link, palette.bubbleBot)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.accentInk, palette.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.text, palette.bg)).toBeGreaterThanOrEqual(7);
        expect(contrast(palette.textFaint, palette.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.textFaint, palette.elevated)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.ok, palette.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.ok, palette.elevated)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(THEME_COLOR_SETS.map((item) => item.id)).toEqual(["mybot", "desktop", "cortana", "editorial"]);
  });

  it("does not invert the top-left Elevate OS bar and puts the sparkle on the brain pill", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    const picker = readFileSync("src/renderer/components/ModelPicker.tsx", "utf8");
    const settings = readFileSync("src/renderer/components/SettingsScreen.tsx", "utf8");
    expect(css).toMatch(/\.orch-row\.on \{[^}]*background: var\(--selected\)/);
    expect(css).not.toMatch(/\.orch-row\.on \{[^}]*background: var\(--text\)/);
    expect(css).toMatch(/\.tabs button\.on,\s*\.tabs button\.on:hover \{[^}]*background: var\(--selected\)/);
    expect(css).toMatch(/\.pill\.on \{[^}]*background: var\(--selected\)/);
    expect(css).toMatch(/\.icon-choice\.on \{[^}]*background: var\(--selected\)/);
    expect(css).toMatch(/\.dashboard-pin\[aria-pressed="true"\] \{[^}]*background: var\(--selected\)/);
    expect(css).toMatch(/\.send-btn \{[^}]*background: var\(--accent-fill, var\(--accent\)\)/);
    expect(css).not.toMatch(/background: var\(--text\); color: var\(--bg\)/);
    expect(css).not.toContain("spark-twinkle");
    expect(picker).toContain("brain-spark");
    expect(picker).toContain("star-sm");
    expect(settings).toContain("Theme colors");
    expect(settings).toContain("THEME_COLOR_SETS");
  });

  it("paints the Windows title bar from the active colour set", () => {
    expect(titleBarColors("dark", "mybot").color).toBe("#0b0b0c");
    expect(titleBarColors("dark", "mybot").symbolColor).toBe("#f4f4f5");
    expect(titleBarColors("light", "mybot").color).toBe("#ffffff");
    expect(titleBarColors("dark").color).toBe("#121212");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("settings.themeColors");
  });
});
