import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { redact } from "../src/hermes/redact";
import {
  cliStart,
  issueT3Token,
  probeT3,
  readT3Runtime,
  revokeT3Sessions,
  runT3Job,
  T3Session,
  type T3Spawn,
} from "../src/hermes/t3-client";
import { DEFAULT_T3, T3_CONNECTED_NOTE, T3_ONLY_ON_ELEVATION, T3_READONLY, T3_SEE_THREAD, T3_STILL_WAITING, T3_STOPPED, T3_WAITING, T3Fallback } from "../src/shared/t3";

const TOKEN = "t3-secret-token-value";
const RENEWED = "t3-secret-token-renewed";

type Seen = { url: string; headers: Record<string, string>; body: { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } } };

function toolBody(value: unknown, isError = false): unknown {
  return { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(value) }], isError } };
}

function fakeFetch(script: (seen: Seen) => { status?: number; json?: unknown; text?: string; session?: string }) {
  const seen: Seen[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([key, value]) => [key.toLowerCase(), value]));
    const body = JSON.parse(String(init?.body ?? "{}")) as Seen["body"];
    const row = { url, headers, body };
    seen.push(row);
    const answer = script(row);
    const responseHeaders = new Headers();
    if (answer.session) responseHeaders.set("mcp-session-id", answer.session);
    const text = answer.text ?? JSON.stringify(answer.json ?? {});
    return new Response(text, { status: answer.status ?? 200, headers: responseHeaders });
  };
  return { fetchImpl: fetchImpl as typeof fetch, seen };
}

const runtime = { origin: "http://127.0.0.1:3773", pid: 42, serverVersion: "0.1.13" };

function job(extra: Partial<Parameters<typeof runT3Job>[1]> = {}): Parameters<typeof runT3Job>[1] {
  return {
    request: "edit the repo",
    task: "Add a comment",
    access: "full",
    settings: { ...DEFAULT_T3, runMode: "supervised" },
    signal: new AbortController().signal,
    requestId: "req-1",
    stepId: "step-1",
    chatId: "my-bot",
    ...extra,
  };
}

