import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { otherChatDigest } from "../src/hermes/chat-digest";
import { defaultSettings, patchSettings } from "../src/hermes/settings";
import { cliInvocation } from "../src/hermes/tool-run";
import {
  chooseModel,
  cleanModelChoice,
  cleanRouteTable,
  classifyRequest,
  DEFAULT_MODEL_CHOICE,
  DEFAULT_ROUTE_TABLE,
  fastClaude,
  modelAllowed,
  type ModelAvailability,
} from "../src/shared/models";
import { claudeMcpConfig, codexMcpLaunch } from "../src/shared/session-mcp";

const connected: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-4-5"],
  chatgpt: true,
  chatgptModels: ["gpt-5.4"],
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
    const offline = chooseModel("write the function", { mode: "manual", provider: "claude", model: "claude-opus-5-5" }, DEFAULT_ROUTE_TABLE, { ...connected, claude: false });
    expect(offline.order).toEqual([]);
    expect(modelAllowed("grok-2")).toBe(false);
    expect(modelAllowed("xai-model")).toBe(false);
    expect(cleanModelChoice({ mode: "manual", provider: "claude", model: "grok-2" })?.model).toBe("claude-opus-5-5");
    expect(fastClaude(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-4-5"])).toBe("claude-haiku-4-5");
    const coding = chooseModel("compile the tests", DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE, connected);
    expect(coding.provider).toBe("claude");
    expect(coding.model).toBe("claude-opus-5-5");
    expect(coding.label).toBe("Claude Opus 5.5");
    expect(coding.reason).toBe("This looks like coding.");
    expect(coding.order[0]).toBe("claude");
  });

  it("remembers a chat model without touching private routing", () => {
    const next = patchSettings(defaultSettings(), {
      chatModels: { "front-desk": { mode: "manual", provider: "ollama", model: "llama3" } },
      modelDefault: { mode: "auto", provider: "claude", model: "claude-opus-5-5" },
      bots: { "front-desk": { privateChats: true } },
      routeTable: { ...DEFAULT_ROUTE_TABLE, private: { provider: "claude", model: "claude-opus-5-5" } },
    });
    expect(next.chatModels?.["front-desk"]).toEqual({ mode: "manual", provider: "ollama", model: "llama3" });
    expect(next.bots["front-desk"]?.privateChats).toBe(true);
    expect(cleanRouteTable(next.routeTable).private).toEqual({ provider: "ollama", model: "local" });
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
    expect(cliInvocation("cursor-agent", "", "tidy the readme", "/tmp/mcp.json").args[0]).toBe("--mcp-config");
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
    expect(connectors).not.toContain("<h2>Connectors</h2>");
  });
});
