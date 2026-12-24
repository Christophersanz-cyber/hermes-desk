// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { OrchestratorSettings } from "../src/renderer/components/OrchestratorSettings";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { SettingsScreen } from "../src/renderer/components/SettingsScreen";
import type { DeskApi } from "../src/shared/api";
import { contrast } from "../src/shared/accent";
import { CHROME, resolveChromeTheme, titleBarColors } from "../src/shared/chrome";
import { layoutNarrow, NARROW_LAYOUT_PX } from "../src/shared/layout";
import { toolOverlayHidden, type ToolOverlayFlags } from "../src/shared/tool-overlay";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";
import type { BotSummary, DeskMessage } from "../src/shared/types";

function tokens(css: string, selector: string): Record<string, string> {
  const block = css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) found[match[1]] = match[2].toLowerCase();
  return found;
}

const closed: ToolOverlayFlags = {
  settings: false,
  switcher: false,
  creating: false,
  groupDraft: false,
  toolEditor: false,
  toolMenu: false,
  shortcuts: false,
  pendingApproval: false,
  editTool: false,
  clearChat: false,
  deleteBot: false,
  addMenu: false,
  accountOpen: false,
  botMenu: false,
};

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
  window.location.hash = "";
});

async function render(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function deskStub(extra: Partial<DeskApi> = {}): DeskApi {
  return {
    listBots: async () => [],
    gateway: async () => ({
      reachable: false,
      detail: "",
      hermesVersion: null,
      binaryPath: "",
      binaryFound: false,
      home: "/tmp/hermes",
      homeFound: true,
      provider: null,
      model: null,
      nousAuth: "not-reported",
      chatgptAuth: "not-reported",
    }),
    boot: async () => ({ version: "0.9.6", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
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
    previewFile: async () => null,
    computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
    computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
    updateSettings: async (patch) => ({ ...defaultSettings(), ...patch }),
    hideTool: async () => undefined,
    showTool: async () => true,
    shareChat: async () => ({ ok: true, message: "Copied the conversation." }),
    ...extra,
  } as DeskApi;
}

function chatMessage(role: "user" | "assistant", text: string): DeskMessage {
  return {
    id: role,
    role,
    text,
    createdAt: "2026-01-01T00:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
  };
}

describe("layout contrast", () => {
  it("keeps settings and chat surfaces on theme tokens", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    const theme = readFileSync("src/renderer/theme.css", "utf8");
    expect(css).not.toContain("#121212");
    expect(css).not.toContain("#1f1f1f");
    expect(css).not.toContain("#f5f5f5");
    expect(css).not.toContain("#116dd2");
    expect(css).toMatch(/\.settings-body \{[^}]*background: var\(--bg\)/);
    expect(css).toMatch(/\.settings-modal \{[^}]*background: var\(--bg\)/);
    expect(css).toMatch(/\.set-card \{[^}]*background: var\(--elevated\)/);
    expect(css).toMatch(/\.composer \{[^}]*background: var\(--elevated\)/);
    expect(css).toMatch(/\.bot-name \{[^}]*color: var\(--text\)/);
    expect(css).toMatch(/\.info \{[^}]*background: var\(--bg\)/);
    expect(css).toContain("color: var(--link)");
    expect(css).toContain("color: var(--text-soft)");
    expect(css).toMatch(/\.toggle\.on \{[^}]*background: var\(--accent\)/);
    expect(css).toMatch(/\.status-pill\.on \{[^}]*background: var\(--accent-fill, var\(--accent\)\)/);
    expect(css).not.toContain("#8eb6ff");
    expect(css).toContain("max-width: 1119px");
    expect(css).toContain("grid-template-columns: auto minmax(0, 1fr) auto");
    expect(css).toContain(".routine-form {");
    expect(css).toContain("flex-direction: column");
    expect(css).toContain(".shell.compact .pin-cell span { display: none; }");
    expect(css).toMatch(/\.rail-flyout \{[^}]*z-index: 80/);
    expect(css).toMatch(/\.menu \{[^}]*z-index: 60/);
    expect(css).toMatch(/\.commit-field \{[^}]*flex-direction: column/);
    expect(css).toContain(".commit-field input");
    expect(css).toMatch(/\.commit-field input(?:,\s*\.set-row \.commit-field input)? \{[^}]*width: 100%/);

    const dark = tokens(theme, ":root");
    const light = tokens(theme, ':root\\[data-theme="light"\\]');
    for (const set of [dark, light]) {
      expect(contrast(set.text, set.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.text, set.chat)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.text, set.elevated)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set["text-soft"], set.elevated)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set["text-soft"], set.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.link, set.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.link, set.elevated)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.link, set["bubble-bot"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set["accent-ink"], set.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set["accent-ink"], set["accent-fill"] ?? set.accent)).toBeGreaterThanOrEqual(5.5);
      expect(contrast(set.text, set.bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(set["text-faint"], set.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set["text-faint"], set.elevated)).toBeGreaterThanOrEqual(4.5);
    }
    expect(dark.bg).toBe("#121212");
    expect(light.bg).not.toBe(dark.bg);
    expect(light.text).not.toBe(dark.text);
    expect(CHROME.dark.color).toBe(dark.chat);
    expect(CHROME.dark.symbolColor).toBe(dark.text);
    expect(CHROME.light.color).toBe(light.chat);
    expect(CHROME.light.symbolColor).toBe(light.text);
  });

  it("follows the theme in the Windows title bar and stays at least 960 by 640", () => {
    expect(resolveChromeTheme("light", true)).toBe("light");
    expect(resolveChromeTheme("dark", false)).toBe("dark");
    expect(resolveChromeTheme("system", false)).toBe("light");
    expect(resolveChromeTheme("system", true)).toBe("dark");
    expect(titleBarColors("light").color).toBe("#f7f7f7");
    expect(titleBarColors("light").symbolColor).toBe("#161616");
    expect(titleBarColors("dark").color).toBe("#121212");
    const main = readFileSync("src/main/index.ts", "utf8");
    expect(main).toContain("titleBarColors");
    expect(main).toContain("paintChrome");
    expect(main).not.toContain('titleBarOverlay: { color: "#121212"');
    expect(main).toContain("minWidth: 960");
    expect(main).toContain("minHeight: 640");
    expect(layoutNarrow(959)).toBe(true);
    expect(layoutNarrow(NARROW_LAYOUT_PX)).toBe(false);
    expect(layoutNarrow(1119)).toBe(true);
  });

  it("hides the tool overlay when any modal flag is set", () => {
    expect(toolOverlayHidden(closed)).toBe(false);
    for (const key of Object.keys(closed) as (keyof ToolOverlayFlags)[]) {
      expect(toolOverlayHidden({ ...closed, [key]: true })).toBe(true);
    }
  });

  it("hides the native tool tile when settings opens over it", async () => {
    const calls: string[] = [];
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      hideTool: async () => { calls.push("hide"); },
      showTool: async () => { calls.push("show"); return true; },
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.window.rightOpen = false;
    await render(<DeskScreen settings={settings} />);
    const cursor = [...document.querySelectorAll(".tool-open")].find((node) => node.textContent?.includes("Cursor"));
    await act(async () => { cursor?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(calls).toContain("show");
    const shown = calls.length;
    await act(async () => {
      window.location.hash = "#/settings";
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(calls.slice(shown)).toContain("hide");
    expect(document.querySelector(".tool-stage")).toBeTruthy();
  });

  it("says there is nothing to copy when Share is used on an empty chat", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      listBots: async () => [space],
      messages: async () => [],
    });
    const settings = defaultSettings();
    settings.lastProfile = "space";
    settings.window.rightOpen = true;
    await render(<DeskScreen settings={settings} />);
    await act(async () => { await Promise.resolve(); });
    const share = document.querySelector<HTMLButtonElement>('[aria-label="Share"]');
    expect(share).toBeTruthy();
    await act(async () => { share?.click(); });
    expect(document.body.textContent).toContain("There is nothing to copy.");
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.querySelector(".launch-toast")).toBeNull();
  });

  it("copies the current conversation when Share is used", async () => {
    const copied: string[] = [];
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      listBots: async () => [space],
      messages: async () => [chatMessage("user", "What is the plan?"), chatMessage("assistant", "Ship the pin rail.")],
      shareChat: async (text) => {
        copied.push(text);
        return { ok: true, message: "Copied the conversation." };
      },
    });
    const settings = defaultSettings();
    settings.lastProfile = "space";
    settings.window.rightOpen = true;
    await render(<DeskScreen settings={settings} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Ship the pin rail.");
    const share = document.querySelector<HTMLButtonElement>('[aria-label="Share"]');
    expect(share).toBeTruthy();
    await act(async () => { share?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(copied[0]).toContain("You: What is the plan?");
    expect(copied[0]).toContain("Assistant: Ship the pin rail.");
    expect(document.body.textContent).toContain("Copied the conversation.");
  });

  it("does not pin a cancelled share save in the chat", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      listBots: async () => [space],
      messages: async () => [chatMessage("assistant", "Ready.")],
      shareChat: async () => ({ ok: false, message: "Export was cancelled." }),
    });
    const settings = defaultSettings();
    settings.lastProfile = "space";
    settings.window.rightOpen = true;
    await render(<DeskScreen settings={settings} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Ready.");
    const share = document.querySelector<HTMLButtonElement>('[aria-label="Share"]');
    await act(async () => { share?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).not.toContain("Export was cancelled.");
    expect(document.querySelector(".launch-toast")).toBeNull();
  });

  it("does not pin a cancelled export in the chat", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = deskStub({
      listBots: async () => [space],
      exportTemplate: async () => ({ ok: false, message: "Export was cancelled." }),
    });
    const settings = defaultSettings();
    settings.tools = resolveTools(defaultToolsDocument());
    settings.lastProfile = "space";
    await render(<DeskScreen settings={settings} />);
    const row = [...document.querySelectorAll(".bot-row, .pin-cell")].find((node) => node.textContent?.includes("Space"));
    await act(async () => { row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 80 })); });
    const exp = [...document.querySelectorAll(".bot-menu button")].find((node) => node.textContent === "Export setup");
    expect(exp).toBeTruthy();
    await act(async () => { exp?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).not.toContain("Export was cancelled.");
    expect(document.querySelector(".launch-toast")).toBeNull();
  });

  it("shows a full-width timezone field in Settings", async () => {
    window.hermesDesk = deskStub({
      connections: async () => ({
        reachable: false,
        hermesVersion: null,
        nousAuth: "not-reported",
        chatgptAuth: "not-reported",
        bots: [],
      }),
    });
    await render(<SettingsScreen settings={defaultSettings()} />);
    const input = document.querySelector<HTMLInputElement>('[aria-label="Timezone"]');
    expect(input).toBeTruthy();
    expect(input?.value).toBe("system");
    expect(input?.closest(".commit-field")).toBeTruthy();
    expect(input?.closest(".commit-field")?.textContent).toContain("Shown on message times");
  });

  it("names the Claude and ChatGPT subscription rows differently", async () => {
    window.hermesDesk = {
      orchestratorStatus: async () => ({
        brain: "claude",
        model: "claude",
        label: "Claude",
        substituted: false,
        preferred: "claude",
        keySaved: false,
        tools: [],
      }),
      cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
      subscriptionStatus: async () => ({ claude: "signed-out", chatgpt: "signed-out", grok: "missing" }),
    } as DeskApi;
    const settings = defaultSettings();
    await render(<OrchestratorSettings settings={settings} save={() => undefined} />);
    expect(document.body.textContent).toContain("Use my Claude subscription");
    expect(document.body.textContent).toContain("Use my ChatGPT subscription");
    expect(document.body.textContent).toContain("Use my Grok subscription");
    expect(document.body.textContent).toContain("Grok Build on this computer");
    expect(document.body.textContent).toContain("Not installed");
    expect(document.body.textContent).toContain("Claude Opus 5.5");
    expect(document.body.textContent).toContain("claude-opus-5-5");
    expect(document.body.textContent).toContain("claude-opus-4-6");
    expect(document.body.textContent).toContain("Keep Claude warm (experimental)");
    const titles = [...document.querySelectorAll(".set-row strong")].map((node) => node.textContent);
    expect(titles.filter((title) => title === "Use my subscription")).toEqual([]);
  });
});
