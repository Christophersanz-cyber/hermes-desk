// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { BotColorPicker, BotEditDialog } from "../src/renderer/components/BotEditDialog";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import { GroupThread } from "../src/renderer/components/GroupThread";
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
  for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
}

async function flush() {
  for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve(); });
}

function bot(slug: string, displayName: string, color?: string): BotSummary {
  return {
    slug, displayName, title: "", description: "", avatar: displayName.slice(0, 1), protected: false, pinned: true, hidden: false,
    sectionId: null, preview: "", previewAt: null, unread: 0, model: null, provider: null, directory: "", ...(color ? { color } : {}),
  };
}

function message(id: string, role: DeskMessage["role"], text: string, model?: string): DeskMessage {
  return { id, role, text, createdAt: "2026-12-01T00:00:00.000Z", parentId: null, attachments: [], reactions: [], ...(model ? { model } : {}) };
}

function stub(extra: Record<string, unknown>): DeskApi {
  const api: Record<string, unknown> = {
    groups: async () => [],
    gateway: async () => ({ reachable: true, detail: "", hermesVersion: null, binaryPath: "", binaryFound: true, home: "", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.13.0", platform: "linux", hardwareAcceleration: true, capture: false, accountName: "Christopher", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher", avatar: "" }),
    markRead: async () => undefined,
    routines: async () => [],
    tasks: async () => [],
    library: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    cron: async () => ({ ok: true, jobs: [], runs: [], error: null }),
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

const hc = (node: Element | null | undefined) => (node as HTMLElement | null)?.style.getPropertyValue("--hc");

describe("bot colour picker", () => {
  it("saves a swatch, validates a custom value, and can go back to the default", async () => {
    const saved: (string | null)[] = [];
    await render(<BotColorPicker slug="mail" name="Mail" saved={null} onSave={async (color) => { saved.push(color); }} />);
    expect(hc(document.querySelector(".bot-color .halo"))).toBe("#FBBF24");
    expect(document.querySelector('[aria-label="Colour #FBBF24"]')?.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector<HTMLButtonElement>(".bot-color .row-actions button:last-child")?.disabled).toBe(true);

    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Colour #2DD4BF"]')?.click(); });
    expect(saved).toEqual(["#2DD4BF"]);
    expect(hc(document.querySelector(".bot-color .halo"))).toBe("#2DD4BF");
    expect(document.querySelector('[aria-label="Colour #2DD4BF"]')?.getAttribute("aria-checked")).toBe("true");

    const input = document.querySelector<HTMLInputElement>('[aria-label="Custom colour"]')!;
    const setValue = async (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const use = () => [...document.querySelectorAll<HTMLButtonElement>(".bot-color button")].find((node) => node.textContent === "Use colour")!;
    await setValue("blue");
    await act(async () => { use().click(); });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("#3DA5FF");
    expect(saved).toEqual(["#2DD4BF"]);
    await setValue("#12ab9c");
    await act(async () => { use().click(); });
    expect(saved).toEqual(["#2DD4BF", "#12AB9C"]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("offers Default once a colour is saved and sends null", async () => {
    const saved: (string | null)[] = [];
    await render(<BotColorPicker slug="mail" name="Mail" saved="#F472B6" onSave={async (color) => { saved.push(color); }} />);
    const reset = [...document.querySelectorAll<HTMLButtonElement>(".bot-color button")].find((node) => node.textContent === "Default")!;
    expect(reset.disabled).toBe(false);
    await act(async () => { reset.click(); });
    expect(saved).toEqual([null]);
    expect(hc(document.querySelector(".bot-color .halo"))).toBe("#FBBF24");
  });
});

describe("Edit bot dialog", () => {
  it("saves the picked colour with setAppearance", async () => {
    const calls: [string, unknown][] = [];
    let changed = 0;
    window.hermesDesk = stub({
      persona: async () => "",
      connectors: async () => [],
      setAppearance: async (slug: string, appearance: unknown) => { calls.push([slug, appearance]); },
    });
    const settings = defaultSettings();
    await render(<BotEditDialog bot={bot("mail", "Mail")} settings={settings} onClose={() => undefined} onChanged={() => { changed += 1; }} />);
    expect(document.querySelector('[role="group"][aria-label="Colour for Mail"]')).toBeTruthy();
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Colour #34D399"]')?.click(); });
    await flush();
    expect(calls).toEqual([["mail", { color: "#34D399" }]]);
    expect(changed).toBe(1);
  });
});

describe("bot colours in the desk", () => {
  it("rings each bot in its colour, tints its replies, and updates after a save", async () => {
    window.innerWidth = 1400;
    const bots = [bot("my-bot", "Elevate OS"), bot("mail", "Mail"), bot("scout", "Scout", "#A78BFA")];
    let refresh: (payload: { slug: string }) => void = () => undefined;
    const history: Record<string, DeskMessage[]> = {
      mail: [message("u1", "user", "Any news?"), message("a1", "assistant", "Three new messages.")],
      scout: [message("u2", "user", "Prices?"), message("a2", "assistant", "Two changed.")],
    };
    window.hermesDesk = stub({
      listBots: async () => bots.map((item) => ({ ...item })),
      messages: async (slug: string) => history[slug] ?? [],
      onInbox: (listener: typeof refresh) => { refresh = listener; return () => undefined; },
      setAppearance: async (slug: string, appearance: { color?: string | null }) => {
        const target = bots.find((item) => item.slug === slug)!;
        if (appearance.color) target.color = appearance.color;
      },
    });
    const settings = defaultSettings();
    settings.window.rightOpen = false;
    settings.lastProfile = "mail";
    await render(<DeskScreen settings={settings} />);
    await flush();

    const ringOf = (name: string) => [...document.querySelectorAll(".bot-row")].find((row) => row.textContent?.includes(name))?.querySelector(".halo");
    expect(hc(ringOf("Mail"))).toBe("#FBBF24");
    expect(hc(ringOf("Scout"))).toBe("#A78BFA");
    expect(ringOf("Mail")?.querySelector(".halo-core .avatar")?.textContent).toBe("M");
    expect(hc(document.querySelector(".orch-row .halo"))).toBe("#3DA5FF");

    const messages = () => document.querySelector<HTMLElement>(".messages")!;
    expect(messages().style.getPropertyValue("--bot")).toBe("#FBBF24");
    expect(document.querySelector("article.msg.assistant .bubble")?.textContent).toContain("Three new messages.");
    expect(document.querySelector("article.msg.user .bubble")?.textContent).toContain("Any news?");
    expect(hc(document.querySelector(".chat-identity-head .halo"))).toBe("#FBBF24");

    // Open Scout: its own colour.
    const scoutTile = [...document.querySelectorAll<HTMLButtonElement>(".bot-row")].find((cell) => cell.textContent?.includes("Scout"))!;
    await act(async () => { scoutTile.click(); });
    await flush();
    expect(messages().style.getPropertyValue("--bot")).toBe("#A78BFA");
    expect(hc(document.querySelector(".chat-identity-head .halo"))).toBe("#A78BFA");

    // Save a colour for Mail (as Edit bot does) and refresh the list.
    await window.hermesDesk.setAppearance("mail", { color: "#F472B6" });
    await act(async () => { refresh({ slug: "mail" }); });
    await flush();
    expect(hc(ringOf("Mail"))).toBe("#F472B6");
    expect(hc(ringOf("Scout"))).toBe("#A78BFA");
  });

  it("gives two bots in a group chat two different tints and leaves your bubbles neutral", async () => {
    const rows = [
      message("u", "user", "Status, both of you?"),
      message("h", "assistant", "Calendar is clear.", "Hermes"),
      message("m", "assistant", "Inbox is quiet.", "Mail"),
      message("x", "assistant", "From someone not on this computer.", "Ghost"),
    ];
    window.hermesDesk = stub({ messages: async () => rows });
    await render(<GroupThread group={{ id: "g1", name: "Morning", members: ["hermes", "mail"] }} bots={[bot("hermes", "Hermes"), bot("mail", "Mail", "#2DD4BF")]} />);
    const articles = [...document.querySelectorAll<HTMLElement>("article.msg")];
    const tint = (index: number) => articles[index].style.getPropertyValue("--bot");
    expect(tint(0)).toBe("");
    expect(tint(1)).toBe("#3DA5FF");
    expect(tint(2)).toBe("#2DD4BF");
    expect(tint(3)).toBe("");
    expect(articles[1].querySelector(".bot-tag")?.textContent).toBe("Hermes");
    expect(articles[2].querySelector(".bot-tag")?.textContent).toBe("Mail");
    expect(articles[3].querySelector(".meta")?.textContent).toBe("Ghost");
  });
});
