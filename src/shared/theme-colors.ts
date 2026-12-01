import type { ThemeChoice } from "./types";

/** Colour sets the phone already offers. Stored by id in settings.themeColors. */
export const THEME_COLOR_SETS = [
  {
    id: "mybot",
    label: "My Bot",
    hint: "Periwinkle accent, deep black",
    default: true,
  },
  {
    id: "desktop",
    label: "Laptop",
    hint: "Grey and blue, the earlier laptop look",
    default: false,
  },
] as const;

export type ThemeColorsId = (typeof THEME_COLOR_SETS)[number]["id"];

export type ThemePalette = {
  bg: string;
  sidebar: string;
  chat: string;
  elevated: string;
  hover: string;
  selected: string;
  navSelected: string;
  line: string;
  text: string;
  textSoft: string;
  textFaint: string;
  preview: string;
  label: string;
  accent: string;
  accentInk: string;
  link: string;
  danger: string;
  ok: string;
  bubbleUser: string;
  bubbleUserInk: string;
  bubbleBot: string;
  toggle: string;
  codeBg: string;
};

/** Same hexes as the phone's DarkPalette / LightPalette and the current laptop theme.css. */
export const PALETTES: Record<ThemeColorsId, { dark: ThemePalette; light: ThemePalette }> = {
  mybot: {
    dark: {
      bg: "#0b0b0c",
      sidebar: "#111113",
      chat: "#0b0b0c",
      elevated: "#17171a",
      hover: "#2a2a2f",
      selected: "#1f1f23",
      navSelected: "#1f1f23",
      line: "#26262b",
      text: "#f4f4f5",
      textSoft: "#a1a1aa",
      textFaint: "#71717a",
      preview: "#a1a1aa",
      label: "#a1a1aa",
      accent: "#7c9cff",
      accentInk: "#0b0b0c",
      link: "#7c9cff",
      danger: "#ff6b6b",
      ok: "#34d399",
      bubbleUser: "#232327",
      bubbleUserInk: "#f4f4f5",
      bubbleBot: "#17171a",
      toggle: "#7c9cff",
      codeBg: "#111113",
    },
    light: {
      bg: "#ffffff",
      sidebar: "#f7f7f8",
      chat: "#ffffff",
      // White rather than the phone's #f4f4f5 raised surface, so periwinkle links stay at 4.5:1.
      elevated: "#ffffff",
      hover: "#e4e4e7",
      selected: "#ececee",
      navSelected: "#ececee",
      line: "#e4e4e7",
      text: "#0b0b0c",
      textSoft: "#52525b",
      textFaint: "#8a8a93",
      preview: "#52525b",
      label: "#52525b",
      accent: "#3d63f5",
      accentInk: "#ffffff",
      link: "#3d63f5",
      danger: "#dc2626",
      ok: "#059669",
      bubbleUser: "#f0f0f2",
      bubbleUserInk: "#0b0b0c",
      bubbleBot: "#ffffff",
      toggle: "#3d63f5",
      codeBg: "#ececee",
    },
  },
  desktop: {
    dark: {
      bg: "#121212",
      sidebar: "#0e0e0e",
      chat: "#121212",
      elevated: "#1f1f1f",
      hover: "#282828",
      selected: "#202020",
      navSelected: "#242424",
      line: "#2b2b2b",
      text: "#f5f5f5",
      textSoft: "#acacac",
      textFaint: "#6e6e6e",
      preview: "#9e9e9e",
      label: "#a7a7a7",
      accent: "#116dd2",
      accentInk: "#f5f5f5",
      link: "#8eb6ff",
      danger: "#ff6463",
      ok: "#00ba69",
      bubbleUser: "#3c3c3c",
      bubbleUserInk: "#f5f5f5",
      bubbleBot: "#1f1f1f",
      toggle: "#116dd2",
      codeBg: "#0e0e0e",
    },
    light: {
      bg: "#f4f4f4",
      sidebar: "#ececec",
      chat: "#f7f7f7",
      elevated: "#ffffff",
      hover: "#e4e4e4",
      selected: "#dedede",
      navSelected: "#e8e8e8",
      line: "#cfcfcf",
      text: "#161616",
      textSoft: "#3a3a3a",
      textFaint: "#5c5c5c",
      preview: "#5c5c5c",
      label: "#5c5c5c",
      accent: "#116dd2",
      accentInk: "#f5f5f5",
      link: "#0b4f9e",
      danger: "#9f1239",
      ok: "#166534",
      bubbleUser: "#d7d7d7",
      bubbleUserInk: "#161616",
      bubbleBot: "#ffffff",
      toggle: "#116dd2",
      codeBg: "#efefef",
    },
  },
};

export function cleanThemeColors(value: unknown): ThemeColorsId {
  return value === "desktop" ? "desktop" : "mybot";
}

export function resolveTheme(theme: ThemeChoice, systemDark: boolean): "dark" | "light" {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return systemDark ? "dark" : "light";
}

export function paletteFor(colors: ThemeColorsId, theme: "dark" | "light"): ThemePalette {
  return PALETTES[colors][theme];
}
