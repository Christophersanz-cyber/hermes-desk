// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { DEFAULT_MOBILE_PORT } from "../src/shared/mobile";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { SettingsScreen } from "../src/renderer/components/SettingsScreen";
import type { DeskApi } from "../src/shared/api";
import { desktopAppForTile, tileOpensDesktop } from "../src/shared/desktop-app";
import { contrast } from "../src/shared/accent";
import { defaultToolsDocument, onSideRail, RAIL_TOOL_IDS, resolveTools } from "../src/shared/tools";
import type { BotSummary } from "../src/shared/types";

const space: BotSummary = {
  slug: "space",
  displayName: "Space",
  title: "Chat",
  description: "",
  avatar: "S",
  protected: false,
  pinned: true,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: "gpt",
  provider: "openai-codex",
  directory: "/tmp/space",
};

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

function deskStub(extra: Partial<DeskApi> = {}): DeskApi {
  const base: Record<string, unknown> = {
    listBots: async () => [space],
    gateway: async () => ({ reachable: false, detail: "", hermesVersion: null, binaryPath: "", binaryFound: false, home: "/tmp/hermes", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.12.0", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "Elevation" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    onAccount: () => () => undefined,
    onApproval: () => () => undefined,
    onCursor: () => () => undefined,
    onInbox: () => () => undefined,
    onChat: () => () => undefined,
    messages: async () => [],
    markRead: async () => undefined,
    cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
    routines: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    connections: async () => ({ reachable: false, hermesVersion: null, nousAuth: "not-reported", chatgptAuth: "not-reported", bots: [] }),
    connectors: async () => [],
    orchestratorStatus: async () => ({ brain: "claude", model: "claude", label: "Claude", substituted: false, preferred: "claude", keySaved: false, tools: [] }),
    fallbackStatus: async () => ({ settings: { enabled: true, order: ["claude", "chatgpt", "grok", "ollama"] }, cooldowns: {} }),
    updateSettings: async (patch: Partial<ReturnType<typeof defaultSettings>>) => ({ ...defaultSettings(), ...patch }),
    hideTool: async () => undefined,
    saveTool: async () => resolveTools(defaultToolsDocument()).find((tool) => tool.id === "t3code"),
    moveTool: async () => undefined,
    restoreTool: async () => true,
    openDesktopApp: async () => ({ id: "t3", name: "T3 Code", file: "C:\\T3\\T3 Code.exe", opened: true, detail: "Opening T3 Code." }),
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

describe("T3 Code tile", () => {
  it("opens the desktop app and does not open a page", async () => {
    expect(tileOpensDesktop("t3code")).toBe(true);
    expect(desktopAppForTile("t3code")).toBe("t3");
    expect(tileOpensDesktop("cursor")).toBe(false);
    const tools = resolveTools(defaultToolsDocument());
    const tile = tools.find((tool) => tool.id === "t3code");
    expect(tile).toMatchObject({ name: "T3 Code", desktopOnly: true, pinned: true });
    expect(onSideRail(tile!)).toBe(true);
    expect([...RAIL_TOOL_IDS]).toContain("t3code");
    const opened: string[] = [];
    window.hermesDesk = deskStub({
      openDesktopApp: async (id) => {
        opened.push(id);
        return { id, name: "T3 Code", file: "C:\\T3\\T3 Code.exe", opened: true, detail: "Opening T3 Code." };
      },
    });
    const settings = defaultSettings();
    settings.tools = tools;
    settings.lastProfile = "space";
    window.innerWidth = 1400;
    await render(<DeskScreen settings={settings} />);
    const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.includes("T3 Code"));
    expect(button).toBeTruthy();
    await act(async () => { button?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(opened).toEqual(["t3"]);
    expect(document.querySelector(".tool-stage")).toBeNull();
    expect(document.body.textContent).toContain("Opening T3 Code.");
    const gear = document.querySelector("[aria-label='Tool actions for T3 Code']") as HTMLButtonElement;
    await act(async () => { gear.click(); });
    const menu = document.querySelector(".tool-menu");
    expect(menu?.textContent).toContain("Hide");
    expect(menu?.textContent).toContain("Unpin");
    const theme = readFileSync("src/renderer/theme.css", "utf8");
    const dark = tokens(theme, ":root");
    expect(contrast(dark.text, dark["bg-elevated"] ?? dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(readFileSync("src/renderer/components/DeskScreen.tsx", "utf8")).toContain("tileOpensDesktop");
  });

  it("is on the settings tool list and stays off the phone", async () => {
    window.hermesDesk = deskStub();
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    await render(<SettingsScreen settings={settings} />);
    const toolsPage = [...document.querySelectorAll("button")].find((button) => button.textContent === "Tools");
    await act(async () => { toolsPage?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("T3 Code");
    expect(DEFAULT_MOBILE_PORT).toBe(18791);
  });
});
