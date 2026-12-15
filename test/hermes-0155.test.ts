import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { botActivity } from "../src/shared/bot-activity";
import { cachedProviderModels, hermesFallbackEntries, OLLAMA_BASE_URL, syncHermesFallback } from "../src/hermes/fallback-config";
import { collectReplyFiles } from "../src/hermes/reply-files";
import { fileCheckNote, KEPT_MEDIA_FOLDER, mentionedFiles } from "../src/hermes/file-lookup";
import { asksForAudio, AUDIO_RULE, isMadeSpeech } from "../src/hermes/voice-rule";
import { connectWebSocket } from "../src/hermes/gateway";
import { createDesk } from "../src/hermes/service";
import { assertHermesArgs } from "../src/hermes/guard";
import { DEFAULT_FALLBACK } from "../src/shared/fallback";
import type { Runner } from "../src/hermes/runner";
import type { ChatEvent, DeskMessage } from "../src/shared/types";

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

const NOW = Date.parse("2026-12-15T16:00:00.000Z");
function tool(text: string, at: string, state: "running" | "done", name: string): DeskMessage {
  return { id: name + at, role: "tool", text, createdAt: at, parentId: null, attachments: [], reactions: [], step: { tool: name, input: "", result: text, state } };
}

describe("Activity rows are live, not history", () => {
  const others = ["mail", "Mail"];
  const me = { slug: "default", displayName: "Hermes" };
  it("drops a step older than a day", () => {
    const rows = botActivity([tool("GitHub: Running in Tasks.", "2026-12-14T03:27:44.491Z", "running", "GitHub")], me, others, 6, NOW);
    expect(rows).toEqual([]);
  });
  it("drops a waiting step once a later step of the same tool finished", () => {
    const rows = botActivity([
      tool("T3 Code: Waiting for approval.", "2026-12-15T15:00:00.000Z", "running", "T3 Code"),
      tool("T3 Code: finished the tag", "2026-12-15T15:05:00.000Z", "done", "T3 Code"),
    ], me, others, 6, NOW);
    expect(rows.map((row) => row.text)).toEqual(["T3 Code: finished the tag"]);
  });
  it("keeps a recent step that is still waiting, and drops one stuck for hours", () => {
    const fresh = tool("T3 Code: Waiting for approval.", "2026-12-15T15:40:00.000Z", "running", "T3 Code");
    expect(botActivity([fresh], me, others, 6, NOW)).toHaveLength(1);
    const stuck = tool("T3 Code: Waiting for approval.", "2026-12-15T10:00:00.000Z", "running", "T3 Code");
    expect(botActivity([stuck], me, others, 6, NOW)).toHaveLength(0);
  });
  it("still hides another bot's steps", () => {
    expect(botActivity([tool("Mail: moved 2", "2026-12-15T15:50:00.000Z", "done", "Mail")], me, others, 6, NOW)).toHaveLength(0);
  });
});

describe("fallback models this account can really run", () => {
  const logins = new Set(["openai-codex"]);
  const cached = { "openai-codex": ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra"] };

  it("does not use the saved gpt-5.5 when Hermes does not list it for this account", () => {
    const entries = hermesFallbackEntries({
      order: ["chatgpt", "ollama"], primaryProvider: "nous", logins, models: { "openai-codex": "gpt-5.5" },
      claudeModel: "claude-sonnet-4-6", ollamaModel: "llama3.2:latest", cached,
    });
    expect(entries[0]).toEqual({ provider: "openai-codex", model: "gpt-6.2-sol" });
    expect(entries.some((entry) => entry.model === "gpt-5.5")).toBe(false);
  });

  it("keeps a saved model that Hermes does list, and still falls back to gpt-5.5 when nothing is listed", () => {
    const base = { order: ["chatgpt" as const], primaryProvider: "nous", logins, claudeModel: "c", ollamaModel: null };
    expect(hermesFallbackEntries({ ...base, models: { "openai-codex": "gpt-6.1-terra" }, cached })[0]?.model).toBe("gpt-6.1-terra");
    expect(hermesFallbackEntries({ ...base, models: {}, cached: {} })[0]?.model).toBe("gpt-5.5");
  });

  it("tries a second model on the same subscription before the tiny local model", () => {
    const entries = hermesFallbackEntries({
      order: ["chatgpt", "ollama"], primaryProvider: "openai-codex", primaryModel: "gpt-6.2-sol", logins, models: {},
      claudeModel: "c", ollamaModel: "llama3.2:latest", cached,
    });
    expect(entries).toEqual([
      { provider: "openai-codex", model: "gpt-6.2-astra" },
      { provider: "custom", model: "llama3.2:latest", base_url: OLLAMA_BASE_URL },
    ]);
  });

  it("writes that chain into config.yaml from Hermes's own model list", () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-0155-"));
    writeFileSync(path.join(root, "config.yaml"), "model:\n  provider: openai-codex\n  default: gpt-6.2-sol\nfallback_providers:\n  - provider: openai-codex\n    model: gpt-5.5\n");
    writeFileSync(path.join(root, "auth.json"), JSON.stringify({ credential_pool: { "openai-codex": [{ auth_type: "oauth", access_token: "x" }] } }));
    writeFileSync(path.join(root, "provider_models_cache.json"), JSON.stringify({ "openai-codex": { models: cached["openai-codex"] } }));
    expect(cachedProviderModels(root)["openai-codex"]).toHaveLength(3);
    syncHermesFallback({ hermesHome: root, fallback: { ...DEFAULT_FALLBACK, enabled: true, order: ["chatgpt", "ollama"] }, claudeModel: "c", ollamaModel: "llama3.2:latest" });
    const written = readFileSync(path.join(root, "config.yaml"), "utf8");
    expect(written).not.toContain("gpt-5.5");
    expect(written).toContain("gpt-6.2-astra");
    expect(written).toContain("llama3.2:latest");
  });
});

