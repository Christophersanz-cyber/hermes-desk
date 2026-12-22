import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { assertHermesArgs } from "../src/hermes/guard";
import { saveMessages } from "../src/hermes/messages";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { closeFromDescribe, connectWebSocket, interruptFromDescribe } from "../src/hermes/gateway";
import { AUDIO_RULE } from "../src/hermes/voice-rule";
import { accentAllowed } from "../src/hermes/settings";
import { validateSkillMarkdown } from "../src/hermes/frontmatter";

const servers: WebSocketServer[] = [];

afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-desk-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(home, { recursive: true });
  mkdirSync(data, { recursive: true });
  return { root, home, data };
}

function writeProfile(home: string, slug: string, files: Record<string, string>) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(dir, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
  return dir;
}

function scripted(handler: (args: string[]) => { code?: number; stdout?: string; stderr?: string }): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      const result = handler(args);
      return { code: result.code ?? 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    },
  };
}

describe("command guard", () => {
  it("rejects gateway start, update, and mail profile creation", () => {
    expect(() => assertHermesArgs(["gateway", "start"])).not.toThrow();
    expect(() => assertHermesArgs(["gateway", "start", "--force"])).toThrow(/will not start/);
    expect(() => assertHermesArgs(["gateway", "stop"])).toThrow(/will not start or stop/);
    expect(() => assertHermesArgs(["gateway", "attach", "--json", "--start"])).toThrow(/will not start/);
    expect(() => assertHermesArgs(["update"])).toThrow(/will not update/);
    expect(() => assertHermesArgs(["profile", "create", "mail"])).toThrow(/mail profile/);
    expect(() => assertHermesArgs(["profile", "delete", "front-desk"])).toThrow(/not available/);
    expect(() => assertHermesArgs(["-p", "mail", "cron", "remove", "job"])).toThrow(/not available/);
    expect(() => assertHermesArgs(["-p", "front-desk", "config", "set", "model.provider", "xai"])).toThrow(/Nous or ChatGPT/);
    expect(() => assertHermesArgs(["-p", "front-desk", "config", "set", "model.provider", "ollama"])).not.toThrow();
    expect(() => assertHermesArgs(["-p", "front-desk", "config", "set", "model.base_url", "http://127.0.0.1:11434/v1"])).not.toThrow();
    expect(() => assertHermesArgs(["-p", "front-desk", "config", "set", "model.base_url", "http://example.com/v1"])).toThrow(/local Ollama/);
    expect(() => assertHermesArgs(["-p", "mail", "config", "set", "model.provider", "ollama"])).toThrow(/read-only/);
    expect(() => assertHermesArgs(["gateway", "attach", "--json"])).not.toThrow();
    expect(() => assertHermesArgs(["-p", "front-desk", "cron", "list", "--json"])).not.toThrow();
    expect(() => assertHermesArgs(["update", "-V"])).toThrow(/will not update/);
    expect(() => assertHermesArgs(["--version"])).not.toThrow();
    expect(() => assertHermesArgs(["-p", "mail", "config", "set", "model.provider", "nous"])).toThrow(/read-only/);
    expect(() => assertHermesArgs(["-p", "mail", "cron", "pause", "job"])).toThrow(/read-only/);
    expect(() => assertHermesArgs(["cron", "pause", "job"])).toThrow(/needs -p/);
    expect(() => assertHermesArgs(["config", "set", "model.provider", "nous"])).toThrow(/needs -p/);
    expect(() => assertHermesArgs(["profile", "describe", "front-desk", "--text", "hi"])).toThrow(/needs -p/);
    expect(() => assertHermesArgs(["-p", "front-desk", "profile", "describe", "front-desk", "--text", "hi"])).not.toThrow();
    expect(() => assertHermesArgs(["--name", "update"])).toThrow(/not used/);
  });
});

