import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { claudeDesktopLaunch } from "../src/hermes/claude-desktop";
import { syncHermesMcp } from "../src/hermes/hermes-mcp";
import { startMcpHttp } from "../src/hermes/mcp-host";
import { handleMcp } from "../src/hermes/mcp-server";
import { claudePrintArgs, codexExecArgs, runSubscriptionTurn } from "../src/hermes/subscription-cli";
import { runStdioBridge } from "../src/hermes/stdio-bridge";
import { DEFAULT_CLAUDE_MODEL } from "../src/shared/brain";
import { chooseModel, DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, type ModelAvailability } from "../src/shared/models";
import { looksLikeTexting, PHONE_TURN_TIMEOUT_MS, phoneToolsState, SEND_SMS_TIMEOUT_MS, TEXTING_FOLLOW_UP_MS, TEXTING_NEEDS_BRAIN, TextingChats } from "../src/shared/phone-tools";
import { BRAIN_CLIENT_FLAG, brainBridgeLaunch, claudeBrainMcpConfig, codexLocalMcpArgs } from "../src/shared/session-mcp";

const LAUNCH = claudeDesktopLaunch("C:\\My Bot\\My Bot.exe", "app", true);
const TOKEN = "per-launch-token-DO-NOT-WRITE";

const free: ModelAvailability = {
  claude: false, claudeModels: [], chatgpt: false, chatgptModels: [], grok: true, grokModels: ["grok"],
  nous: true, ollama: true, ollamaModels: ["llama3"],
};
const withClaude: ModelAvailability = { ...free, claude: true, claudeModels: [DEFAULT_CLAUDE_MODEL] };
const withChatgpt: ModelAvailability = { ...free, chatgpt: true, chatgptModels: ["gpt-5.5"] };

describe("texting router", () => {
  it("recognises texting requests", () => {
    expect(looksLikeTexting('Text Aleyda Sanz "this is just a test"')).toBe(true);
    expect(looksLikeTexting("send a text to Mom saying I'm late")).toBe(true);
    expect(looksLikeTexting("what are my texts")).toBe(true);
    expect(looksLikeTexting("check my new text messages")).toBe(true);
    expect(looksLikeTexting("fix the bug in this function")).toBe(false);
    expect(looksLikeTexting("what is a text file")).toBe(false);
  });

  it("finds a texting request anywhere in the message, not only at the start", () => {
    // Sent from the phone on 12/13; it went to the free model because "text" was not the first word.
    for (const yes of [
      "lets try this again, please text Aleyda Sanz at 772-418-0355, and the message is: 143",
      "ok now text Aleyda 143",
      "I need you to text Aleyda",
      "text 772-418-0355 hello",
      "Can you please text (772) 418-0355 hi",
      "send 143 to 772-418-0355",
      "message Aleyda saying hi",
    ]) expect(looksLikeTexting(yes), yes).toBe(true);
    for (const no of [
      "put the text in bold",
      "copy this text to the clipboard",
      "summarize the text of this pdf",
      "translate text from spanish",
      "make the text bigger",
      "text me when it's done",
      "convert text to speech",
      "add alt text to the images",
      "replace text in the file",
      "call me at 772-418-0355",
      "my number is 772-418-0355",
    ]) expect(looksLikeTexting(no), no).toBe(false);
  });

  it("prefers Claude, then ChatGPT, for texting when the phone is connected", () => {
    const order = ["nous", "chatgpt", "claude"] as const;
    const both = chooseModel("text Aleyda hi", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, { ...withClaude, chatgpt: true, chatgptModels: ["gpt-5.5"] }, "nous", order, true);
    expect(both.provider).toBe("claude");
    const codex = chooseModel("text Aleyda hi", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, withChatgpt, "nous", order, true);
    expect(codex.provider).toBe("chatgpt");
  });

  it("says texting needs Claude or ChatGPT instead of falling to a free model", () => {
    const decision = chooseModel("text Aleyda hi", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, free, "nous", ["nous", "claude"], true);
    expect(decision.provider).toBeNull();
    expect(decision.reason).toBe(TEXTING_NEEDS_BRAIN);
  });

  it("does not change ordinary routing, or routing while the phone is off", () => {
    const order = ["nous", "claude"] as const;
    expect(chooseModel("hello there", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, withClaude, "nous", order, true).provider).toBe("claude");
    expect(chooseModel("text Aleyda hi", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, free, "nous", order, false).provider).toBe("nous");
  });

  it("keeps the owner's yes on the texting brain after a draft", () => {
    // The rules make the brain draft first and wait. "yes, send it" must not fall to the free Hermes model.
    const order = ["nous", "claude"] as const;
    expect(looksLikeTexting("yes, send it")).toBe(false);
    expect(chooseModel("yes, send it", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, { ...withClaude, nous: true }, "nous", order, true, true).provider).toBe("claude");
    expect(chooseModel("yes", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, withChatgpt, "nous", order, true, true).provider).toBe("chatgpt");
    // Phone gone: the follow-up flag alone changes nothing.
    expect(chooseModel("yes", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, free, "nous", order, false, true).provider).toBe("nous");
  });

  it("remembers a texting chat only inside the follow-up window", () => {
    let now = 1_000_000;
    const chats = new TextingChats(() => now);
    expect(chats.active("bot")).toBe(false);
    chats.mark("bot");
    now += TEXTING_FOLLOW_UP_MS - 1;
    expect(chats.active("bot")).toBe(true);
    expect(chats.active("other")).toBe(false);
    now += 1;
    expect(chats.active("bot")).toBe(false);
    chats.mark("bot");
    chats.clear("bot");
    expect(chats.active("bot")).toBe(false);
  });

  it("reports why the tools are unavailable", () => {
    expect(phoneToolsState({ connected: false, brain: "claude" }).available).toBe(false);
    expect(phoneToolsState({ connected: false, brain: "claude" }).reason).toMatch(/phone is not connected/);
    expect(phoneToolsState({ connected: true, brain: "grok", brainName: "Grok Build" }).reason).toMatch(/Grok Build cannot use/);
    expect(phoneToolsState({ connected: true, brain: "chatgpt" })).toEqual({ available: true, reason: "" });
    expect(phoneToolsState({ connected: true, brain: null }).available).toBe(true);
  });
});