describe("T3 client", () => {
  it("reads only a live loopback runtime", () => {
    const text = JSON.stringify({ version: 1, pid: 42, host: "127.0.0.1", port: 3773, origin: "http://127.0.0.1:3773", serverVersion: "0.1.13" });
    expect(readT3Runtime("C:\\Users\\chris", () => true, () => text)?.origin).toBe("http://127.0.0.1:3773");
    const remote = text.replace("127.0.0.1", "10.0.0.8");
    expect(readT3Runtime("C:\\Users\\chris", () => true, () => remote)).toBeNull();
    expect(readT3Runtime("C:\\Users\\chris", () => false, () => text)).toBeNull();
  });

  it("issues a token without putting it on the command line or in an error", async () => {
    const calls: { args: string[]; stdin: string }[] = [];
    const spawn: T3Spawn = async (launch, stdin) => {
      calls.push({ args: launch.args, stdin });
      const command = launch.args.join(" ");
      if (command.includes("session issue")) return { code: 0, stdout: `banner\n${TOKEN}\n`, stderr: "banner" };
      if (command.includes("session list")) {
        return { code: 0, stdout: JSON.stringify({ sessions: [{ sessionId: "sess-mybot", label: "My Bot" }, { sessionId: "sess-other", label: "t3 thread cli" }] }), stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    };
    const token = await issueT3Token(spawn, "C:\\Users\\chris\\.t3\\bin\\t3.cmd", "win32");
    expect(token).toBe(TOKEN);
    expect(calls[0].args.join(" ")).toContain("--subject");
    expect(calls[0].args.join(" ")).toContain("mcp-client");
    expect(calls[0].args.join(" ")).toContain("--token-only");
    expect(calls[0].args.join(" ")).not.toContain(TOKEN);
    expect(calls[0].stdin).toBe("");
    await expect(issueT3Token(async () => ({ code: 1, stdout: TOKEN, stderr: "" }), "t3.cmd", "win32")).rejects.toThrow(/not signed in/);
    await revokeT3Sessions(spawn, "C:\\Users\\chris\\.t3\\bin\\t3.cmd", "win32");
    const revoked = calls.map((call) => call.args.join(" ")).filter((line) => line.includes("revoke"));
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toContain("sess-mybot");
    expect(revoked[0]).not.toContain("sess-other");
  });

  it("keeps the message on stdin when the CLI path has spaces", async () => {
    const message = "hello & whoami > out.txt";
    let stdin = "";
    let args: string[] = [];
    const id = await cliStart(async (launch, text) => {
      stdin = text;
      args = launch.args;
      return { code: 0, stdout: "{\"threadId\":\"thread-1\"}\n", stderr: "" };
    }, "C:\\Program Files\\t3\\t3.cmd", "win32", "proj-hermes", message, "Title", { instanceId: "claudeAgent", model: "claude-opus-4-7" });
    expect(id).toBe("thread-1");
    expect(stdin).toBe(message);
    expect(args.join(" ")).not.toContain(message);
    expect(args.join(" ")).toContain("--json");
  });

  it("speaks JSON and SSE, retries one rejected token, and redacts it", async () => {
    let denied = false;
    const { fetchImpl, seen } = fakeFetch((row) => {
      if (!denied && row.body.method === "initialize") {
        denied = true;
        return { status: 401, json: { error: "invalid_mcp_credential" } };
      }
      if (row.body.method === "notifications/initialized") return { status: 202, text: "", session: "sess-1" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } }, session: "sess-1" };
      if (row.body.params?.name === "t3_project_list") {
        const cursor = row.body.params.arguments?.cursor;
        if (cursor === 0) return { text: `data: ${JSON.stringify(toolBody({ projects: [{ id: "a", title: "One" }], nextCursor: 1 }))}\n\n`, session: "sess-1" };
        return { json: toolBody({ projects: [{ id: "b", title: "Two" }], nextCursor: null }), session: "sess-1" };
      }
      const live = row.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
      return { status: 500, text: `leaked ${live}`, session: "sess-1" };
    });
    const session = new T3Session({ origin: "http://127.0.0.1:3773", token: TOKEN, fetchImpl, issueToken: async () => RENEWED });
    await session.initialize();
    expect(seen.some((row) => row.headers.authorization === `Bearer ${RENEWED}`)).toBe(true);
    expect(seen.every((row) => !("origin" in row.headers))).toBe(true);
    expect(seen.filter((row) => row.body.method === "tools/call").every((row) => row.headers["mcp-session-id"] === "sess-1")).toBe(true);
    const projects = await session.projects();
    expect(projects.map((project) => project.id)).toEqual(["a", "b"]);
    await expect(session.capabilities()).rejects.toThrow();
    const leaked = seen.at(-1);
    expect(leaked?.headers.authorization).toContain(TOKEN.length ? RENEWED : "");
    await expect(session.call("orchestrator_capabilities", {})).rejects.toThrow();
    try {
      await session.call("orchestrator_capabilities", {});
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      expect(message).not.toContain(TOKEN);
      expect(message).not.toContain(RENEWED);
      expect(redact(message)).not.toContain(TOKEN);
    }
  });

  it("maps an escalation error and replays the same client request id", async () => {
    const ids: string[] = [];
    const { fetchImpl } = fakeFetch((row) => {
      if (row.body.method === "notifications/initialized") return { status: 202, text: "" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: {} }, session: "sess-1" };
      if (row.body.params?.name === "orchestrator_capabilities") {
        return { json: toolBody({ providers: [{ providerInstanceId: "claudeAgent", models: [{ id: "claude-opus-4-7" }] }] }) };
      }
      if (row.body.params?.name === "t3_project_list") return { json: toolBody({ projects: [], nextCursor: null }) };
      if (row.body.params?.name === "t3_thread_launch") {
        ids.push(String(row.body.params.arguments?.clientRequestId ?? ""));
        return { json: toolBody({ _tag: "OrchestratorMcpFailure", code: "runtime_mode_escalation_denied", message: "Child runtime mode full-access is broader than parent mode approval-required" }, true) };
      }
      return { json: toolBody({}) };
    });
    const run = () => runT3Job({
      platform: "win32",
      readRuntime: () => runtime,
      resolveCli: () => "t3.cmd",
      readToken: async () => TOKEN,
      fetchImpl,
      now: () => 1_000_000,
      sleep: async () => undefined,
    }, job());
    await expect(run()).rejects.toBeInstanceOf(T3Fallback);
    await expect(run()).rejects.toThrow(/broader than parent mode/);
    expect(ids[0]).toBe("mybot-req-1-step-1");
    expect(new Set(ids).size).toBe(1);
  });

  it("waits through timeouts, stops on abort, and returns the last assistant line", async () => {
    const controller = new AbortController();
    let waits = 0;
    let interrupted = false;
    const { fetchImpl } = fakeFetch((row) => {
      if (row.body.method === "notifications/initialized") return { status: 202, text: "" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: {} }, session: "sess-1" };
      const name = row.body.params?.name;
      if (name === "orchestrator_capabilities") return { json: toolBody({ providers: [{ providerInstanceId: "codex", models: [{ id: "gpt-6.2-sol" }] }] }) };
      if (name === "t3_project_list") return { json: toolBody({ projects: [{ id: "proj-hermes", title: "hermes-desk" }], nextCursor: null }) };
      if (name === "t3_thread_launch") return { json: toolBody({ threadId: "thread-9", runId: "run-9", projectId: "proj-hermes" }) };
      if (name === "t3_thread_wait") {
        waits += 1;
        if (waits === 1) return { json: toolBody({ threadId: "thread-9", runId: "run-9", status: "running", timedOut: true }) };
        return { json: toolBody({ threadId: "thread-9", runId: "run-9", status: "completed", timedOut: false }) };
      }
      if (name === "t3_thread_read" && row.body.params?.arguments?.view === "activity") {
        return { json: toolBody({ thread: { pendingRequestCount: 0 }, items: [{ title: "Editing README" }] }) };
      }
      if (name === "t3_thread_read") {
        return { json: toolBody({ items: [{ createdBy: "user", type: "message", text: "edit the repo", runId: "run-9" }, { createdBy: "assistant", type: "message", text: "Added the comment.", runId: "run-9" }] }) };
      }
      return { json: toolBody({}) };
    });
    const notes: string[] = [];
    const answer = await runT3Job({
      platform: "win32",
      readRuntime: () => runtime,
      resolveCli: () => "t3.cmd",
      readToken: async () => TOKEN,
      fetchImpl,
      now: () => 2_000_000,
      sleep: async () => undefined,
    }, job({ settings: { ...DEFAULT_T3, runMode: "supervised", defaultProject: "hermes-desk" }, onProgress: (line) => notes.push(line) }));
    expect(waits).toBe(2);
    expect(answer).toContain("Added the comment.");
    expect(answer).toContain(T3_SEE_THREAD);
    expect(notes).toContain("Editing README");

    const stop = new AbortController();
    const stopping = fakeFetch((row) => {
      if (row.body.method === "notifications/initialized") return { status: 202, text: "" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: {} }, session: "sess-1" };
      const name = row.body.params?.name;
      if (name === "orchestrator_capabilities") return { json: toolBody({ providers: [{ providerInstanceId: "codex", models: [{ id: "gpt-6.2-sol" }] }] }) };
      if (name === "t3_project_list") return { json: toolBody({ projects: [{ id: "proj-hermes", title: "hermes-desk" }], nextCursor: null }) };
      if (name === "t3_thread_launch") return { json: toolBody({ threadId: "thread-9", runId: "run-9" }) };
      if (name === "t3_thread_wait") {
        stop.abort();
        return { json: toolBody({ status: "running", timedOut: true }) };
      }
      if (name === "t3_thread_interrupt") {
        interrupted = row.body.params?.arguments?.stop === true;
        return { json: toolBody({ status: "interrupted" }) };
      }
      return { json: toolBody({}) };
    });
    const stopped = await runT3Job({
      platform: "win32",
      readRuntime: () => runtime,
      resolveCli: () => "t3.cmd",
      readToken: async () => TOKEN,
      fetchImpl: stopping.fetchImpl,
      now: () => 2_000_000,
      sleep: async () => undefined,
    }, job({ signal: stop.signal, settings: { ...DEFAULT_T3, runMode: "supervised", defaultProject: "hermes-desk" } }));
    expect(stopped).toBe(T3_STOPPED);
    expect(interrupted).toBe(true);
    expect(controller.signal.aborted).toBe(false);
  });

  it("says when T3 is waiting and does not fail the job", async () => {
    let clock = 0;
    const notes: string[] = [];
    const { fetchImpl } = fakeFetch((row) => {
      if (row.body.method === "notifications/initialized") return { status: 202, text: "" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: {} }, session: "sess-1" };
      const name = row.body.params?.name;
      if (name === "orchestrator_capabilities") return { json: toolBody({ providers: [{ providerInstanceId: "codex", models: [{ id: "gpt-6.2-sol" }] }] }) };
      if (name === "t3_project_list") return { json: toolBody({ projects: [{ id: "proj-hermes", title: "hermes-desk" }], nextCursor: null }) };
      if (name === "t3_thread_launch") return { json: toolBody({ threadId: "thread-9", runId: "run-9" }) };
      if (name === "t3_thread_wait") {
        clock += 11 * 60_000;
        return { json: toolBody({ status: "waiting", timedOut: true }) };
      }
      if (name === "t3_thread_read") return { json: toolBody({ thread: { pendingRequestCount: 1 }, items: [] }) };
      return { json: toolBody({}) };
    });
    const answer = await runT3Job({
      platform: "win32",
      readRuntime: () => runtime,
      resolveCli: () => "t3.cmd",
      readToken: async () => TOKEN,
      fetchImpl,
      now: () => clock,
      sleep: async () => undefined,
    }, job({
      settings: { ...DEFAULT_T3, runMode: "supervised", defaultProject: "hermes-desk", maxMinutes: 45 },
      onNote: (line) => notes.push(line),
    }));
    expect(notes.filter((line) => line === T3_WAITING)).toHaveLength(1);
    expect(answer).toBe(T3_STILL_WAITING);
  });

  it("connects itself once and refuses a read-only job", async () => {
    const notes: string[] = [];
    const written: string[] = [];
    const dir = mkdtempSync(path.join(tmpdir(), "t3-job-"));
    const { fetchImpl } = fakeFetch((row) => {
      if (row.body.method === "notifications/initialized") return { status: 202, text: "" };
      if (row.body.method === "initialize") return { json: { jsonrpc: "2.0", id: 1, result: {} }, session: "sess-1" };
      const name = row.body.params?.name;
      if (name === "orchestrator_capabilities") return { json: toolBody({ providers: [] }) };
      if (name === "t3_project_list") return { json: toolBody({ projects: [], nextCursor: null }) };
      return { json: toolBody({}) };
    });
    await expect(runT3Job({
      platform: "win32",
      dataDir: dir,
      readRuntime: () => runtime,
      resolveCli: () => "C:\\Users\\chris\\.t3\\bin\\t3.cmd",
      readToken: async () => "",
      writeToken: async (token) => { written.push(token); },
      spawn: async (launch) => {
        expect(launch.args.join(" ")).not.toContain(TOKEN);
        return launch.args.join(" ").includes("session issue") ? { code: 0, stdout: TOKEN, stderr: "" } : { code: 0, stdout: "", stderr: "" };
      },
      fetchImpl,
      now: () => 1,
      sleep: async () => undefined,
    }, job({ onNote: (line) => notes.push(line) }))).rejects.toThrow(/no signed-in Claude or Codex/);
    expect(written).toEqual([TOKEN]);
    expect(notes).toContain(T3_CONNECTED_NOTE);
    await expect(runT3Job({ platform: "win32", readRuntime: () => runtime, readToken: async () => TOKEN }, job({ access: "readonly" }))).resolves.toBe(T3_READONLY);
  });

  it("reports Elevation when the platform is not Windows", async () => {
    const status = await probeT3({ platform: "linux" });
    expect(status).toMatchObject({ state: "not-connected", reason: "unsupported-platform", detail: T3_ONLY_ON_ELEVATION });
  });
});
