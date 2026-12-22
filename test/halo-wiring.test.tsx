// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import type { DeskApi } from "../src/shared/api";
import { haloSizeClass, haloState } from "../src/shared/halo-state";
import type { BotSummary, ChatEvent, DeskMessage } from "../src/shared/types";

// The real microphone needs getUserMedia and an AudioContext. The hook is replaced by a
// controllable stand-in so the test drives the exact values DeskScreen reads from it.
const voice = vi.hoisted(() => ({
  phase: "idle" as "idle" | "listening" | "transcribing",
  speaking: false,
  conversation: false,
}));
vi.mock("../src/renderer/use-voice", () => ({
  useVoice: () => ({
    phase: voice.phase,
    level: 0,
    note: "",
    progress: "",
    conversation: voice.conversation,
    speaking: voice.speaking,
    toggleMic: () => undefined,
    toggleConversation: () => undefined,
    stopSpeaking: () => undefined,
    feedReply: () => undefined,
  }),
}));

const { DeskScreen } = await import("../src/renderer/components/DeskScreen");
const { Halo } = await import("../src/renderer/components/Halo");

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  voice.phase = "idle";
  voice.speaking = false;
});

async function render(node: ReactNode) {
  if (!root) {
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById("root")!);
  }
  await act(async () => { root?.render(node); });
  await act(async () => { await Promise.resolve(); });
}

function bot(slug: string, displayName: string, color?: string): BotSummary {
  return {
    slug, displayName, title: "", description: "", avatar: displayName.slice(0, 1), protected: false, pinned: true, hidden: false,
    sectionId: null, preview: "", previewAt: null, unread: 0, model: null, provider: null, directory: "", ...(color ? { color } : {}),
  };
}

function stub(extra: Record<string, unknown>): DeskApi {
  const api: Record<string, unknown> = {
    groups: async () => [],
    gateway: async () => ({ reachable: true, detail: "", hermesVersion: null, binaryPath: "", binaryFound: true, home: "", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.13.0", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    markRead: async () => undefined,
    setDraft: async () => undefined,
    updateSettings: async (patch: object) => ({ ...defaultSettings(), ...patch }),
    getSettings: async () => defaultSettings(),
    skills: async () => ({ skills: [], configError: null, protected: false }),
    cron: async () => ({ ok: true, jobs: [], runs: [], error: null }),
    routines: async () => [],
    tasks: async () => [],
    library: async () => [],
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    ...extra,
  };
  return new Proxy(api, {
    get(target, prop) {
      if (typeof prop === "string" && prop in target) return target[prop];
      if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
      return () => Promise.resolve(undefined);
    },
  }) as unknown as DeskApi;
}

const headerHalo = () => document.querySelector<HTMLElement>(".chat-identity-head .halo");

/** The header halo, the Elevate OS ring in the rail and the rail status line all follow the same state. */
function expectState(state: string) {
  expect(headerHalo()?.dataset.state).toBe(state);
  expect(document.querySelector<HTMLElement>(".orch-row .halo")?.dataset.state).toBe(state);
  const status = document.querySelector<HTMLElement>(".rail-status");
  expect(status?.dataset.state).toBe(state);
  expect(status?.textContent).toBe(state.charAt(0).toUpperCase() + state.slice(1));
}

describe("halo state mapping", () => {
  it("maps app state to idle, listening, thinking and speaking", () => {
    expect(haloState({})).toBe("idle");
    expect(haloState({ listening: true, working: true, streaming: "x" })).toBe("listening");
    expect(haloState({ working: true })).toBe("thinking");
    expect(haloState({ working: true, streaming: "Hel" })).toBe("speaking");
    expect(haloState({ speaking: true })).toBe("speaking");
    expect(haloState({ working: false, streaming: "" })).toBe("idle");
    expect(haloSizeClass(160)).toBe("");
    expect(haloSizeClass(56)).toBe("");
    expect(haloSizeClass(44)).toBe("halo--md");
    expect(haloSizeClass(31)).toBe("halo--md");
    expect(haloSizeClass(30)).toBe("halo--sm");
  });

  it("renders the right parts for each size", async () => {
    await render(<><Halo size={160} color="#3DA5FF" /><Halo size={44} color="#2DD4BF" state="thinking" /><Halo size={28} color="#A78BFA" /></>);
    const [large, medium, small] = [...document.querySelectorAll<HTMLElement>(".halo")];
    expect(large.querySelector(".ring-i")).toBeTruthy();
    expect(large.querySelectorAll(".ripple")).toHaveLength(3);
    expect(medium.className).toContain("halo--md");
    expect(medium.querySelector(".ring-i")).toBeNull();
    expect(medium.dataset.state).toBe("thinking");
    expect(medium.style.getPropertyValue("--hc")).toBe("#2DD4BF");
    expect(small.className).toContain("halo--sm");
    expect(small.querySelector(".bloom")).toBeNull();
    expect(small.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("halo follows the chat", () => {
  it("goes idle → listening → idle → thinking → speaking → idle, and speaks while a reply is read aloud", async () => {
    let emit: (payload: { requestId: string; event: ChatEvent }) => void = () => undefined;
    let requestId = "";
    let rows: DeskMessage[] = [];
    window.innerWidth = 1400;
    window.hermesDesk = stub({
      listBots: async () => [bot("my-bot", "Elevate OS"), bot("scout", "Scout", "#F472B6")],
      messages: async () => rows,
      onChat: (listener: typeof emit) => { emit = listener; return () => undefined; },
      startChat: async (request: { requestId: string }) => { requestId = request.requestId; },
    });
    const settings = defaultSettings();
    settings.window.rightOpen = false;
    await render(<DeskScreen settings={settings} />);
    await act(async () => { await Promise.resolve(); });

    // Empty chat: the hero halo in the bot's colour, at rest.
    const hero = document.querySelector<HTMLElement>(".chat-hero .halo");
    expect(hero?.style.getPropertyValue("--size")).toBe("200px");
    expect(hero?.style.getPropertyValue("--hc")).toBe("#3DA5FF");
    expectState("idle");
    expect(headerHalo()?.style.getPropertyValue("--size")).toBe("44px");

    voice.phase = "listening";
    await render(<DeskScreen settings={{ ...settings }} />);
    expectState("listening");
    expect(document.querySelector<HTMLElement>(".orch-row .halo")?.dataset.state).toBe("listening");
    voice.phase = "idle";
    await render(<DeskScreen settings={{ ...settings }} />);
    expectState("idle");

    const box = document.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(box, "What is on today?");
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      box?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await Promise.resolve();
    });
    expect(requestId).not.toBe("");
    expectState("thinking");

    await act(async () => { emit({ requestId, event: { type: "delta", text: "Two things" } }); });
    expectState("speaking");

    rows = [{ id: "a1", role: "assistant", text: "Two things today.", createdAt: "2026-12-01T00:00:00.000Z", parentId: null, attachments: [], reactions: [] }];
    await act(async () => {
      emit({ requestId, event: { type: "done", text: "Two things today." } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expectState("idle");

    voice.speaking = true;
    await render(<DeskScreen settings={{ ...settings }} />);
    expectState("speaking");
    voice.speaking = false;
    await render(<DeskScreen settings={{ ...settings }} />);
    expectState("idle");
  });
});
