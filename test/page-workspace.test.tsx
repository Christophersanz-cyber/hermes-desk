// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { DeskApi } from "../src/shared/api";
import { ChatHeader } from "../src/renderer/components/ChatHeader";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { PageView, PageWorkspace, pageSubtitle } from "../src/renderer/components/PageView";
import { defaultSettings } from "../src/hermes/settings";
import type { BotSummary, DeskMessage, DeskPage, LibraryEntry } from "../src/shared/types";

const weekly: DeskPage = {
  id: "page-weekly",
  slug: "space",
  title: "Weekly",
  body: "A short look at the numbers.",
  createdAt: "2026-11-24T12:00:00.000Z",
  updatedAt: "2026-11-24T12:00:00.000Z",
  document: {
    title: "Weekly",
    sections: [
      { type: "markdown", body: "A short look at the numbers." },
      { type: "stat", label: "Open", value: "12" },
      { type: "stat", label: "Closed", value: "4" },
      { type: "table", caption: "Queue", columns: ["Item", "Owner"], rows: [["Inbox", "Space"]] },
      { type: "callout", tone: "info", body: "Local only." },
    ],
  },
};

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
    unread: 0,
    model: "gpt",
    provider: "openai-codex",
    directory: "/tmp/space",
  },
];

const messages: DeskMessage[] = [
  {
    id: "m1",
    role: "assistant",
    text: "I wrote the weekly page.",
    createdAt: "2026-11-24T12:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
    page: { id: weekly.id, title: weekly.title },
  },
];

const library: LibraryEntry[] = [
  { id: "lib-weekly", slug: "space", name: "Weekly", kind: "page", createdAt: weekly.createdAt, pageId: weekly.id, relativePath: "" },
];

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
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

function button(label: string) {
  const node = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
  if (!node) throw new Error(`missing ${label}`);
  return node;
}

