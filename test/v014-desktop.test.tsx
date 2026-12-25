// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSettings } from "../src/hermes/settings";
import { ConnectorsPage } from "../src/renderer/components/ConnectorPane";
import { DeskScreen } from "../src/renderer/components/DeskScreen";
import type { DeskApi } from "../src/shared/api";
import { CONNECTORS, type ConnectorView } from "../src/shared/connectors";
import { brainRouteLabel, type ModelChoice } from "../src/shared/models";
import { defaultToolsDocument, resolveTools } from "../src/shared/tools";
import type { BotSummary, DeskGroup, DeskSettings } from "../src/shared/types";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
  window.location.hash = "";
  window.localStorage.clear();
});

async function render(node: ReactNode) {
  if (!root) {
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById("root")!);
  }
  await act(async () => { root?.render(node); });
  for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve(); });
}

async function flush() {
  for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve(); });
}

function bot(slug: string, displayName: string, title: string, preview: string, pinned = false): BotSummary {
  return {
    slug, displayName, title, description: "", avatar: displayName.slice(0, 1), protected: false, pinned, hidden: false,
    sectionId: null, preview, previewAt: null, unread: 0, model: null, provider: null, directory: "",
  };
}

/** The owner's real setup: four bots, a group, and the six rail tools. */
function owner(extra: Record<string, unknown> = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const bots = [
    bot("my-bot", "Elevate OS", "Orchestrator", ""),
    bot("hermes", "Hermes", "Chief of staff", "Done. I drafted the reply."),
    bot("front-desk", "Front Desk", "Calls and visitors", "Two showings booked."),
    bot("mail", "Mail", "Inbox helper", "3 new from the lender."),
    bot("text-message-manager", "Text Message Manager", "Texts", "Sam replied."),
  ];
  let groups: DeskGroup[] = [{ id: "g1", name: "Morning brief", members: ["hermes", "mail"] }];
  const record = (name: string) => (...args: unknown[]) => { calls.push({ name, args }); return Promise.resolve(undefined); };
  const api: Record<string, unknown> = {
    listBots: async () => bots.map((item) => ({ ...item })),
    groups: async () => groups,
    deleteGroup: async (id: string) => { calls.push({ name: "deleteGroup", args: [id] }); groups = groups.filter((group) => group.id !== id); },
    messages: async () => [],
    gateway: async () => ({ reachable: true, detail: "", hermesVersion: null, binaryPath: "", binaryFound: true, home: "", homeFound: true, provider: null, model: null, nousAuth: "not-reported", chatgptAuth: "not-reported" }),
    boot: async () => ({ version: "0.14.1", platform: "win32", hardwareAcceleration: true, capture: false, accountName: "Christopher Sanz", hostname: "desk" }),
    getAccount: async () => ({ schema: 1, displayName: "Christopher Sanz", avatar: "" }),
    markRead: async () => undefined,
    setDraft: record("setDraft"),
    phoneTools: async () => ({ available: true, reason: "" }),
    modelCatalog: async () => [{ id: "chatgpt", label: "ChatGPT", connected: true, connect: "settings", models: [{ id: "gpt-5", label: "GPT-5" }] }],
    updateSettings: async (patch: Partial<DeskSettings>) => {
      calls.push({ name: "updateSettings", args: [patch] });
      if (Array.isArray(patch.pinned)) for (const item of bots) item.pinned = patch.pinned.includes(item.slug);
      return { ...defaultSettings(), ...patch };
    },
    showTool: async (...args: unknown[]) => { calls.push({ name: "showTool", args }); return true; },
    hideTool: async () => undefined,
    reorderTools: async (ids: string[]) => { calls.push({ name: "reorderTools", args: [ids] }); },
    routines: async () => [],
    tasks: async () => [],
    library: async () => [],
    skills: async () => ({ skills: [], configError: null, protected: false }),
    memories: async () => ({ entries: [], untouched: [], protected: false }),
    cron: async () => ({ ok: true, jobs: [], runs: [], error: null }),
    ...extra,
  };
  window.hermesDesk = new Proxy(api, {
    get(target, prop) {
      if (typeof prop === "string" && prop in target) return target[prop];
      if (typeof prop === "string" && prop.startsWith("on")) return () => () => undefined;
      return () => Promise.resolve(undefined);
    },
  }) as unknown as DeskApi;
  const settings = defaultSettings();
  settings.tools = resolveTools(defaultToolsDocument());
  settings.window.rightOpen = false;
  settings.lastProfile = "hermes";
  return { calls, settings, bots };
}

const sidebar = () => document.querySelector<HTMLElement>(".sidebar")!;
const after = (a: Element | null, b: Element | null) => Boolean(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));

