import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import {
  THINKING,
  activityLine,
  claudeActivity,
  cliActivityStream,
  codexActivity,
  grokActivity,
  hermesActivity,
  plainCommand,
  scrubActivity,
  toolActivity,
} from "../src/hermes/activity";
import { connectWebSocket } from "../src/hermes/gateway";
import { assertHermesArgs } from "../src/hermes/guard";
import type { Runner } from "../src/hermes/runner";
import { createDesk } from "../src/hermes/service";
import { runSubscriptionTurn, type CliRequest } from "../src/hermes/subscription-cli";
import { liveStatusText } from "../src/shared/live-status";
import type { ChatEvent } from "../src/shared/types";

const SECRET = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789";
const PLAN = "{\"steps\":[],\"direct\":\"Done.\"}";

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

const claudeTool = (name: string, input: Record<string, unknown>) => JSON.stringify({
  type: "assistant",
  message: { content: [{ type: "text", text: "Let me check." }, { type: "tool_use", id: "t1", name, input }] },
});

describe("tool names to friendly lines", () => {
  it("maps common tools to plain verbs", () => {
    expect(toolActivity("Bash", { command: "npm test" })).toBe("Running: npm test…");
    expect(toolActivity("terminal", { command: "git status" })).toBe("Running: git status…");
    expect(toolActivity("Read", { file_path: "C:\\Project\\hermes-desk\\config.yaml" })).toBe("Reading config.yaml…");
    expect(toolActivity("read_file", { path: "/home/me/notes/today.md" })).toBe("Reading today.md…");
    expect(toolActivity("Edit", { file_path: "src/app.ts" })).toBe("Editing app.ts…");
    expect(toolActivity("Write", { file_path: "out/report.md" })).toBe("Writing report.md…");
    expect(toolActivity("Grep", { pattern: "TODO" })).toBe("Searching files for “TODO”…");
    expect(toolActivity("WebSearch", { query: "Harbor Dental hours" })).toBe("Searching the web for “Harbor Dental hours”…");
    expect(toolActivity("web_search", {})).toBe("Searching the web…");
    expect(toolActivity("WebFetch", { url: "https://example.com/a/b?c=d" })).toBe("Opening example.com…");
    expect(toolActivity("mcp__gmail__search_threads", { query: "invoice" })).toBe("Searching mail for “invoice”…");
    expect(toolActivity("mcp__outlook__list_messages", {})).toBe("Searching mail…");
    expect(toolActivity("mcp__gmail__send_email", { to: "a@b.c" })).toBe("Sending an email…");
    expect(toolActivity("TodoWrite", {})).toBe("Updating the plan…");
    expect(toolActivity("Task", { description: "x" })).toBe("Handing part of this to a helper…");
    expect(toolActivity("skill_view", { name: "deploy" })).toBe("Reading the deploy skill…");
  });

  it("falls back to Using <tool> for anything unknown", () => {
    expect(toolActivity("mcp__supabase__list_tables", {})).toBe("Using list tables…");
    expect(toolActivity("frobnicate")).toBe("Using frobnicate…");
    expect(toolActivity("")).toBe("");
  });

  it("drops the shell wrapper from commands", () => {
    expect(plainCommand("bash -lc 'npm run build'")).toBe("npm run build");
    expect(plainCommand("/bin/zsh -lc \"ls -la\"")).toBe("ls -la");
    expect(plainCommand("powershell.exe -NoProfile -Command Get-ChildItem")).toBe("Get-ChildItem");
  });

  it("truncates long arguments", () => {
    const line = toolActivity("Bash", { command: `echo ${"word ".repeat(60)}` });
    expect(line.length).toBeLessThanOrEqual(72);
    expect(line.endsWith("…")).toBe(true);
  });
});