function stubDesk(extra: Partial<DeskApi> = {}): DeskApi {
  const settings = { ...defaultSettings(), lastProfile: "space", pinned: ["space"], window: { width: 1400, height: 900, maximized: false, rightOpen: true } };
  return {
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
    boot: async () => ({ version: "0.11.0", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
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
    updateSettings: async () => settings,
    hideTool: async () => undefined,
    cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    previewFile: async () => null,
    computer: async () => ({ mode: "laptop", backend: "local", image: "", cpus: 2, memoryMb: 2048, volume: "mybot-space", sharedFolder: "", protected: false }),
    computerStatus: async () => ({ installed: false, detail: "Docker is not installed.", installUrl: "https://www.docker.com/products/docker-desktop/", state: "missing", disk: null, volume: "mybot-space" }),
    groups: async () => [],
    library: async () => library,
    page: async () => weekly,
    mobileStatus: async () => ({
      enabled: true,
      listening: true,
      port: 18791,
      tailscaleUrl: "http://desk.example",
      note: null,
      pairingUrl: null,
      pairingCode: null,
      qrDataUrl: null,
      pairingExpiresAt: null,
      devices: [],
    }),
    ...extra,
  } as DeskApi;
}

describe("page workspace", () => {
  it("lays the page out as a full-canvas article with cards, not a cramped panel", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    expect(css).not.toContain("46vh");
    expect(css).toContain(".page-split");
    expect(css).toContain(".page-workspace");
    expect(css).toContain(".page-article");
    expect(css).toContain(".page-stat-grid");
    expect(css).toContain(".page-chat");
    expect(css).toMatch(/\.page-article \{[^}]*max-width:\s*820px/);
    expect(css).toMatch(/\.page-article h1 \{[^}]*font-size:\s*40px/);
    expect(css).toMatch(/\.page-workspace \{[^}]*background:\s*var\(--bg\)/);
    expect(css).not.toMatch(/\.page-view \{[^}]*max-height/);
    expect(readFileSync("src/renderer/icons.tsx", "utf8")).toContain("export function PageIcon");
  });

  it("renders the title, subtitle, stat grid, table, callout, and share control", async () => {
    await render(
      <PageView
        page={weekly}
        author="Space"
        shareUrl="http://desk.example/p/page-weekly"
        onClose={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(document.querySelector(".page-workspace")?.getAttribute("aria-label")).toBe("Weekly");
    expect(document.querySelector(".page-article h1")?.textContent).toBe("Weekly");
    expect(document.querySelector(".page-lede")?.textContent).toBe("A short look at the numbers.");
    expect(document.querySelectorAll(".page-stat-grid .page-stat")).toHaveLength(2);
    expect(document.querySelector(".page-table")?.textContent).toContain("Inbox");
    expect(document.querySelector(".page-callout")?.textContent).toBe("Local only.");
    expect(button("Share page").textContent).toBe("Share");
    expect(document.body.textContent).toContain("All pages");
  });

  it("lists pages in the workspace index", async () => {
    let opened = "";
    await render(
      <PageWorkspace
        page={null}
        pages={library}
        onOpen={(id) => { opened = id; }}
        onClose={() => undefined}
      />,
    );
    expect(document.querySelector(".page-workspace")?.getAttribute("aria-label")).toBe("Pages");
    expect(document.querySelector(".page-article h1")?.textContent).toBe("Pages");
    await act(async () => { button("Open page Weekly").click(); });
    expect(opened).toBe("page-weekly");
  });

  it("puts a Pages control in the chat header", async () => {
    const calls: string[] = [];
    await render(
      <ChatHeader
        title="Space"
        bots={bots}
        messages={messages}
        alertsOn
        icon="logo"
        sidebarOpen
        pagesOpen
        onMarkAllRead={() => undefined}
        onHome={() => undefined}
        onToggleSidebar={() => undefined}
        onOpenBot={() => undefined}
        onOpenMessage={() => undefined}
        onOpenSettings={() => undefined}
        onShare={() => undefined}
        onOpenPages={() => calls.push("pages")}
      />,
    );
    expect(button("Pages").getAttribute("aria-pressed")).toBe("true");
    await act(async () => { button("Pages").click(); });
    expect(calls).toEqual(["pages"]);
  });

  it("opens the dedicated pages workspace from the header, not only a chat bubble", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = stubDesk();
    await render(<DeskScreen settings={{ ...defaultSettings(), lastProfile: "space", pinned: ["space"], window: { width: 1400, height: 900, maximized: false, rightOpen: true } }} />);
    expect(document.querySelector(".page-workspace")).toBeNull();
    expect(button("Pages")).toBeTruthy();
    await act(async () => { button("Pages").click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.querySelector(".page-split")).toBeTruthy();
    expect(document.querySelector(".page-workspace")).toBeTruthy();
    expect(document.querySelector(".page-chat")).toBeTruthy();
    expect(document.querySelector(".page-article h1")?.textContent).toBe("Pages");
    expect(document.querySelector(".info")).toBeNull();
    await act(async () => { button("Open page Weekly").click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.querySelector(".page-article h1")?.textContent).toBe("Weekly");
    expect(document.querySelectorAll(".page-stat-grid .page-stat")).toHaveLength(2);
    expect(document.querySelector(".page-table")?.textContent).toContain("Owner");
    expect(button("Share page")).toBeTruthy();
    expect(document.querySelector<HTMLTextAreaElement>('[aria-label="Message"]')?.placeholder).toBe("Message about Weekly");
  });

  it("opens a page from the chat card into the same workspace", async () => {
    window.innerWidth = 1400;
    window.hermesDesk = stubDesk();
    await render(<DeskScreen settings={{ ...defaultSettings(), lastProfile: "space", pinned: ["space"], window: { width: 1400, height: 900, maximized: false, rightOpen: true } }} />);
    const open = [...document.querySelectorAll("button")].find((node) => node.textContent === "Open");
    expect(open).toBeTruthy();
    await act(async () => { open?.click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(document.querySelector(".page-workspace")?.getAttribute("aria-label")).toBe("Weekly");
    expect(document.querySelector(".page-card")?.textContent).toContain("Weekly");
  });

  it("builds a subtitle from the first markdown line", () => {
    expect(pageSubtitle(weekly, "Space")).toBe("A short look at the numbers.");
  });
});
