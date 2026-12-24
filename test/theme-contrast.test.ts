import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast, filledButtonColors } from "../src/shared/accent";
import { PALETTES, type ThemePalette } from "../src/shared/theme-colors";

function tokens(css: string, selector: string): Record<string, string> {
  const block = css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) found[match[1]] = match[2].toLowerCase();
  return found;
}

function mix(foreground: string, background: string, amount: number): string {
  const front = [1, 3, 5].map((index) => Number.parseInt(foreground.slice(index, index + 2), 16));
  const back = [1, 3, 5].map((index) => Number.parseInt(background.slice(index, index + 2), 16));
  return `#${front.map((value, index) => Math.round(value * amount + back[index] * (1 - amount)).toString(16).padStart(2, "0")).join("")}`;
}

const CSS_SELECTORS: Record<string, string> = {
  "desktop:dark": ":root",
  "desktop:light": ':root\\[data-theme="light"\\]',
  "mybot:dark": ':root\\[data-colors="mybot"\\]',
  "mybot:light": ':root\\[data-colors="mybot"\\]\\[data-theme="light"\\]',
  "cortana:dark": ':root\\[data-colors="cortana"\\]',
  "cortana:light": ':root\\[data-colors="cortana"\\]\\[data-theme="light"\\]',
  "editorial:dark": ':root\\[data-colors="editorial"\\]',
  "editorial:light": ':root\\[data-colors="editorial"\\]\\[data-theme="light"\\]',
};

const SETS = Object.entries(PALETTES).flatMap(([id, modes]) =>
  Object.entries(modes).map(([mode, palette]) => ({ name: `${id}:${mode}`, id, mode, palette: palette as ThemePalette })),
);

describe("desktop WCAG contrast floors", () => {
  const theme = readFileSync("src/renderer/theme.css", "utf8");
  const styles = readFileSync("src/renderer/styles.css", "utf8");
  const elevation = readFileSync("src/renderer/elevation.css", "utf8");

  it("keeps Laptop filled buttons at 7:1 after applyTheme darkens the default blue", () => {
    const button = filledButtonColors("#116dd2");
    expect(button).toEqual({ fill: "#0d55a4", ink: "#ffffff" });
    expect(contrast(button.ink, button.fill)).toBeGreaterThanOrEqual(7);
    expect(tokens(theme, ":root")["accent-fill"]).toBe("#0d55a4");
    expect(tokens(theme, ':root\\[data-theme="light"\\]')["accent-fill"]).toBe("#0d55a4");
  });

  it("paints filled delete buttons with white text", () => {
    expect(styles).toContain(".clear-actions .text-btn.danger.fill { background: #c62828; border-color: #c62828; color: #ffffff; }");
    expect(contrast("#ffffff", "#c62828")).toBeGreaterThanOrEqual(5.5);
    expect(contrast("#ffffff", "#b71c1c")).toBeGreaterThanOrEqual(5.5);
  });

  it("mixes the Elevation sign-in banner into the theme surface, not a hard-coded navy", () => {
    expect(elevation).toContain("background: color-mix(in srgb, var(--accent) 12%, var(--elevated));");
    expect(elevation).toContain("background: color-mix(in srgb, #ff6b6b 18%, var(--elevated));");
    expect(elevation).not.toMatch(/elevation-signin-banner[\s\S]{0,400}#020617/);
    expect(elevation).toContain(".elevation-notice { color: var(--link);");
    expect(elevation).toContain(".elevation-status-pill.on i { background: var(--ok); }");
    expect(styles).toContain(".drives-status-pill.on i { background: var(--ok); }");
  });

  for (const { name, palette } of SETS) {
    it(`${name}: body, muted, status, and button text meet the contrast floors`, () => {
      const css = tokens(theme, CSS_SELECTORS[name]);
      expect(css.text).toBe(palette.text);
      expect(css["text-faint"]).toBe(palette.textFaint);
      expect(css.ok).toBe(palette.ok);
      expect(css["accent-ink"]).toBe(palette.accentInk);

      expect(contrast(palette.text, palette.bg), `${name} text on bg`).toBeGreaterThanOrEqual(7);
      expect(contrast(palette.text, palette.elevated), `${name} text on elevated`).toBeGreaterThanOrEqual(7);
      expect(contrast(palette.text, palette.chat), `${name} text on chat`).toBeGreaterThanOrEqual(7);

      for (const [label, color] of [
        ["text-soft", palette.textSoft],
        ["text-faint", palette.textFaint],
        ["ok", palette.ok],
        ["danger", palette.danger],
        ["link", palette.link],
      ] as const) {
        expect(contrast(color, palette.bg), `${name} ${label} on bg`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(color, palette.elevated), `${name} ${label} on elevated`).toBeGreaterThanOrEqual(4.5);
      }

      const fill = css["accent-fill"] ?? palette.accent;
      expect(contrast(palette.accentInk, fill), `${name} button text`).toBeGreaterThanOrEqual(4.5);
      if (name.startsWith("desktop:")) expect(contrast(palette.accentInk, fill), `${name} laptop button`).toBeGreaterThanOrEqual(7);

      const banner = mix(palette.accent, palette.elevated, 0.12);
      const error = mix("#ff6b6b", palette.elevated, 0.18);
      expect(contrast(palette.text, banner), `${name} sign-in banner`).toBeGreaterThanOrEqual(7);
      expect(contrast(palette.text, error), `${name} sign-in error banner`).toBeGreaterThanOrEqual(7);

      if (name.endsWith(":light")) {
        expect(contrast(palette.ok, "#ffffff"), `${name} status dot on white`).toBeGreaterThanOrEqual(3);
        expect(contrast(palette.ok, palette.elevated), `${name} status dot on card`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});