describe("redaction", () => {
  it("never shows keys, tokens, or env values", () => {
    const lines = [
      toolActivity("Bash", { command: `OPENAI_API_KEY=${SECRET} npm test` }),
      toolActivity("Bash", { command: `curl -H "Authorization: Bearer ${SECRET}" https://api.example.com` }),
      toolActivity("Bash", { command: `deploy --token abc123secretvalue --prod` }),
      toolActivity("Bash", { command: `export GITHUB_TOKEN=ghp_abcdefghijklmnop1234` }),
      toolActivity("Bash", { command: `echo password=hunter2` }),
      toolActivity("Bash", { command: `$env:XAI_API_KEY='xai-123456789abcdef'` }),
      toolActivity("WebFetch", { url: `https://api.example.com/v1?key=${SECRET}` }),
      scrubActivity("hash 9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc"),
    ];
    for (const line of lines) {
      expect(line).not.toContain(SECRET);
      expect(line).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
      expect(line).not.toContain("abc123secretvalue");
      expect(line).not.toContain("ghp_abcdefghijklmnop1234");
      expect(line).not.toContain("hunter2");
      expect(line).not.toContain("xai-123456789abcdef");
      expect(line).not.toContain("9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc");
    }
    expect(lines[0]).toBe("Running: OPENAI_API_KEY=[redacted] npm test…");
  });

  it("scrubs before cutting, so half a secret never survives the cut", () => {
    const line = toolActivity("Bash", { command: `${"x".repeat(30)} ANTHROPIC_API_KEY=${SECRET}` });
    expect(line).not.toMatch(/sk-proj/);
  });
});

describe("per-brain events", () => {
  it("Claude Code: the latest tool_use in a stream-json row", () => {
    expect(claudeActivity(JSON.parse(claudeTool("Read", { file_path: "a/b/config.yaml" })))).toBe("Reading config.yaml…");
    expect(claudeActivity({ type: "system", subtype: "init" })).toBeNull();
    expect(claudeActivity({ type: "assistant", message: { content: [{ type: "text", text: "Hi" }] } })).toBeNull();
    expect(claudeActivity({ type: "user", message: { content: [{ type: "tool_result", content: "secret" }] } })).toBeNull();
    expect(claudeActivity({ type: "result", result: "done" })).toBeNull();
  });

  it("Codex: commands, MCP tools, web searches, file changes, and reasoning headlines", () => {
    expect(codexActivity({ type: "item.started", item: { id: "1", type: "command_execution", command: "bash -lc 'npm test'", status: "in_progress" } })).toBe("Running: npm test…");
    expect(codexActivity({ type: "item.completed", item: { id: "1", type: "command_execution", command: "npm test", exit_code: 0 } })).toBeNull();
    expect(codexActivity({ type: "item.started", item: { type: "mcp_tool_call", server: "gmail", tool: "search", arguments: { query: "dentist" } } })).toBe("Searching mail for “dentist”…");
    expect(codexActivity({ type: "item.started", item: { type: "mcp_tool_call", server: "docs", tool: "web_search", arguments: {} } })).toBe("Searching the web…");
    expect(codexActivity({ type: "item.completed", item: { type: "web_search", query: "weather boston" } })).toBe("Searching the web for “weather boston”…");
    expect(codexActivity({ type: "item.completed", item: { type: "file_change", changes: [{ path: "/repo/src/main.ts", kind: "update" }] } })).toBe("Editing main.ts…");
    expect(codexActivity({ type: "item.completed", item: { type: "reasoning", text: "**Planning the inbox search**\n\nI will look at..." } })).toBe("Planning the inbox search…");
    expect(codexActivity({ type: "item.completed", item: { type: "agent_message", text: "The answer" } })).toBeNull();
    expect(codexActivity({ type: "turn.completed", usage: {} })).toBeNull();
    expect(codexActivity({ type: "thread.started", thread_id: "t" })).toBeNull();
  });

  it("Grok Build: only tool calls it reports; its final JSON is not a step", () => {
    expect(grokActivity({ sessionUpdate: "tool_call", title: "Read config.yaml", kind: "read", rawInput: { path: "config.yaml" } })).toBe("Reading config.yaml…");
    expect(grokActivity({ sessionUpdate: "tool_call", title: "List open tabs", kind: "other" })).toBe("List open tabs…");
    expect(grokActivity({ sessionUpdate: "agent_message_chunk", content: { text: "Hi" } })).toBeNull();
    expect(grokActivity({ sessionId: "s1", agentResult: "The answer" })).toBeNull();
  });

  it("Hermes gateway: tool.start, tool.generating, and tool.progress", () => {
    expect(hermesActivity("tool.start", { tool_id: "1", name: "terminal", args: { command: "pytest -q" } })).toBe("Running: pytest -q…");
    expect(hermesActivity("tool.start", { tool_id: "1", name: "web_search", args: {}, preview: "Harbor Dental" })).toBe("Searching the web…");
    expect(hermesActivity("tool.start", { tool_id: "2", name: "read_file", args: { path: "/srv/app/.env" } })).toBe("Reading .env…");
    expect(hermesActivity("tool.generating", { name: "search_files" })).toBe("Searching files…");
    expect(hermesActivity("tool.progress", { tool_id: "1", name: "x", progress: 3, total: 10, percent: 30, message: "Indexing mail" })).toBe("Indexing mail (30%)…");
    expect(hermesActivity("tool.progress", { tool_id: "1", name: "x", progress: 3 })).toBeNull();
    expect(hermesActivity("tool.complete", { tool_id: "1", name: "terminal", result: "secret output" })).toBeNull();
    expect(hermesActivity("message.delta", { text: "hi" })).toBeNull();
  });

  it("shows Thinking… only when no step was reported", () => {
    expect(THINKING).toBe("Thinking…");
    expect(activityLine("")).toBe("Thinking…");
    expect(activityLine(null)).toBe("Thinking…");
    expect(liveStatusText("  Reading a.md…  ")).toBe("Reading a.md…");
  });
});

