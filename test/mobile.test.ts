import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveAvatarFile } from "../src/hermes/avatars";
import { MobileStore, newSecret } from "../src/hermes/mobile-store";
import { Companion, type CompanionDesk } from "../src/main/mobile-server";
import { DEFAULT_MODEL_CHOICE, type ModelChoice, type ModelGroupView } from "../src/shared/models";
import type { DeskMessage } from "../src/shared/types";
import { DEFAULT_MOBILE_PORT, formatPairingCode, isTailscaleAddress, normalizePairingCode, preferredMobilePort, serveArgs, serveNotEnabled, serveOffArgs, serveOffFor, tailnetHttpUrl, tailscaleHttpsUrl, usablePort } from "../src/shared/mobile";

const connectedGroups: ModelGroupView[] = [
  { id: "claude", label: "Claude", connected: true, connect: "settings", models: [{ id: "claude-opus-4-6", label: "Claude Opus 4.6" }] },
  { id: "chatgpt", label: "ChatGPT", connected: true, connect: "settings", models: [{ id: "chatgpt", label: "ChatGPT" }] },
  { id: "grok", label: "Grok Build", connected: false, connect: "settings", models: [{ id: "grok", label: "Grok Build" }] },
  { id: "nous", label: "Nous", connected: true, connect: "nous", models: [{ id: "nous", label: "Nous" }] },
  { id: "ollama", label: "Ollama", connected: true, connect: "ollama", models: [{ id: "llama3", label: "llama3" }] },
];

function stubDesk(overrides: Partial<CompanionDesk> = {}, store: Record<string, ModelChoice> = {}): CompanionDesk {
  return {
    listBots: () => [
      { slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: true, hidden: false, preview: "Hello", protected: false, unread: 0, directory: "/secret/front-desk" },
      { slug: "mail", displayName: "Mail", title: "", avatar: "M", pinned: false, hidden: false, preview: "", protected: true, unread: 0, directory: "/secret/mail" },
      { slug: "old", displayName: "Old", title: "", avatar: "O", pinned: false, hidden: true, preview: "", protected: false, unread: 0, directory: "/secret/old" },
    ],
    messages: () => [],
    markRead: () => undefined,
    streamChat: async function* () { yield { type: "done" as const, text: "ok" }; },
    stop: () => undefined,
    answerApproval: () => false,
    skills: () => ({ skills: [], configError: null, protected: false }),
    readSkill: () => ({ text: "", binary: false }),
    saveSkill: () => ({ ok: true, errors: [], backups: [] }),
    saveHelper: () => ({ ok: true, errors: [], backups: [] }),
    chatModel: (slug) => store[slug] ?? DEFAULT_MODEL_CHOICE,
    setChatModel: (slug, choice) => {
      store[slug] = choice;
      return choice;
    },
    modelCatalog: () => connectedGroups,
    getSettings: () => ({ elevationWorkspaceEnabled: false }),
    ...overrides,
  };
}