describe("profiles, cron, and settings", () => {
  it("lists real profile directories and persists settings", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "default", { "SOUL.md": "Default soul\n", "config.yaml": "model:\n  provider: nous\n  default: nous-primary\n" });
    writeProfile(home, "front-desk", { "profile.yaml": "description: Drafts replies\n", "SOUL.md": "Front\n" });
    writeProfile(home, "mail", { "SOUL.md": "Mail soul\n", "config.yaml": "model:\n  provider: nous\n" });
    const calls: string[][] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") },
      runner: scripted((args) => {
        calls.push(args);
        if (args[0] === "usage") return { code: 2, stderr: "usage is not available" };
        if (args.includes("cron") && args.includes("--json")) {
          return { stdout: JSON.stringify({ jobs: [{ id: "brief1", name: "Weekday brief", schedule: "0 8 * * 1-5", paused: false }] }) };
        }
        if (args.includes("runs")) return { stdout: JSON.stringify({ runs: [{ id: "r1", job_id: "brief1", status: "ok", summary: "wrote the brief" }] }) };
        if (args[0] === "--version") return { stdout: "Hermes 0.23.1\n" };
        if (args[0] === "status") return { stdout: "Model: nous-primary\nProviders: nous\n" };
        if (args[0] === "gateway") return { stdout: JSON.stringify({ url: "ws://127.0.0.1:9/api/ws", protocols: ["hermes-gateway-v1"] }) };
        return { stdout: "" };
      }),
    });
    const bots = desk.listBots();
    expect(bots.map((bot) => bot.slug).sort()).toEqual(["default", "front-desk", "mail", "my-bot"]);
    expect(bots.find((bot) => bot.slug === "mail")?.protected).toBe(true);
    expect(bots.find((bot) => bot.slug === "front-desk")?.description).toBe("Drafts replies");
    expect(bots.find((bot) => bot.slug === "default")?.provider).toBe("nous");

    const cron = await desk.cron("front-desk");
    expect(cron.ok).toBe(true);
    expect(cron.jobs[0]?.id).toBe("brief1");
    expect(cron.runs[0]?.detail).toContain("brief");
    await expect(desk.setCronPaused("mail", "brief1", true)).rejects.toThrow(/read-only/);
    expect(calls.some((args) => args.includes("pause"))).toBe(false);

    desk.updateSettings({ theme: "light", pinned: ["front-desk"], drafts: { "front-desk": "hold this" } });
    const again = createDesk({ dataDir: data, env: { HERMES_HOME: home, HERMES_BIN: "hermes" } });
    expect(again.getSettings().theme).toBe("light");
    expect(again.getSettings().pinned).toEqual(["front-desk"]);
    expect(again.getSettings().drafts["front-desk"]).toBe("hold this");
    expect(accentAllowed("#5c6370")).toBe(false);
    expect(() => desk.updateSettings({ accent: "#5c6370" })).toThrow(/faint/);

    const usage = await desk.usage();
    expect(usage.available).toBe(false);
    expect(usage.inputTokens).toBeNull();
    expect(usage.totalTokens).toBeNull();
  });

  it("creates a profile through Hermes and does not touch mail", async () => {
    const { home, data } = tempHome();
    mkdirSync(path.join(home, "profiles"), { recursive: true });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        if (args[0] === "profile" && args[1] === "create") {
          writeProfile(home, args[2], { "SOUL.md": "You are Hermes Agent, built by Nous Research.\n", "profile.yaml": "description: New\n" });
          return { stdout: "created" };
        }
        return { stdout: "" };
      }),
    });
    await expect(desk.createBot({
      slug: "mail",
      displayName: "Mail",
      title: "Mail",
      description: "no",
      avatar: "✉",
    })).rejects.toThrow(/read-only|mail profile/);
    const slug = await desk.createBot({
      slug: "cto",
      displayName: "CTO",
      title: "Engineering",
      description: "Drafts engineering notes.",
      avatar: "✎",
    });
    expect(slug).toBe("cto");
    const soul = readFileSync(path.join(home, "profiles", "cto", "SOUL.md"), "utf8");
    expect(soul).toContain("You are CTO");
    expect(soul.startsWith("You are Hermes Agent")).toBe(false);
  });
});