describe("streaming CLI output", () => {
  it("handles rows split across chunks, ignores noise, and drops repeats", () => {
    const seen: string[] = [];
    const feed = cliActivityStream("claude", (line) => seen.push(line));
    const row = claudeTool("Bash", { command: "npm test" });
    feed("not json\n");
    feed(row.slice(0, 20));
    feed(`${row.slice(20)}\n${row}\n`);
    feed(`${claudeTool("Read", { file_path: "x/y.txt" })}\n{broken json\n`);
    expect(seen).toEqual(["Running: npm test…", "Reading y.txt…"]);
  });

  it("passes live steps out of runSubscriptionTurn without changing the answer", async () => {
    const lines: string[] = [];
    const stdout = [
      JSON.stringify({ type: "thread.started", thread_id: "thread-1234" }),
      JSON.stringify({ type: "item.started", item: { type: "command_execution", command: "bash -lc 'ls'" } }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Here you go." } }),
    ].join("\n");
    const turn = await runSubscriptionTurn({
      provider: "chatgpt",
      command: "codex",
      model: "chatgpt",
      prompt: "list files",
      history: "",
      sessionId: null,
      run: async (request: CliRequest) => {
        request.onStdout?.(`${stdout}\n`);
        return { code: 0, stdout, stderr: "" };
      },
      onActivity: (text) => lines.push(text),
    });
    expect(turn.ok && turn.text).toBe("Here you go.");
    expect(lines).toEqual(["Running: ls…"]);
  });

  it("Grok with only a final JSON object reports no steps (the chat shows Thinking…)", async () => {
    const lines: string[] = [];
    const stdout = JSON.stringify({ sessionId: "session-abcd", agentResult: "Hi there" });
    const turn = await runSubscriptionTurn({
      provider: "grok",
      command: "grok",
      model: "grok",
      prompt: "hi",
      history: "",
      sessionId: null,
      run: async (request) => {
        request.onStdout?.(stdout);
        return { code: 0, stdout, stderr: "" };
      },
      onActivity: (text) => lines.push(text),
    });
    expect(turn.ok).toBe(true);
    expect(lines).toEqual([]);
  });
});

describe("live line in the desk", () => {
  it("relays Claude Code steps as activity events and clears the live state after the turn", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-live-"));
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => ({ claude: true, claudeModels: ["claude-opus-5-5"], chatgpt: false, chatgptModels: [], grok: false, grokModels: [], nous: false, ollama: false, ollamaModels: [] }),
      readKey: async () => null,
      readOpenAIKey: async () => null,
      runCli: async (request) => {
        const stdout = [
          JSON.stringify({ type: "system", subtype: "init", session_id: "session-1234" }),
          claudeTool("Bash", { command: `ANTHROPIC_API_KEY=${SECRET} npm test` }),
          claudeTool("mcp__gmail__search_threads", { query: "invoice" }),
          JSON.stringify({ type: "result", subtype: "success", result: PLAN, session_id: "session-1234", is_error: false }),
        ].join("\n");
        expect(desk.liveActivity("my-bot").busy).toBe(true);
        request.onStdout?.(`${stdout}\n`);
        expect(desk.liveActivity("my-bot")).toMatchObject({ busy: true, text: "Searching mail for “invoice”…" });
        return { code: 0, stdout, stderr: "" };
      },
    });
    const events: ChatEvent[] = [];
    for await (const event of desk.streamChat("my-bot", "Run the tests", [])) events.push(event);
    const live = events.filter((event) => event.type === "activity").map((event) => (event as { text: string }).text);
    expect(live).toEqual(["Running: ANTHROPIC_API_KEY=[redacted] npm test…", "Searching mail for “invoice”…"]);
    expect(JSON.stringify(events)).not.toContain(SECRET);
    expect(events.some((event) => event.type === "done")).toBe(true);
    expect(desk.liveActivity("my-bot")).toEqual({ busy: false, text: "", startedAt: null });
    // The live line is not chat history.
    expect(desk.messages("my-bot").some((message) => message.text.includes("Searching mail"))).toBe(false);
  });

  it("relays Hermes gateway tool events for a Hermes bot", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({ server: http, handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false) });
    servers.push(wss);
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { id?: string; method?: string };
        if (msg.method === "runtime.describe") return void socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
        if (msg.method === "session.create") return void socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-live" } }));
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          const event = (type: string, payload: Record<string, unknown>) => socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type, payload } }));
          event("tool.start", { tool_id: "a", name: "terminal", args: { command: `GH_TOKEN=${SECRET} gh pr list` } });
          event("tool.complete", { tool_id: "a", name: "terminal", result: "ok" });
          event("tool.start", { tool_id: "b", name: "read_file", args: { path: "/home/me/.hermes/config.yaml" } });
          event("tool.complete", { tool_id: "b", name: "read_file" });
          event("message.complete", { text: "Two open PRs." });
        }
      });
    });
    const root = mkdtempSync(path.join(tmpdir(), "hermes-live-"));
    const home = path.join(root, "hermes");
    const data = path.join(root, "data");
    mkdirSync(path.join(home, "profiles", "front-desk"), { recursive: true });
    mkdirSync(data, { recursive: true });
    writeFileSync(path.join(home, "profiles", "front-desk", "SOUL.md"), "Hi\n");
    const runner: Runner = {
      async run(args) {
        assertHermesArgs(args);
        if (args.includes("attach")) return { code: 0, stdout: JSON.stringify({ url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }), stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      },
    };
    const desk = createDesk({ dataDir: data, env: { HERMES_HOME: home }, connect: connectWebSocket, runner });
    const events: ChatEvent[] = [];
    for await (const event of desk.streamChat("front-desk", "Any PRs?", [])) events.push(event);
    const live = events.filter((event) => event.type === "activity").map((event) => (event as { text: string }).text);
    expect(live).toEqual(["Running: GH_TOKEN=[redacted] gh pr list…", "Reading config.yaml…"]);
    expect(JSON.stringify(events)).not.toContain(SECRET);
    expect(events.some((event) => event.type === "done" && event.text === "Two open PRs.")).toBe(true);
    expect(desk.liveActivity("front-desk").busy).toBe(false);
    http.close();
  });
});
