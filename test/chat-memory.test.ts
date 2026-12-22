import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { otherChatDigest } from "../src/hermes/chat-digest";
import { connectWebSocket, runGatewayTurn } from "../src/hermes/gateway";
import type { Runner } from "../src/hermes/runner";
import { createDesk } from "../src/hermes/service";
import { defaultSettings } from "../src/hermes/settings";
import { readSubscriptionSession, writeSubscriptionSession } from "../src/hermes/subscription-cli";
import { assertHermesArgs } from "../src/hermes/guard";
import type { ChatEvent } from "../src/shared/types";
import type { ModelAvailability } from "../src/shared/models";

const servers: WebSocketServer[] = [];

afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "hermes-memory-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(home, { recursive: true });
  mkdirSync(data, { recursive: true });
  return { root, home, data };
}

function writeProfile(home: string, slug: string) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SOUL.md"), "Hi\n");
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

type Frame = { id?: string; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> };

async function openSocket() {
  const http = createServer();
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const wss = new WebSocketServer({
    server: http,
    handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
  });
  servers.push(wss);
  const frames: Frame[] = [];
  const sessions = new Set<string>();
  let sessionCount = 0;
  const reply = (socket: WebSocket, id: string | undefined, result: Record<string, unknown>) => {
    socket.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
  };
  return {
    port: address.port,
    frames,
    sessions,
    http,
    wss,
    track(socket: WebSocket, raw: unknown) {
      const msg = JSON.parse(String(raw)) as Frame;
      frames.push(msg);
      if (msg.method === "runtime.describe") {
        reply(socket, msg.id, { methods: ["session.resume"] });
        return msg;
      }
      if (msg.method === "session.create") {
        sessionCount += 1;
        const id = `sess-${sessionCount}`;
        sessions.add(id);
        reply(socket, msg.id, { session_id: id });
        return msg;
      }
      if (msg.method === "session.resume") {
        const id = String(msg.params?.session_id || "");
        if (!sessions.has(id)) {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "unknown session" } }));
          return msg;
        }
        reply(socket, msg.id, { session_id: id });
        return msg;
      }
      return msg;
    },
  };
}

function deskOn(home: string, data: string, port: number, extra: Parameters<typeof createDesk>[0] = { dataDir: data }) {
  return createDesk({
    ...extra,
    dataDir: data,
    env: { HERMES_HOME: home, ...(extra.env ?? {}) },
    connect: connectWebSocket,
    runner: extra.runner ?? scripted((args) => {
      if (args.includes("attach")) {
        return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
      }
      return { stdout: "" };
    }),
  });
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function collect(chat: AsyncGenerator<ChatEvent>, onEvent?: (event: ChatEvent) => void) {
  const events: ChatEvent[] = [];
  for await (const event of chat) {
    events.push(event);
    onEvent?.(event);
  }
  return events;
}

const claudeOnly: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5"],
  chatgpt: false,
  chatgptModels: [],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
};

function claudeStream(text: string) {
  return [
    JSON.stringify({ type: "system", subtype: "init", session_id: "session-1234" }),
    JSON.stringify({ type: "result", subtype: "success", result: text, session_id: "session-1234", is_error: false }),
  ].join("\n");
}

