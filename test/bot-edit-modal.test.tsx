// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeskApi } from "../src/shared/api";
import { PERSONA_READ_MS, PERSONA_TIMEOUT } from "../src/shared/deadline";
import type { BotSummary, DeskSettings } from "../src/shared/types";
import type { ToolSpec } from "../src/shared/tools";
import { InfoPane } from "../src/renderer/components/InfoPane";
import { ToolInfoPane } from "../src/renderer/components/ToolBits";

const hermesBot: BotSummary = {
  slug: "front-desk",
  displayName: "Front desk",
  title: "Desk",
  description: "Answers first.",
  avatar: `data:image/png;base64,${"A".repeat(90_000)}`,
  protected: false,
  pinned: false,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: "hermes",
  provider: "nous",
  directory: "/tmp/front-desk",
};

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
    pinned: [],
    pinnedTools: [],
    tools: [tool],
    hidden: [],
    sections: [],
    bots: {},
    drafts: {},
    readAt: {},
    window: { width: 1100, height: 720, maximized: false, rightOpen: true },
    lastProfile: "front-desk",
  };
}

let root: Root | null = null;
let personaCalls = 0;
let skillCalls = 0;
let memoryCalls = 0;
let persona: () => Promise<string> = () => Promise.resolve("Be brief.");

beforeEach(() => {
  personaCalls = 0;
  skillCalls = 0;
  memoryCalls = 0;
  persona = () => Promise.resolve("Be brief.");
  document.body.innerHTML = '<div id="root"></div>';
  window.hermesDesk = {
    persona: (slug: string) => {
      personaCalls += 1;
      expect(slug).toBe("front-desk");
      return persona();
    },
    skills: async () => {
      skillCalls += 1;
      return { skills: [], configError: null, protected: false };
    },
    memories: async () => {
      memoryCalls += 1;
      return { entries: [], untouched: [], protected: false };
    },
    cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
    previewFile: async () => null,
    computer: async () => ({
      mode: "laptop",
      backend: "local",
      image: "",
      cpus: 2,
      memoryMb: 2048,
      volume: "mybot-front-desk",
      sharedFolder: "",
      protected: false,
    }),
    computerStatus: async () => ({
      installed: false,
      detail: "Docker is not installed.",
      installUrl: "https://www.docker.com/products/docker-desktop/",
      state: "missing",
      disk: null,
      volume: "mybot-front-desk",
    }),
    updateSettings: async (patch) => ({ ...settings(), ...patch }),
    connectors: async () => [],
  } as DeskApi;
});

afterEach(() => {
  vi.useRealTimers();
  if (root) {
    act(() => { root?.unmount(); });
    root = null;
  }
});

async function render(node: ReactNode) {
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

async function click(label: string) {
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
  if (!button) throw new Error(`missing ${label}`);
  await act(async () => { button.click(); });
}

function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

describe("bot edit modal", () => {
  it("opens and closes a Hermes bot from the gear, including Escape", async () => {
    await render(
      <InfoPane
        bot={hermesBot}
        settings={settings()}
        messages={[]}
        tab="activity"
        onTab={() => undefined}
        onChanged={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(dialog()).toBeNull();
    expect(personaCalls).toBe(0);
    await click("Bot settings");
    const open = dialog();
    expect(open?.getAttribute("aria-label")).toBe("Edit bot");
    expect(open?.getAttribute("aria-modal")).toBe("true");
    const close = open?.querySelector<HTMLButtonElement>('[aria-label="Close"]');
    expect(close?.textContent).toContain("Close");
    expect([...open!.querySelectorAll("img")].every((img) => (img.getAttribute("src") ?? "").length < 80_000)).toBe(true);
    expect(skillCalls).toBe(0);
    expect(memoryCalls).toBe(0);
    expect(personaCalls).toBe(1);
    await act(async () => { close?.click(); });
    expect(dialog()).toBeNull();

    await click("Bot settings");
    expect(dialog()).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();
  });

  it("opens and closes a tool bot from the gear, including Escape", async () => {
    await render(<ToolInfoPane tool={tool} onClose={() => undefined} onSaved={() => undefined} />);
    expect(dialog()).toBeNull();
    await click("Tool settings");
    const open = dialog();
    expect(open?.getAttribute("aria-label")).toBe("Edit tool");
    const close = open?.querySelector<HTMLButtonElement>('[aria-label="Close"]');
    expect(close?.textContent).toContain("Close");
    await act(async () => { close?.click(); });
    expect(dialog()).toBeNull();

    await click("Tool settings");
    expect(dialog()).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();
  });

  it("still closes when the persona read never returns", async () => {
    persona = () => new Promise<string>(() => undefined);
    vi.useFakeTimers();
    await render(
      <InfoPane
        bot={hermesBot}
        settings={settings()}
        messages={[]}
        tab="activity"
        onTab={() => undefined}
        onChanged={() => undefined}
        onClose={() => undefined}
      />,
    );
    await click("Bot settings");
    expect(dialog()).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(PERSONA_READ_MS); });
    expect(dialog()?.textContent).toContain(PERSONA_TIMEOUT);
    await click("Close");
    expect(dialog()).toBeNull();
  });
});
