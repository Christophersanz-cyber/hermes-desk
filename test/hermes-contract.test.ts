/**
 * Contract tests against real Hermes Agent 0.23.5 output.
 *
 * Every file under test/fixtures/hermes-0.23.5 was captured from a real install
 * (`hermes cron list`, `hermes cron runs`, and the gateway websocket frames of real
 * turns), with only local paths and session ids replaced. scripts/mock-hermes.mjs
 * prints what an older Hermes printed, so these tests keep the app honest about what
 * the current Hermes actually sends.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { connectWebSocket, gatewaySessionDropped, heartbeatText, runGatewayTurn, GATEWAY_DOWN, gatewayStatusDetail } from "../src/hermes/gateway";
import { parseCronJobs, parseCronRuns } from "../src/hermes/parse";
import { tokenCounts } from "../src/hermes/usage-log";
import { createDesk } from "../src/hermes/service";
import { assertHermesArgs } from "../src/hermes/guard";
import type { Runner } from "../src/hermes/runner";
import { HermesNotProcessedError, isNotProcessedCompletion } from "../src/shared/hermes-request";
import type { ChatEvent } from "../src/shared/types";

const FIXTURES = path.resolve("test/fixtures/hermes-0.23.5");
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name), "utf8");

type EventFrame = { jsonrpc: "2.0"; method: "event"; params: { type: string; payload?: Record<string, unknown> } };

function frames(name: string): EventFrame[] {
  return fixture(name).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as EventFrame);
}

function payloadOf(name: string, type: string): Record<string, unknown> {
  const frame = frames(name).find((item) => item.params.type === type);
  if (!frame) throw new Error(`${name} has no ${type}`);
  return frame.params.payload ?? {};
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

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

type Frame = { id?: string; method?: string; params?: Record<string, unknown> };

/** A loopback gateway that answers like Hermes and replays captured frames after prompt.submit. */
async function replayGateway(script: (submit: number) => { name: string; gapMs?: number; limit?: number }) {
  const http = createServer();
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const wss = new WebSocketServer({
    server: http,
    handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
  });
  servers.push(wss);
  const seen: Frame[] = [];
  let sessions = 0;
  let submits = 0;
  wss.on("connection", (socket: WebSocket) => {
    socket.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as Frame;
      seen.push(msg);
      const reply = (result: Record<string, unknown>) => socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
      if (msg.method === "runtime.describe") reply({ methods: ["session.resume", "session.interrupt", "session.close"] });
      else if (msg.method === "session.create") reply({ session_id: `local-${++sessions}` });
      else if (msg.method === "session.resume") reply({ session_id: String(msg.params?.session_id) });
      else if (msg.method === "prompt.submit") {
        reply({ status: "queued" });
        const { name, gapMs = 0, limit } = script(submits++);
        const list = frames(name).slice(0, limit);
        void (async () => {
          for (const frame of list) {
            if (socket.readyState !== socket.OPEN) return;
            socket.send(JSON.stringify(frame));
            if (gapMs) await new Promise((resolve) => setTimeout(resolve, gapMs));
          }
        })();
      }
    });
  });
  const runner = scripted((args) => (args.includes("attach")
    ? { stdout: JSON.stringify({ state: "ready", url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) }
    : { stdout: "" }));
  return { http, seen, runner, port: address.port };
}

async function collect(chat: AsyncGenerator<ChatEvent>) {
  const events: ChatEvent[] = [];
  for await (const event of chat) events.push(event);
  return events;
}

