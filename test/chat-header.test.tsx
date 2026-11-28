// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskApi } from "../src/shared/api";
import { ChatHeader } from "../src/renderer/components/ChatHeader";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { BotSummary, DeskMessage, DeskSettings } from "../src/shared/types";

const bots: BotSummary[] = [
  {
    slug: "space",
    displayName: "Space",
    title: "Chat",
    description: "",
    avatar: "S",
    protected: false,
    pinned: true,
    hidden: false,
    sectionId: null,
    preview: "The notes are ready.",
    previewAt: null,
    unread: 2,
    model: "gpt",
    provider: "openai-codex",
    directory: "/tmp/space",
  },
];

const messages: DeskMessage[] = [
  {
    id: "m1",
    role: "assistant",
    text: "Bring the notes to the desk.",
    createdAt: "2026-11-24T12:00:00.000Z",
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
}

function button(label: string) {
  const node = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
  if (!node) throw new Error(`missing ${label}`);
  return node;
}

describe("chat header", () => {
  it("keeps the header buttons out of the window drag region", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).toMatch(/\.chat-top button[\s\S]*-webkit-app-region:\s*no-drag/);
    expect(css).toContain(".header-dismiss");
    expect(css).toContain(".chat-top .space-side");
    expect(css).toContain("html[data-platform=\"win32\"] .shell { padding-top: 40px; }");
    expect(css).toContain(".shell:has(.info.closed) .chat-top.space-bar");
    expect(css).toContain("padding-right: var(--caption-width)");
    const top = Number(/\.chat-top \{[^}]*z-index:\s*(\d+)/.exec(css)?.[1]);
    const strip = Number(/\.drag-strip \{[^}]*z-index:\s*(\d+)/.exec(css)?.[1]);
    expect(top).toBeGreaterThan(strip);
  });

  it("opens home, notifications, search, and the sidebar from real buttons", async () => {
    const calls: string[] = [];
    await render(
      <ChatHeader
        title="Space"
        bots={bots}
        messages={messages}
        alertsOn
        icon="logo"
        sidebarOpen
        onMarkAllRead={() => calls.push("read")}
        onHome={() => calls.push("home")}
        onToggleSidebar={() => calls.push("sidebar")}
        onOpenBot={(slug) => calls.push(`bot:${slug}`)}
        onOpenMessage={(id) => calls.push(`message:${id}`)}
        onOpenSettings={() => calls.push("settings")}
        onShare={() => calls.push("share")}
      />,
    );
    expect(document.querySelector(".space-title")?.textContent).toBe("Space");
    await act(async () => { button("Home").click(); });
    expect(calls).toEqual(["home"]);
    await act(async () => { button("Toggle details pane").click(); });
    expect(calls).toContain("sidebar");
    expect(document.querySelector(".badge")).toBeTruthy();
    const share = button("Share");
    const notify = button("Notifications");
    expect(share.nextElementSibling).toBe(notify);
    expect(notify.querySelector("img")).toBeNull();
    expect(notify.querySelectorAll("ellipse")).toHaveLength(3);
    expect(notify.querySelector(".app-mark")).toBeTruthy();
    expect(readFileSync("src/renderer/icons.tsx", "utf8")).not.toMatch(/public\/icon\.png/);
    expect(readFileSync("electron-builder.yml", "utf8")).toContain("icon: public/icon.ico");
    expect(readFileSync("electron-builder.yml", "utf8")).toContain("from: public/tray.ico");
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("resolveTrayIconPath");
    await act(async () => { button("Notifications").click(); });
    expect(calls).toContain("read");
    expect(document.querySelector(".badge")).toBeNull();
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')?.textContent).toContain("The notes are ready.");
    expect(document.body.textContent).toContain("Mark all read");
    await act(async () => {
      const hit = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("The notes are ready."));
      hit?.click();
    });
    expect(calls).toContain("bot:space");
    await act(async () => { button("Search").click(); });
    const field = document.querySelector<HTMLInputElement>('[aria-label="Search chats"]');
    expect(field).toBeTruthy();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(field, "notes");
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      const hit = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Bring the notes"));
      hit?.click();
    });
    expect(calls).toContain("message:m1");
  });

  it("closes header popovers on toggle, outside click, Escape, and the other header button", async () => {
    await render(
      <ChatHeader
        title="Space"
        bots={bots}
        messages={messages}
        alertsOn
        icon="logo"
        sidebarOpen
        onMarkAllRead={() => undefined}
        onHome={() => undefined}
        onToggleSidebar={() => undefined}
        onOpenBot={() => undefined}
        onOpenMessage={() => undefined}
        onOpenSettings={() => undefined}
        onShare={() => undefined}
      />,
    );
    await act(async () => { button("Notifications").click(); });
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')).toBeTruthy();
    await act(async () => { button("Notifications").click(); });
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')).toBeNull();
    await act(async () => { button("Notifications").click(); });
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')).toBeTruthy();
    await act(async () => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')).toBeNull();
    await act(async () => { button("Search").click(); });
    expect(document.querySelector('[role="region"][aria-label="Search"]')).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="region"][aria-label="Search"]')).toBeNull();
    await act(async () => { button("Notifications").click(); });
    await act(async () => { button("Search").click(); });
    expect(document.querySelector('[role="region"][aria-label="Notifications"]')).toBeNull();
    expect(document.querySelector('[role="region"][aria-label="Search"]')).toBeTruthy();
    await act(async () => { button("Close header panel").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(document.querySelector('[role="region"][aria-label="Search"]')).toBeNull();
  });

  it("wires the buttons into the chat view", async () => {
    const desk: DeskSettings = {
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
      pinned: ["space"],
      pinnedTools: [],
      tools: [],
      hidden: [],
      sections: [],
      bots: {},
      drafts: {},
      readAt: {},
      window: { width: 1100, height: 720, maximized: false, rightOpen: true },
      lastProfile: "space",
    };
    window.innerWidth = 1400;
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
      boot: async () => ({ version: "0.6.2", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      connectors: async () => [],
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: () => () => undefined,
      messages: async () => messages,
      markRead: async () => undefined,
      markAllRead: async () => undefined,
      onChat: () => () => undefined,
      updateSettings: async () => desk,
      hideTool: async () => undefined,
      cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
      skills: async () => ({ skills: [], configError: null, protected: false }),
      memories: async () => ({ entries: [], untouched: [], protected: false }),
      previewFile: async () => null,
      computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
      computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
    } as DeskApi;
    await render(<DeskScreen settings={desk} />);
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".space-title")?.textContent).toBe("Space");
    expect(document.querySelector(".info.closed")).toBeNull();
    await act(async () => { button("Toggle details pane").click(); });
    expect(document.querySelector(".info.closed")).toBeTruthy();
    await act(async () => { button("Notifications").click(); });
    expect(document.body.textContent).toContain("The notes are ready.");
    window.location.hash = "#/settings";
    await act(async () => { button("Home").click(); });
    expect(window.location.hash).toBe("");
  });
});
