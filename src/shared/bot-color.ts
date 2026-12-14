/**
 * Each bot's accent colour. It tints that bot's halo and its reply bubbles.
 * Stored only when the owner picks one (settings.bots[slug].color). Missing means the default
 * below, so older settings files load unchanged and older clients simply ignore the field.
 * The same default rule is in mobile/app.js and the Android app (ui/BotColors.kt).
 */
export const MAIN_BOT_COLOR = "#3DA5FF";
export const BOT_COLOR_PALETTE = ["#2DD4BF", "#A78BFA", "#FBBF24", "#F472B6", "#34D399", "#FB923C"] as const;
/** Swatches offered in the bot's settings: the main blue first, then the palette. */
export const BOT_COLOR_SWATCHES = [MAIN_BOT_COLOR, ...BOT_COLOR_PALETTE] as const;

const MAIN_SLUGS = new Set(["my-bot", "hermes", "default"]);
const HEX = /^#?([0-9a-f]{6})$/i;

/** "#RRGGBB" in upper case, or null for anything that is not a six-digit hex colour. */
export function cleanBotColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = HEX.exec(value.trim());
  return match ? `#${match[1].toUpperCase()}` : null;
}

/** A small, stable hash that gives the same number in JavaScript and Kotlin. */
export function botColorHash(text: string): number {
  let hash = 0;
  for (const char of text.toLowerCase()) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
  return hash;
}

export function defaultBotColor(slug: string): string {
  const key = (slug || "").trim().toLowerCase();
  if (!key || MAIN_SLUGS.has(key)) return MAIN_BOT_COLOR;
  return BOT_COLOR_PALETTE[botColorHash(key) % BOT_COLOR_PALETTE.length];
}

/** The colour to show: the saved one when it is valid, otherwise the default for this bot. */
export function botColor(slug: string, stored?: unknown): string {
  return cleanBotColor(stored) ?? defaultBotColor(slug);
}

function channels(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16)) as [number, number, number];
}

/** Same as CSS color-mix(in srgb, a weight%, b). */
export function mixHex(a: string, b: string, weight: number): string {
  const left = channels(a);
  const right = channels(b);
  return `#${left.map((value, index) => Math.round(value * weight + right[index] * (1 - weight)).toString(16).padStart(2, "0")).join("")}`;
}

/** Mix ratios shared by styles.css (.msg.assistant .bubble and .msg.user .bubble). */
export const BUBBLE_TINT = { fill: 0.16, edge: 0.7 } as const;

/** The solid colours a bot bubble ends up with on a given chat background and text colour. */
export function bubbleColors(color: string, chat: string, text: string): { fill: string; edge: string } {
  return { fill: mixHex(color, chat, BUBBLE_TINT.fill), edge: mixHex(color, text, BUBBLE_TINT.edge) };
}
