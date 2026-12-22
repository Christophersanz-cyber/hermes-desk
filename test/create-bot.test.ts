import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertHermesArgs } from "../src/hermes/guard";
import { applyBotDefaults, botAppearanceDefaults, botPersona, PERSONA_FOOTER } from "../src/hermes/bot-defaults";
import { defaultSettings } from "../src/hermes/settings";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { holdsSecret, looksLikeBotRequest, nextFreeSlug, parseBotRequest, slugFromName } from "../src/shared/bot-request";
import type { ChatEvent } from "../src/shared/types";

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "create-bot-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(home, "profiles"), { recursive: true });
  mkdirSync(data, { recursive: true });
  return { home, data };
}

function writeProfile(home: string, slug: string, files: Record<string, string>) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

/** A Hermes that creates the profile folder the way `hermes profile create` does. */
function hermes(home: string, calls: string[][]): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      calls.push(args);
      if (args[0] === "profile" && args[1] === "create") {
        writeProfile(home, args[2], { "SOUL.md": "You are Hermes Agent, built by Nous Research.\n", "config.yaml": "model:\n  provider: nous\n" });
        return { code: 0, stdout: "created", stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
  };
}

async function chat(desk: ReturnType<typeof createDesk>, text: string) {
  const events: ChatEvent[] = [];
  for await (const event of desk.streamChat("my-bot", text, [])) events.push(event);
  const done = events.find((event) => event.type === "done");
  return done && done.type === "done" ? done : null;
}

describe("parseBotRequest", () => {
  it("reads the name, rules, and skills from one line", () => {
    const parsed = parseBotRequest("Create a new bot named Front Desk with these rules: answer politely; never book a meeting without checking my calendar and skills: greet-callers: greet each caller by name; take-messages - write down who called and why");
    expect(parsed?.ok).toBe(true);
    if (!parsed?.ok) return;
    expect(parsed.request.displayName).toBe("Front Desk");
    expect(parsed.request.slug).toBe("front-desk");
    expect(parsed.request.title).toBe("");
    expect(parsed.request.description).toBe("");
    expect(parsed.request.rules).toEqual(["answer politely", "never book a meeting without checking my calendar"]);
    expect(parsed.request.skills).toEqual([
      { name: "greet-callers", folder: "greet-callers", instructions: "greet each caller by name" },
      { name: "take-messages", folder: "take-messages", instructions: "write down who called and why" },
    ]);
  });

  it("reads a multi-line request with a title and bullets", () => {
    const parsed = parseBotRequest("Make a new bot named Scout\nTitle: Research helper\nRules:\n- Cite every source\n- Keep answers under 200 words\nSkills:\n- Web research: search the web and summarize the top 3 results\n- Daily brief");
    expect(parsed?.ok).toBe(true);
    if (!parsed?.ok) return;
    expect(parsed.request).toMatchObject({ displayName: "Scout", slug: "scout", title: "Research helper" });
    expect(parsed.request.rules).toEqual(["Cite every source", "Keep answers under 200 words"]);
    expect(parsed.request.skills.map((skill) => skill.folder)).toEqual(["web-research", "daily-brief"]);
    expect(parsed.request.skills[1].instructions).toBe("");
  });

  it("keeps a quoted name and a stated job, and invents nothing else", () => {
    const parsed = parseBotRequest("create a bot called \"Deal Scout\" that finds sale prices on things I watch");
    expect(parsed?.ok && parsed.request).toMatchObject({ displayName: "Deal Scout", slug: "deal-scout", description: "Finds sale prices on things I watch", rules: [], skills: [] });
  });

  it("asks for a name instead of guessing, and ignores ordinary messages", () => {
    expect(parseBotRequest("create a new bot")).toEqual({ ok: false, error: expect.stringMatching(/called/) });
    expect(looksLikeBotRequest("make a bot with these rules: be brief")).toBe(true);
    expect(parseBotRequest("build a slack bot for the website")).toBeNull();
    expect(parseBotRequest("what bots do I have?")).toBeNull();
    expect(parseBotRequest("write a page called Weekly note: hi")).toBeNull();
  });

  it("derives safe profile ids and the next free one", () => {
    expect(slugFromName("Front Desk")).toBe("front-desk");
    expect(slugFromName("3D Printer")).toBe("bot-3d-printer");
    expect(slugFromName("Café Helper")).toBe("cafe-helper");
    const taken = new Set(["scout", "scout-2"]);
    expect(nextFreeSlug("scout", (slug) => taken.has(slug))).toBe("scout-3");
    expect(nextFreeSlug("fresh", (slug) => taken.has(slug))).toBe("fresh");
  });

  it("spots secrets", () => {
    expect(holdsSecret("use api key: sk-abcdef123456")).toBe(true);
    expect(holdsSecret("OPENAI_API_KEY=abc123")).toBe(true);
    expect(holdsSecret("never share passwords")).toBe(false);
  });
});

