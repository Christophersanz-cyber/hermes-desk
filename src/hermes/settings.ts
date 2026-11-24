import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DeskSettings } from "../shared/types";
import { ACCENT_PRESETS } from "../shared/types";
import { atomicWrite } from "./atomic";
import { defaultHermesBin, defaultHermesHome } from "./paths";

export function defaultSettings(env: NodeJS.ProcessEnv = process.env): DeskSettings {
  return {
    schema: 1,
    theme: "dark",
    accent: ACCENT_PRESETS[0].value,
    language: "en",
    notifications: true,
    sounds: true,
    hardwareAcceleration: true,
    openAtLogin: false,
    hermesBin: defaultHermesBin(env),
    hermesHome: defaultHermesHome(env),
    updateChannel: "stable",
    pinned: [],
    hidden: [],
    sections: [],
    bots: {},
    drafts: {},
    readAt: {},
    window: { width: 1280, height: 840, maximized: false, rightOpen: true },
    lastProfile: null,
  };
}

function settingsPath(dataDir: string): string {
  return path.join(dataDir, "settings.json");
}

export function loadSettings(dataDir: string, env: NodeJS.ProcessEnv = process.env): DeskSettings {
  const file = settingsPath(dataDir);
  const base = defaultSettings(env);
  if (!existsSync(file)) return base;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<DeskSettings>;
    return {
      ...base,
      ...parsed,
      schema: 1,
      language: "en",
      updateChannel: "stable",
      bots: { ...base.bots, ...(parsed.bots ?? {}) },
      drafts: { ...base.drafts, ...(parsed.drafts ?? {}) },
      readAt: { ...(parsed.readAt ?? {}) },
      window: { ...base.window, ...(parsed.window ?? {}) },
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      pinned: Array.isArray(parsed.pinned) ? parsed.pinned.map(String) : [],
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.map(String) : [],
    };
  } catch {
    return base;
  }
}

export function saveSettings(dataDir: string, settings: DeskSettings): DeskSettings {
  mkdirSync(dataDir, { recursive: true });
  const next: DeskSettings = { ...settings, schema: 1, language: "en", updateChannel: "stable" };
  atomicWrite(settingsPath(dataDir), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
}

function luminance(hex: string): number {
  const parts = [0, 1, 2].map((index) => {
    const value = channel(hex, index);
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

export function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function accentAllowed(hex: string): boolean {
  if (!HEX.test(hex)) return false;
  return contrast(hex, "#0e1014") >= 4.5 && contrast(hex, "#f7f8fb") >= 3;
}

export function patchSettings(current: DeskSettings, patch: Partial<DeskSettings>): DeskSettings {
  const next: DeskSettings = {
    ...current,
    ...patch,
    schema: 1,
    language: "en",
    updateChannel: "stable",
    bots: patch.bots ? { ...current.bots, ...patch.bots } : current.bots,
    drafts: patch.drafts ? { ...current.drafts, ...patch.drafts } : current.drafts,
    readAt: patch.readAt ? { ...current.readAt, ...patch.readAt } : current.readAt,
    window: patch.window ? { ...current.window, ...patch.window } : current.window,
    sections: patch.sections ?? current.sections,
    pinned: patch.pinned ?? current.pinned,
    hidden: patch.hidden ?? current.hidden,
  };
  if (patch.accent && !accentAllowed(next.accent)) {
    throw new Error("That accent is too faint to read. Pick one of the high-contrast colors.");
  }
  return next;
}
