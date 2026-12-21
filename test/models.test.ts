import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { otherChatDigest } from "../src/hermes/chat-digest";
import { createDesk } from "../src/hermes/service";
import { defaultSettings, patchSettings } from "../src/hermes/settings";
import { cliInvocation, planToolSpawn } from "../src/hermes/tool-run";
import { DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL } from "../src/shared/brain";
import {
  chooseModel,
  cleanModelChoice,
  cleanRouteTable,
  classifyRequest,
  DEFAULT_MODEL_CHOICE,
  DEFAULT_ROUTE_TABLE,
  fastClaude,
  modelAllowed,
  modelGroups,
  type ModelAvailability,
} from "../src/shared/models";
import { claudeMcpConfig, codexMcpLaunch } from "../src/shared/session-mcp";

const connected: ModelAvailability = {
  claude: true,
  claudeModels: [DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL, "claude-haiku-4-5"],
  chatgpt: true,
  chatgptModels: ["gpt-5.4"],
  grok: true,
  grokModels: ["grok"],
  nous: true,
  ollama: true,
  ollamaModels: ["llama3"],
};

describe("model routing", () => {
  it("tags a request on this computer and keeps private on Ollama", () => {
    expect(classifyRequest("fix the typescript bug").tag).toBe("coding");
    expect(classifyRequest("why does this design trade off").tag).toBe("reasoning");
    expect(classifyRequest("what time is it").tag).toBe("quick");
    expect(classifyRequest("search the web for the docs").tag).toBe("search");
    expect(classifyRequest("keep this local please").tag).toBe("private");
    const local = chooseModel("keep this local", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, {
      ...connected,
      ollama: false,
      ollamaModels: [],
    });
    expect(local.order).toEqual([]);
    expect(local.provider).toBeNull();
    const ready = chooseModel("keep this local", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected);
    expect(ready.order).toEqual(["ollama"]);
    expect(ready.model).toBe("llama3");
  });

  it("does not switch a manual pick and drops grok ids", () => {
    const manual = chooseModel("write the function", { mode: "manual", provider: "nous", model: "nous" }, DEFAULT_ROUTE_TABLE, connected);
    expect(manual.order).toEqual(["nous"]);
    expect(manual.label).toBe("Nous");
    const offline = chooseModel("write the function", { mode: "manual", provider: "claude", model: DEFAULT_CLAUDE_MODEL }, DEFAULT_ROUTE_TABLE, { ...connected, claude: false });
    expect(offline.order).toEqual([]);
    expect(modelAllowed("grok-2")).toBe(false);
    expect(modelAllowed("xai-model")).toBe(false);
    expect(modelAllowed("grok")).toBe(true);
    expect(modelAllowed("grok-build")).toBe(true);
    expect(cleanModelChoice({ mode: "manual", provider: "claude", model: "grok-2" })?.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(cleanModelChoice({ mode: "manual", provider: "grok", model: "grok" })).toEqual({ mode: "manual", provider: "grok", model: "grok" });
    const grokPick = chooseModel("write the function", { mode: "manual", provider: "grok", model: "grok" }, DEFAULT_ROUTE_TABLE, connected);
    expect(grokPick.order).toEqual(["grok"]);
    expect(grokPick.label).toBe("Grok Build");
    expect(modelGroups(connected).some((group) => group.id === "grok" && group.connected && group.models[0]?.id === "grok")).toBe(true);
    const grokOffline = chooseModel("write the function", { mode: "manual", provider: "grok", model: "grok" }, DEFAULT_ROUTE_TABLE, { ...connected, grok: false, grokModels: [] });
    expect(grokOffline.order).toEqual([]);
    expect(grokOffline.reason).toBe("That model is not connected.");
    expect(cleanModelChoice({ mode: "manual", provider: "claude", model: "claude-opus-5-5" })?.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(cleanModelChoice({ mode: "manual", provider: "claude", model: "claude-sonnet-5-5" })?.model).toBe(DEFAULT_SONNET_MODEL);
    expect(fastClaude([DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL, "claude-haiku-4-5"])).toBe("claude-haiku-4-5");
    const coding = chooseModel("compile the tests", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected);
    expect(coding.provider).toBe("claude");
    expect(coding.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(coding.model).toBe("claude-opus-5-5");
    expect(coding.label).toBe("Claude Opus 5.5");
    expect(coding.reason).toBe("This looks like coding.");
    expect(coding.order[0]).toBe("claude");
  });

  it("classifies the user's words, not a shared fact that says private or search", () => {
    expect(classifyRequest("fix the typescript bug").tag).toBe("coding");
    expect(classifyRequest("why does this design trade off").tag).toBe("reasoning");
    expect(classifyRequest("what time is it").tag).toBe("quick");
    expect(classifyRequest("search the web for the docs").tag).toBe("search");
    expect(classifyRequest("keep this local please").tag).toBe("private");
    expect(classifyRequest("look up the release").tag).toBe("search");
    expect(classifyRequest("write a function to add two numbers").tag).toBe("coding");
    expect(classifyRequest("fix the bug in the parser").tag).toBe("coding");
    expect(classifyRequest("search").tag).not.toBe("search");
    expect(classifyRequest("web").tag).not.toBe("search");
    expect(classifyRequest("bug").tag).not.toBe("coding");
    expect(classifyRequest("private").tag).not.toBe("private");
    const fact = `private search ${"x".repeat(5000)}`;
    const combined = `${fact}\n\nwhat time is it`;
    expect(combined.length).toBeGreaterThan(4000);
    expect(classifyRequest(combined).tag).not.toBe(classifyRequest("what time is it").tag);
    expect(classifyRequest("what time is it").tag).toBe("quick");
    const timed = chooseModel("what time is it", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected);
    expect(timed.provider).toBe("claude");
    expect(timed.reason).toBe("This looks like a quick question.");
    const repo = chooseModel("my private repo needs a README", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected);
    expect(repo.provider).not.toBe("ollama");
    expect(repo.reason).not.toBe("This stays on this computer.");
    expect(classifyRequest("my private repo needs a README").tag).not.toBe("private");
    expect(classifyRequest("keep this private").tag).toBe("private");
    expect(classifyRequest("do not send this").tag).toBe("private");
    expect(classifyRequest("stay on this computer").tag).toBe("private");
    expect(classifyRequest("offline").tag).toBe("private");
  });

  it("remembers a chat model without touching private routing", () => {
    const next = patchSettings(defaultSettings(), {
      chatModels: { "front-desk": { mode: "manual", provider: "ollama", model: "llama3" } },
      modelDefault: { mode: "auto", provider: "claude", model: DEFAULT_CLAUDE_MODEL },
      bots: { "front-desk": { privateChats: true } },
      routeTable: { ...DEFAULT_ROUTE_TABLE, private: { provider: "claude", model: DEFAULT_CLAUDE_MODEL } },
    });
    expect(next.chatModels?.["front-desk"]).toEqual({ mode: "manual", provider: "ollama", model: "llama3" });
    expect(next.bots["front-desk"]?.privateChats).toBe(true);
    expect(cleanRouteTable(next.routeTable).private).toEqual({ provider: "ollama", model: "local" });
  });

  it("persists a phone chat model on the desk settings store", async () => {
    const desk = createDesk({
      dataDir: mkdtempSync(path.join(tmpdir(), "chat-model-")),
      modelAvailability: async () => connected,
    });
    expect(desk.chatModel("front-desk").mode).toBe("auto");
    const manual = desk.setChatModel("front-desk", { mode: "manual", provider: "ollama", model: "llama3" });
    expect(manual).toEqual({ mode: "manual", provider: "ollama", model: "llama3" });
    expect(desk.getSettings().chatModels?.["front-desk"]).toEqual(manual);
    expect(desk.chatModel("front-desk")).toEqual(manual);
    const groups = await desk.modelCatalog();
    expect(groups.find((group) => group.id === "ollama")?.connected).toBe(true);
    expect(groups.find((group) => group.id === "grok")?.connected).toBe(true);
    expect(() => desk.setChatModel("front-desk", { mode: "nope", provider: "nous", model: "nous" })).toThrow(/not valid/);
  });
});

describe("shared connectors", () => {
  it("puts the token in the Claude file and the Codex environment, not the arguments", () => {
    const servers = [{ id: "vercel", url: "https://mcp.vercel.com", token: "secret-token" }];
    const file = claudeMcpConfig(servers);
    expect(file).toContain("secret-token");
    expect(file).toContain("https://mcp.vercel.com");
    const codex = codexMcpLaunch(servers);
    expect(codex.args.join(" ")).toContain("https://mcp.vercel.com");
    expect(codex.args.join(" ")).toContain("MYBOT_MCP_VERCEL");
    expect(codex.args.join(" ")).not.toContain("secret-token");
    expect(codex.env.MYBOT_MCP_VERCEL).toBe("secret-token");
    expect(codexMcpLaunch([{ id: "xai", url: "https://api.x.ai/mcp", token: "secret-token" }]).args).toEqual([]);
    const launch = cliInvocation("claude", "claude-opus-5-5", "tidy the readme", "/tmp/mcp.json");
    expect(launch.args).toContain("--mcp-config");
    expect(launch.args.join(" ")).not.toContain("secret-token");
    expect(launch.args.join(" ")).not.toContain("claude-opus-5-5");
    expect(launch.args).toContain("claude-opus-4-6");
    expect(cliInvocation("cursor-agent", "", "tidy the readme", "/tmp/mcp.json").args[0]).toBe("--mcp-config");
    expect(cliInvocation("grok", "grok", "tidy the readme").args).toEqual([
      "--no-auto-update",
      "--no-alt-screen",
      "--always-approve",
      "--output-format",
      "json",
      "-p",
      "tidy the readme",
    ]);
    const grokCmd = planToolSpawn("grok", ["-p", "tidy"], "C:\\npm\\grok.ps1\r\nC:\\npm\\grok.cmd", "win32");
    expect(grokCmd.file).toBe("cmd.exe");
    expect(grokCmd.args.join(" ")).toContain("grok.cmd");
    expect(grokCmd.args.join(" ")).not.toContain(".ps1");
    const cmd = planToolSpawn("claude", launch.args, "C:\\npm\\claude.ps1\r\nC:\\npm\\claude.cmd", "win32");
    expect(cmd.file).toBe("cmd.exe");
    expect(cmd.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(cmd.args.join(" ")).toContain("claude.cmd");
    expect(cmd.args.join(" ")).not.toContain(".ps1");
    expect(cmd.file).not.toBe("claude");
    const native = planToolSpawn("claude", ["-p"], "C:\\Program Files\\Claude\\claude.exe", "win32");
    expect(native.file).toBe("C:\\Program Files\\Claude\\claude.exe");
    expect(native.args).toEqual(["-p"]);
    const agent = planToolSpawn("cursor-agent", ["-p", "tidy"], "C:\\npm\\cursor-agent.ps1\r\nC:\\npm\\cursor-agent.cmd", "win32");
    expect(agent.file).toBe("cmd.exe");
    expect(agent.args.join(" ")).toContain("cursor-agent.cmd");
    expect(agent.args.join(" ")).not.toContain(".ps1");
    const nativeCodex = planToolSpawn("codex", ["exec", "tidy"], "C:\\Tools\\codex.exe", "win32");
    expect(nativeCodex.file).toBe("C:\\Tools\\codex.exe");
    expect(nativeCodex.args).toEqual(["exec", "tidy"]);
  });

  it("leaves a private bot out of the orchestrator digest", () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-digest-"));
    const dir = path.join(data, "messages");
    mkdirSync(dir);
    const row = (role: string, text: string) => ({ id: role, role, text, createdAt: "2026-11-25T00:00:00.000Z", parentId: null, attachments: [], reactions: [] });
    writeFileSync(path.join(dir, "front-desk.json"), JSON.stringify([row("user", "ship the readme")]));
    writeFileSync(path.join(dir, "mail.json"), JSON.stringify([row("user", "secret mailbox note")]));
    writeFileSync(path.join(dir, "my-bot.json"), JSON.stringify([row("assistant", "orchestrator note")]));
    const settings = defaultSettings();
    settings.bots = { mail: { privateChats: true } };
    const digest = otherChatDigest(data, settings);
    expect(digest).toContain("front-desk");
    expect(digest).toContain("ship the readme");
    expect(digest).not.toContain("secret mailbox");
    expect(digest).not.toContain("orchestrator note");
  });
});

describe("side rail", () => {
  it("does not list service connectors", () => {
    const rail = readFileSync("src/renderer/components/DeskScreen.tsx", "utf8");
    const settings = readFileSync("src/renderer/components/SettingsScreen.tsx", "utf8");
    const connectors = readFileSync("src/renderer/components/ConnectorPane.tsx", "utf8");
    expect(rail).not.toContain("connector-label");
    expect(rail).not.toContain("Services");
    expect(settings).toContain("Connectors");
    expect(connectors).not.toContain("They are not on the side rail");
    // One heading only: the Connectors page draws its own (with the halo and the count), Settings skips its h1 there.
    expect(connectors.match(/<h2>Connectors<\/h2>/g) ?? []).toHaveLength(1);
    expect(settings).toContain('page !== "Connectors" && page !== "Elevation HFC" && <h1>');
  });
});