describe("Hermes 0.23.5 cron output", () => {
  it("reads the multi-line job blocks `hermes cron list` prints", () => {
    const jobs = parseCronJobs(fixture("cron-list.txt"));
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ id: "c5752dec7b7c", name: "audit job", schedule: "0 9 * * *", paused: false, nextRun: "2026-11-29T09:00:00-05:00" });
    expect(jobs[1]).toMatchObject({ id: "f3c6a23633a5", name: "Paused one", schedule: "every 120m", paused: true, nextRun: null });
  });

  it("finds no jobs in the empty list, the --json rejection, or the scheduler warning", () => {
    expect(parseCronJobs(fixture("cron-list-empty.txt"))).toEqual([]);
    expect(parseCronJobs(fixture("cron-list-json-rejected.txt"))).toEqual([]);
  });

  it("reads the text rows `hermes cron runs` prints into structured runs", () => {
    const runs = parseCronRuns(fixture("cron-runs.txt"));
    expect(runs).toHaveLength(3);
    expect(runs[0]).toMatchObject({ id: "c39b584c2d3d43d18e31273ae6d35d5a", jobId: "d7ee946531b9", status: "completed", at: "2026-11-28T21:00:56.209945-05:00" });
    expect(runs[2]).toMatchObject({ status: "failed", jobId: "d7ee946531b9" });
  });

  it("keeps an unrecognised run line as plain detail", () => {
    expect(parseCronRuns("something odd happened")).toEqual([
      { id: "line-0", jobId: null, at: null, status: null, detail: "something odd happened" },
    ]);
  });

  it("keeps the JSON run path", () => {
    const runs = parseCronRuns(JSON.stringify([{ id: "r1", job_id: "j1", status: "ok", started_at: "2026-01-01T00:00:00Z", summary: "done" }]));
    expect(runs).toEqual([{ id: "r1", jobId: "j1", at: "2026-01-01T00:00:00Z", status: "ok", detail: "done" }]);
  });

  it("does not turn 'No cron execution attempts recorded.' into a run row", () => {
    expect(parseCronRuns(fixture("cron-runs-empty.txt"))).toEqual([]);
  });

  it("lists jobs through the desk, and stops asking for --json once Hermes rejects it", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "hermes-contract-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "Hi\n");
    mkdirSync(data, { recursive: true });
    const calls: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        calls.push(args.join(" "));
        if (args.includes("list") && args.includes("--json")) return { code: 2, stderr: fixture("cron-list-json-rejected.txt") };
        if (args.includes("list")) return { stdout: fixture("cron-list.txt") };
        if (args.includes("runs")) return { stdout: fixture("cron-runs-empty.txt") };
        return { stdout: "" };
      }),
    });
    const first = await desk.cron("front-desk");
    expect(first.ok).toBe(true);
    expect(first.jobs.map((job) => job.id)).toEqual(["c5752dec7b7c", "f3c6a23633a5"]);
    expect(first.runs).toEqual([]);
    await desk.cron("front-desk");
    expect(calls.filter((line) => line.includes("cron list --json"))).toHaveLength(1);
  });
});

