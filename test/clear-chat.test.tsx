// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import type { BotSummary, DeskMessage, DeskSettings } from "../src/shared/types";
import type { ToolSpec } from "../src/shared/tools";

const tool: ToolSpec = {
  id: "cursor",
  name: "Cursor",
  url: "https://cursor.com",
  icon: "C",
  iconData: null,
  hosts: ["cursor.com"],
  builtin: true,
  hidden: false,
  pinned: true,
  openAllHttps: false,
};

function bot(slug: string, name: string, pinned: boolean): BotSummary {
  return {
    slug,
    displayName: name,
    title: "",
    description: "",
    avatar: name.slice(0, 1),
    protected: slug === "mail",
    pinned,
    hidden: false,
    sectionId: null,
    preview: "A saved reply",
    previewAt: null,
    unread: 0,
    model: "gpt",
    provider: "openai-codex",
    directory: `/tmp/${slug}`,
  };
}

const bots = [
  bot("my-bot", "Elevate OS", true),
  bot("front-desk", "Front Desk", true),
  bot("mail", "Mail", false),
];

const messages: DeskMessage[] = [
  {
    id: "m1",
    role: "assistant",
    text: "Bring the notes to the desk.",
    createdAt: "2026-11-25T12:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
  },
];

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

function settings(): DeskSettings {
  return {
    schema: 1,
    theme: "dark",
    accent: "#116dd2",
    language: "en",
    notifications: true,
    sounds: false,
    hardwareAcceleration: true,
    openAtLogin: false,
    spellCheck: true,
    microphone: "system",
    speakReplies: false,
    speechEngine: "windows",
    speechVoice: "",
    speechRate: 1,
    whisperDevice: "cpu",
    timezone: "UTC",
    sendWithCtrlEnter: false,
    autoReview: "",
    hermesBin: "hermes",
    hermesHome: "/tmp/hermes",
    updateChannel: "stable",
    pinned: ["front-desk"],
    pinnedTools: ["cursor"],
    tools: [tool],
    hidden: [],
    sections: [],
    bots: { "front-desk": { privateChats: true } },
    drafts: { "my-bot": "keep the draft" },
    readAt: {},
    window: { width: 1100, height: 720, maximized: false, rightOpen: false },
    lastProfile: "my-bot",
  };
}

function rightClick(label: string) {
  const node = [...document.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
  if (!node) throw new Error(`missing ${label}`);
  node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 80 }));
}

