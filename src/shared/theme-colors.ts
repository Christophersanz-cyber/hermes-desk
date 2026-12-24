import type { ThemeChoice } from "./types";

/** Colour sets the phone already offers. Stored by id in settings.themeColors. */
export const THEME_COLOR_SETS = [
  {
    id: "mybot",
    label: "Elevate OS",
    hint: "Periwinkle accent, deep black",
    default: false,
  },
  {
    id: "desktop",
    label: "Laptop",
    hint: "Grey and blue, the earlier laptop look",
    default: false,
  },
  {
    id: "cortana",
    label: "Cortana",
    hint: "Navy glass with a blue halo",
    default: true,
  },
  {
    id: "editorial",
    label: "Apple Editorial",
    hint: "Warm ivory, bronze accents, Georgia headings",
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
  accentFill: string;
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
      textFaint: "#9c9ca6",
      preview: "#a1a1aa",
      label: "#a1a1aa",
      accent: "#7c9cff",
      accentFill: "#7c9cff",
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
      textFaint: "#5e5e68",
      preview: "#52525b",
      label: "#52525b",
      accent: "#3d63f5",
      accentFill: "#3d63f5",
      accentInk: "#ffffff",
      link: "#3d63f5",
      danger: "#dc2626",
      ok: "#0f6b3c",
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
      textFaint: "#a6a6a6",
      preview: "#9e9e9e",
      label: "#a7a7a7",
      accent: "#116dd2",
      accentFill: "#0d55a4",
      accentInk: "#ffffff",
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
      accentFill: "#0d55a4",
      accentInk: "#ffffff",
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
  /* Navy and halo blue. The glass panels in cortana.css are translucent versions of these
     surfaces, so text is checked against the solid values here (see test/theme-colors.test.ts). */
  cortana: {
    dark: {
      bg: "#050b1a",
      sidebar: "#081429",
      chat: "#0a1730",
      elevated: "#112a52",
      hover: "#1b3b6c",
      selected: "#173563",
      navSelected: "#173563",
      line: "#2e5a94",
      text: "#f4f8ff",
      textSoft: "#c9d8f2",
      textFaint: "#adc2e2",
      preview: "#c9d8f2",
      label: "#b9cdec",
      accent: "#3da5ff",
      accentFill: "#3da5ff",
      accentInk: "#031025",
      link: "#7dc4ff",
      danger: "#ff8a8a",
      ok: "#34f5a5",
      bubbleUser: "#1c3f73",
      bubbleUserInk: "#f4f8ff",
      bubbleBot: "#112a52",
      toggle: "#3da5ff",
      codeBg: "#071226",
    },
    light: {
      bg: "#eaf3ff",
      sidebar: "#dfecfc",
      chat: "#f3f8ff",
      elevated: "#ffffff",
      hover: "#d3e4fa",
      selected: "#cfe2fb",
      navSelected: "#cfe2fb",
      line: "#8fb3de",
      text: "#0a1730",
      textSoft: "#24406a",
      textFaint: "#3a5680",
      preview: "#24406a",
      label: "#2c4a75",
      accent: "#0b63c7",
      accentFill: "#0b63c7",
      accentInk: "#ffffff",
      link: "#0a58b5",
      danger: "#b42318",
      ok: "#0f6b3c",
      bubbleUser: "#d6e8ff",
      bubbleUserInk: "#0a1730",
      bubbleBot: "#ffffff",
      toggle: "#0b63c7",
      codeBg: "#e2edfb",
    },
  },
  /* Client-portal editorial: warm ivory in light, obsidian in dark. Bronze #9a7b4f is the
     accent for rings and focus. Links and filled buttons use a deeper bronze so labels stay
     at the contrast floors in DESIGN.md. */
  editorial: {
    dark: {
      bg: "#10141b",
      sidebar: "#151b24",
      chat: "#10141b",
      elevated: "#1b222e",
      hover: "#243044",
      selected: "#222b3a",
      navSelected: "#222b3a",
      line: "#2b3545",
      text: "#ece8e1",
      textSoft: "#d0c8ba",
      textFaint: "#b7b1a6",
      preview: "#d0c8ba",
      label: "#c4bdb0",
      accent: "#c8a878",
      accentFill: "#c8a878",
      accentInk: "#10141b",
      link: "#c8a878",
      danger: "#f0a0a0",
      ok: "#8fdbb0",
      bubbleUser: "#2a3344",
      bubbleUserInk: "#ece8e1",
      bubbleBot: "#1b222e",
      toggle: "#c8a878",
      codeBg: "#151b24",
    },
    light: {
      bg: "#f7f5f0",
      sidebar: "#f2efe9",
      chat: "#f7f5f0",
      elevated: "#ffffff",
      hover: "#e8e2d6",
      selected: "#e5e0d6",
      navSelected: "#e5e0d6",
      line: "#e5e0d6",
      text: "#181715",
      textSoft: "#4a453e",
      textFaint: "#666057",
      preview: "#4a453e",
      label: "#4a453e",
      accent: "#9a7b4f",
      accentFill: "#9a7b4f",
      accentInk: "#181715",
      link: "#7b623f",
      danger: "#b42318",
      ok: "#0f6b3c",
      bubbleUser: "#e8e2d6",
      bubbleUserInk: "#181715",
      bubbleBot: "#ffffff",
      toggle: "#9a7b4f",
      codeBg: "#f2efe9",
    },
  },
};

export function cleanThemeColors(value: unknown): ThemeColorsId {
  // Cortana is the default from 0.14.0; anything unknown falls back to it.
  return value === "desktop" || value === "mybot" || value === "editorial" ? value : "cortana";
}

/** Colour sets whose accent is fixed by the set (only Laptop lets the user pick an accent). */
export function accentFromSet(colors: ThemeColorsId): boolean {
  return colors !== "desktop";
}

export function resolveTheme(theme: ThemeChoice, systemDark: boolean): "dark" | "light" {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return systemDark ? "dark" : "light";
}

export function paletteFor(colors: ThemeColorsId, theme: "dark" | "light"): ThemePalette {
  return PALETTES[colors][theme];
}