describe("0.14 rail", () => {
  it("runs Elevate OS, Bots, Groups, Tools, then the account at the bottom", async () => {
    window.innerWidth = 1440;
    const { settings } = owner();
    await render(<DeskScreen settings={settings} />);
    const brand = sidebar().querySelector(".orch-row");
    const bots = sidebar().querySelector('section[aria-label="Bots"]');
    const groups = sidebar().querySelector('section[aria-label="Groups"]');
    const tools = sidebar().querySelector('section[aria-label="Tools"]');
    const account = sidebar().querySelector(".account-wrap");
    expect(brand?.textContent).toContain("Elevate OS");
    expect(after(brand, bots) && after(bots, groups) && after(groups, tools) && after(tools, account)).toBe(true);
    expect(bots?.querySelector("h2")?.textContent).toBe("Bots");
    expect(tools?.querySelector("h2")?.textContent).toBe("Tools");
    // Bots as rows: ring + name + last message, and Elevate OS is not repeated there.
    const rows = [...bots!.querySelectorAll(".bot-row")];
    expect(rows.map((row) => row.querySelector(".bot-name")?.textContent)).toEqual(["Hermes", "Front Desk", "Mail", "Text Message Manager"]);
    expect(rows[0].querySelector(".bot-preview")?.textContent).toBe("Done. I drafted the reply.");
    expect(rows[0].querySelector<HTMLElement>(".halo")?.style.getPropertyValue("--hc")).toBe("#3DA5FF");
    expect(rows[0].className).toContain("active");
    // Tools as compact rows, no tile grid any more.
    expect(sidebar().querySelector(".pin-grid")).toBeNull();
    const names = [...tools!.querySelectorAll(".tool-name")].map((node) => node.textContent);
    for (const name of ["Cursor", "Claude", "ChatGPT", "Grok", "Your Imagination", "Add tool"]) expect(names).toContain(name);
    expect(account?.textContent).toContain("Christopher Sanz");
  });

  it("opens a tool row with the same handler as the old tile (Cursor → cursor.com/agents in the centre pane)", async () => {
    window.innerWidth = 1440;
    const { calls, settings } = owner();
    await render(<DeskScreen settings={settings} />);
    const cursor = [...sidebar().querySelectorAll<HTMLButtonElement>(".tool-open")].find((node) => node.textContent?.includes("Cursor"))!;
    await act(async () => { cursor.click(); });
    await flush();
    expect(document.querySelector(".tool-stage")).toBeTruthy();
    const shown = calls.filter((call) => call.name === "showTool");
    expect(shown.length).toBeGreaterThan(0);
    expect(shown[0].args[0]).toBe("cursor");
    expect(settings.tools.find((tool) => tool.id === "cursor")?.url).toBe("https://cursor.com/agents");
    expect(cursor.closest(".tool-row")?.className).toContain("active");
  });

  it("reorders tools by drag and drop, pins a bot to the top, and reaches and deletes a group", async () => {
    window.innerWidth = 1440;
    const { calls, settings } = owner();
    await render(<DeskScreen settings={settings} />);
    const row = (name: string) => [...sidebar().querySelectorAll<HTMLElement>(".tool-row")].find((node) => node.textContent?.includes(name))!;
    await act(async () => {
      row("Claude").dispatchEvent(new Event("dragstart", { bubbles: true }));
    });
    await act(async () => {
      row("Cursor").dispatchEvent(new Event("drop", { bubbles: true }));
    });
    const reordered = calls.find((call) => call.name === "reorderTools")?.args[0] as string[];
    expect(reordered.indexOf("claude")).toBeLessThan(reordered.indexOf("cursor"));

    // Pin Mail from its context menu: it moves to the top of Bots.
    const mail = [...sidebar().querySelectorAll<HTMLElement>(".bot-row")].find((node) => node.textContent?.includes("Mail"))!;
    await act(async () => { mail.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 200 })); });
    const pin = [...document.querySelectorAll<HTMLButtonElement>(".bot-menu button")].find((node) => node.textContent === "Pin")!;
    await act(async () => { pin.click(); });
    await flush();
    expect(calls.some((call) => call.name === "updateSettings" && (call.args[0] as Partial<DeskSettings>).pinned?.includes("mail"))).toBe(true);
    expect(sidebar().querySelector('section[aria-label="Bots"] .bot-row .bot-name')?.textContent).toBe("Mail");

    // Groups: select Morning brief, then delete it.
    const group = sidebar().querySelector<HTMLButtonElement>('section[aria-label="Groups"] .bot-open')!;
    await act(async () => { group.click(); });
    await flush();
    expect(document.querySelector(".group-head strong")?.textContent).toBe("Morning brief");
    await act(async () => { sidebar().querySelector<HTMLButtonElement>('[aria-label="Delete group Morning brief"]')!.click(); });
    await flush();
    expect(calls.some((call) => call.name === "deleteGroup" && call.args[0] === "g1")).toBe(true);
    expect(sidebar().querySelector('section[aria-label="Groups"]')).toBeNull();
  });

  it("keeps compact mode, search and the add menu", async () => {
    window.innerWidth = 1440;
    const { settings } = owner();
    settings.window.compact = true;
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".shell.compact")).toBeTruthy();
    expect(sidebar().querySelectorAll(".tool-row").length).toBeGreaterThan(5);
    await act(async () => { sidebar().querySelector<HTMLButtonElement>('[aria-label="Add"]')!.click(); });
    expect([...document.querySelectorAll(".menu button")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["New Hermes bot", "New group", "Add tool", "Import bot"]));
    await act(async () => { sidebar().querySelector<HTMLButtonElement>('[aria-label="Search"]')!.click(); });
    expect(sidebar().querySelector('[aria-label="Search"]')?.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("0.14 chat header and composer", () => {
  it("shows role · brain, and the Texts ready pill and model picker live in the header and work", async () => {
    window.innerWidth = 1440;
    const { calls, settings } = owner();
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".space-title")?.textContent).toBe("Hermes");
    expect(document.querySelector(".space-sub")?.textContent).toBe("Chief of staff · Own model");
    const header = document.querySelector<HTMLElement>(".chat-top")!;
    expect(header.querySelector(".phone-tools-chip.ready")?.textContent).toBe("Texts ready");
    const picker = header.querySelector<HTMLButtonElement>('[aria-label="Model"]')!;
    expect(picker.textContent).toContain("Auto");
    await act(async () => { picker.click(); });
    await flush();
    const gpt = [...header.querySelectorAll<HTMLButtonElement>(".model-menu button")].find((node) => node.textContent === "GPT-5")!;
    await act(async () => { gpt.click(); });
    const patch = calls.find((call) => call.name === "updateSettings" && (call.args[0] as Partial<DeskSettings>).chatModels)?.args[0] as Partial<DeskSettings>;
    expect(patch.chatModels?.hermes).toEqual({ mode: "manual", provider: "chatgpt", model: "gpt-5" });
    // The desk broadcasts the new settings; the subtitle follows the picked brain.
    await render(<DeskScreen settings={{ ...settings, chatModels: patch.chatModels }} />);
    expect(document.querySelector(".space-sub")?.textContent).toBe("Chief of staff · ChatGPT, your subscription");
    expect(document.querySelector('.chat-top [aria-label="Model"]')?.textContent?.toLowerCase()).toContain("gpt-5");

    // The composer no longer carries them, and keeps attach, mic, voice and send.
    const composer = document.querySelector<HTMLElement>(".composer")!;
    expect(composer.querySelector(".phone-tools-chip, .model-picker")).toBeNull();
    for (const label of ["Attach a file", "Microphone", "Voice conversation", "Send"]) expect(composer.querySelector(`[aria-label="${label}"]`)).toBeTruthy();
    // Every older header action is still reachable.
    for (const label of ["Home", "Pages", "Share", "Notifications", "Search", "Toggle details pane", "More actions"]) expect(header.querySelector(`[aria-label="${label}"]`)).toBeTruthy();
    await act(async () => { header.querySelector<HTMLButtonElement>('[aria-label="More actions"]')!.click(); });
    expect([...document.querySelectorAll(".header-more button")].map((node) => node.textContent)).toEqual(["Home", "Pages", "Share this chat"]);
  });

  it("words the brain like the reply stamps", () => {
    const auto: ModelChoice = { mode: "auto", provider: "claude", model: "" };
    expect(brainRouteLabel(auto, {})).toBe("Claude, your subscription");
    expect(brainRouteLabel(auto, { brain: "chatgpt", useChatgptSubscription: false })).toBe("ChatGPT, API key");
    expect(brainRouteLabel({ mode: "manual", provider: "grok", model: "grok" }, {})).toBe("Grok, your subscription");
    expect(brainRouteLabel({ mode: "manual", provider: "ollama", model: "llama" }, {})).toBe("Ollama");
  });

  it("greets on an empty chat and a starter only fills the message box", async () => {
    window.innerWidth = 1440;
    const { calls, settings } = owner();
    await render(<DeskScreen settings={settings} />);
    expect(document.querySelector(".chat-hero h2")?.textContent).toMatch(/^Good (morning|afternoon|evening), Christopher$/);
    expect(document.querySelector(".chat-hero p")?.textContent).toBe("Hermes is ready. Ask anything, or pick a start.");
    const chip = [...document.querySelectorAll<HTMLButtonElement>(".hero-chip")].find((node) => node.textContent === "What is on my calendar today?")!;
    await act(async () => { chip.click(); });
    expect(document.querySelector<HTMLTextAreaElement>('.composer textarea[aria-label="Message"]')?.value).toBe("What is on my calendar today?");
    expect(calls.some((call) => call.name === "startChat")).toBe(false);
  });
});

