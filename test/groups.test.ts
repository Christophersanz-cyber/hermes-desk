import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { connectWebSocket } from "../src/hermes/gateway";
import { assertHermesArgs } from "../src/hermes/guard";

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
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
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

describe("groups, templates, and the usage log", () => {
  it("asks each group member and keeps a real gateway error", async () => {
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
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-group" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          prompts.push(msg.params?.text ?? "");
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({
            jsonrpc: "2.0",
            method: "event",
            params: { type: "message.complete", payload: { text: "From the desk.", usage: { input_tokens: 12, output_tokens: 4 } } },
          }));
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
    const group = desk.addGroup("Morning", ["front-desk"]);
    const events = [];
    for await (const event of desk.streamChat(`group-${group.id}`, "Who is in?", [])) events.push(event);
    expect(events.some((event) => event.type === "done" && event.text === "From the desk.")).toBe(true);
    expect(prompts[0]).toContain("Group Morning.");
    expect(prompts[0]).toContain("Who is in?");
    const reply = desk.messages(`group-${group.id}`).find((message) => message.role === "assistant");
    expect(reply?.text).toBe("From the desk.");
    expect(reply?.model).toBe("Front Desk");
    const usage = await desk.usage();
    expect(usage.local.byBot).toEqual([{ label: "front-desk", requests: 1, inputTokens: 12, outputTokens: 4 }]);
    expect(usage.local.byProvider).toEqual([{ label: "hermes", requests: 1, inputTokens: 12, outputTokens: 4 }]);

    const down = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted(() => { throw new Error("gateway: not_running"); }),
    });
    const failed = [];
    for await (const event of down.streamChat(`group-${group.id}`, "Again", [])) failed.push(event);
    const error = failed.find((event) => event.type === "error");
    expect(error && error.type === "error" ? error.text : "").toMatch(/not_running|gateway/i);
    expect(down.messages(`group-${group.id}`).some((message) => message.role === "assistant" && message.text !== "From the desk.")).toBe(false);
    http.close();
  });

  it("exports setup without secrets and imports that file as a new profile", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "front-desk", { "SOUL.md": "Speak plainly.\n", "config.yaml": "model: claude-sonnet\nprovider: claude\n" });
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        if (args[0] === "profile" && args[1] === "create") {
          writeProfile(home, args[2], { "SOUL.md": "You are Hermes Agent, built by Nous Research.\n" });
          return { stdout: "created" };
        }
        return { stdout: "" };
      }),
    });
    desk.setAppearance("front-desk", { displayName: "Front Desk", title: "Greeter", avatar: "F" });
    const exported = desk.exportTemplate("front-desk");
    expect(Object.keys(exported).sort()).toEqual(["avatar", "description", "displayName", "kind", "model", "provider", "soul", "title"]);
    expect(JSON.stringify(exported)).not.toMatch(/api[_-]?key|token|secret/i);
    expect(exported.soul).toContain("Speak plainly.");
    const raw = JSON.stringify({ ...exported, apiKey: "sk-test-secret", token: "should-not-land" });
    const slug = await desk.importTemplate(raw);
    expect(slug).not.toBe("front-desk");
    const soul = readFileSync(path.join(home, "profiles", slug, "SOUL.md"), "utf8");
    expect(soul).toContain("Speak plainly.");
    expect(soul).not.toContain("sk-test-secret");
    const files = readdirSync(path.join(home, "profiles", slug));
    expect(files.join("\n")).not.toMatch(/\.env|credentials/);
    expect(JSON.stringify(desk.getSettings())).not.toContain("sk-test-secret");
  });

  it("logs a completed turn with no token fields as a request only", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { id?: string; method?: string };
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
          return;
        }
        if (msg.method === "session.create") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-usage" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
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
    const events = [];
    for await (const event of desk.streamChat("front-desk", "Ping", [])) events.push(event);
    expect(events.some((event) => event.type === "done" && event.text === "Noted.")).toBe(true);
    const usage = await desk.usage();
    expect(usage.local.byBot).toEqual([{ label: "front-desk", requests: 1, inputTokens: null, outputTokens: null }]);
    http.close();
  });
});