describe("skills", () => {
  it("edits, validates, backs up, disables, and trashes a skill", () => {
    const { home, data } = tempHome();
    const dir = writeProfile(home, "front-desk", {
      "config.yaml": "skills:\n  disabled: []\n",
      "SOUL.md": "Persona line\n",
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: scripted(() => ({ stdout: "" })) });
    desk.createSkill("front-desk", "filing-notes", "Notes before anything is filed.");
    const skillFile = path.join(dir, "skills", "filing-notes", "SKILL.md");
    expect(existsSync(skillFile)).toBe(true);
    const bad = desk.saveSkill("front-desk", "filing-notes", "# no frontmatter\n");
    expect(bad.ok).toBe(false);
    expect(readFileSync(skillFile, "utf8")).toContain("filing-notes");
    const original = readFileSync(skillFile, "utf8");
    const saved = desk.saveSkill("front-desk", "filing-notes", `${original}\nA second paragraph.\n`);
    expect(saved.ok).toBe(true);
    expect(saved.backups.length).toBeGreaterThan(0);
    const restored = desk.restoreFile("front-desk", path.join("skills", "filing-notes", "SKILL.md"), saved.backups[0].id);
    expect(restored.ok).toBe(true);
    expect(readFileSync(skillFile, "utf8")).toBe(original.endsWith("\n") ? original : `${original}\n`);
    desk.createHelper("front-desk", "filing-notes", "references/notes.md", "Helper note\n");
    expect(existsSync(path.join(dir, "skills", "filing-notes", "references", "notes.md"))).toBe(true);
    desk.setSkillEnabled("front-desk", "filing-notes", false);
    const disabled = readFileSync(path.join(dir, "config.yaml"), "utf8");
    expect(disabled).toContain("filing-notes");
    expect(desk.skills("front-desk").skills[0]?.enabled).toBe(false);
    desk.renameSkill("front-desk", "filing-notes", "desk-notes");
    expect(existsSync(path.join(dir, "skills", "desk-notes", "SKILL.md"))).toBe(true);
    expect(existsSync(skillFile)).toBe(false);
    const trashed = desk.removeSkill("front-desk", "desk-notes");
    expect(trashed.startsWith(path.join(home, ".trash"))).toBe(true);
    expect(existsSync(path.join(trashed, "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(dir, "skills", "desk-notes"))).toBe(false);
    const persona = desk.savePersona("front-desk", "A clear persona.\n");
    expect(persona.ok).toBe(true);
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toContain("clear persona");
  });

  it("lets mail memory and skill files change while jobs, persona, and model stay locked", () => {
    const { home, data } = tempHome();
    const dir = writeProfile(home, "mail", {
      "SOUL.md": "Do not touch.\n",
      "config.yaml": "skills:\n  disabled: []\n",
      "skills/outlook-filing/SKILL.md": "---\nname: outlook-filing\ndescription: Files Outlook mail.\n---\n\n# Filing\n",
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: scripted(() => ({ stdout: "" })) });
    const listed = desk.skills("mail");
    expect(listed.protected).toBe(true);
    expect(listed.skills[0]?.name).toBe("outlook-filing");
    const before = readFileSync(path.join(dir, "skills", "outlook-filing", "SKILL.md"), "utf8");
    const saved = desk.saveSkill("mail", "outlook-filing", `${before}\nPending stays in Pending.\n`);
    expect(saved.ok).toBe(true);
    expect(readFileSync(path.join(dir, "skills", "outlook-filing", "SKILL.md"), "utf8")).toContain("Pending stays in Pending");
    desk.createSkill("mail", "standing-rules", "Standing rules for filing.");
    expect(existsSync(path.join(dir, "skills", "standing-rules", "SKILL.md"))).toBe(true);
    desk.createHelper("mail", "outlook-filing", "references/pending.md", "Pending stays in Pending.\n");
    expect(existsSync(path.join(dir, "skills", "outlook-filing", "references", "pending.md"))).toBe(true);
    expect(() => desk.removeSkill("mail", "outlook-filing")).toThrow(/read-only/);
    expect(() => desk.setSkillEnabled("mail", "outlook-filing", false)).toThrow(/read-only/);
    expect(() => desk.renameSkill("mail", "outlook-filing", "renamed")).toThrow(/read-only/);
    expect(desk.savePersona("mail", "changed").ok).toBe(false);
    expect(readFileSync(path.join(dir, "SOUL.md"), "utf8")).toBe("Do not touch.\n");
    expect(readdirSync(path.join(dir, "skills")).sort()).toEqual(["outlook-filing", "standing-rules"]);
  });

  it("rejects a skill with no description", () => {
    const check = validateSkillMarkdown("---\nname: notes\n---\n\n# Notes\n");
    expect(check.ok).toBe(false);
    expect(check.errors.join(" ")).toMatch(/description/);
  });
});

describe("chat stream", () => {
  it("sends a prompt and streams the gateway reply without logging the ticket", async () => {
    const ticket = "hermes-gateway-ticket.SUPERSECRETTOKEN";
    const logs: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    const seen: string[] = [];
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const text = String(raw);
        seen.push(text);
        const msg = JSON.parse(text) as { id?: string; method?: string };
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { capabilities: [], methods: [] } }));
          return;
        }
        if (msg.method === "session.create") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-1" } }));
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", payload: { text: "Hello" } } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", payload: { text: "Hello from Hermes" } } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Hello from Hermes" } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      connect: connectWebSocket,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return {
            stdout: JSON.stringify({
              url: `ws://127.0.0.1:${address.port}/api/ws`,
              protocols: ["hermes-gateway-v1", ticket],
            }),
          };
        }
        return { stdout: "" };
      }),
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "Ping", [])) events.push(event);
    console.log = original;
    expect(events.some((event) => event.type === "done" && event.text === "Hello from Hermes")).toBe(true);
    const frames = seen.map((line) => JSON.parse(line) as { method?: string; params?: Record<string, unknown> });
    const created = frames.find((frame) => frame.method === "session.create");
    const submitted = frames.find((frame) => frame.method === "prompt.submit");
    expect(created?.params).toEqual({
      source: "gui",
      request_id: expect.any(String),
      profile: "front-desk",
    });
    expect(submitted?.params).toEqual({
      session_id: "sess-1",
      text: "Ping\n\n" + AUDIO_RULE,
      submission_id: expect.any(String),
    });
    expect(JSON.stringify(frames)).not.toContain("desktop");
    expect(JSON.stringify(frames)).not.toContain("input_id");
    expect(JSON.stringify(frames)).not.toContain("speak");
    expect(desk.messages("front-desk").map((message) => message.role)).toEqual(["user", "assistant"]);
    const blob = JSON.stringify(events) + logs.join("\n");
    expect(blob).not.toContain("SUPERSECRETTOKEN");
    http.close();
  });

  it("falls back to ChatGPT when the primary model rejects a parameter", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    const creates: Record<string, unknown>[] = [];
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { id?: string; method?: string; params?: Record<string, unknown> };
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
          return;
        }
        if (msg.method === "session.create") {
          creates.push(msg.params || {});
          if (!msg.params?.provider) {
            socket.send(JSON.stringify({
              jsonrpc: "2.0",
              id: msg.id,
              error: { code: -32602, message: "invalid_params", data: { message: "Nous rejected model." } },
            }));
            return;
          }
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-fallback" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "I can help with your Hermes profiles." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      connect: connectWebSocket,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
        }
        return { stdout: "" };
      }),
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "what can you do for me?", [])) events.push(event);
    expect(creates[0]).toMatchObject({ source: "gui", profile: "front-desk" });
    expect(creates[0]).not.toHaveProperty("provider");
    expect(creates[1]).toMatchObject({ source: "gui", provider: "openai-codex", profile: "front-desk" });
    expect(events.some((event) => event.type === "done" && event.text === "I can help with your Hermes profiles.")).toBe(true);
    expect(events.some((event) => event.type === "error")).toBe(false);
    const texts = desk.messages("front-desk").map((message) => message.text);
    expect(texts).not.toContain("invalid_params");
    expect(desk.messages("front-desk").map((message) => message.role)).toEqual(["user", "assistant"]);
    http.close();
  });

  it("starts a down gateway without using --start", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const calls: string[][] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        calls.push(args);
        return { code: 1, stderr: "gateway: not_running" };
      }),
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "Hello", [])) events.push(event);
    expect(events.at(-1)?.type).toBe("error");
    expect(events.at(-1) && events.at(-1)?.type === "error" ? events.at(-1) : null);
    const error = events.find((event) => event.type === "error");
    expect(error && error.type === "error" ? error.text : "").toMatch(/not_running|gateway/i);
    expect(calls.some((args) => args.includes("--start"))).toBe(false);
    expect(calls.some((args) => args[0] === "gateway" && args[1] === "start")).toBe(true);
    expect(desk.messages("front-desk").some((message) => message.role === "error")).toBe(true);
    expect(desk.messages("front-desk").some((message) => message.text.trim() === "invalid_params")).toBe(false);
  });

  it("denies approvals for the mail profile", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    const replies: string[] = [];
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const text = String(raw);
        const msg = JSON.parse(text) as { id?: string; method?: string; result?: { choice?: string } };
        if (msg.result?.choice) {
          replies.push(msg.result.choice);
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "stopped" } } }));
          return;
        }
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: ["session.interrupt"] } }));
          return;
        }
        if (msg.method === "session.create") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-mail" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: "9", method: "approval.request", params: { command: "send mail" } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "mail", { "SOUL.md": "Mail\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      connect: connectWebSocket,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
        }
        return { stdout: "" };
      }),
    });
    const events = [];
    for await (const event of desk.streamChat("mail", "File it", [], null, "req-1")) events.push(event);
    expect(replies).toEqual(["deny"]);
    expect(events.some((event) => event.type === "approval")).toBe(false);
    expect(desk.messages("mail").some((message) => message.role === "approval" && message.approvalState === "deny")).toBe(true);
    http.close();
  });
});