describe("clear chat menu", () => {
  it("asks before clearing one bot and leaves the rail as it is", async () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toContain(".clear-actions .text-btn.danger.fill");
    expect(css).toContain("background: #c62828");
    expect(css).toContain("color: var(--accent-ink)");
    const cleared: string[] = [];
    const store: Record<string, DeskMessage[]> = {
      "my-bot": messages,
      "front-desk": messages,
      mail: messages,
    };
    window.hermesDesk = {
      listBots: async () => bots,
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
      boot: async () => ({ version: "0.7.5", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      connectors: async () => [],
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: () => () => undefined,
      messages: async (slug) => store[slug] ?? [],
      markRead: async () => undefined,
      onChat: () => () => undefined,
      updateSettings: async (patch) => ({ ...settings(), ...patch }),
      hideTool: async () => undefined,
      tasks: async () => [],
      cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
      skills: async () => ({ skills: [], configError: null, protected: false }),
      memories: async () => ({ entries: [], untouched: [], protected: false }),
      previewFile: async () => null,
      computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
      computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
      imaginationStatus: async () => ({ appUp: false, comfyUp: false, busy: false, driveMessage: "", detail: "", error: "", phase: "idle", logs: [] }),
      clearChat: async (slug) => {
        cleared.push(slug);
        store[slug] = [];
        return [];
      },
      stopChat: async () => undefined,
    } as DeskApi;
    await render(<DeskScreen settings={settings()} />);
    expect(document.body.textContent).toContain("Bring the notes to the desk.");
    expect(document.body.textContent).not.toContain("Gmail");
    await act(async () => { rightClick("Elevate OS"); });
    const menu = document.querySelector("[aria-label=\"Elevate OS actions\"]");
    expect(menu?.textContent).toContain("Clear chat");
    expect(menu?.textContent).not.toContain("Delete");
    await act(async () => {
      [...(menu?.querySelectorAll("button") ?? [])].find((item) => item.textContent === "Clear chat")?.click();
    });
    expect(document.body.textContent).toContain("Clear all messages with Elevate OS? This can't be undone.");
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Cancel")?.click();
    });
    expect(cleared).toEqual([]);
    expect(document.body.textContent).toContain("Bring the notes to the desk.");
    await act(async () => { rightClick("Elevate OS"); });
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Clear chat")?.click();
    });
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Clear")?.click();
    });
    expect(cleared).toEqual(["my-bot"]);
    expect(document.body.textContent).not.toContain("Bring the notes to the desk.");
    expect(document.body.textContent).toContain("Ask Elevate OS to search, code, or check a tool.");
    await act(async () => { rightClick("Front Desk"); });
    expect(document.querySelector("[aria-label=\"Front Desk actions\"]")?.textContent).toContain("Clear chat");
    await act(async () => { rightClick("Mail"); });
    const mail = document.querySelector("[aria-label=\"Mail actions\"]");
    expect(mail?.textContent).toContain("Clear chat");
    expect(mail?.textContent).toContain("Pin");
    expect(mail?.textContent).toContain("About profile");
    await act(async () => { rightClick("Cursor"); });
    const toolMenu = document.querySelector(".tool-menu");
    expect(toolMenu?.textContent).toContain("Reset session");
    expect(toolMenu?.textContent).not.toContain("Clear chat");
  });

  it("clears error cards, status lines, and ignores a stale reload after clear", async () => {
    const store: Record<string, DeskMessage[]> = {
      "front-desk": [
        {
          id: "u1",
          role: "user",
          text: "My name is Zed.",
          createdAt: "2026-11-28T12:00:00.000Z",
          parentId: null,
          attachments: [],
          reactions: [],
        },
        {
          id: "s1",
          role: "status",
          text: "Hermes accepted the session.",
          createdAt: "2026-11-28T12:00:01.000Z",
          parentId: "u1",
          attachments: [],
          reactions: [],
        },
        {
          id: "e1",
          role: "error",
          text: "Stopped. The gateway was left running.",
          createdAt: "2026-11-28T12:00:02.000Z",
          parentId: "u1",
          attachments: [],
          reactions: [],
        },
      ],
    };
    let stale: DeskMessage[] | null = null;
    window.hermesDesk = {
      listBots: async () => bots,
      gateway: async () => ({
        reachable: true,
        detail: "",
        hermesVersion: null,
        binaryPath: "",
        binaryFound: false,
        home: "/tmp/hermes",
        homeFound: true,
        provider: "openai-codex",
        model: "gpt",
        nousAuth: "not-reported",
        chatgptAuth: "signed-in",
      }),
      boot: async () => ({ version: "0.9.6", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      connectors: async () => [],
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: () => () => undefined,
      messages: async (slug) => {
        if (stale) {
          const rows = stale;
          stale = null;
          return rows;
        }
        return store[slug] ?? [];
      },
      markRead: async () => undefined,
      onChat: () => () => undefined,
      updateSettings: async (patch) => ({ ...settings(), ...patch }),
      hideTool: async () => undefined,
      tasks: async () => [],
      cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
      skills: async () => ({ skills: [], configError: null, protected: false }),
      memories: async () => ({ entries: [], untouched: [], protected: false }),
      previewFile: async () => null,
      computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
      computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
      imaginationStatus: async () => ({ appUp: false, comfyUp: false, busy: false, driveMessage: "", detail: "", error: "", phase: "idle", logs: [] }),
      clearChat: async (slug) => {
        stale = store[slug] ?? [];
        store[slug] = [];
        return [];
      },
      stopChat: async () => undefined,
    } as DeskApi;
    const desk = settings();
    desk.lastProfile = "front-desk";
    await render(<DeskScreen settings={desk} />);
    expect(document.body.textContent).toContain("My name is Zed.");
    expect(document.body.textContent).toContain("Hermes could not answer");
    expect(document.body.textContent).toContain("Stopped. The gateway was left running.");
    await act(async () => { rightClick("Front Desk"); });
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Clear chat")?.click();
    });
    await act(async () => {
      [...document.querySelectorAll("button")].find((item) => item.textContent === "Clear")?.click();
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.body.textContent).not.toContain("My name is Zed.");
    expect(document.body.textContent).not.toContain("Hermes could not answer");
    expect(document.body.textContent).not.toContain("Stopped. The gateway was left running.");
    expect(document.body.textContent).not.toContain("Hermes accepted the session.");
  });
});
