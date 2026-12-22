// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { defaultSettings } from "../src/hermes/settings";
import type { DeskApi } from "../src/shared/api";
import type { BotSummary, DeskMessage } from "../src/shared/types";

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

const bot: BotSummary = {
  slug: "my-bot",
  displayName: "Elevate OS",
  title: "Elevate OS",
  description: "",
  avatar: "",
  protected: true,
  pinned: true,
  hidden: false,
  sectionId: null,
  preview: "",
  previewAt: null,
  unread: 0,
  model: null,
  provider: null,
  directory: "",
};

function row(id: string, text: string): DeskMessage {
  return {
    id,
    role: id.startsWith("u") ? "user" : "assistant",
    text,
    createdAt: "2026-12-01T00:00:00.000Z",
    parentId: null,
    attachments: [],
    reactions: [],
  };
}

describe("jump to the latest message", () => {
  it("shows a down control after scrolling up, counts new replies, and returns to the bottom", async () => {
    const heights = Object.getOwnPropertyDescriptors(HTMLElement.prototype);
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 4000 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 500 });
    let rows = [row("u1", "Earlier note"), row("a1", "The first answer stays in history")];
    let onInbox: (payload: { slug: string }) => void = () => undefined;
    const api = {
      listBots: async () => [bot],
      groups: async () => [],
      gateway: async () => ({
        reachable: true,
        detail: "",
        hermesVersion: null,
        binaryPath: "",
        binaryFound: false,
        home: "",
        homeFound: false,
        provider: null,
        model: null,
        nousAuth: "not-reported",
        chatgptAuth: "not-reported",
      }),
      boot: async () => ({ version: "0.12.5", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: (listener: (payload: { slug: string }) => void) => {
        onInbox = listener;
        return () => undefined;
      },
      onChat: () => () => undefined,
      messages: async () => rows,
      markRead: async () => undefined,
      setDraft: async () => undefined,
      routines: async () => [],
      cron: async () => ({ ok: true, error: null, jobs: [], runs: [] }),
      skills: async () => ({ skills: [], configError: null, protected: false }),
      library: async () => [],
      memories: async () => ({ entries: [], untouched: [], protected: false }),
      tasks: async () => [],
      usageMeter: async () => null,
      updateSettings: async (patch: Partial<ReturnType<typeof defaultSettings>>) => ({ ...defaultSettings(), ...patch }),
      startChat: async () => undefined,
    };
    window.hermesDesk = new Proxy(api, {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
        return () => Promise.resolve(undefined);
      },
    }) as unknown as DeskApi;

    try {
      await render(<DeskScreen settings={{ ...defaultSettings(), lastProfile: "my-bot" }} />);
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      const scroller = document.querySelector(".messages") as HTMLElement;
      expect(scroller).toBeTruthy();
      expect(scroller.scrollTop).toBe(4000);
      expect(document.querySelector("[aria-label='Jump to latest']")).toBeNull();

      await act(async () => {
        scroller.scrollTop = 80;
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(document.querySelector("[aria-label='Jump to latest']")).toBeTruthy();
      expect(document.querySelector(".jump-badge")).toBeNull();

      rows = [...rows, row("a2", "A reply that arrived while you were reading")];
      await act(async () => {
        onInbox({ slug: "my-bot" });
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(scroller.scrollTop).toBe(80);
      expect(document.body.textContent).toContain("A reply that arrived while you were reading");
      expect(document.querySelector(".jump-badge")?.textContent).toBe("1");

      scroller.scrollTo = ((options?: ScrollToOptions) => {
        scroller.scrollTop = typeof options === "object" && options?.top != null ? options.top : scroller.scrollTop;
        scroller.dispatchEvent(new Event("scroll"));
      }) as HTMLElement["scrollTo"];
      await act(async () => {
        (document.querySelector("[aria-label='Jump to latest']") as HTMLButtonElement).click();
      });
      expect(scroller.scrollTop).toBe(4000);
      expect(document.querySelector("[aria-label='Jump to latest']")).toBeNull();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", heights.scrollHeight ?? { configurable: true, value: 0 });
      Object.defineProperty(HTMLElement.prototype, "clientHeight", heights.clientHeight ?? { configurable: true, value: 0 });
    }
  });
});
