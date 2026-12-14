// @vitest-environment happy-dom
import { mkdtempSync, readFileSync } from "node:fs";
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

describe("Cortana colour set", () => {
  it("applies from Settings, survives a restart, and switches back to the older sets", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-theme-switch-"));
    await boot(dir);
    expect(document.documentElement.dataset.colors).toBe("mybot");
    await act(async () => {
      window.location.hash = "#/settings";
      window.dispatchEvent(new Event("hashchange"));
    });
    for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
    expect(document.querySelectorAll('[role="radiogroup"][aria-label="Theme colors"] [role="radio"]')).toHaveLength(3);

    await pick("Cortana");
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(css("--accent")).toBe("#3da5ff");
    expect(css("--accent-ink")).toBe("#031025");
    expect(document.querySelector('[aria-label="Theme colors Cortana"]')?.getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("Halo blue");
    expect(JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")).themeColors).toBe("cortana");
    expect(titleBarColors("dark", "cortana").color).toBe("#0a1730");

    // Restart: a fresh window reads settings.json and comes back in Cortana.
    act(() => { root?.unmount(); });
    root = null;
    delete document.documentElement.dataset.colors;
    window.location.hash = "";
    await boot(dir);
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(css("--accent")).toBe("#3da5ff");

    // Light mode keeps Cortana with its light values.
    await act(async () => { await window.hermesDesk.updateSettings({ theme: "light" }); });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.colors).toBe("cortana");
    expect(css("--accent")).toBe("#0b63c7");

    // Back to the existing sets.
    await act(async () => {
      window.location.hash = "#/settings";
      window.dispatchEvent(new Event("hashchange"));
    });
    for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
    await pick("My Bot (default)");
    expect(document.documentElement.dataset.colors).toBe("mybot");
    expect(css("--accent")).toBe("#3d63f5");
    await pick("Laptop");
    expect(document.documentElement.dataset.colors).toBe("desktop");
    expect(css("--accent")).toBe(loadSettings(dir, {}).accent);
    expect(loadSettings(dir, {}).themeColors).toBe("desktop");
  });
});