describe("mobile companion", () => {
  it("keeps Tailscale on the tailnet", () => {
    const args = [...serveArgs(43123).flat(), ...serveOffArgs().flat()];
    expect(args.some((arg) => arg.includes("funnel"))).toBe(false);
    expect(serveArgs(43123)[0]).toContain("serve");
    expect(usablePort(3847)).toBe(false);
    expect(usablePort(8791)).toBe(false);
    expect(usablePort(43123)).toBe(true);
  });

  it("turns off only Elevate OS's Tailscale Serve mount", () => {
    const pathOff = ["serve", "--https=443", "--set-path=/mybot", "off"];
    const rootOff = ["serve", "--https=443", "--set-path=/", "off"];
    expect(serveOffArgs()).toEqual([pathOff]);
    const registrations = serveArgs(DEFAULT_MOBILE_PORT).map((on) => serveOffFor(on));
    expect(registrations).toEqual([pathOff, rootOff, rootOff]);
    for (const args of [pathOff, ...registrations]) {
      expect(args).not.toContain("reset");
      expect(args).not.toContain("--yes");
      expect(args.some((arg) => arg === "reset" || arg.includes("reset"))).toBe(false);
      expect(args.join(" ").includes("funnel")).toBe(false);
      expect(args.join(" ")).not.toMatch(/(^|[^\d])(3847|8791)([^\d]|$)/);
      expect(args[args.length - 1]).toBe("off");
      expect(args.filter((arg) => arg.startsWith("--https="))).toEqual(["--https=443"]);
      const mount = args.find((arg) => arg.startsWith("--set-path="));
      expect(mount === "--set-path=/mybot" || mount === "--set-path=/").toBe(true);
    }
    expect(() => serveOffFor(["serve", "--https=8791", "--set-path=/mybot", "http://127.0.0.1:8791"])).toThrow(/another port/);
    expect(() => serveOffFor(["serve", "--https=3847", "3847"])).toThrow(/another port/);
  });

  it("reads a tailscale serve status without treating other sites as ours", () => {
    const status = JSON.stringify({
      Web: {
        "laptop.tailnet.ts.net:443": {
          Handlers: { "/mybot": { Proxy: "http://127.0.0.1:43123" } },
        },
      },
    });
    expect(tailscaleHttpsUrl(status, 43123)).toBe("https://laptop.tailnet.ts.net/mybot/");
    expect(tailscaleHttpsUrl(status, 9)).toBeNull();
  });

  it("stores only a hash for a paired phone and requires that token", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-mobile-"));
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.4.0",
      accountName: () => "Christopher",
      tools: () => [{ id: "notes", name: "Notes", url: "https://notes.example.com", icon: "N", iconData: null }],
      desk: stubDesk(),
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    expect(port).toBeTruthy();
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const pairingUrl = companion.status().pairingUrl ?? "";
    const code = new URL(pairingUrl).searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(pair.status).toBe(200);
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const again = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(again.status).toBe(401);
    const denied = await fetch(`http://127.0.0.1:${port}/api/bots`);
    expect(denied.status).toBe(401);
    const bots = await fetch(`http://127.0.0.1:${port}/api/bots`, { headers: { authorization: `Bearer ${token}` } });
    expect(bots.status).toBe(200);
    const listed = await bots.json() as { bots: { slug: string }[] };
    expect(listed.bots.map((bot) => bot.slug)).toEqual(["front-desk", "mail"]);
    // 0.13.0 adds an optional "color"; every earlier field is still there for older phones.
    const rows = listed.bots as unknown as Record<string, unknown>[];
    for (const row of rows) {
      for (const key of ["slug", "displayName", "title", "avatar", "pinned", "preview", "protected", "unread"]) expect(row).toHaveProperty(key);
      expect(String(row.color)).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(rows.find((row) => row.slug === "mail")?.color).toBe("#FBBF24");
    expect(rows.find((row) => row.slug === "front-desk")?.color).toBe("#A78BFA");
    expect(JSON.stringify(listed).includes("/secret")).toBe(false);
    const mail = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ slug: "mail", text: "hello" }),
    });
    expect(mail.status).toBe(403);
    const stored = readFileSync(path.join(dir, "mobile.json"), "utf8");
    expect(stored.includes(token)).toBe(false);
    expect(stored.includes(code)).toBe(false);
    expect(new MobileStore(dir).findToken(token)?.name).toBe("Phone");
    expect(newSecret()).not.toBe(token);
    await companion.shutdown();
  });
});

