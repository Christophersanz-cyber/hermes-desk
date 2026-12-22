// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { defaultSettings } from "../src/hermes/settings";
import type { DeskApi } from "../src/shared/api";
import type { BotSummary, ChatEvent, DeskMessage } from "../src/shared/types";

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

describe("desktop delta stream", () => {
  it("shows each cumulative delta and replaces it when the turn is done", async () => {
    let emit: (payload: { requestId: string; event: ChatEvent }) => void = () => undefined;
    let rows: DeskMessage[] = [];
    const api = {
      listBots: async () => [bot],
      groups: async () => [],
      gateway: async () => ({
        reachable: false,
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
      boot: async () => ({ version: "0.12.3", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
      getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
      onAccount: () => () => undefined,
      onApproval: () => () => undefined,
      onCursor: () => () => undefined,
      onInbox: () => () => undefined,
      onChat: (listener: (payload: { requestId: string; event: ChatEvent }) => void) => {
        emit = listener;
        return () => undefined;
      },
      messages: async () => rows,
      markRead: async () => undefined,
      setDraft: async () => undefined,
      updateSettings: async (patch: Partial<ReturnType<typeof defaultSettings>>) => ({ ...defaultSettings(), ...patch }),
      hideTool: async () => undefined,
      getSettings: async () => defaultSettings(),
      routines: async () => [],
      tasks: async () => [],
      library: async () => [],
      skills: async () => ({ skills: [], configError: null, protected: false }),
      cron: async () => ({ ok: true, jobs: [], error: "" }),
      usageMeter: async () => null,
      onUsageMeter: () => () => undefined,
      onUpdates: () => () => undefined,
      startChat: async ({ requestId }: { requestId: string }) => {
        emit({ requestId, event: { type: "delta", text: "Hello" } });
        emit({ requestId, event: { type: "delta", text: "Hello from the desk" } });
        rows = [{
          id: "asst-1",
          role: "assistant",
          text: "Hello from the desk",
          createdAt: "2026-12-01T00:00:00.000Z",
          parentId: null,
          attachments: [],
          reactions: [],
        }];
        emit({ requestId, event: { type: "done", text: "Hello from the desk" } });
      },
    };
    window.hermesDesk = new Proxy(api, {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
        return () => Promise.resolve(undefined);
      },
    }) as unknown as DeskApi;

    await render(<DeskScreen settings={defaultSettings()} />);
    await act(async () => { await Promise.resolve(); });
    const box = document.querySelector("textarea");
    expect(box).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(box, "Hello");
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      box?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const articles = [...document.querySelectorAll("article.msg.assistant")].map((node) => node.textContent ?? "");
    expect(articles.some((text) => text.includes("Hello from the desk"))).toBe(true);
    expect(document.body.textContent).not.toContain("Hello from the deskHello");
  });
});
