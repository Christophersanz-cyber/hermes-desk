import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast } from "../src/shared/accent";
import { BOT_COLOR_SWATCHES, BUBBLE_TINT, bubbleColors, defaultBotColor, mixHex } from "../src/shared/bot-color";
import { PALETTES, type ThemePalette } from "../src/shared/theme-colors";

/** Solid colour of rgba(r,g,b,a) painted over an opaque hex colour. */
function over(rgba: [number, number, number, number], under: string): string {
  const [r, g, b, a] = rgba;
  const base = [1, 3, 5].map((index) => Number.parseInt(under.slice(index, index + 2), 16));
  return `#${[r, g, b].map((value, index) => Math.round(value * a + base[index] * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
}

const TEXT_KEYS = ["text", "textSoft", "textFaint", "preview", "label", "link"] as const;
const SURFACE_KEYS = ["bg", "sidebar", "chat", "elevated", "hover", "selected", "navSelected", "bubbleBot"] as const;
const SETS = Object.entries(PALETTES).flatMap(([id, modes]) => Object.entries(modes).map(([mode, palette]) => ({ name: `${id}:${mode}`, palette: palette as ThemePalette })));

/** Every hex from a coarse grid, so a custom colour picked by the owner is covered too. */
const GRID: string[] = [];
for (const r of [0, 0x55, 0xaa, 0xff]) for (const g of [0, 0x55, 0xaa, 0xff]) for (const b of [0, 0x55, 0xaa, 0xff]) {
  GRID.push(`#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`);
}

describe("Cortana palette contrast (WCAG AA)", () => {
  for (const mode of ["dark", "light"] as const) {
    const palette = PALETTES.cortana[mode];
    it(`keeps every text colour at 4.5:1 on every ${mode} surface`, () => {
      for (const text of TEXT_KEYS) {
        for (const surface of SURFACE_KEYS) {
          expect(contrast(palette[text], palette[surface]), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(palette.bubbleUserInk, palette.bubbleUser)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.accentInk, palette.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.danger, palette.elevated)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.ok, palette.bg)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("keeps text readable on the frosted glass at its lightest and darkest point", () => {
    const css = readFileSync("src/renderer/cortana.css", "utf8");
    expect(css).toContain("--glass: rgba(16, 38, 76, 0.58)");
    expect(css).toContain("--glass: rgba(255, 255, 255, 0.66)");
    // Dark: glass over the brightest corner of the scene (the blue glow over the mid navy).
    const brightScene = over([61, 165, 255, 0.26], "#0a1730");
    const darkGlass = over([16, 38, 76, 0.58], brightScene);
    const darkStrong = over([18, 44, 88, 0.82], brightScene);
    for (const surface of [darkGlass, darkStrong]) {
      for (const text of TEXT_KEYS) expect(contrast(PALETTES.cortana.dark[text], surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    // Light: glass over the deepest tint of the light scene.
    const deepScene = over([61, 165, 255, 0.22], "#e2eefc");
    for (const surface of [over([255, 255, 255, 0.66], deepScene), over([255, 255, 255, 0.86], deepScene)]) {
      for (const text of TEXT_KEYS) expect(contrast(PALETTES.cortana.light[text], surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to solid panels when transparency is reduced", () => {
    const css = readFileSync("src/renderer/cortana.css", "utf8");
    expect(css).toMatch(/prefers-reduced-transparency: reduce[\s\S]*backdrop-filter: none/);
    const halo = readFileSync("src/renderer/halo.css", "utf8");
    expect(halo).toMatch(/prefers-reduced-transparency: reduce\) \{\s*\.halo \.glass \{ display: none; \}/);
    expect(halo).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.halo, \.halo \* \{ animation: none !important; \}/);
  });
});

describe("chat bubbles in every colour set", () => {
  it("uses the tested mix ratios in styles.css", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toContain(`color-mix(in srgb, var(--bot, var(--accent)) ${BUBBLE_TINT.fill * 100}%, var(--chat))`);
    expect(css).toContain(`color-mix(in srgb, var(--bot, var(--accent)) ${BUBBLE_TINT.edge * 100}%, var(--text))`);
    expect(css).toContain("color-mix(in srgb, var(--text) 10%, var(--chat))");
    expect(css).toContain("color-mix(in srgb, var(--text) 42%, var(--chat))");
    expect(css).toContain("color: color-mix(in srgb, var(--link) 70%, var(--text))");
  });

  for (const { name, palette } of SETS) {
    it(`${name}: bot bubbles are clearly boxed and their text is readable`, () => {
      // Metric: the bubble edge must reach 1.5:1 against the chat background and against the bubble fill.
      for (const color of [...BOT_COLOR_SWATCHES, ...GRID]) {
        const { fill, edge } = bubbleColors(color, palette.chat, palette.text);
        expect(contrast(palette.text, fill), `text in ${color}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.textSoft, fill), `soft text in ${color}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(edge, palette.chat), `edge of ${color}`).toBeGreaterThanOrEqual(1.5);
      }
      for (const color of BOT_COLOR_SWATCHES) {
        const { fill, edge } = bubbleColors(color, palette.chat, palette.text);
        expect(contrast(mixHex(palette.link, palette.text, 0.7), fill), `link in ${color}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(edge, fill), `edge vs fill of ${color}`).toBeGreaterThanOrEqual(1.5);
      }
    });

    it(`${name}: your bubbles are distinct and readable`, () => {
      const fill = mixHex(palette.text, palette.chat, 0.1);
      const edge = mixHex(palette.text, palette.chat, 0.42);
      expect(contrast(palette.text, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.textSoft, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(edge, palette.chat)).toBeGreaterThanOrEqual(1.5);
      expect(contrast(edge, fill)).toBeGreaterThanOrEqual(1.5);
      // Different from a bot bubble: neutral, not tinted.
      expect(fill).not.toBe(bubbleColors(defaultBotColor("hermes"), palette.chat, palette.text).fill);
    });
  }

  it("Cortana bubble edges also stand out against the glass behind the chat", () => {
    const glass = over([16, 38, 76, 0.41], over([61, 165, 255, 0.26], "#0a1730"));
    for (const color of BOT_COLOR_SWATCHES) {
      expect(contrast(bubbleColors(color, PALETTES.cortana.dark.chat, PALETTES.cortana.dark.text).edge, glass)).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("gives two different bots two different tints", () => {
    const palette = PALETTES.mybot.dark;
    const hermes = bubbleColors(defaultBotColor("hermes"), palette.chat, palette.text);
    const mail = bubbleColors(defaultBotColor("mail"), palette.chat, palette.text);
    expect(defaultBotColor("mail")).not.toBe(defaultBotColor("hermes"));
    expect(mail.fill).not.toBe(hermes.fill);
    expect(mail.edge).not.toBe(hermes.edge);
  });
});
