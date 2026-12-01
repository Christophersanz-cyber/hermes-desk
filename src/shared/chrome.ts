import type { ThemeChoice } from "./types";
import { cleanThemeColors, paletteFor, resolveTheme, type ThemeColorsId } from "./theme-colors";

export type ChromeTheme = "dark" | "light";

/** Window chrome colors, the same hexes as --chat and --text for the active colour set. */
export const CHROME = {
  dark: { color: paletteFor("desktop", "dark").chat, symbolColor: paletteFor("desktop", "dark").text, height: 40 },
  light: { color: paletteFor("desktop", "light").chat, symbolColor: paletteFor("desktop", "light").text, height: 40 },
} as const;

export function resolveChromeTheme(theme: ThemeChoice, systemDark: boolean): ChromeTheme {
  return resolveTheme(theme, systemDark);
}

export function titleBarColors(
  theme: ChromeTheme,
  colors: ThemeColorsId | unknown = "desktop",
): { color: string; symbolColor: string; height: number } {
  const palette = paletteFor(cleanThemeColors(colors), theme);
  return { color: palette.chat, symbolColor: palette.text, height: 40 };
}