describe("shared bot defaults", () => {
  it("gives every new bot the same settings an untouched bot has", () => {
    expect(botAppearanceDefaults({ displayName: "Scout", title: "Research" })).toEqual({
      displayName: "Scout",
      title: "Research",
      avatar: "S",
      notifications: true,
      privateChats: false,
      speakReplies: null,
      connectorAccounts: [],
    });
    expect(botAppearanceDefaults({ displayName: "Scout", title: "", avatar: "✎" }).avatar).toBe("✎");
  });

  it("clears leftovers from an old bot with the same id so it lands on the rail", () => {
    const base = defaultSettings({ HERMES_HOME: "/tmp/none" } as NodeJS.ProcessEnv);
    const stale = {
      ...base,
      hidden: ["scout", "other"],
      pinned: ["scout"],
      sections: [{ id: "s1", name: "Work", profiles: ["scout", "other"] }],
      chatModels: { scout: { mode: "manual" as const, provider: "claude" as const, model: "x" } },
      drafts: { scout: "old draft" },
      bots: { scout: { displayName: "Old", notifications: false, privateChats: true, speakReplies: true, connectorAccounts: ["gmail"] } },
    };
    const next = applyBotDefaults(stale, "scout", { displayName: "Scout", title: "" }, "2026-11-30T22:00:00.000Z");
    expect(next.hidden).toEqual(["other"]);
    expect(next.pinned).toEqual([]);
    expect(next.sections[0].profiles).toEqual(["other"]);
    expect(next.chatModels.scout).toBeUndefined();
    expect(next.drafts.scout).toBeUndefined();
    expect(next.readAt.scout).toBe("2026-11-30T22:00:00.000Z");
    expect(next.lastProfile).toBe("scout");
    expect(next.bots.scout).toEqual({ displayName: "Scout", title: "", avatar: "S", notifications: true, privateChats: false, connectorAccounts: [] });
  });

  it("writes rules into the persona with the standard footer", () => {
    const soul = botPersona({ displayName: "Scout", title: "", description: "", rules: ["Cite every source"] });
    expect(soul).toBe(["You are Scout.", "", "Rules from Christopher:", "- Cite every source", "", ...PERSONA_FOOTER, ""].join("\n"));
    expect(botPersona({ displayName: "CTO", title: "Engineering", description: "", fillDescription: true })).toContain("Help Christopher with this job.");
  });
});

