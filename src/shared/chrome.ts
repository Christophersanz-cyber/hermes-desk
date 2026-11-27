import type { ThemeChoice } from "./types";

export type ChromeTheme = "dark" | "light";

/** Window chrome colors, the same hexes as --chat and --text in theme.css. */
export const CHROME = {
  dark: { color: "#121212", symbolColor: "#f5f5f5", height: 40 },
  light: { color: "#f7f7f7", symbolColor: "#161616", height: 40 },
} as const;

export function resolveChromeTheme(theme: ThemeChoice, systemDark: boolean): ChromeTheme {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return systemDark ? "dark" : "light";
}

export function titleBarColors(theme: ChromeTheme): { color: string; symbolColor: string; height: number } {
  return { ...CHROME[theme] };
}