describe("skill paths, backups, and settings paths", () => {
  it("rejects empty skill folders and symlink escapes", () => {
    const { root, home, data } = tempHome();
    const dir = writeProfile(home, "front-desk", {
      "SOUL.md": "Hi\n",
      "config.yaml": "# keep me\nmodel:\n  provider: nous\nskills:\n  disabled: []\n",
      "skills/desk-notes/SKILL.md": "---\nname: desk-notes\ndescription: Notes.\n---\n\n# Notes\n",
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: scripted(() => ({ stdout: "" })) });
    expect(() => desk.removeSkill("front-desk", "")).toThrow(/folder/);
    expect(() => desk.removeSkill("front-desk", ".")).toThrow(/folder/);
    expect(() => desk.renameSkill("front-desk", "desk-notes", "..")).toThrow(/folder/);
    const outside = path.join(root, "outside");
    mkdirSync(outside);
    writeFileSync(path.join(outside, "SKILL.md"), "---\nname: escape\ndescription: no\n---\n\n# X\n");
    symlinkSync(outside, path.join(dir, "skills", "escape"));
    expect(() => desk.removeSkill("front-desk", "escape")).toThrow(/outside/);
    expect(existsSync(path.join(outside, "SKILL.md"))).toBe(true);
  });

  it("keeps config comments and refuses a backup outside the file", () => {
    const { home, data } = tempHome();
    const dir = writeProfile(home, "front-desk", {
      "SOUL.md": "Hi\n",
      "config.yaml": "# keep me\nmodel:\n  provider: nous\nskills:\n  disabled: []\n",
      "skills/desk-notes/SKILL.md": "---\nname: desk-notes\ndescription: Notes.\n---\n\n# Notes\n",
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: scripted(() => ({ stdout: "" })) });
    desk.setSkillEnabled("front-desk", "desk-notes", false);
    const config = readFileSync(path.join(dir, "config.yaml"), "utf8");
    expect(config).toContain("# keep me");
    expect(config).toContain("desk-notes");
    expect(desk.restoreFile("front-desk", ".env", path.join(dir, "config.yaml")).ok).toBe(false);
    expect(existsSync(path.join(dir, ".env"))).toBe(false);
    expect(desk.restoreFile("front-desk", "SOUL.md", path.join(dir, "SOUL.md")).ok).toBe(false);
  });

  it("rejects schedules that look like flags and ignores path patches", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const calls: string[][] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "hermes") },
      runner: scripted((args) => {
        calls.push(args);
        return { stdout: "" };
      }),
    });
    const before = desk.getSettings().hermesBin;
    desk.updateSettings({ hermesBin: "/tmp/hermes.exe" });
    expect(desk.getSettings().hermesBin).toBe(before);
    await expect(desk.createCron("front-desk", { name: "brief", schedule: "- * * * *", prompt: "run" })).rejects.toThrow(/schedule/);
    expect(calls.some((args) => args.includes("create"))).toBe(false);
    expect(interruptFromDescribe({ methods: ["session.interrupt"] })).toBe("session.interrupt");
    expect(interruptFromDescribe({ capabilities: ["other"] })).toBeNull();
    expect(closeFromDescribe({ methods: ["session.close"] })).toBe("session.close");
    expect(closeFromDescribe({ rpcs: ["session.end"] })).toBe("session.end");
    expect(closeFromDescribe({ capabilities: ["other"] })).toBeNull();
  });
});

