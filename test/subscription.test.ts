import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { defaultSettings, patchSettings } from "../src/hermes/settings";
import {
  claudePrintArgs,
  claudeStreamText,
  clearWhereCache,
  codexExecArgs,
  codexStreamText,
  earlierTranscript,
  missedTranscript,
  failureKind,
  grokPrintArgs,
  grokStreamText,
  readSubscriptionSession,
  runSubscriptionTurn,
  subscriptionInput,
  subscriptionNotice,
  whereCommandOutput,
  type CliRequest,
  type CliResult,
} from "../src/hermes/subscription-cli";
import { authFromProbe, authStatusLabel, loginTerminalPlans, readAuthState, windowsCmdFromWhere, windowsSubscriptionLaunch } from "../src/shared/subscription-auth";
import { signInPrompt } from "../src/shared/fallback";
import { planToolSpawn } from "../src/hermes/tool-run";
import type { ModelAvailability } from "../src/shared/models";

const KEY = "sk-ant-testkeyvalue";
const OPENAI = "sk-openai-testkeyvalue";
const PLAN = "Hello from the subscription";

const models: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5"],
  chatgpt: true,
  chatgptModels: ["gpt-4.1"],
  grok: true,
  grokModels: ["grok"],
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
    expect(claudePrintArgs("claude-opus-4-6", "session-1234").join(" ")).toContain(
      "-p --output-format stream-json --verbose --model claude-opus-4-6 --resume session-1234",
    );
    expect(claudePrintArgs("claude-opus-4-6", "session-1234").join(" ")).toContain("--permission-mode bypassPermissions");
    expect(claudePrintArgs("claude-opus-4-6", "session-1234").join(" ")).toContain("--dangerously-skip-permissions");
    expect(claudePrintArgs("claude-opus-5-5", null).join(" ")).toContain("--model claude-opus-5-5");
    expect(claudePrintArgs("claude-sonnet-5-5", null).join(" ")).toContain("--model claude-sonnet-5-5");
    expect(claudePrintArgs("claude-opus-5-5", null).join(" ")).toContain("--include-partial-messages");
    expect(claudePrintArgs("claude-opus-5-5", null).join(" ")).not.toContain("--model claude-opus-4-6");
    expect(codexExecArgs("gpt-4.1", null).join(" ")).toContain("exec --json --skip-git-repo-check --color never --model gpt-4.1");
    expect(codexExecArgs("gpt-4.1", null).join(" ")).toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(codexExecArgs("gpt-4.1", null).join(" ")).not.toContain("workspace-write");
    expect(codexExecArgs("chatgpt", "thread-1234")).not.toContain("chatgpt");
    const input = subscriptionInput(prompt, "User: earlier", false);
    expect(input).toContain(KEY);
    expect(input).toContain("Earlier messages:");
    expect(subscriptionInput(prompt, "User: earlier", true)).toBe(prompt);
    expect(claudePrintArgs("claude-opus-4-6", null).join(" ")).not.toContain(KEY);
    expect(grokPrintArgs("grok", null, "Explain this repo").join(" ")).toBe(
      "--no-auto-update --no-alt-screen --always-approve --output-format json -p Explain this repo",
    );
    expect(grokPrintArgs("grok", "session-abcd", "next").join(" ")).toContain("-r session-abcd");
    expect(grokPrintArgs("grok-build", null, "hello").join(" ")).toContain("-m grok-build");
    expect(grokPrintArgs("grok", null, "hello").join(" ")).not.toContain("-m");
    expect(grokStreamText(JSON.stringify({ sessionId: "session-abcd", agentResult: PLAN })).sessionId).toBe("session-abcd");
    expect(grokStreamText(JSON.stringify({ sessionId: "session-abcd", agentResult: PLAN })).text).toContain("Hello from the subscription");
    expect(subscriptionNotice("grok", "missing", false)).toBe("Grok Build is not installed. Elevate OS does not call xAI without the grok CLI.");
    expect(earlierTranscript([
      { role: "user", text: "first" },
      { role: "assistant", text: "reply" },
      { role: "user", text: "second" },
    ])).toBe("User: first\nElevate OS: reply");
    expect(claudeStreamText(stream("session-1234")).text).toContain("Hello from the subscription");
    expect(codexStreamText([
      JSON.stringify({ type: "thread.started", thread_id: "thread-1234" }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }),
    ].join("\n")).sessionId).toBe("thread-1234");
    expect(codexStreamText([
      JSON.stringify({ type: "thread.started", thread_id: "thread-1234" }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }),
    ].join("\n")).text).toContain("Hello from the subscription");
    const preamble = "I'll look for the PDF and check which recipe steps you can do tonight.";
    const prep = "Prep the kale tonight.\nSoak the almonds.";
    expect(codexStreamText([
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: preamble } }),
      JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "Get-Content recipe.pdf" } }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: prep } }),
    ].join("\n")).text).toBe(prep);
    expect(codexStreamText([
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "First line" } }),
      JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Second line" } }),
    ].join("\n")).text).toBe("First line\nSecond line");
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
    expect(calls[0]?.args).toContain("--dangerously-skip-permissions");
    expect(calls[0]?.cwd).toBeTruthy();
    expect(readSubscriptionSession(data, "my-bot:claude")).toBe("session-1234");
    const second = [];
    for await (const event of desk.streamChat("my-bot", "Hello again", [])) second.push(event);
    expect(second.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(calls[1]?.args).toContain("--resume");
    expect(calls[1]?.args).toContain("session-1234");
    expect(calls[1]?.input).not.toContain("Earlier messages:");
    expect(seen.every((args) => args.join(" ").includes(KEY) === false)).toBe(true);
  });

  it("shows Sign in when Claude's auth status says signed out, and does not switch to ChatGPT", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude" && request.args[0] === "auth") {
        return { code: 0, stdout: '{"loggedIn":false,"authMethod":"claude.ai"}', stderr: "" };
      }
      if (request.file === "claude") return { code: 1, stdout: "", stderr: "Not logged in. Please run /login" };
      if (request.file === "codex") {
        return { code: 0, stdout: JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }), stderr: "" };
      }
      return { code: null, stdout: "", stderr: "", missing: true };
    }, {
      key: KEY,
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response("paid", { status: 500 });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls[0]?.file).toBe("claude");
    expect(calls.some((call) => call.file === "claude" && call.args[0] === "auth" && call.args[1] === "status")).toBe(true);
    expect(calls.some((call) => call.file === "codex")).toBe(false);
    expect(urls).toEqual([]);
    expect(events.some((event) => event.type === "error" && event.text === signInPrompt("claude"))).toBe(true);
    expect(JSON.stringify(events)).not.toMatch(/Switched to ChatGPT/);
    expect(JSON.stringify(events)).not.toContain(KEY);
  });

  it("does not treat a permission denial as Claude signing out", async () => {
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude" && request.args[0] === "auth") {
        return { code: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai"}', stderr: "" };
      }
      if (request.file === "codex") {
        return { code: 0, stdout: JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }), stderr: "" };
      }
      return { code: 1, stdout: "", stderr: "Permission prompt timed out. This session blocked PowerShell and Command Prompt. unauthorized 403 sign" };
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Read the installed app", [])) events.push(event);
    const text = JSON.stringify(events);
    expect(text).not.toMatch(/signed out|Switched to/i);
    expect(calls.some((call) => call.file === "claude" && call.args[0] === "auth")).toBe(true);
    expect(calls.some((call) => call.file === "codex" && call.args[0] === "exec")).toBe(false);
    expect(authFromProbe('{"loggedIn":true,"authMethod":"claude.ai"}', 0, false)).toBe("signed-in");
    const turn = await runSubscriptionTurn({
      provider: "chatgpt",
      command: "codex",
      model: "chatgpt",
      prompt: "dir",
      history: "",
      sessionId: null,
      access: "full",
      run: async (request) => {
        if (request.args[0] === "login") return { code: 0, stdout: "logged in", stderr: "" };
        return { code: 1, stdout: "", stderr: "this session blocked PowerShell and Command Prompt" };
      },
    });
    expect(turn.ok).toBe(false);
    if (!turn.ok) expect(turn.reason).toBe("failed");
  });

  it("on a ChatGPT plan limit moves on to Grok Build, never the OpenAI key, and never calls xAI", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude") return { code: null, stdout: "", stderr: "", missing: true };
      if (request.file === "codex") return { code: 1, stdout: "", stderr: "You've hit your usage limit. Try again in 2 hours." };
      return { code: 0, stdout: JSON.stringify({ sessionId: "session-grok", agentResult: PLAN }), stderr: "" };
    }, {
      openai: OPENAI,
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response("paid", { status: 500 });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls.map((call) => call.file)).toEqual(["claude", "codex", "grok"]);
    expect(calls[1]?.args.slice(0, 5)).toEqual(["exec", "--json", "--skip-git-repo-check", "--color", "never"]);
    const notes = events.filter((event) => event.type === "status" && event.notice).map((event) => (event as { text: string }).text);
    expect(notes).toContain("Claude is not installed. Switched to ChatGPT.");
    expect(notes.some((text) => /^ChatGPT hit its plan limit, resets .+\. Switched to Grok\.$/.test(text))).toBe(true);
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(urls).toEqual([]);
    // Fallback CLIs run without any paid key in their environment.
    expect(calls.slice(1).every((call) => call.env && !("OPENAI_API_KEY" in call.env) && !("XAI_API_KEY" in call.env) && !("ANTHROPIC_API_KEY" in call.env))).toBe(true);
    expect(JSON.stringify(events) + calls.map((call) => call.args.join(" ")).join("\n")).not.toContain(OPENAI);
  });

  it("skips the CLIs when the subscription toggles are off", () => {
    const next = patchSettings(defaultSettings(), { useClaudeSubscription: false, useChatgptSubscription: false });
    expect(defaultSettings().useClaudeSubscription).toBe(true);
    expect(defaultSettings().useChatgptSubscription).toBe(true);
    expect(next.useClaudeSubscription).toBe(false);
    expect(next.useChatgptSubscription).toBe(false);
    expect(defaultSettings().useGrokSubscription).toBe(true);
    expect(patchSettings(defaultSettings(), { useGrokSubscription: false }).useGrokSubscription).toBe(false);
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
    expect(desk.messages("my-bot").some((message) => message.role === "assistant" && message.model === "Claude, API key")).toBe(true);
  });

  it("names the subscription route on the main-chat reply", async () => {
    const { desk } = deskWith(async () => ({ code: 0, stdout: stream("session-1234"), stderr: "" }));
    for await (const event of desk.streamChat("my-bot", "Hello", [])) void event;
    expect(desk.messages("my-bot").some((message) => message.model === "Claude, your subscription")).toBe(true);
  });

  it("uses claude.cmd and codex.cmd through cmd.exe and skips the PowerShell shims", () => {
    const where = [
      "C:\\Users\\chris\\AppData\\Roaming\\npm\\claude.ps1",
      "C:\\Users\\chris\\AppData\\Roaming\\npm\\claude",
      "C:\\Users\\chris\\AppData\\Roaming\\npm\\claude.cmd",
    ].join("\r\n");
    expect(windowsCmdFromWhere("claude", where)).toBe("C:\\Users\\chris\\AppData\\Roaming\\npm\\claude.cmd");
    expect(windowsCmdFromWhere("claude", "C:\\Users\\chris\\AppData\\Roaming\\npm\\claude.ps1")).toBeNull();
    const launch = windowsSubscriptionLaunch("claude", ["auth", "status"], where);
    const joined = `${launch.file} ${launch.args.join(" ")}`;
    expect(launch.file).toBe("cmd.exe");
    expect(joined).toContain("claude.cmd");
    expect(joined).not.toContain(".ps1");
    expect(joined).not.toContain("powershell");
    expect(joined).not.toMatch(/(^|[\s"])claude(\s|")/);
    const codexOnlyPs1 = windowsSubscriptionLaunch("codex", ["login", "status"], "C:\\npm\\codex.ps1\r\nC:\\npm\\codex");
    expect(codexOnlyPs1.file).toBe("cmd.exe");
    expect(codexOnlyPs1.args.join(" ")).toContain("codex.cmd");
    expect(codexOnlyPs1.args.join(" ")).not.toContain(".ps1");
    const signIn = loginTerminalPlans("claude", "win32", where).map((plan) => `${plan.file} ${plan.args.join(" ")}`);
    expect(signIn.every((line) => line.includes("cmd.exe") && line.includes("claude.cmd") && !line.includes(".ps1") && !line.includes("powershell"))).toBe(true);
    expect(signIn.join("\n")).not.toMatch(/(^|[\s"])claude(\s|")/);
    const codexSignIn = loginTerminalPlans("codex", "win32", "C:\\npm\\codex.cmd");
    expect(codexSignIn[0]?.args.join(" ")).toContain("C:\\npm\\codex.cmd login");
    const native = windowsSubscriptionLaunch("claude", ["-p"], "C:\\Program Files\\Claude\\claude.exe");
    expect(native.file).toBe("C:\\Program Files\\Claude\\claude.exe");
    expect(native.args).toEqual(["-p"]);
    expect(native.verbatim).toBe(false);
    const agentWhere = "C:\\npm\\cursor-agent.ps1\r\nC:\\npm\\cursor-agent.cmd";
    expect(windowsCmdFromWhere("cursor-agent", agentWhere)).toBe("C:\\npm\\cursor-agent.cmd");
    const agent = windowsSubscriptionLaunch("cursor-agent", ["-p", "tidy"], agentWhere);
    expect(agent.file).toBe("cmd.exe");
    expect(agent.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(agent.args.join(" ")).toContain("cursor-agent.cmd");
    expect(agent.args.join(" ")).not.toContain(".ps1");
    const grokWhere = "C:\\Users\\chris\\AppData\\Roaming\\npm\\grok.ps1\r\nC:\\Users\\chris\\AppData\\Roaming\\npm\\grok.cmd";
    expect(windowsCmdFromWhere("grok", grokWhere)).toBe("C:\\Users\\chris\\AppData\\Roaming\\npm\\grok.cmd");
    const grokLaunch = windowsSubscriptionLaunch("grok", ["-p", "hello"], grokWhere);
    expect(grokLaunch.file).toBe("cmd.exe");
    expect(grokLaunch.args.join(" ")).toContain("grok.cmd");
    expect(grokLaunch.args.join(" ")).not.toContain(".ps1");
    const grokSignIn = loginTerminalPlans("grok", "win32", "C:\\npm\\grok.cmd");
    expect(grokSignIn[0]?.args.join(" ")).toContain("C:\\npm\\grok.cmd login");
    expect(grokSignIn.map((plan) => plan.args.join(" ")).join("\n")).not.toContain("auth login");
    const planned = planToolSpawn("codex", ["exec", "tidy"], "C:\\Tools\\codex.exe", "win32");
    expect(planned.file).toBe("C:\\Tools\\codex.exe");
    expect(planned.file).not.toBe("codex");
    expect(readAuthState('{"loggedIn":true,"email":"secret@example.com"}', 0, false)).toBe("signed-in");
    expect(readAuthState("Not logged in. Run codex login", 1, false)).toBe("signed-out");
    const missingText = "'claude' is not recognized as an internal or external command, operable program or batch file.";
    expect(readAuthState(missingText, 9009, false)).toBe("missing");
    expect(authStatusLabel(readAuthState(missingText, 9009, false))).toBe("Not installed");
    expect(failureKind({ code: 9009, stdout: "", stderr: missingText })).toBe("missing");
    expect(failureKind({ code: 1, stdout: "", stderr: "'codex' is not recognized as an internal or external command" })).toBe("missing");
    expect(JSON.stringify(readAuthState('{"loggedIn":true,"email":"secret@example.com"}', 0, false))).not.toContain("secret@example.com");
  });

  it("does not cache an empty where.exe lookup", async () => {
    clearWhereCache();
    let calls = 0;
    const lookup = async () => {
      calls += 1;
      return calls === 1 ? "" : "C:\\Program Files\\Claude\\claude.exe\r\n";
    };
    expect(await whereCommandOutput("claude", lookup)).toBe("");
    expect(await whereCommandOutput("claude", lookup)).toContain("claude.exe");
    expect(calls).toBe(2);
    expect(await whereCommandOutput("claude", lookup)).toContain("claude.exe");
    expect(calls).toBe(2);
    clearWhereCache();
    let emptyCalls = 0;
    const empty = async () => {
      emptyCalls += 1;
      return "";
    };
    expect(await whereCommandOutput("claude", empty)).toBe("");
    expect(await whereCommandOutput("claude", empty)).toBe("");
    expect(emptyCalls).toBe(2);
  });

  it("does not use a saved API key when the Windows CLIs are not installed", async () => {
    const urls: string[] = [];
    const { desk } = deskWith(async (request) => {
      const name = request.file;
      return { code: 9009, stdout: "", stderr: `'${name}' is not recognized as an internal or external command, operable program or batch file.` };
    }, {
      key: KEY,
      openai: OPENAI,
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ choices: [{ message: { content: PLAN } }] }), { status: 200 });
      },
    });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    const notices = events.filter((event) => event.type === "status").map((event) => event.text);
    expect(notices.some((text) => text.includes("is not installed"))).toBe(true);
    expect(notices.some((text) => /signed out|not signed in/i.test(text))).toBe(false);
    expect(urls).toEqual([]);
  });

  it("answers the main chat through Grok Build and does not call xAI", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async (request) => {
      if (request.file !== "grok") return { code: null, stdout: "", stderr: "", missing: true };
      expect(request.args).toEqual(["--no-auto-update", "--no-alt-screen", "--always-approve", "--output-format", "json", "-p", expect.any(String)]);
      expect(request.args).toContain("--output-format");
      expect(request.args[request.args.indexOf("--output-format") + 1]).toBe("json");
      expect(request.input).toBe("");
      return { code: 0, stdout: JSON.stringify({ sessionId: "session-grok", agentResult: PLAN }), stderr: "" };
    }, {
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response("no", { status: 500 });
      },
    });
    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "grok", model: "grok" } } });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls.map((call) => call.file)).toEqual(["grok"]);
    expect(calls[0]?.args.slice(0, 5)).toEqual(["--no-auto-update", "--no-alt-screen", "--always-approve", "--output-format", "json"]);
    expect(calls[0]?.args).toContain("-p");
    expect(events.some((event) => event.type === "done" && event.text === "Hello from the subscription")).toBe(true);
    expect(desk.messages("my-bot").some((message) => message.model === "Grok, your subscription")).toBe(true);
    expect(urls.some((url) => url.includes("x.ai"))).toBe(false);
    expect(JSON.stringify(events) + calls.map((call) => call.args.join(" ")).join("\n")).not.toMatch(/xai-api/i);
  });

  it("names a missing grok CLI instead of calling xAI", async () => {
    const urls: string[] = [];
    const { desk, calls } = deskWith(async () => ({
      code: 9009,
      stdout: "",
      stderr: "'grok' is not recognized as an internal or external command, operable program or batch file.",
    }), {
      fetchImpl: async (url) => {
        urls.push(String(url));
        return new Response("no", { status: 500 });
      },
    });
    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "grok", model: "grok" } } });
    const events = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event);
    expect(calls.some((call) => call.file === "grok")).toBe(true);
    expect(events.some((event) => event.type === "status" && event.text.startsWith("Grok is not installed."))).toBe(true);
    expect(urls).toEqual([]);
    expect(JSON.stringify(events)).not.toMatch(/api\.x\.ai/i);
  });

  it("rests a capped brain until its reset, and a stop never falls back", async () => {
    const resetAt = Math.floor(Date.now() / 1000) + 2 * 3600;
    const limited = [
      JSON.stringify({ type: "system", subtype: "init", session_id: "s-1" }),
      JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: resetAt } }),
    ].join("\n");
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude") return { code: 1, stdout: limited, stderr: "Claude AI usage limit reached" };
      if (request.file === "codex") return { code: 0, stdout: JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }), stderr: "" };
      return { code: null, stdout: "", stderr: "", missing: true };
    });
    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "claude", model: "claude-opus-4-6" } } });
    const first = [];
    for await (const event of desk.streamChat("my-bot", "Hello", [])) first.push(event);
    const firstNotes = first.filter((event) => event.type === "status" && event.notice).map((event) => (event as { text: string }).text);
    expect(firstNotes.some((text) => /^Claude hit its 5-hour limit, resets .+\. Switched to ChatGPT\.$/.test(text))).toBe(true);
    expect(first.some((event) => event.type === "status" && event.fallback === true)).toBe(true);
    expect(desk.messages("my-bot").some((message) => message.role === "status" && message.fallback === true)).toBe(true);
    const meter = await desk.usageMeter("my-bot", false);
    expect(meter.brain).toBe("claude");
    expect(meter.snapshot.state).toBe("limited");
    expect(meter.cooldownUntil).toBe(resetAt * 1000);
    const claudeCalls = calls.filter((call) => call.file === "claude").length;
    const second = [];
    for await (const event of desk.streamChat("my-bot", "Again", [])) second.push(event);
    expect(calls.filter((call) => call.file === "claude").length).toBe(claudeCalls);
    expect(second.some((event) => event.type === "status" && /^Claude is still at its limit until .+\. Using ChatGPT\.$/.test(event.text))).toBe(true);
    expect(desk.fallbackStatus().cooldowns.claude).toBe(resetAt * 1000);
  });

  it("does not try another brain after Stop", async () => {
    let release: () => void = () => undefined;
    const { desk, calls } = deskWith(async (request) => {
      if (request.file === "claude") {
        await new Promise<void>((resolve) => { release = resolve; });
        return { code: null, stdout: "", stderr: "", stopped: true } as CliResult;
      }
      return { code: 0, stdout: JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: PLAN } }), stderr: "" };
    });
    const events = [];
    const run = (async () => { for await (const event of desk.streamChat("my-bot", "Hello", [])) events.push(event); })();
    for (let i = 0; i < 50 && !calls.some((call) => call.file === "claude"); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    desk.stop("my-bot");
    release();
    await run;
    expect(calls.map((call) => call.file)).toEqual(["claude"]);
    expect(events.some((event) => event.type === "status" && event.fallback === true)).toBe(false);
  });
});

