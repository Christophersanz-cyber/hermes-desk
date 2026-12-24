// @vitest-environment happy-dom
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { loadSettings, patchSettings, saveSettings } from "../src/hermes/settings";
import { App } from "../src/renderer/App";
import type { DeskApi } from "../src/shared/api";
import { titleBarColors } from "../src/shared/chrome";
import type { DeskSettings } from "../src/shared/types";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  window.location.hash = "";
  delete document.documentElement.dataset.colors;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.backdrop;
});

/** A desk bridge that saves settings to a real settings.json, like the main process does. */
function bridge(dir: string): DeskApi {
  const listeners = new Set<(settings: DeskSettings) => void>();
  let current = loadSettings(dir, {});
  const api: Record<string, unknown> = {
    getSettings: async () => current,
    onSettings: (listener: (settings: DeskSettings) => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    updateSettings: async (patch: Partial<DeskSettings>) => {
      current = saveSettings(dir, patchSettings(current, patch));
      for (const listener of listeners) listener(current);
      return current;
    },
    boot: async () => ({ version: "0.13.0", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    listBots: async () => [],
    groups: async () => [],
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    connections: async () => ({ reachable: false, hermesVersion: null, nousAuth: "not-reported", chatgptAuth: "not-reported", bots: [] }),
    gateway: async () => ({ reachable: false, detail: "", hermesVersion: null, binaryPath: "", binaryFound: false, home: "", homeFound: false, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
  };
  return new Proxy(api, {
    get(target, prop) {
      if (typeof prop === "string" && prop in target) return target[prop];
      if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
      return () => Promise.resolve(undefined);
    },
  }) as unknown as DeskApi;
}

async function boot(dir: string) {
  window.hermesDesk = bridge(dir);
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(<App />); });
  for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve(); });
}

async function pick(label: string) {
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="Theme colors ${label}"]`);
  expect(button, label).toBeTruthy();
  await act(async () => { button?.click(); });
  for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
}

const css = (name: string) => document.documentElement.style.getPropertyValue(name);

async function openSettings() {
  await act(async () => {
    window.location.hash = "#/settings";
    window.dispatchEvent(new Event("hashchange"));
  });
  for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
}

async function restart(dir: string) {
  act(() => { root?.unmount(); });
  root = null;
  delete document.documentElement.dataset.colors;
  window.location.hash = "";
  await boot(dir);
}

describe("Cortana colour set", () => {
  it("is the default on a fresh install, keeps an explicit Elevate OS pick across restarts, and switches between all sets", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-theme-switch-"));
    // Fresh install: no settings.json yet.
    await boot(dir);
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(css("--accent")).toBe("#3da5ff");
    await openSettings();
    expect(document.querySelectorAll('[role="radiogroup"][aria-label="Theme colors"] [role="radio"]')).toHaveLength(4);
    expect(document.querySelectorAll('[role="radiogroup"][aria-label="Background"] [role="radio"]')).toHaveLength(5);
    expect(document.querySelector('[aria-label="Theme colors Cortana (default)"]')?.getAttribute("aria-checked")).toBe("true");

    // The owner picks Elevate OS. That is recorded as a choice and survives restarts (no second migration).
    await pick("Elevate OS");
    expect(document.documentElement.dataset.colors).toBe("mybot");
    expect(css("--accent")).toBe("#7c9cff");
    const stored = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8"));
    expect(stored).toMatchObject({ themeColors: "mybot", themeColorsChosen: true, themeColorsMigrated014: true });
    await restart(dir);
    expect(document.documentElement.dataset.colors).toBe("mybot");
    await restart(dir);
    expect(document.documentElement.dataset.colors).toBe("mybot");

    // Back to Cortana from Settings.
    await openSettings();
    await pick("Cortana (default)");
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(css("--accent")).toBe("#3da5ff");
    expect(css("--accent-ink")).toBe("#031025");
    expect(document.body.textContent).toContain("Halo blue");
    expect(titleBarColors("dark", "cortana").color).toBe("#0a1730");
    await restart(dir);
    expect(document.documentElement.dataset.colors).toBe("cortana");

    // Light mode keeps Cortana with its light values.
    await act(async () => { await window.hermesDesk.updateSettings({ theme: "light" }); });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(css("--accent")).toBe("#0b63c7");

    // The older sets still work.
    await openSettings();
    await pick("Elevate OS");
    expect(document.documentElement.dataset.colors).toBe("mybot");
    expect(css("--accent")).toBe("#3d63f5");
    await pick("Laptop");
    expect(document.documentElement.dataset.colors).toBe("desktop");
    expect(css("--accent")).toBe(loadSettings(dir, {}).accent);
    expect(loadSettings(dir, {}).themeColors).toBe("desktop");

    await pick("Apple Editorial");
    expect(document.documentElement.dataset.colors).toBe("editorial");
    expect(css("--accent")).toBe("#9a7b4f");
    expect(css("--accent-fill")).toBe("#9a7b4f");
    const dusk = document.querySelector<HTMLButtonElement>('[aria-label="Background Dusk Horizon"]');
    expect(dusk).toBeTruthy();
    await act(async () => { dusk?.click(); });
    for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
    expect(document.documentElement.dataset.backdrop).toBe("dusk");
    expect(loadSettings(dir, {}).backdrop).toBe("dusk");
    const custom = document.querySelector<HTMLButtonElement>('[aria-label="Background Custom Photo"]');
    expect(custom).toBeTruthy();
    await act(async () => { custom?.click(); });
    for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Choose photo");
    expect(document.body.textContent).toContain("Clear");
    expect(loadSettings(dir, {}).backdrop).toBe("custom");
  });

  it("moves an older install that never chose a colour set to Cortana once, and writes the flag", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-theme-migrate-"));
    writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ schema: 3, theme: "dark", themeColors: "mybot", hidden: ["old-bot"] }));
    await boot(dir);
    expect(document.documentElement.dataset.colors).toBe("cortana");
    const migrated = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8"));
    expect(migrated).toMatchObject({ themeColors: "cortana", themeColorsMigrated014: true, themeColorsChosen: false, hidden: ["old-bot"] });
    // Once migrated, a later explicit Elevate OS stays Elevate OS.
    await openSettings();
    await pick("Elevate OS");
    await restart(dir);
    expect(document.documentElement.dataset.colors).toBe("mybot");
    expect(loadSettings(dir, {}).themeColors).toBe("mybot");
  });
});