describe("Hermes 0.23.5 gateway turns", () => {
  it("reads token usage from message.complete and session.usage", () => {
    expect(tokenCounts(payloadOf("gateway-ok.jsonl", "message.complete"))).toEqual({ inputTokens: 11, outputTokens: 7 });
    expect(tokenCounts(payloadOf("gateway-ok.jsonl", "session.usage"))).toEqual({ inputTokens: 11, outputTokens: 7 });
  });

  it("finishes a real turn with its text and token counts", async () => {
    const gateway = await replayGateway(() => ({ name: "gateway-ok.jsonl" }));
    const events: ChatEvent[] = [];
    const result = await runGatewayTurn({
      profile: "default",
      text: "contract test",
      runner: gateway.runner,
      connect: connectWebSocket,
      onEvent: (event) => events.push(event),
      onApproval: async () => "deny",
      onClarify: async () => ({}),
    });
    expect(result.text).toBe("FAKE-LLM says: you wrote [contract test]");
    expect(result.inputTokens).toBe(11);
    expect(result.outputTokens).toBe(7);
    expect(result.sessionId).toBe("local-1");
    gateway.http.close();
  });

  for (const name of ["gateway-not-connected.jsonl", "gateway-not-logged-in.jsonl"]) {
    it(`treats ${name} as a failed turn, not a reply`, async () => {
      const complete = payloadOf(name, "message.complete");
      expect(isNotProcessedCompletion(complete, String(complete.text))).toBe(true);
      const gateway = await replayGateway(() => ({ name }));
      const failure = await runGatewayTurn({
        profile: "default",
        text: "contract test",
        runner: gateway.runner,
        connect: connectWebSocket,
        onEvent: () => undefined,
        onApproval: async () => "deny",
        onClarify: async () => ({}),
      }).then(() => null, (error: Error) => error);
      expect(failure).toBeInstanceOf(HermesNotProcessedError);
      expect(failure?.message).toContain("Your request was not processed.");
      expect(gatewaySessionDropped(failure!)).toBe(true);
      gateway.http.close();
    });
  }

  it("does not save the warning as a reply or keep the dead session, so the next turn starts fresh", async () => {
    const gateway = await replayGateway((submit) => ({ name: submit === 0 ? "gateway-not-connected.jsonl" : "gateway-ok.jsonl" }));
    const root = mkdtempSync(path.join(tmpdir(), "hermes-contract-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "Hi\n");
    mkdirSync(data, { recursive: true });
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, connect: connectWebSocket, runner: gateway.runner });
    const failed = await collect(desk.streamChat("front-desk", "first try", []));
    expect(failed.at(-1)?.type).toBe("error");
    const afterFailure = desk.messages("front-desk");
    expect(afterFailure.map((message) => message.role)).toEqual(["user", "error"]);
    expect(afterFailure.some((message) => message.role === "assistant")).toBe(false);
    expect(afterFailure[1]?.text).toContain("not connected to any AI provider");
    const sessions = JSON.parse(readFileSync(path.join(data, "gateway-sessions.json"), "utf8") || "{}") as Record<string, unknown>;
    expect(Object.values(sessions).filter(Boolean)).toEqual([]);
    const ok = await collect(desk.streamChat("front-desk", "second try", []));
    expect(ok.at(-1)).toMatchObject({ type: "done", text: "FAKE-LLM says: you wrote [contract test]" });
    expect(gateway.seen.filter((frame) => frame.method === "session.resume")).toEqual([]);
    expect(gateway.seen.filter((frame) => frame.method === "session.create")).toHaveLength(2);
    gateway.http.close();
  });

  it("classifies retry notices and blank thinking as heartbeats, and real deltas as progress", () => {
    const retry = frames("gateway-provider-retry.jsonl");
    const beats = retry.map((frame) => heartbeatText(frame.params.type, frame.params.payload ?? {}));
    const progress = retry.filter((frame, index) => beats[index] === null).map((frame) => frame.params.type);
    // Only the turn start and the first spinner line count as progress; every retry notice is a heartbeat.
    expect(progress.every((type) => ["message.start", "agent.step", "thinking.delta"].includes(type))).toBe(true);
    expect(beats.filter((beat) => beat && /retrying|temporarily unavailable/i.test(beat)).length).toBeGreaterThan(5);
    for (const frame of frames("gateway-ok.jsonl").filter((item) => item.params.type === "message.delta")) {
      expect(heartbeatText(frame.params.type, frame.params.payload ?? {})).toBeNull();
    }
  });

  it("stops a turn whose provider keeps retrying, shows the retry, and does not hang", async () => {
    const gateway = await replayGateway(() => ({ name: "gateway-provider-retry.jsonl", gapMs: 15 }));
    const events: ChatEvent[] = [];
    const started = Date.now();
    const failure = await runGatewayTurn({
      profile: "default",
      text: "contract test",
      runner: gateway.runner,
      connect: connectWebSocket,
      timeoutMs: 200,
      onEvent: (event) => events.push(event),
      onApproval: async () => "deny",
      onClarify: async () => ({}),
    }).then(() => null, (error: Error) => error);
    expect(failure?.message).toBe("Hermes did not finish the reply in time.");
    expect(Date.now() - started).toBeLessThan(2000);
    expect(events.some((event) => event.type === "status" && /waiting on provider|temporarily unavailable/i.test(event.text))).toBe(true);
    expect(gateway.seen.some((frame) => frame.method === "session.interrupt")).toBe(true);
    gateway.http.close();
  });

  it("shows Hermes's own brain fallback as a chat note and passes the plan gauge on", async () => {
    // Synthetic: gateway-ok.jsonl plus a status.update {kind: "fallback"} frame in the shape Hermes documents.
    const gateway = await replayGateway(() => ({ name: "../synthetic/gateway-fallback.jsonl" }));
    const events: ChatEvent[] = [];
    const usage: unknown[] = [];
    await runGatewayTurn({
      profile: "default",
      text: "contract test",
      runner: gateway.runner,
      connect: connectWebSocket,
      timeoutMs: 5_000,
      onEvent: (event) => events.push(event),
      onUsage: (payload) => usage.push(payload),
      onApproval: async () => "deny",
      onClarify: async () => ({}),
    });
    const note = events.find((event) => event.type === "status" && event.fallback === true);
    expect(note).toMatchObject({ type: "status", notice: true, fallback: true, text: "Claude hit its limit. Switched to ChatGPT (gpt-5.5)." });
    expect(usage.some((payload) => JSON.stringify(payload).includes("plan_gauge"))).toBe(true);
    gateway.http.close();
  });

  it("caps the whole turn even while frames keep arriving", async () => {
    const gateway = await replayGateway(() => ({ name: "gateway-ok.jsonl", gapMs: 60, limit: 9 }));
    const failure = await runGatewayTurn({
      profile: "default",
      text: "contract test",
      runner: gateway.runner,
      connect: connectWebSocket,
      timeoutMs: 5_000,
      turnTimeoutMs: 250,
      onEvent: () => undefined,
      onApproval: async () => "deny",
      onClarify: async () => ({}),
    }).then(() => null, (error: Error) => error);
    expect(failure?.message).toMatch(/took longer than 1 minute/);
    expect(gatewaySessionDropped(failure!)).toBe(true);
    gateway.http.close();
  });

  it("explains a missing gateway in plain words", () => {
    expect(gatewayStatusDetail(false, false, "✗ Gateway is not running\n\nTo start:\n  hermes gateway run", "")).toBe(GATEWAY_DOWN);
    expect(gatewayStatusDetail(false, false, "gateway absent: not ready", "")).toBe(GATEWAY_DOWN);
  });
});