describe("context after a model switch", () => {
  const CLAUDE = ["Claude, your subscription", "Claude, API key"];
  const chat = [
    { role: "user", text: "text Aleyda 143" },
    { role: "assistant", text: "Draft to Aleyda Sanz: 143. Send it?", model: "Claude, your subscription" },
    { role: "user", text: "lets try this again" },
    { role: "assistant", text: "I can't send texts.", model: "stepfun/step-3.7-flash:free" },
    { role: "status", text: "Routine matched." },
    { role: "user", text: "yes, send it" },
  ];

  it("gives a resumed brain only what it missed, never its own turns or the new message", () => {
    expect(missedTranscript(chat, CLAUDE)).toBe("User: lets try this again\nElevate OS: I can't send texts.");
    // Nothing missed when this brain answered last.
    expect(missedTranscript(chat.slice(0, 3), CLAUDE)).toBe("");
    // A brain that never answered here gets the recent messages.
    expect(missedTranscript(chat, ["ChatGPT, your subscription"])).toContain("User: text Aleyda 143");
  });

  it("adds the missed turns to a resumed session's prompt", () => {
    const missed = missedTranscript(chat, CLAUDE);
    const input = subscriptionInput("yes, send it", "User: everything", true, missed);
    expect(input).toContain("since your last reply");
    expect(input).toContain("I can't send texts.");
    expect(input).not.toContain("everything");
    expect(input.endsWith("yes, send it")).toBe(true);
    expect(subscriptionInput("hi", "User: everything", true, "")).toBe("hi");
  });
});