function view(id: string, status: ConnectorView["status"], extra: Partial<ConnectorView> = {}): ConnectorView {
  const def = CONNECTORS.find((item) => item.id === id)!;
  return {
    id, connectorId: id, name: def.name, label: "", blurb: def.blurb, auth: def.auth, status, multiple: def.multiple, needsTenant: def.needsTenant,
    tenant: "", identity: status === "connected" ? "christopher@example.com" : "", preferred: false, lastError: "", tools: def.tools, ...extra,
  };
}

describe("0.14 connector cards", () => {
  it("draws one card per real connector with two honest states, chips, and the real sign-in handlers", async () => {
    const calls: { name: string; args: unknown[] }[] = [];
    const items = CONNECTORS.map((def) => view(def.id, def.id === "gmail" || def.id === "github" ? "connected" : def.id === "resend" ? "error" : "not-connected", def.id === "resend" ? { lastError: "Key was rejected (401)." } : {}));
    window.hermesDesk = {
      connectors: async () => items,
      cursorStatus: async () => ({ keySaved: false, localCli: false, connected: false, account: "" }),
      channels: async () => [],
      testConnector: async (id: string) => { calls.push({ name: "testConnector", args: [id] }); return "Gmail answered."; },
      connectConnector: async (id: string) => { calls.push({ name: "connectConnector", args: [id] }); },
      saveConnectorKey: async (id: string, key: string) => { calls.push({ name: "saveConnectorKey", args: [id, key] }); },
      patchConnector: async () => undefined,
    } as unknown as DeskApi;
    const settings = defaultSettings();
    settings.googleClientId = "";
    await render(<ConnectorsPage settings={settings} save={async () => undefined} />);
    const cards = [...document.querySelectorAll<HTMLElement>(".connector-tile")];
    expect(cards.map((card) => card.querySelector("h3")?.textContent).sort()).toEqual(CONNECTORS.map((def) => def.name).sort());
    expect(document.body.textContent).not.toMatch(/coming soon/i);
    expect(document.querySelector(".conn-count")?.textContent).toBe(`2 of ${CONNECTORS.length} connected`);
    // Connected first.
    expect(cards.slice(0, 2).map((card) => card.querySelector("h3")?.textContent)).toEqual(["Gmail", "GitHub"]);
    const card = (name: string) => cards.find((node) => node.querySelector("h3")?.textContent === name)!;
    expect(card("Gmail").querySelector(".conn-badge")?.textContent).toBe("Connected");
    expect(card("Resend").querySelector(".conn-badge")?.textContent).toBe("Not connected");
    expect(card("Resend").textContent).toContain("Key was rejected (401).");
    expect([...card("Gmail").querySelectorAll(".cap-chips li")].map((chip) => chip.textContent)).toEqual(CONNECTORS.find((def) => def.id === "gmail")!.tools.map((tool) => tool.name));

    // Test on a connected card calls the real test.
    await act(async () => { [...card("Gmail").querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === "Test")!.click(); });
    await flush();
    expect(calls).toContainEqual({ name: "testConnector", args: ["gmail"] });
    expect(card("Gmail").textContent).toContain("Gmail answered.");

    // Google setup text is folded into "Needs setup", still in the page, closed until asked.
    const setup = card("Google Drive").querySelector<HTMLDetailsElement>("details.tile-setup")!;
    expect(setup.open).toBe(false);
    expect(setup.querySelector("summary")?.textContent).toContain("Needs setup");
    expect(setup.textContent).toContain("Add a Google client ID");
    setup.open = true;
    expect(setup.open).toBe(true);

    // Connect on an API-key card opens the existing consent sheet and saves the key there.
    await act(async () => { [...card("Vercel").querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === "Connect")!.click(); });
    const dialog = document.querySelector("[aria-label='Connect Vercel']")!;
    expect(dialog).toBeTruthy();
    const key = dialog.querySelector<HTMLInputElement>('[aria-label="API key"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(key, "vercel-token");
      key.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === "Continue to Vercel")!.click(); });
    await flush();
    expect(calls).toContainEqual({ name: "saveConnectorKey", args: ["vercel", "vercel-token"] });

    // Manage opens the per-account controls (nickname, Elevate OS access, Disconnect, add account).
    await act(async () => { card("Gmail").querySelector<HTMLButtonElement>('[aria-label="Manage Gmail"]')!.click(); });
    expect(card("Gmail").querySelector('[aria-label="Nickname for Gmail"]')).toBeTruthy();
    expect([...card("Gmail").querySelectorAll("button")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["Disconnect", "Add another account"]));
  });
});