describe("Hermes chat memory", () => {
  it("keeps two turns in one gateway session that still has the first sentence", async () => {
    const gateway = await openSocket();
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Noted." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const desk = deskOn(home, data, gateway.port);
    await collect(desk.streamChat("front-desk", "My name is Zed", []));
    await collect(desk.streamChat("front-desk", "What is my name?", []));
    const creates = gateway.frames.filter((frame) => frame.method === "session.create");
    const submits = gateway.frames.filter((frame) => frame.method === "prompt.submit");
    expect(creates).toHaveLength(1);
    expect(submits).toHaveLength(2);
    expect(submits[0]?.params?.session_id).toBe(submits[1]?.params?.session_id);
    expect(String(submits[0]?.params?.text)).toContain("My name is Zed");
    expect(gateway.sessions.has(String(submits[1]?.params?.session_id))).toBe(true);
    expect(desk.messages("front-desk").some((message) => message.text === "Hermes accepted the session.")).toBe(false);
    writeSubscriptionSession(data, "front-desk:claude", "session-1234");
    writeSubscriptionSession(data, "front-desk:chatgpt", "thread-1234");
    writeSubscriptionSession(data, "other:claude", "session-9999");
    desk.clearChat("front-desk");
    expect(readSubscriptionSession(data, "front-desk:claude")).toBeNull();
    expect(readSubscriptionSession(data, "front-desk:chatgpt")).toBeNull();
    expect(readSubscriptionSession(data, "other:claude")).toBe("session-9999");
    await collect(desk.streamChat("front-desk", "Hello again", []));
    expect(gateway.frames.filter((frame) => frame.method === "session.create")).toHaveLength(2);
    gateway.http.close();
  });

  it("interrupts a stopped turn, drops the dead session, and retries on a new one", async () => {
    const gateway = await openSocket();
    let submitted!: () => void;
    const sawSubmit = new Promise<void>((resolve) => { submitted = resolve; });
    let hang = true;
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const parsed = JSON.parse(String(raw)) as Frame;
        if (parsed.method === "runtime.describe") {
          gateway.frames.push(parsed);
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: { methods: ["session.interrupt", "session.close"] } }));
          return;
        }
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          if (hang) {
            hang = false;
            submitted();
            return;
          }
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Hello Zed." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const desk = deskOn(home, data, gateway.port);
    const first = collect(desk.streamChat("front-desk", "My name is Zed", [], null, "req-stop"));
    await sawSubmit;
    desk.stop("front-desk");
    const events = await first;
    expect(events.some((event) => event.type === "error" && event.text === "Stopped.")).toBe(true);
    expect(gateway.frames.some((frame) => frame.method === "session.interrupt" || frame.method === "session.close")).toBe(true);
    expect(JSON.parse(readFileSync(path.join(data, "gateway-sessions.json"), "utf8"))).toEqual({});
    const retry = await collect(desk.streamChat("front-desk", "My name is Zed", [], null, "req-retry"));
    expect(retry.some((event) => event.type === "done" && event.text === "Hello Zed.")).toBe(true);
    expect(gateway.frames.filter((frame) => frame.method === "session.create")).toHaveLength(2);
    expect(gateway.frames.filter((frame) => frame.method === "session.resume")).toHaveLength(0);
    gateway.http.close();
  });

  it("cuts a live stream off only after Hermes goes quiet", async () => {
    const gateway = await openSocket();
    let live: WebSocket | null = null;
    let submitted!: () => void;
    const sawSubmit = new Promise<void>((resolve) => { submitted = resolve; });
    gateway.wss.on("connection", (socket) => {
      live = socket;
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          submitted();
        }
      });
    });
    let failure = "";
    const pending = runGatewayTurn({
      profile: "front-desk",
      text: "Stay with me",
      timeoutMs: 800,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${gateway.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
        }
        return { stdout: "" };
      }),
      connect: connectWebSocket,
      onEvent: () => undefined,
      onApproval: async () => "deny",
      onClarify: async () => ({}),
    }).then(() => {
      failure = "finished";
    }, (error: Error) => {
      failure = error.message;
    });
    await sawSubmit;
    await delay(400);
    live?.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", payload: { text: "Still working" } } }));
    await delay(600);
    expect(failure).toBe("");
    await delay(500);
    await pending;
    expect(failure).toMatch(/did not finish/);
    gateway.http.close();
  });

  it("answers a Hermes clarify question with the user's text", async () => {
    const gateway = await openSocket();
    const replies: Record<string, unknown>[] = [];
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.result) {
          replies.push(msg.result);
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Thanks, Zed." } } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({
            jsonrpc: "2.0",
            id: "srq-1",
            method: "clarify",
            params: { questions: [{ qid: "q0", question: "What should I call you?", choices: [], multi_select: false }] },
          }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const desk = deskOn(home, data, gateway.port);
    const events = await collect(desk.streamChat("front-desk", "Hello", [], null, "req-clarify"), (event) => {
      if (event.type === "clarify") desk.answerClarify(event.id, { q0: "Zed" });
    });
    expect(events.some((event) => event.type === "clarify" && event.prompt === "What should I call you?")).toBe(true);
    expect(events.some((event) => event.type === "approval")).toBe(false);
    expect(replies).toEqual([{ answers: { q0: "Zed" }, outcome: "submitted" }]);
    expect(JSON.stringify(replies)).not.toContain("choice");
    const card = desk.messages("front-desk").find((message) => message.clarify);
    expect(card?.role).toBe("assistant");
    expect(card?.approvalState).toBeUndefined();
    expect(card?.clarify?.answer).toBe("Zed");
    gateway.http.close();
  });

  it("shows Once or Deny for Hermes tool, Nous, and group approvals instead of denying them", async () => {
    const gateway = await openSocket();
    const choices: string[] = [];
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.result?.choice) {
          choices.push(String(msg.result.choice));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Ran it." } } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: "tool-1", method: "approval.request", params: { command: "list files" } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const plan = JSON.stringify({ steps: [{ tool: "hermes", action: "ask", input: "list files" }], direct: "" });
    const desk = deskOn(home, data, gateway.port, {
      dataDir: data,
      modelAvailability: async () => claudeOnly,
      runCli: async (request) => ({
        code: 0,
        stdout: claudeStream(request.input.includes("Write the final answer") ? "I ran it." : plan),
        stderr: "",
      }),
    });
    desk.updateSettings({ brainAccess: "standard" });
    const toolEvents = await collect(desk.streamChat("my-bot", "list files", [], null, "req-tool"), (event) => {
      if (event.type === "approval") desk.answerApproval(event.id, "once");
    });
    expect(toolEvents.some((event) => event.type === "approval")).toBe(true);
    expect(choices[0]).toBe("once");

    desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "nous", model: "nous" } } });
    const nous = deskOn(home, data, gateway.port, {
      dataDir: data,
      modelAvailability: async () => ({ ...claudeOnly, nous: true }),
    });
    nous.updateSettings({ brainAccess: "standard", chatModels: { "front-desk": { mode: "manual", provider: "nous", model: "nous" } } });
    const nousEvents = await collect(nous.streamChat("front-desk", "Check the folder", [], null, "req-nous"), (event) => {
      if (event.type === "approval") nous.answerApproval(event.id, "once");
    });
    expect(nousEvents.some((event) => event.type === "approval")).toBe(true);
    expect(choices.at(-1)).toBe("once");

    const groupDesk = deskOn(home, data, gateway.port);
    groupDesk.updateSettings({ brainAccess: "standard" });
    const group = groupDesk.addGroup("Morning", ["front-desk"]);
    const groupEvents = await collect(groupDesk.streamChat(`group-${group.id}`, "Who is in?", [], null, "req-group"), (event) => {
      if (event.type === "approval") groupDesk.answerApproval(event.id, "once");
    });
    expect(groupEvents.some((event) => event.type === "approval")).toBe(true);
    expect(choices.at(-1)).toBe("once");
    expect(groupDesk.messages(`group-${group.id}`).some((message) => message.role === "approval" && message.approvalState === "once")).toBe(true);
    gateway.http.close();
  });

  it("asks before an Always Ask step and allows only the whole command", async () => {
    const gateway = await openSocket();
    const choices: string[] = [];
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.result?.choice) {
          choices.push(String(msg.result.choice));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Ran it." } } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          const command = String(msg.params?.text || "");
          const asked = command.includes("send the report");
          socket.send(JSON.stringify({
            jsonrpc: "2.0",
            id: "ap-1",
            method: "approval",
            params: { command: asked ? "send the report" : command },
          }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const partial = deskOn(home, data, gateway.port);
    partial.updateSettings({ autoReview: "allow send" });
    const asked = await collect(partial.streamChat("front-desk", "send the report", [], null, "req-part"), (event) => {
      if (event.type === "approval") partial.answerApproval(event.id, "deny");
    });
    expect(asked.some((event) => event.type === "approval")).toBe(true);
    expect(choices).toEqual(["deny"]);

    const exact = deskOn(home, data, gateway.port);
    exact.updateSettings({ autoReview: "allow send the report" });
    const skipped = await collect(exact.streamChat("front-desk", "send the report", [], null, "req-exact"));
    expect(skipped.some((event) => event.type === "approval")).toBe(false);
    expect(choices).toEqual(["deny", "once"]);

    const plan = JSON.stringify({ steps: [{ tool: "hermes", action: "ask", input: "list files" }], direct: "" });
    const asking = deskOn(home, data, gateway.port, {
      dataDir: data,
      modelAvailability: async () => claudeOnly,
      runCli: async (request) => ({
        code: 0,
        stdout: claudeStream(request.input.includes("Write the final answer") ? "I waited." : plan),
        stderr: "",
      }),
    });
    asking.updateSettings({ autoReview: "ask list files" });
    let ran = false;
    const events = await collect(asking.streamChat("my-bot", "please list files", [], null, "req-ask"), (event) => {
      if (event.type === "step" && event.state === "done") ran = true;
      if (event.type === "approval") asking.answerApproval(event.id, "deny");
    });
    expect(events.some((event) => event.type === "approval" && event.text.includes("list files"))).toBe(true);
    expect(events.some((event) => event.type === "step" && event.state === "denied")).toBe(true);
    expect(ran).toBe(false);
    gateway.http.close();
  });

  it("leaves mail out of the cloud digest unless that chat is shared on purpose", () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-digest-"));
    const dir = path.join(data, "messages");
    mkdirSync(dir);
    const row = (role: string, text: string) => ({ id: role, role, text, createdAt: "2026-11-25T00:00:00.000Z", parentId: null, attachments: [], reactions: [] });
    writeFileSync(path.join(dir, "front-desk.json"), JSON.stringify([row("user", "ship the readme")]));
    writeFileSync(path.join(dir, "mail.json"), JSON.stringify([row("user", "secret mailbox note")]));
    const hidden = defaultSettings();
    const digest = otherChatDigest(data, hidden);
    expect(digest).toContain("ship the readme");
    expect(digest).not.toContain("secret mailbox");
    hidden.bots = { mail: { privateChats: false } };
    expect(otherChatDigest(data, hidden)).toContain("secret mailbox");
    hidden.bots = { mail: { privateChats: true } };
    expect(otherChatDigest(data, hidden)).not.toContain("secret mailbox");
  });

  it("sends Ollama and Nous the earlier turns, not only the latest sentence", async () => {
    const bodies: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const target = String(url);
      if (target.endsWith("/api/tags")) {
        return new Response(JSON.stringify({ models: [{ name: "llama3", size: 1 }] }), { status: 200 });
      }
      if (target.endsWith("/api/chat")) {
        bodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ message: { content: "Zed" } }), { status: 200 });
      }
      return new Response("no", { status: 404 });
    };
    try {
      const { home, data } = tempHome();
      writeProfile(home, "front-desk");
      const desk = createDesk({
        dataDir: data,
        env: { HERMES_HOME: home },
        modelAvailability: async () => ({ ...claudeOnly, ollama: true, ollamaModels: ["llama3"] }),
        runner: scripted(() => ({ stdout: "" })),
      });
      desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "ollama", model: "llama3" } } });
      await collect(desk.streamChat("front-desk", "My name is Zed", []));
      await collect(desk.streamChat("front-desk", "What is my name?", []));
      expect(bodies.length).toBeGreaterThanOrEqual(2);
      expect(bodies[1]).toContain("My name is Zed");
      expect(bodies[1]).toContain("Earlier messages:");
    } finally {
      globalThis.fetch = original;
    }

    const gateway = await openSocket();
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Zed" } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "front-desk");
    const nous = deskOn(home, data, gateway.port, {
      dataDir: data,
      modelAvailability: async () => ({ ...claudeOnly, nous: true }),
    });
    nous.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "nous", model: "nous" } } });
    await collect(nous.streamChat("front-desk", "My name is Zed", []));
    await collect(nous.streamChat("front-desk", "What is my name?", []));
    const prompts = gateway.frames.filter((frame) => frame.method === "prompt.submit").map((frame) => String(frame.params?.text ?? ""));
    expect(prompts).toHaveLength(2);
    // The second turn resumes the Hermes session that already holds "My name is Zed", and does not
    // paste the recap into it again (that grew the session on every message).
    expect(gateway.frames.some((frame) => frame.method === "session.resume")).toBe(true);
    expect(prompts[1]).not.toContain("Earlier messages:");
    expect(prompts[1]).toContain("What is my name?");
    gateway.http.close();
  });

  it("tells a resumed Hermes session what Claude answered meanwhile, and gives Claude the bot's persona and memory", async () => {
    const gateway = await openSocket();
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Noted." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    const dir = writeProfile(home, "front-desk");
    writeFileSync(path.join(dir, "SOUL.md"), "You are Front Desk, the receptionist bot.\n");
    mkdirSync(path.join(dir, "memories"), { recursive: true });
    writeFileSync(path.join(dir, "memories", "MEMORY.md"), "- Favorite color is teal\n");
    const inputs: string[] = [];
    const desk = deskOn(home, data, gateway.port, {
      dataDir: data,
      modelAvailability: async () => ({ ...claudeOnly, nous: true }),
      runCli: async (request) => {
        inputs.push(request.input);
        return { code: 0, stdout: claudeStream("Stuart is lovely."), stderr: "" };
      },
    });
    desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "nous", model: "nous" } } });
    await collect(desk.streamChat("front-desk", "My name is Zed", []));
    desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "claude", model: "claude-opus-5-5" } } });
    await collect(desk.streamChat("front-desk", "I live in Stuart", []));
    const claudeTurn = inputs.find((input) => input.includes("I live in Stuart")) ?? "";
    expect(claudeTurn).toContain("You are Front Desk");
    expect(claudeTurn).toContain("Favorite color is teal");
    expect(claudeTurn).toContain("User: My name is Zed");
    desk.updateSettings({ chatModels: { "front-desk": { mode: "manual", provider: "nous", model: "nous" } } });
    await collect(desk.streamChat("front-desk", "Where do I live?", []));
    const prompts = gateway.frames.filter((frame) => frame.method === "prompt.submit").map((frame) => String(frame.params?.text ?? ""));
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("since your last reply");
    expect(prompts[1]).toContain("User: I live in Stuart");
    expect(prompts[1]).toContain("Elevate OS: Stuart is lovely.");
    // Hermes already holds its own first turn; it is not pasted again.
    expect(prompts[1]).not.toContain("My name is Zed");
    // Chat history on disk keeps every turn.
    const saved = JSON.parse(readFileSync(path.join(data, "messages", "front-desk.json"), "utf8")) as { role: string; text: string }[];
    expect(saved.filter((message) => message.role === "user").map((message) => message.text)).toEqual(["My name is Zed", "I live in Stuart", "Where do I live?"]);
    gateway.http.close();
  });

  it("sends shared memory with a Mail turn", async () => {
    const gateway = await openSocket();
    gateway.wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = gateway.track(socket, raw);
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "Noted." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "mail");
    const desk = deskOn(home, data, gateway.port);
    desk.addSharedMemory("Invoices go to Finance, not Pending.");
    await collect(desk.streamChat("mail", "What should I do with invoices?", []));
    const prompts = gateway.frames.filter((frame) => frame.method === "prompt.submit").map((frame) => String(frame.params?.text ?? ""));
    expect(prompts[0]).toContain("Invoices go to Finance, not Pending.");
    expect(prompts[0]).toContain("Shared memory");
    gateway.http.close();
  });
});