describe("tailnet fallback addresses", () => {
  it("accepts Tailscale client addresses and rejects LAN", () => {
    expect(isTailscaleAddress("100.102.23.124")).toBe(true);
    expect(isTailscaleAddress("::ffff:100.64.0.1")).toBe(true);
    expect(isTailscaleAddress("127.0.0.1")).toBe(false);
    expect(isTailscaleAddress("192.168.1.20")).toBe(false);
    expect(isTailscaleAddress("10.0.0.5")).toBe(false);
  });

  it("builds a tailnet-only http URL from MagicDNS or the tailnet IP", () => {
    expect(tailnetHttpUrl("elevation-hfc.example.ts.net.", "100.102.23.124", 43123)).toBe("http://elevation-hfc.example.ts.net:43123/");
    expect(tailnetHttpUrl("", "100.102.23.124", 43123)).toBe("http://100.102.23.124:43123/");
    expect(tailnetHttpUrl("", "192.168.1.20", 43123)).toBeNull();
    expect(tailnetHttpUrl("", "100.102.23.124", 3847)).toBeNull();
  });

  it("detects when Tailscale Serve is not enabled on the tailnet", () => {
    expect(serveNotEnabled("Serve is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/serve")).toBe(true);
    expect(serveNotEnabled("Serve isn't enabled on your tailnet.")).toBe(true);
    expect(serveNotEnabled("Funnel is not enabled on your tailnet.")).toBe(true);
    expect(serveNotEnabled("Available on your tailnet:")).toBe(false);
  });

  it("keeps a stable companion port and skips the reserved Hermes ports", () => {
    expect(DEFAULT_MOBILE_PORT).toBe(18791);
    expect(usablePort(DEFAULT_MOBILE_PORT)).toBe(true);
    expect(preferredMobilePort(null)).toBe(18791);
    expect(preferredMobilePort(18791)).toBe(18791);
    expect(preferredMobilePort(18792)).toBe(18792);
    expect(preferredMobilePort(3847)).toBe(18791);
    expect(preferredMobilePort(8791)).toBe(18791);
  });

  it("marks a chat read and serves color and photo avatars", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-mobile-read-"));
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const relative = saveAvatarFile(dir, "front-desk", { mime: "image/png", base64: png.toString("base64") });
    const read: string[] = [];
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.9.6",
      accountName: () => "Christopher",
      tools: () => [],
      desk: stubDesk({
        listBots: () => [
          { slug: "front-desk", displayName: "Front desk", title: "", avatar: relative, pinned: false, hidden: false, preview: "", protected: false, unread: 2, directory: "/secret/front-desk" },
          { slug: "mail", displayName: "Mail", title: "", avatar: "#116dd2", pinned: false, hidden: false, preview: "", protected: true, unread: 1, directory: "/secret/mail" },
        ],
        markRead: (slug: string) => { read.push(slug); },
      }),
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const headers = { authorization: `Bearer ${token}` };
    const missing = await fetch(`http://127.0.0.1:${port}/api/messages?slug=missing`, { headers });
    expect(missing.status).toBe(400);
    expect(read).toEqual([]);
    const messages = await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers });
    expect(messages.status).toBe(200);
    expect(read).toEqual(["front-desk"]);
    const bots = await fetch(`http://127.0.0.1:${port}/api/bots`, { headers });
    const listed = await bots.json() as { bots: { slug: string; avatar: string }[] };
    expect(listed.bots.find((bot) => bot.slug === "mail")?.avatar).toBe("#116dd2");
    const photo = listed.bots.find((bot) => bot.slug === "front-desk")?.avatar ?? "";
    expect(photo.startsWith("data:image/png;base64,")).toBe(true);
    expect(photo).not.toBe("");
    expect(photo).not.toBe(relative);
    await companion.shutdown();
  });

  it("returns the same message keys, and since only the messages after that id", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-mobile-since-"));
    const row = (id: string, text: string): DeskMessage => ({
      id,
      role: "assistant",
      text,
      createdAt: "2026-12-01T00:00:00.000Z",
      parentId: null,
      attachments: [],
      reactions: [],
    });
    const stored = [row("a", "one"), row("b", "two"), row("c", "three")];
    let listed = 0;
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.12.3",
      accountName: () => "Christopher",
      tools: () => [],
      desk: stubDesk({
        listBots: () => {
          listed += 1;
          return [
            { slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: true, hidden: false, preview: "Hello", protected: false, unread: 0 },
          ];
        },
        botVisible: (slug) => (slug === "front-desk" ? { slug, protected: false } : null),
        messages: () => stored,
      }),
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const headers = { authorization: `Bearer ${token}` };
    const full = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers })).json() as { messages: Record<string, unknown>[] };
    const after = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk&since=b`, { headers })).json() as { messages: Record<string, unknown>[] };
    const missing = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk&since=nope`, { headers })).json() as { messages: Record<string, unknown>[] };
    expect(full.messages.map((message) => message.id)).toEqual(["a", "b", "c"]);
    expect(after.messages.map((message) => message.id)).toEqual(["c"]);
    expect(missing.messages.map((message) => message.id)).toEqual(["a", "b", "c"]);
    expect(Object.keys(full.messages[2] ?? {}).sort()).toEqual(Object.keys(after.messages[0] ?? {}).sort());
    expect(Object.keys(full).sort()).toEqual(["messages"]);
    expect(Object.keys(after).sort()).toEqual(["messages"]);
    const activity = await fetch(`http://127.0.0.1:${port}/api/activity?slug=front-desk`, { headers });
    expect(activity.status).toBe(200);
    expect(listed).toBe(0);
    const bots = await fetch(`http://127.0.0.1:${port}/api/bots`, { headers });
    expect(bots.status).toBe(200);
    expect(listed).toBe(1);
    await companion.shutdown();
  });

  it("normalizes a typable pairing code without changing a valid code", () => {
    expect(normalizePairingCode("k7p3-qd2m")).toBe("K7P3QD2M");
    expect(normalizePairingCode("K7P3QD2M")).toBe("K7P3QD2M");
    expect(formatPairingCode("k7p3qd2m")).toBe("K7P3-QD2M");
    expect(normalizePairingCode(" K7P3-QD2M ")).toBe("K7P3QD2M");
  });

  it("lists Auto and connected brains and persists a per-bot chat model", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-mobile-models-"));
    const saved: Record<string, ModelChoice> = {};
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.9.8",
      accountName: () => "Christopher",
      tools: () => [],
      desk: stubDesk({}, saved),
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const denied = await fetch(`http://127.0.0.1:${port}/api/models?slug=front-desk`);
    expect(denied.status).toBe(401);
    const missing = await fetch(`http://127.0.0.1:${port}/api/models?slug=old`, { headers: { authorization: `Bearer ${token}` } });
    expect(missing.status).toBe(400);
    const listed = await fetch(`http://127.0.0.1:${port}/api/models?slug=front-desk`, { headers: { authorization: `Bearer ${token}` } });
    expect(listed.status).toBe(200);
    const body = await listed.json() as { slug: string; label: string; choice: ModelChoice; groups: ModelGroupView[] };
    expect(body.slug).toBe("front-desk");
    expect(body.label).toBe("Auto");
    expect(body.choice.mode).toBe("auto");
    expect(body.groups.map((group) => group.id)).toEqual(["claude", "chatgpt", "grok", "nous", "ollama"]);
    expect(body.groups.find((group) => group.id === "nous")?.connected).toBe(true);
    const put = await fetch(`http://127.0.0.1:${port}/api/models`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ slug: "front-desk", mode: "manual", provider: "nous", model: "nous" }),
    });
    expect(put.status).toBe(200);
    const after = await put.json() as { label: string; choice: ModelChoice };
    expect(after.label).toBe("Nous");
    expect(after.choice).toEqual({ mode: "manual", provider: "nous", model: "nous" });
    expect(saved["front-desk"]).toEqual({ mode: "manual", provider: "nous", model: "nous" });
    const auto = await fetch(`http://127.0.0.1:${port}/api/models`, {
      method: "POST",
      headers,
      body: JSON.stringify({ slug: "front-desk", mode: "auto" }),
    });
    expect(auto.status).toBe(200);
    const autoBody = await auto.json() as { label: string; choice: ModelChoice };
    expect(autoBody.label).toBe("Auto");
    expect(autoBody.choice.mode).toBe("auto");
    expect(autoBody.choice.provider).toBe("nous");
    expect(saved["front-desk"].mode).toBe("auto");
    const hidden = await fetch(`http://127.0.0.1:${port}/api/models`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ slug: "old", mode: "manual", provider: "nous", model: "nous" }),
    });
    expect(hidden.status).toBe(400);
    await companion.shutdown();
  });

  it("sends question, draft, clarify, and page payloads to the phone", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-cards-"));
    const picked: string[] = [];
    const clarified: string[] = [];
    const desk = stubDesk({
      messages: () => [{
        id: "q1",
        role: "assistant",
        text: "Which?",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        question: { prompt: "Which?", options: ["A", "B"], picked: "" },
        page: { id: "11111111-1111-1111-1111-111111111111", title: "Compare" },
        draft: { channel: "mail", recipients: "a@b.c", subject: "Hi", body: "Hello", state: "pending" },
        clarify: { state: "pending", answer: "", questions: [{ qid: "q0", question: "Name?", choices: ["Ann"] }] },
      }],
      pickQuestion: (_slug, id, option) => { picked.push(`${id}:${option}`); },
      answerClarify: (id) => { clarified.push(id); return true; },
      sendOutgoing: async () => ({ ok: true, message: "Sent." }),
      discardOutgoing: () => undefined,
      page: (id) => ({ id, slug: "front-desk", title: "Compare", body: "Hi", createdAt: "", updatedAt: "", document: { title: "Compare", sections: [{ type: "markdown", body: "Hi" }] } }),
      library: () => [{ id: "e1", slug: "front-desk", name: "Compare", kind: "page", createdAt: "", pageId: "11111111-1111-1111-1111-111111111111", relativePath: "" }],
    });
    const companion = new Companion({ dataDir: dir, staticDir: path.resolve("mobile"), version: "0.11.0", accountName: () => "C", tools: () => [], desk });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const messages = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers: { authorization: `Bearer ${token}` } })).json() as { messages: { question?: { options: string[] }; page?: { title: string }; draft?: { state: string } }[] };
    expect(messages.messages[0]?.question?.options).toEqual(["A", "B"]);
    expect(messages.messages[0]?.page?.title).toBe("Compare");
    expect(messages.messages[0]?.draft?.state).toBe("pending");
    expect((await fetch(`http://127.0.0.1:${port}/api/question`, { method: "POST", headers, body: JSON.stringify({ slug: "front-desk", id: "q1", option: "A" }) })).status).toBe(200);
    expect(picked).toEqual(["q1:A"]);
    expect((await fetch(`http://127.0.0.1:${port}/api/clarify`, { method: "POST", headers, body: JSON.stringify({ id: "q1", answers: { q0: "Ann" } }) })).status).toBe(200);
    expect(clarified).toEqual(["q1"]);
    const page = await (await fetch(`http://127.0.0.1:${port}/api/page?id=11111111-1111-1111-1111-111111111111`, { headers: { authorization: `Bearer ${token}` } })).json() as { page: { title: string } };
    expect(page.page.title).toBe("Compare");
    const share = await fetch(`http://127.0.0.1:${port}/p/11111111-1111-1111-1111-111111111111`);
    expect(share.status).toBe(200);
    expect(await share.text()).toContain("Compare");
    await companion.shutdown();
  });
});
