import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveAvatarFile } from "../src/hermes/avatars";
import { companionAvatar } from "../src/main/mobile-server";
import { cachedKeyPresence, invalidateKeyPresence } from "../src/main/credentials";
import { otherChatDigest } from "../src/hermes/chat-digest";
import { createTtlCache } from "../src/hermes/model-cache";
import { loadMessages, saveMessages } from "../src/hermes/messages";
import { createDesk } from "../src/hermes/service";
import { defaultSettings } from "../src/hermes/settings";
import { recordUsage } from "../src/hermes/usage-log";
import type { DeskMessage, ChatEvent } from "../src/shared/types";
import type { ModelAvailability } from "../src/shared/models";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function row(id: string, text: string, role: DeskMessage["role"] = "user"): DeskMessage {
  return { id, role, text, createdAt: "2026-12-01T00:00:00.000Z", parentId: null, attachments: [], reactions: [] };
}

function oldLoad(file: string): DeskMessage[] {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as DeskMessage[];
  return Array.isArray(parsed) ? parsed : [];
}

const connected: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-4-6"],
  chatgpt: false,
  chatgptModels: [],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
  claudeCli: true,
};

describe("message store cache", () => {
  it("parses once, returns copies, and sees another writer's file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-msg-cache-"));
    const first = row("1", "one");
    saveMessages(dir, "front-desk", [first]);
    const file = path.join(dir, "messages", "front-desk.json");
    expect(readFileSync(file, "utf8")).toBe(`${JSON.stringify([first], null, 2)}\n`);
    expect(oldLoad(file)).toEqual(loadMessages(dir, "front-desk"));
    const loaded = loadMessages(dir, "front-desk");
    loaded.push(row("nope", "nope"));
    loaded[0]!.text = "changed";
    loaded[0]!.reactions.push("👍");
    expect(loadMessages(dir, "front-desk")).toEqual([first]);
    const second = row("2", "from the other build");
    writeFileSync(file, `${JSON.stringify([first, second], null, 2)}\n`);
    const seen = loadMessages(dir, "front-desk");
    expect(seen.map((message) => message.id)).toEqual(["1", "2"]);
    seen.push(row("3", "third"));
    saveMessages(dir, "front-desk", seen);
    expect(oldLoad(file).map((message) => message.id)).toEqual(["1", "2", "3"]);
    expect(loadMessages(dir, "front-desk").map((message) => message.text)).toEqual(["one", "from the other build", "third"]);
  });

  it("reads a pretty-printed 0.11 file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-msg-old-"));
    mkdirSync(path.join(dir, "messages"), { recursive: true });
    const stored = [row("old", "kept")];
    const file = path.join(dir, "messages", "mail.json");
    writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`);
    expect(loadMessages(dir, "mail")).toEqual(stored);
    expect(loadMessages(dir, "mail")[0]).not.toBe(stored[0]);
  });
});

describe("other chat digest cache", () => {
  it("matches today's text and changes when a chat file or privacy changes", () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-digest-cache-"));
    const dir = path.join(data, "messages");
    mkdirSync(dir);
    writeFileSync(path.join(dir, "front-desk.json"), `${JSON.stringify([row("u", "ship the readme")])}\n`);
    writeFileSync(path.join(dir, "mail.json"), `${JSON.stringify([row("u", "secret mailbox note")])}\n`);
    writeFileSync(path.join(dir, "my-bot.json"), `${JSON.stringify([row("a", "orchestrator note", "assistant")])}\n`);
    const settings = defaultSettings();
    const digest = otherChatDigest(data, settings);
    expect(digest).toBe("# front-desk\nuser: ship the readme");
    expect(otherChatDigest(data, settings)).toBe(digest);
    writeFileSync(path.join(dir, "front-desk.json"), `${JSON.stringify([row("u", "ship the readme"), row("u2", "second line")])}\n`);
    expect(otherChatDigest(data, settings)).toBe("# front-desk\nuser: ship the readme\nuser: second line");
    settings.bots = { "front-desk": { privateChats: true } };
    expect(otherChatDigest(data, settings)).toBe("");
  });
});

describe("host availability cache", () => {
  it("keeps one value for 30s, shares an in-flight load, and drops it on invalidate", async () => {
    let now = 1_000;
    const cache = createTtlCache<number>(30_000, () => now);
    let loads = 0;
    expect(await cache.get(async () => { loads += 1; return 1; })).toBe(1);
    expect(await cache.get(async () => { loads += 1; return 2; })).toBe(1);
    expect(loads).toBe(1);
    now = 31_000;
    expect(await cache.get(async () => { loads += 1; return 3; })).toBe(3);
    cache.invalidate();
    expect(await cache.get(async () => { loads += 1; return 4; })).toBe(4);
    expect(loads).toBe(3);

    let release: (value: number) => void = () => undefined;
    const pending = new Promise<number>((resolve) => { release = resolve; });
    const shared = createTtlCache<number>(30_000);
    let flight = 0;
    const first = shared.get(async () => { flight += 1; return pending; });
    const second = shared.get(async () => { flight += 1; return 9; });
    release(7);
    expect(await first).toBe(7);
    expect(await second).toBe(7);
    expect(flight).toBe(1);
  });

  it("calls the injected probe once per desk until settings change", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-avail-"));
    let probes = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: () => {
        probes += 1;
        return gate.then(() => connected);
      },
    });
    const first = desk.modelCatalog();
    const second = desk.modelCatalog();
    release();
    expect((await first).find((group) => group.id === "claude")?.connected).toBe(true);
    await second;
    expect(probes).toBe(1);
    await desk.modelCatalog();
    expect(probes).toBe(1);
    desk.invalidateModelCache();
    await desk.modelCatalog();
    expect(probes).toBe(2);
    desk.updateSettings({ theme: "dark" });
    await desk.modelCatalog();
    expect(probes).toBe(3);
  });

  it("remembers only whether a key is present", async () => {
    invalidateKeyPresence();
    let reads = 0;
    const read = async () => {
      reads += 1;
      return "sk-test-value";
    };
    const first = await cachedKeyPresence("phase1-anthropic", read);
    expect(first.present).toBe(true);
    expect(first.key).toBe("sk-test-value");
    const second = await cachedKeyPresence("phase1-anthropic", read);
    expect(second).toEqual({ present: true, key: "" });
    expect(reads).toBe(1);
    invalidateKeyPresence();
    expect((await cachedKeyPresence("phase1-anthropic", read)).key).toBe("sk-test-value");
    expect(reads).toBe(2);
    expect(await cachedKeyPresence("phase1-empty", async () => "  ")).toEqual({ present: false, key: "" });
    expect(await cachedKeyPresence("phase1-empty", async () => { throw new Error("read again"); })).toEqual({ present: false, key: "" });
    invalidateKeyPresence();
  });
});

describe("bot list and visibility", () => {
  it("does not parse chats to decide visibility and refreshes after a save or a profile change", () => {
    const root = mkdtempSync(path.join(tmpdir(), "mybot-bots-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
    mkdirSync(path.join(home, "profiles", "mail"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "Hi\n");
    writeFileSync(path.join(home, "profiles", "mail", "SOUL.md"), "Mail\n");
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home } });
    expect(desk.botVisible("my-bot")).toEqual({ slug: "my-bot", protected: false });
    expect(desk.botVisible("front-desk")).toEqual({ slug: "front-desk", protected: false });
    expect(desk.botVisible("mail")).toEqual({ slug: "mail", protected: true });
    expect(desk.botVisible("missing")).toBeNull();
    expect(desk.botVisible("../front-desk")).toBeNull();
    const listed = desk.listBots();
    const front = listed.find((bot) => bot.slug === "front-desk");
    expect(front?.preview).toBe("");
    if (front) front.preview = "mutated";
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.preview).toBe("");
    saveMessages(data, "front-desk", [row("1", "hello there", "assistant")]);
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.preview).toBe("hello there");
    mkdirSync(path.join(home, "profiles", "extra"));
    writeFileSync(path.join(home, "profiles", "extra", "SOUL.md"), "Extra\n");
    const profiles = path.join(home, "profiles");
    utimesSync(profiles, new Date(), new Date(Date.now() + 2_000));
    expect(desk.listBots().some((bot) => bot.slug === "extra")).toBe(true);
    expect(desk.botVisible("extra")).toEqual({ slug: "extra", protected: false });
    rmSync(path.join(profiles, "extra"), { recursive: true, force: true });
    utimesSync(profiles, new Date(), new Date(Date.now() + 4_000));
    expect(desk.botVisible("extra")).toBeNull();
    expect(desk.listBots().some((bot) => bot.slug === "extra")).toBe(false);
    desk.updateSettings({ hidden: ["front-desk"] });
    expect(desk.botVisible("front-desk")).toBeNull();
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.hidden).toBe(true);
  });
});

describe("routing uses the user's words", () => {
  it("does not let a shared fact that says private choose Ollama", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-route-"));
    let probes = 0;
    const plan = "{\"steps\":[],\"direct\":\"Four.\"}";
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => {
        probes += 1;
        return connected;
      },
      runCli: async () => ({
        code: 0,
        stdout: JSON.stringify({ type: "result", subtype: "success", result: plan, session_id: "s-1", is_error: false }),
        stderr: "",
      }),
    });
    desk.addSharedMemory(`private search ${"x".repeat(1800)}`);
    const events: ChatEvent[] = [];
    for await (const event of desk.streamChat("my-bot", "what time is it", [])) events.push(event);
    expect(probes).toBe(1);
    const reply = desk.messages("my-bot").filter((message) => message.role === "assistant").at(-1);
    expect(reply?.modelReason).toBe("This looks like a quick question.");
    expect(reply?.text).not.toContain("stays on this computer");
    expect(events.some((event) => event.type === "done" && event.text.includes("stays on this computer"))).toBe(false);

    const local: ChatEvent[] = [];
    for await (const event of desk.streamChat("my-bot", "keep this local please", [])) local.push(event);
    expect(probes).toBe(1);
    const refused = local.find((event) => event.type === "done");
    expect(refused && refused.type === "done" ? refused.text : "").toContain("stays on this computer");

    const repo: ChatEvent[] = [];
    for await (const event of desk.streamChat("my-bot", "my private repo needs a README", [])) repo.push(event);
    expect(probes).toBe(1);
    const readme = desk.messages("my-bot").filter((message) => message.role === "assistant").at(-1);
    expect(readme?.modelReason).not.toBe("This stays on this computer.");
    expect(repo.some((event) => event.type === "done" && event.text.includes("stays on this computer"))).toBe(false);

    for await (const event of desk.streamChat("my-bot", "what time is it", [])) void event;
    expect(probes).toBe(1);
    desk.updateSettings({ theme: "light" });
    for await (const event of desk.streamChat("my-bot", "what time is it", [])) void event;
    expect(probes).toBe(2);
  });
});

describe("usage log timing fields", () => {
  it("adds duration and first token as nulls and keeps an older file readable", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-usage-"));
    const file = path.join(dir, "usage-log.json");
    writeFileSync(file, `${JSON.stringify({
      entries: [{ at: "2026-11-01T00:00:00.000Z", slug: "my-bot", provider: "claude", model: "claude-opus-4-6", requests: 1, inputTokens: 3, outputTokens: 4 }],
    }, null, 2)}\n`);
    recordUsage(dir, {
      at: "2026-12-01T00:00:00.000Z",
      slug: "my-bot",
      provider: "claude",
      model: "claude-opus-4-6",
      requests: 1,
      inputTokens: null,
      outputTokens: null,
      durationMs: 15,
      firstTokenMs: 3,
    });
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { entries: { durationMs: number | null; firstTokenMs: number | null; inputTokens: number | null }[] };
    expect(parsed.entries[0]?.durationMs).toBeNull();
    expect(parsed.entries[0]?.firstTokenMs).toBeNull();
    expect(parsed.entries[0]?.inputTokens).toBe(3);
    expect(parsed.entries[1]?.durationMs).toBe(15);
    expect(parsed.entries[1]?.firstTokenMs).toBe(3);
    recordUsage(dir, {
      at: "2026-12-01T00:00:01.000Z",
      slug: "my-bot",
      provider: "claude",
      model: "claude-opus-4-6",
      requests: 1,
      inputTokens: null,
      outputTokens: null,
      durationMs: -1,
      firstTokenMs: Number.NaN,
    });
    const again = JSON.parse(readFileSync(file, "utf8")) as { entries: { durationMs: number | null; firstTokenMs: number | null }[] };
    expect(again.entries.at(-1)?.durationMs).toBeNull();
    expect(again.entries.at(-1)?.firstTokenMs).toBeNull();
  });
});

describe("avatar data url cache", () => {
  it("reuses a picture until the file changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-avatar-cache-"));
    const relative = "avatars/front-desk.png";
    const saved = saveAvatarFile(dir, "front-desk", { mime: "image/png", base64: PNG.toString("base64") });
    expect(saved).toBe("avatars/front-desk.png");
    const first = await companionAvatar(dir, relative);
    expect(await companionAvatar(dir, relative)).toBe(first);
    expect(first.startsWith("data:image/png;base64,")).toBe(true);
    expect(await companionAvatar(dir, "F")).toBe("F");
    const full = path.join(dir, relative);
    const info = statSync(full);
    writeFileSync(full, Buffer.concat([PNG, Buffer.from("xx")]));
    utimesSync(full, info.atime, new Date(info.mtimeMs + 5_000));
    expect(await companionAvatar(dir, relative)).not.toBe(first);
  });
});
