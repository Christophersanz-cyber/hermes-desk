// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { SettingsScreen } from "../src/renderer/components/SettingsScreen";
import { T3Panel } from "../src/renderer/components/T3Panel";
import type { DeskApi } from "../src/shared/api";
import { contrast } from "../src/shared/accent";
import type { T3Status } from "../src/shared/t3";
import { T3_HANDS_FREE_NOTE, T3_NO_CLI, T3_NO_TOKEN, T3_NOT_RUNNING, T3_ONLY_ON_ELEVATION, T3_TOKEN_REJECTED } from "../src/shared/t3";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function status(partial: Partial<T3Status>): T3Status {
  return {
    state: "not-connected",
    reason: "not-running",
    detail: T3_NOT_RUNNING,
    origin: "",
    serverVersion: "",
    appRunning: false,
    cliFound: false,
    tokenSaved: false,
    projects: [],
    models: [],
    ...partial,
  };
}

function desk(current: T3Status, extra: Partial<DeskApi> = {}): DeskApi {
  const base: Record<string, unknown> = {
    boot: async () => ({ version: "0.12.0", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "Elevation" }),
    listBots: async () => [],
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    connections: async () => ({ reachable: false, hermesVersion: null, nousAuth: "not-reported", chatgptAuth: "not-reported", bots: [] }),
    connectors: async () => [],
    fallbackStatus: async () => ({ settings: { enabled: true, order: ["claude"] }, cooldowns: {} }),
    updateSettings: async () => defaultSettings(),
    t3Status: async () => current,
    t3Connect: async () => current,
    t3Disconnect: async () => current,
    t3Open: async () => ({ id: "t3", name: "T3 Code", file: "", opened: false, detail: "T3 Code is not installed on this computer." }),
    ...extra,
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === "symbol") return undefined;
      if (prop in target) return target[prop as string];
      if (String(prop).startsWith("on")) return () => () => undefined;
      return async () => [];
    },
  }) as DeskApi;
}

function tokens(css: string, selector: string): Record<string, string> {
  const block = css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) found[match[1]] = match[2].toLowerCase();
  return found;
}

describe("T3 settings", () => {
  it("shows Connected only from a live check", async () => {
    window.hermesDesk = desk(status({
      state: "connected",
      reason: "ok",
      detail: "T3 Code 0.1.13 on this computer",
      serverVersion: "0.1.13",
      appRunning: true,
      cliFound: true,
      tokenSaved: true,
      projects: [{ id: "proj-hermes", title: "hermes-desk" }],
      models: [{ instanceId: "claudeAgent", id: "claude-opus-4-7", label: "Opus 4.7" }],
    }));
    await render(<T3Panel settings={defaultSettings()} save={async () => undefined} />);
    expect(document.body.textContent).toContain("Connected");
    expect(document.body.textContent).toContain("T3 Code 0.1.13 on this computer");
    expect(document.body.textContent).toContain("hermes-desk");
    expect(document.body.textContent).toContain(T3_HANDS_FREE_NOTE);
    expect(document.body.textContent).not.toContain("coming soon");
    expect(document.querySelector(".status-pill.on")?.textContent).toBe("Connected");
  });

  it("shows each real reason and never a placeholder", async () => {
    const cases: T3Status[] = [
      status({ reason: "not-running", detail: T3_NOT_RUNNING }),
      status({ reason: "no-cli", detail: T3_NO_CLI }),
      status({ reason: "no-token", detail: T3_NO_TOKEN }),
      status({ reason: "token-rejected", detail: T3_TOKEN_REJECTED, tokenSaved: true }),
      status({ reason: "unsupported-platform", detail: T3_ONLY_ON_ELEVATION }),
    ];
    for (const item of cases) {
      window.hermesDesk = desk(item);
      await render(<T3Panel settings={defaultSettings()} save={async () => undefined} />);
      expect(document.body.textContent).toContain(item.detail);
      expect(document.querySelector(".status-pill.on")).toBeNull();
      expect(document.body.textContent).toContain("Not connected");
      expect(document.body.textContent).not.toContain("coming soon");
    }
    expect(document.body.textContent).toContain("Connect");
    expect(document.body.textContent).toContain("Disconnect");
    expect(document.body.textContent).toContain("Open T3 Code");
  });

  it("sits on the Connectors page and keeps the theme contrast", async () => {
    const source = readFileSync("src/renderer/components/T3Panel.tsx", "utf8");
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    const theme = readFileSync("src/renderer/theme.css", "utf8");
    const dark = tokens(theme, ":root");
    expect(contrast(dark.text, dark["bg-elevated"] ?? dark.bg)).toBeGreaterThanOrEqual(4.5);
    window.hermesDesk = desk(status({ reason: "no-token", detail: T3_NO_TOKEN }));
    const settings = defaultSettings();
    await render(<SettingsScreen settings={settings} />);
    const connectors = [...document.querySelectorAll("button")].find((button) => button.textContent === "Connectors");
    expect(connectors).toBeTruthy();
    await act(async () => { connectors?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector("[aria-label='T3 Code']")).toBeTruthy();
    expect(document.body.textContent).toContain(T3_NO_TOKEN);
  });
});