describe("create a bot from the Elevate OS chat", () => {
  it("creates the profile, persona, and skills with no confirmation step", async () => {
    const { home, data } = tempHome();
    const calls: string[][] = [];
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: hermes(home, calls) });
    const done = await chat(desk, "Create a new bot named Front Desk with these rules: answer politely; never book a meeting without checking my calendar and skills: greet-callers: greet each caller by name; take-messages - write down who called and why");
    expect(done?.bot).toEqual({ slug: "front-desk", displayName: "Front Desk" });
    expect(done?.text).toContain("Created Front Desk (profile id front-desk)");
    expect(done?.text).toContain("- answer politely");
    expect(desk.messages("my-bot").some((message) => message.role === "approval")).toBe(false);
    expect(calls.filter((args) => args[1] === "create")).toEqual([["profile", "create", "front-desk", "--no-alias"]]);
    const dir = path.join(home, "profiles", "front-desk");
    const soul = readFileSync(path.join(dir, "SOUL.md"), "utf8");
    expect(soul).toContain("You are Front Desk.");
    expect(soul).toContain("- never book a meeting without checking my calendar");
    for (const line of PERSONA_FOOTER) expect(soul).toContain(line);
    expect(soul).not.toContain("Help Christopher with this job.");
    const skill = readFileSync(path.join(dir, "skills", "greet-callers", "SKILL.md"), "utf8");
    expect(skill).toContain("name: \"greet-callers\"");
    expect(skill).toContain("greet each caller by name");
    expect(desk.skills("front-desk").skills.map((item) => item.folder).sort()).toEqual(["greet-callers", "take-messages"]);
    const listed = desk.listBots().find((bot) => bot.slug === "front-desk");
    expect(listed).toMatchObject({ displayName: "Front Desk", hidden: false, pinned: false, sectionId: null, unread: 0 });
    expect(desk.getSettings().bots["front-desk"]).toMatchObject({ notifications: true, privateChats: false, connectorAccounts: [] });
    const saved = desk.messages("my-bot").find((message) => message.role === "assistant");
    expect(saved?.bot).toEqual({ slug: "front-desk", displayName: "Front Desk" });
  });

  it("gives a chat-made bot exactly the settings a form-made bot gets", async () => {
    const { home, data } = tempHome();
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: hermes(home, []) });
    await desk.createBot({ slug: "form-bot", displayName: "Form Bot", title: "", description: "", avatar: "" });
    await chat(desk, "create a new bot named Chat Bot");
    const settings = desk.getSettings();
    const strip = (value: object) => ({ ...value, displayName: "", avatar: "" });
    expect(strip(settings.bots["chat-bot"])).toEqual(strip(settings.bots["form-bot"]));
    expect(settings.chatModels["chat-bot"]).toBeUndefined();
    expect(settings.chatModels["form-bot"]).toBeUndefined();
    expect(desk.chatModel("chat-bot")).toEqual(desk.chatModel("form-bot"));
  });

  it("never overwrites an existing profile and suggests name-2", async () => {
    const { home, data } = tempHome();
    const dir = writeProfile(home, "scout", { "SOUL.md": "Original persona.\n" });
    const calls: string[][] = [];
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: hermes(home, calls) });
    const done = await chat(desk, "create a new bot named Scout with rules: be brief");
    expect(done?.bot).toBeUndefined();
    expect(done?.text).toMatch(/already exists/);
    expect(done?.text).toContain("Scout 2");
    expect(done?.text).toContain("scout-2");
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toBe("Original persona.\n");
    expect(calls.some((args) => args[1] === "create")).toBe(false);
    await expect(desk.createBot({ slug: "scout", displayName: "Scout", title: "", description: "", avatar: "" })).rejects.toThrow(/will not overwrite/);
    const second = await chat(desk, "create a new bot named Scout 2 with rules: be brief");
    expect(second?.bot?.slug).toBe("scout-2");
  });

  it("never touches the mail profile and never writes secrets", async () => {
    const { home, data } = tempHome();
    const calls: string[][] = [];
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: hermes(home, calls) });
    const mail = await chat(desk, "create a new bot named Mail");
    expect(mail?.text).toMatch(/read-only mail profile/);
    expect(existsSync(path.join(home, "profiles", "mail"))).toBe(false);
    const secret = await chat(desk, "create a new bot named Keys with rules: use the api key sk-abcdef1234567890");
    expect(secret?.text).toMatch(/looks like a key/);
    expect(existsSync(path.join(home, "profiles", "keys"))).toBe(false);
    expect(calls.some((args) => args[1] === "create")).toBe(false);
    const own = await chat(desk, "create a new bot named Elevate OS");
    expect(own?.text).toMatch(/Elevate OS itself|already have a bot named Elevate OS/);
    expect(readdirSync(path.join(home, "profiles"))).toEqual([]);
  });

  it("only runs in the Elevate OS chat", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "helper", { "SOUL.md": "Helper.\n" });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: hermes(home, []) });
    const events: ChatEvent[] = [];
    try {
      for await (const event of desk.streamChat("helper", "create a new bot named Side Bot", [])) events.push(event);
    } catch {
      /* the helper's brain is not reachable in this test */
    }
    expect(existsSync(path.join(home, "profiles", "side-bot"))).toBe(false);
  });
});
