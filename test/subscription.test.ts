import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { defaultSettings, patchSettings } from "../src/hermes/settings";
import {
  claudePrintArgs,
  claudeStreamText,
  codexExecArgs,
  codexStreamText,
  earlierTranscript,
  readSubscriptionSession,
  subscriptionInput,
  subscriptionNotice,
  type CliRequest,
  type CliResult,
} from "../src/hermes/subscription-cli";
import type { ModelAvailability } from "../src/shared/models";

const KEY = "sk-ant-testkeyvalue";
const OPENAI = "sk-openai-testkeyvalue";
const PLAN = "{\"steps\":[],\"direct\":\"Hello from the subscription\"}";

const models: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5"],
  chatgpt: true,
  chatgptModels: ["gpt-4.1"],
  nous: false,
  ollama: false,
  ollamaModels: [],
};

function stream(sessionId: string): string {
  return [
    JSON.stringify({ type: "system", subtype: "init", session_id: sessionId }),
    JSON.stringify({ type: "result", subtype: "success", result: PLAN, session_id: sessionId, is_error: false }),
  ].join("\n");
}

function deskWith(run: (request: CliRequest) => Promise<CliResult>, extra: { key?: string | null; openai?: string | null; fetchImpl?: typeof fetch } = {}) {
  const data = mkdtempSync(path.join(tmpdir(), "mybot-sub-"));
  const calls: CliRequest[] = [];
  const desk = createDesk({
    dataDir: data,
    env: { HERMES_HOME: path.join(data, "missing-hermes") },
    modelAvailability: async () => models,
    readKey: async () => extra.key ?? null,
    readOpenAIKey: async () => extra.openai ?? null,
    fetchImpl: extra.fetchImpl,
    runCli: async (request) => {
      calls.push(request);
      return run(request);
    },
  });
  return { desk, calls, data };
}

describe("subscription CLIs", () => {
  it("keeps the prompt and any key off the Claude and Codex command lines", () => {
    const prompt = `tidy this\n${KEY}`;
    expect(claudePrintArgs("claude-opus-5-5", "session-1234").join(" ")).toBe(
      "-p --output-format stream-json --verbose --model claude-opus-5-5 --resume session-1234",
    );
    expect(codexExecArgs("gpt-4.1", null).join(" ")).toBe("exec --json --skip-git-repo-check --color never --model gpt-4.1");
    expect(codexExecArgs("chatgpt", "thread-1234")).not.toContain("chatgpt");
    const input = subscriptionInput(prompt, "User: earlier", false);
    expect(input).toContain(KEY);
    expect(input).toContain("Earlier messages:");
    expect(subscriptionInput(prompt, "User: earlier", true)).toBe(prompt);
    expect(claudePrintArgs("claude-opus-5-5", null).join(" ")).not.toContain(KEY);
    expect(earlierTranscript([
      { role: "user", text: "first" },
      { role: "assistant", text: "reply" },
      { role: "user", text: "second" },
    ])).toBe("User: first\nMy Bot: reply");
    expect(claudeStreamText(stream("session-1234")).text).toContain("Hello from the subscription");
    expect(codexStreamText([
      JSON.stringify({ type: "thread.started", thread_id: "thread-1234" }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }),
    ].join("\n")).sessionId).toBe("thread-1234");
  });

  it("answers the main chat through Claude Code and resumes that session", async () => {
    const seen: string[][] = [];
    const { desk, calls, data } = deskWith(async (request) => {
      seen.push(request.args);
      expect(request.args.join(" ")).not.toContain(KEY);
      expect(request.input).toContain("Hello");
      return { code: 0, stdout: stream("session-1234"), stderr: "" };
    });
    const first = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) first.push(event);
    expect(first.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(calls[0]?.file).toBe("claude");
    expect(calls[0]?.args.slice(0, 4)).toEqual(["-p", "--output-format", "stream-json", "--verbose"]);
    expect(calls[0]?.args).not.toContain("--resume");
    expect(readSubscriptionSession(data, "my-bot:claude")).toBe("session-1234");
    const second = [];
    for await (const event of desk.streamChat("my-bot", "Hello again", [])) second.push(event);
    expect(second.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(calls[1]?.args).toContain("--resume");
    expect(calls[1]?.args).toContain("session-1234");
    expect(calls[1]?.input).not.toContain("Earlier messages:");
    expect(seen.every((args) => args.join(" ").includes(KEY) === false)).toBe(true);
  });

  it("falls back to the Anthropic key when Claude Code is signed out", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async () => ({ code: 1, stdout: "", stderr: "Not logged in. Please run /login" }), {
      key: KEY,
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ content: [{ type: "text", text: PLAN }], model: "claude-opus-5-5" }), { status: 200 });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls).toHaveLength(1);
    expect(events.some((event) => event.type === "status" && event.notice && event.text === subscriptionNotice("claude", "signed-out", true))).toBe(true);
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(urls).toEqual(["https://api.anthropic.com/v1/messages"]);
    expect(JSON.stringify(events)).not.toContain(KEY);
  });

  it("uses Codex for ChatGPT, then the OpenAI key on a plan limit, and never calls xAI", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude") return { code: null, stdout: "", stderr: "", missing: true };
      return { code: 1, stdout: "", stderr: "You've hit your usage limit" };
    }, {
      openai: OPENAI,
      fetchImpl: async (url, init) => {
        urls.push(String(url));
        const body = JSON.parse(String(init?.body)) as { model?: string };
        expect(body.model).toBe("gpt-4.1");
        expect(JSON.stringify(init?.headers)).not.toMatch(/xai|x\.ai/i);
        return new Response(JSON.stringify({ choices: [{ message: { content: PLAN } }] }), { status: 200 });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls.map((call) => call.file)).toEqual(["claude", "codex"]);
    expect(calls[1]?.args.slice(0, 5)).toEqual(["exec", "--json", "--skip-git-repo-check", "--color", "never"]);
    expect(events.some((event) => event.type === "status" && event.text.includes("Claude Code is not installed"))).toBe(true);
    expect(events.some((event) => event.type === "status" && event.text === subscriptionNotice("chatgpt", "limit", true))).toBe(true);
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(urls).toEqual(["https://api.openai.com/v1/chat/completions"]);
    expect(urls.some((url) => url.includes("x.ai"))).toBe(false);
    expect(JSON.stringify(events) + calls.map((call) => call.args.join(" ")).join("\n")).not.toContain(OPENAI);
  });

  it("skips the CLIs when the subscription toggles are off", () => {
    const next = patchSettings(defaultSettings(), { useClaudeSubscription: false, useChatgptSubscription: false });
    expect(defaultSettings().useClaudeSubscription).toBe(true);
    expect(defaultSettings().useChatgptSubscription).toBe(true);
    expect(next.useClaudeSubscription).toBe(false);
    expect(next.useChatgptSubscription).toBe(false);
  });

  it("calls the API key directly when Use my subscription is off", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async () => ({ code: 0, stdout: stream("session-1234"), stderr: "" }), {
      key: KEY,
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ content: [{ type: "text", text: PLAN }], model: "claude-opus-5-5" }), { status: 200 });
      },
    });
    desk.updateSettings({ useClaudeSubscription: false });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls).toEqual([]);
    expect(urls).toEqual(["https://api.anthropic.com/v1/messages"]);
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
  });
});