describe("clear chat", () => {
  it("wipes one bot's messages, stops the reply, and leaves the rest", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Front soul\n", "config.yaml": "model:\n  provider: nous\n" });
    writeProfile(home, "mail", { "SOUL.md": "Mail soul\n" });
    const memoryDir = path.join(home, "profiles", "front-desk", "memories");
    mkdirSync(memoryDir, { recursive: true });
    writeFileSync(path.join(memoryDir, "MEMORY.md"), "keep this memory\n");
    writeFileSync(path.join(data, "orchestrator-memory.json"), "{\"entries\":[{\"id\":\"m\",\"label\":\"note\",\"text\":\"keep\"}]}\n");
    writeFileSync(path.join(data, "kept.txt"), "a file on disk");
    const note = {
      id: "old",
      role: "user" as const,
      text: "older note",
      createdAt: "2026-11-25T00:00:00.000Z",
      parentId: null,
      attachments: [{ name: "kept.txt", path: path.join(data, "kept.txt") }],
      reactions: [],
    };
    saveMessages(data, "front-desk", [note]);
    saveMessages(data, "mail", [{ ...note, id: "mail", text: "mail stays", attachments: [] }]);
    saveMessages(data, "my-bot", [{ ...note, id: "bot", text: "my bot stays until cleared", attachments: [] }]);
    let release: (value: { code: number; stdout: string; stderr: string }) => void = () => undefined;
    const held = new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => { release = resolve; });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, HERMES_BIN: path.join(home, "hermes") },
      runner: {
        async run(args) {
          assertHermesArgs(args);
          if (args.includes("attach")) return held;
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    });
    desk.updateSettings({
      drafts: { "front-desk": "hold this" },
      bots: { "front-desk": { privateChats: true, displayName: "Front Desk" } },
      pinned: ["front-desk"],
    });
    const pending = desk.streamChat("front-desk", "still talking", []).next();
    await Promise.resolve();
    expect(desk.messages("front-desk").some((message) => message.text === "still talking")).toBe(true);
    expect(desk.clearChat("front-desk")).toEqual([]);
    release({ code: 0, stdout: "gateway is not running", stderr: "" });
    await pending;
    expect(desk.messages("front-desk")).toEqual([]);
    expect(desk.messages("mail").map((message) => message.text)).toEqual(["mail stays"]);
    expect(desk.messages("my-bot").map((message) => message.text)).toEqual(["my bot stays until cleared"]);
    expect(desk.clearChat("my-bot")).toEqual([]);
    expect(desk.messages("my-bot")).toEqual([]);
    expect(desk.messages("mail")).toHaveLength(1);
    expect(desk.getSettings().drafts["front-desk"]).toBe("hold this");
    expect(desk.getSettings().bots["front-desk"]).toMatchObject({ privateChats: true, displayName: "Front Desk" });
    expect(desk.getSettings().pinned).toEqual(["front-desk"]);
    expect(readFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "utf8")).toContain("Front soul");
    expect(readFileSync(path.join(memoryDir, "MEMORY.md"), "utf8")).toContain("keep this memory");
    expect(readFileSync(path.join(data, "orchestrator-memory.json"), "utf8")).toContain("keep");
    expect(readFileSync(path.join(data, "kept.txt"), "utf8")).toBe("a file on disk");
    expect(desk.listBots().find((bot) => bot.slug === "front-desk")?.preview).toBe("");
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.preview).toBe("mail stays");
    expect(() => desk.clearChat("missing-bot")).toThrow(/not a Hermes profile/);
  });

  it("clears notification dots and keeps them cleared after a restart", () => {
    const { home, data } = tempHome();
    writeProfile(home, "default", { "SOUL.md": "Default\n" });
    const env = { HERMES_HOME: home, HERMES_BIN: path.join(home, "missing-hermes") };
    const note = {
      id: "a1",
      role: "assistant" as const,
      text: "The notes are ready.",
      createdAt: "2026-11-26T12:00:00.000Z",
      parentId: null,
      attachments: [],
      reactions: [],
    };
    saveMessages(data, "my-bot", [note]);
    saveMessages(data, "default", [note]);
    const desk = createDesk({ dataDir: data, env, runner: scripted(() => ({ stdout: "" })) });
    expect(desk.listBots().filter((bot) => bot.unread > 0).map((bot) => bot.slug).sort()).toEqual(["default", "my-bot"]);
    desk.markAllRead();
    expect(desk.listBots().every((bot) => bot.unread === 0)).toBe(true);
    const restarted = createDesk({ dataDir: data, env, runner: scripted(() => ({ stdout: "" })) });
    expect(restarted.listBots().every((bot) => bot.unread === 0)).toBe(true);
    saveMessages(data, "my-bot", [note, { ...note, id: "a2", createdAt: "2026-11-26T13:00:00.000Z" }]);
    expect(restarted.listBots().find((bot) => bot.slug === "my-bot")?.unread).toBe(1);
    restarted.markRead("my-bot");
    const afterRead = createDesk({ dataDir: data, env, runner: scripted(() => ({ stdout: "" })) });
    expect(afterRead.listBots().every((bot) => bot.unread === 0)).toBe(true);
    expect(afterRead.updateSettings({ headerIcon: "bell" }).headerIcon).toBe("bell");
    expect(createDesk({ dataDir: data, env, runner: scripted(() => ({ stdout: "" })) }).getSettings().headerIcon).toBe("bell");
  });

  it("answers a cloud-agent request on a Hermes bot and on Elevate OS", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const urls: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: () => { throw new Error("gateway should not run"); },
      readCursorKey: async () => "cursor-key",
      cursorFetch: async (url) => {
        urls.push(String(url));
        return new Response(JSON.stringify({
          agents: [{
            id: "bc_abc123",
            name: "Add a README",
            status: "FINISHED",
            summary: "Done",
            source: { repository: "https://github.com/acme/app", ref: "main" },
            target: { branchName: "cursor/add-readme", prUrl: "https://github.com/acme/app/pull/4", url: "https://cursor.com/agents/bc_abc123" },
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "list my cursor cloud agents", [])) events.push(event);
    const done = events.find((event) => event.type === "done");
    expect(done && done.type === "done" ? done.text : "").toContain("FINISHED");
    expect(done && done.type === "done" ? done.text : "").toContain("cursor/add-readme");
    expect(done && done.type === "done" ? done.text : "").toContain("https://github.com/acme/app/pull/4");
    expect(urls[0]).toContain("https://api.cursor.com/v0/agents");
    expect(urls.join("\n")).not.toContain("cursor-key");
    const mine = [];
    for await (const event of desk.streamChat("my-bot", "list my cursor cloud agents", [])) mine.push(event);
    expect(mine.some((event) => event.type === "done" && event.text.includes("FINISHED"))).toBe(true);
  });

  it("says Cursor is not connected when the key is missing", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: () => { throw new Error("gateway should not run"); },
      readCursorKey: async () => null,
      cursorFetch: async () => { throw new Error("fetch should not run"); },
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "watch the cloud agent", [])) events.push(event);
    const done = events.find((event) => event.type === "done");
    expect(done && done.type === "done" ? done.text : "").toBe("Cursor is not connected. Add the API key in Settings, Connectors.");
  });

  it("keeps an outgoing email as an editable draft until Send", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: () => { throw new Error("gateway should not run"); },
    });
    const events = [];
    for await (const event of desk.streamChat("front-desk", "send an email to ada@example.com subject Lunch saying I will be late", [])) events.push(event);
    expect(events.some((event) => event.type === "done")).toBe(true);
    const draft = desk.messages("front-desk").find((message) => message.draft);
    expect(draft?.draft).toMatchObject({ recipients: "ada@example.com", subject: "Lunch", state: "pending" });
    expect(draft?.draft?.body).toContain("I will be late");
    const held = await desk.sendOutgoing("front-desk", draft?.id ?? "", { recipients: "ada@example.com", subject: "Lunch", body: "I will be late" });
    expect(held.ok).toBe(false);
    expect(held.message).toMatch(/not connected/i);
    expect(desk.messages("front-desk").find((message) => message.id === draft?.id)?.draft?.state).toBe("pending");
    desk.discardOutgoing("front-desk", draft?.id ?? "");
    expect(desk.messages("front-desk").find((message) => message.id === draft?.id)?.draft?.state).toBe("discarded");
  });

  it("stores a page and a file from chat and does not invent missing text", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: () => { throw new Error("gateway should not run"); },
    });
    const empty = [];
    for await (const event of desk.streamChat("front-desk", "write a page called Weekly note", [])) empty.push(event);
    expect(empty.find((event) => event.type === "done") && (empty.find((event) => event.type === "done") as { text: string }).text).toBe("Add the page text after the title.");
    expect(desk.library("front-desk")).toEqual([]);
    const wrote = [];
    for await (const event of desk.streamChat("front-desk", "write a page called Weekly note: The build is green.", [])) wrote.push(event);
    const done = wrote.find((event) => event.type === "done");
    expect(done && done.type === "done" ? done.text : "").toContain("Weekly note");
    const pages = desk.library("front-desk").filter((item) => item.kind === "page");
    expect(pages).toHaveLength(1);
    expect(desk.page(pages[0].pageId).body).toBe("The build is green.");
    const saved = [];
    for await (const event of desk.streamChat("my-bot", "save a file named notes.txt: Sample line from Elevate OS.", [])) saved.push(event);
    expect(saved.some((event) => event.type === "done" && event.text.includes("notes.txt"))).toBe(true);
    expect(desk.library("my-bot").some((item) => item.kind === "file" && item.name === "notes.txt")).toBe(true);
    expect(desk.messages("front-desk")[0]?.text).toBe("write a page called Weekly note");
  });

  it("keeps one shared memory for every bot and includes it in the Hermes prompt", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    const prompts: string[] = [];
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { id?: string; method?: string; params?: { text?: string } };
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
          return;
        }
        if (msg.method === "session.create") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-shared" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          prompts.push(msg.params?.text ?? "");
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Noted." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Hi\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      connect: connectWebSocket,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
        }
        return { stdout: "" };
      }),
    });
    const fact = desk.addSharedMemory("The office is closed Friday.");
    expect(createDesk({ dataDir: data, env: { HERMES_HOME: home }, runner: scripted(() => ({ stdout: "" })) }).sharedMemories()).toEqual([fact]);
    desk.editSharedMemory(fact.id, "The office is closed Friday and Monday.");
    const events = [];
    for await (const event of desk.streamChat("front-desk", "What day is the office closed?", [])) events.push(event);
    expect(events.some((event) => event.type === "done" && event.text === "Noted.")).toBe(true);
    expect(prompts[0]).toContain("Shared memory, the same for every bot:");
    expect(prompts[0]).toContain("The office is closed Friday and Monday.");
    expect(prompts[0]).toContain("What day is the office closed?");
    expect(desk.messages("front-desk").find((message) => message.role === "user")?.text).toBe("What day is the office closed?");
    desk.removeSharedMemory(fact.id);
    expect(desk.sharedMemories()).toEqual([]);
    http.close();
  });
});