describe("no unrequested audio", () => {
  it("tells apart a request for audio from a plain question", () => {
    expect(asksForAudio("a couple of days ago you generated an image, where can I find it?")).toBe(false);
    expect(asksForAudio("make an mp3 of that summary")).toBe(true);
    expect(asksForAudio("turn this into text to speech")).toBe(true);
    expect(isMadeSpeech("tts_20261215_105234_673275.mp3")).toBe(true);
    expect(isMadeSpeech("notes.mp3")).toBe(false);
  });

  it("leaves made speech off the reply unless audio was asked for", () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-0155-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "cache", "audio"), { recursive: true });
    const mp3 = path.join(home, "cache", "audio", "tts_20261215_105234_673275.mp3");
    writeFileSync(mp3, Buffer.from([1, 2, 3, 4]));
    const text = "It is here. MEDIA:" + mp3;
    const quiet = collectReplyFiles(data, "default", { text, since: 0, roots: [home], skipMadeSpeech: true });
    expect(quiet.attachments).toHaveLength(0);
    expect(quiet.text).not.toContain("MEDIA:");
    const asked = collectReplyFiles(data, "default", { text, since: 0, roots: [home], skipMadeSpeech: false });
    expect(asked.attachments.map((file) => file.name)).toEqual(["tts_20261215_105234_673275.mp3"]);
  });
});

describe("the file check names where the file is", () => {
  it("gives the model the real location of the restored file", () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-0155-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(data, KEPT_MEDIA_FOLDER), { recursive: true });
    const kept = path.join(data, KEPT_MEDIA_FOLDER, "test_image.png");
    writeFileSync(kept, Buffer.from([137, 80, 78, 71]));
    const note = fileCheckNote(mentionedFiles("MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png", { hermesHome: home, dataDir: data }));
    expect(note).toContain("exists on this computer at " + kept);
    expect(note).toContain("Answer where it is");
  });
});

type Frame = { id?: string; method?: string; params?: Record<string, unknown> };
async function gatewayOn(complete: (socket: WebSocket) => void) {
  const http = createServer();
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const wss = new WebSocketServer({ server: http, handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false) });
  servers.push(wss);
  const frames: Frame[] = [];
  wss.on("connection", (socket) => {
    socket.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as Frame;
      frames.push(msg);
      if (msg.method === "runtime.describe") socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
      else if (msg.method === "session.create") socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "s1" } }));
      else if (msg.method === "prompt.submit") {
        socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
        complete(socket);
      }
    });
  });
  return { port: address.port, frames, http };
}
function scripted(port: number): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      if (args.includes("attach")) return { code: 0, stdout: JSON.stringify({ url: "ws://127.0.0.1:" + port + "/api/ws", protocols: ["hermes-gateway-v1"] }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  };
}
async function collect(chat: AsyncGenerator<ChatEvent>) {
  const events: ChatEvent[] = [];
  for await (const event of chat) events.push(event);
  return events;
}

describe("a Hermes question about a restored file, end to end", () => {
  it("sends the location and the no-audio rule, and attaches the image but not made speech", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-0155-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    const profile = path.join(home, "profiles", "front-desk");
    mkdirSync(profile, { recursive: true });
    mkdirSync(path.join(home, "cache", "audio"), { recursive: true });
    mkdirSync(path.join(data, KEPT_MEDIA_FOLDER), { recursive: true });
    writeFileSync(path.join(profile, "SOUL.md"), "Hi\n");
    writeFileSync(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]));
    const mp3 = path.join(home, "cache", "audio", "tts_20261215_105234_673275.mp3");
    const gateway = await gatewayOn((socket) => {
      writeFileSync(mp3, Buffer.from([1, 2, 3]));
      socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.complete", payload: { text: "It is saved at the kept-media folder. MEDIA:" + mp3, usage: { model: "gpt-6.2-sol" } } } }));
    });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, connect: connectWebSocket, runner: scripted(gateway.port) });
    await collect(desk.streamChat("front-desk", "you stored it here: MEDIA:/home/mybot/.hermes/cache/scratch/test_image.png, where can I find it?", []));
    const sent = String(gateway.frames.find((frame) => frame.method === "prompt.submit")?.params?.text ?? "");
    expect(sent).toContain(path.join(data, KEPT_MEDIA_FOLDER, "test_image.png"));
    expect(sent).toContain(AUDIO_RULE);
    const reply = desk.messages("front-desk").filter((item) => item.role === "assistant").pop();
    expect(reply?.model).toBe("gpt-6.2-sol");
    expect(reply?.attachments.map((file) => file.name)).toEqual(["test_image.png"]);
    expect(reply?.text).not.toContain("MEDIA:");
    expect(existsSync(reply?.attachments[0]?.path ?? "")).toBe(true);
    gateway.http.close();
  });
});