describe("Elevate OS MCP for brains", () => {
  it("puts the my-bot stdio entry in Claude's config without secrets", () => {
    const config = JSON.parse(claudeBrainMcpConfig([], LAUNCH)) as { mcpServers: Record<string, Record<string, unknown>> };
    expect(config.mcpServers["my-bot"]).toEqual({ type: "stdio", command: LAUNCH.command, args: [...LAUNCH.args, BRAIN_CLIENT_FLAG], env: { ELECTRON_RUN_AS_NODE: "1" } });
    expect(JSON.stringify(config)).not.toMatch(/token|bearer/i);
  });

  it("keeps vault servers https-only next to the local entry", () => {
    const config = JSON.parse(claudeBrainMcpConfig([
      { id: "gh", url: "https://api.example.com/mcp", token: "t" },
      { id: "evil", url: "http://127.0.0.1:9/mcp", token: "t" },
    ], LAUNCH)) as { mcpServers: Record<string, unknown> };
    expect(Object.keys(config.mcpServers).sort()).toEqual(["gh", "my-bot"]);
  });

  it("builds Claude and Codex arguments with the entry", () => {
    expect(claudePrintArgs("m", null, undefined, [], { mcpConfig: "/tmp/brain-mcp.json" })).toContain("--mcp-config");
    expect(claudePrintArgs("m", null, undefined, [])).not.toContain("--mcp-config");
    // Standard access lists allowed tools; headless Claude refuses anything else, so the phone tools must be listed.
    const standard = claudePrintArgs("m", null, "standard", [], { mcpConfig: "/tmp/brain-mcp.json" });
    expect(standard.join(" ")).toContain("--allowedTools mcp__my-bot");
    expect(claudePrintArgs("m", null, "standard", []).join(" ")).not.toContain("mcp__my-bot");
    const mcp = codexLocalMcpArgs(LAUNCH);
    expect(mcp).toEqual([
      "-c", `mcp_servers.my_bot.command=${JSON.stringify(LAUNCH.command)}`,
      "-c", `mcp_servers.my_bot.args=${JSON.stringify([...LAUNCH.args, BRAIN_CLIENT_FLAG])}`,
      "-c", `mcp_servers.my_bot.env={ELECTRON_RUN_AS_NODE="1"}`,
    ]);
    const args = codexExecArgs("chatgpt", null, undefined, [], mcp);
    expect(args.join(" ")).toContain("mcp_servers.my_bot.command");
    expect(codexExecArgs("chatgpt", null, undefined, []).join(" ")).not.toContain("mcp_servers");
    expect(brainBridgeLaunch(brainBridgeLaunch(LAUNCH)).args).toEqual([...LAUNCH.args, BRAIN_CLIENT_FLAG]);
  });

  it("writes the entry into each Hermes profile, keeps other settings, and is idempotent", () => {
    const home = mkdtempSync(path.join(tmpdir(), "hermes-mcp-"));
    const dir = path.join(home, "profiles", "texts");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "config.yaml"), "model:\n  provider: nous\nmcp_servers:\n  other:\n    command: node\n");
    const first = syncHermesMcp({ hermesHome: home, launch: LAUNCH });
    expect(first.find((row) => row.slug === "texts")?.written).toBe(true);
    const text = readFileSync(path.join(dir, "config.yaml"), "utf8");
    const config = parse(text) as { model: { provider: string }; mcp_servers: Record<string, { command: string; args: string[] }> };
    expect(config.model.provider).toBe("nous");
    expect(config.mcp_servers.other.command).toBe("node");
    expect(config.mcp_servers["my-bot"]).toEqual({ command: LAUNCH.command, args: [...LAUNCH.args, BRAIN_CLIENT_FLAG], env: { ELECTRON_RUN_AS_NODE: "1" } });
    expect(text).not.toMatch(/token|bearer/i);
    expect(syncHermesMcp({ hermesHome: home, launch: LAUNCH }).find((row) => row.slug === "texts")?.written).toBe(false);
    syncHermesMcp({ hermesHome: home, launch: null });
    const removed = parse(readFileSync(path.join(dir, "config.yaml"), "utf8")) as { mcp_servers: Record<string, unknown> };
    expect(removed.mcp_servers["my-bot"]).toBeUndefined();
    expect(removed.mcp_servers.other).toBeDefined();
  });

  it("lists only phone tools for a brain client, and only while the phone is connected", async () => {
    const ctx = (connected: boolean, client: "brain" | "desktop") => ({
      client,
      tools: () => [{ name: "mybot_gmail", description: "Gmail.", toolId: "gmail" }],
      call: async () => "ran",
      phone: { connected: () => connected, call: async () => "{}" },
    });
    const names = async (connected: boolean, client: "brain" | "desktop") => {
      const out = await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx(connected, client)) as { result: { tools: { name: string }[] } };
      return out.result.tools.map((tool) => tool.name);
    };
    expect(await names(true, "brain")).toEqual(["mybot_phone_searchContacts", "mybot_phone_recentMessages", "mybot_phone_querySmsInbox", "mybot_phone_sendSms"]);
    expect(await names(false, "brain")).toEqual(["mybot_phone_searchContacts", "mybot_phone_recentMessages", "mybot_phone_querySmsInbox", "mybot_phone_sendSms"]);
    expect(await names(true, "desktop")).toContain("mybot_gmail");
    const denied = await handleMcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "mybot_gmail", arguments: { task: "x" } } }, ctx(true, "brain")) as { result: { isError: boolean } };
    expect(denied.result.isError).toBe(true);
  });

  it("carries the brain flag over the bridge and keeps the token out of config files", async () => {
    const seen: string[] = [];
    const host = await startMcpHttp({
      token: TOKEN,
      handle: async (message, info) => {
        seen.push(info.client);
        return { jsonrpc: "2.0", id: (message as { id: number }).id, result: {} };
      },
    });
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-bridge-"));
    const sessionPath = path.join(dir, "mcp-session.json");
    writeFileSync(sessionPath, JSON.stringify({ port: host.port, token: TOKEN }));
    const run = async (client?: "brain") => {
      const { Readable, Writable } = await import("node:stream");
      const stdin = Readable.from([Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })}\n`)]);
      const stdout = new Writable({ write(_chunk, _enc, done) { done(); } });
      await runStdioBridge({ sessionPath, stdin, stdout, client });
    };
    await run("brain");
    await run();
    await host.close();
    expect(seen).toEqual(["brain", "desktop"]);
    const configs = [
      claudeBrainMcpConfig([], LAUNCH),
      codexLocalMcpArgs(LAUNCH).join("\n"),
    ].join("\n");
    expect(configs).not.toContain(TOKEN);
    expect(readFileSync(sessionPath, "utf8")).toContain(TOKEN);
  });
});

describe("texting turn length", () => {
  it("lets a turn with the phone tools outlast the phone's 5-minute confirm window", async () => {
    const seen: (number | undefined)[] = [];
    const run = async (request: { args: string[]; timeoutMs?: number }) => {
      if (request.args[0] === "--help" || request.args[0] === "login" || request.args[0] === "auth") return { code: 0, stdout: "", stderr: "" };
      seen.push(request.timeoutMs);
      return { code: 1, stdout: "", stderr: "stop here" };
    };
    const base = { provider: "chatgpt" as const, command: "codex", model: "chatgpt", prompt: "yes", history: "", sessionId: null, access: "full" as const, run };
    await runSubscriptionTurn(base);
    await runSubscriptionTurn({ ...base, mcp: { claudeConfig: "", codexArgs: [] }, timeoutMs: PHONE_TURN_TIMEOUT_MS });
    expect(seen[0]).toBeUndefined();
    expect(seen.at(-1)).toBe(PHONE_TURN_TIMEOUT_MS);
    expect(PHONE_TURN_TIMEOUT_MS).toBeGreaterThan(SEND_SMS_TIMEOUT_MS);
  });
});
