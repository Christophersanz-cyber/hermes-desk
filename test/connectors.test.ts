import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { CONNECTORS, connectorEndpoint, MICROSOFT_REDIRECT_URIS, microsoftEndpoint, oauthClientConfigured, oauthClientHelp, oauthClientWrongProvider, parseGoogleClientId, parseMicrosoftClientId, parseOAuthClientId, parseOAuthClientSecret } from "../src/shared/connectors";
import { mergeClaudeConfig, writeClaudeDesktopConfig } from "../src/hermes/claude-desktop";
import { ConnectorVault } from "../src/hermes/connector-store";
import { encodeFrame, pushFrames } from "../src/hermes/mcp-frame";
import { startMcpHttp } from "../src/hermes/mcp-host";
import { argumentsFor, callX, chooseTool, parseMcpBody } from "../src/hermes/mcp-client";
import { handleMcp, mcpToolName, toolIdFromMcpName } from "../src/hermes/mcp-server";
import { discoverOAuth } from "../src/hermes/oauth-flow";
import { memoryCipher } from "../src/hermes/secret-box";
import { removeMcpSession, runStdioBridge } from "../src/hermes/stdio-bridge";
import { emptyProbe } from "../src/shared/registry";

describe("Claude Desktop config", () => {
  it("merges Elevate OS and leaves every other entry in place", () => {
    const raw = JSON.stringify({
      preferences: { theme: "dark" },
      mcpServers: { other: { command: "node", args: ["other.js"] } },
    });
    const next = JSON.parse(mergeClaudeConfig(raw, { command: "C:\\My Bot\\My Bot.exe", args: ["--mcp-stdio"] })) as {
      preferences: { theme: string };
      mcpServers: Record<string, { command: string; args?: string[] }>;
    };
    expect(next.preferences.theme).toBe("dark");
    expect(next.mcpServers.other.command).toBe("node");
    expect(next.mcpServers["my-bot"].args).toEqual(["--mcp-stdio"]);
  });

  it("backs up a broken file and does not replace it", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "claude-config-"));
    const configPath = path.join(dir, "claude_desktop_config.json");
    writeFileSync(configPath, "{ not json");
    expect(() => writeClaudeDesktopConfig({
      configPath,
      command: "My Bot.exe",
      args: ["--mcp-stdio"],
      now: "2026-11-24T00:00:00.000Z",
    })).toThrow(/not valid JSON/);
    expect(readFileSync(configPath, "utf8")).toBe("{ not json");
    expect(readFileSync(path.join(dir, "claude_desktop_config.json.bak-2026-11-24T00-00-00-000Z"), "utf8")).toBe("{ not json");
  });
});

describe("connector catalog", () => {
  it("uses official endpoints and keeps X off xAI", () => {
    const byId = Object.fromEntries(CONNECTORS.map((item) => [item.id, item.endpoint]));
    expect(byId.gmail).toBe("https://gmail.googleapis.com/gmail/v1");
    expect(byId.gdrive).toBe("https://www.googleapis.com/drive/v3");
    expect(byId.gcalendar).toBe("https://www.googleapis.com/calendar/v3");
    expect(byId.github).toBe("https://api.github.com");
    expect(byId.vercel).toBe("https://api.vercel.com");
    expect(byId.supabase).toBe("https://api.supabase.com");
    expect(byId.resend).toBe("https://api.resend.com");
    expect(CONNECTORS.some((item) => item.id === "agentmail" || item.id === "wix" || item.id === "x")).toBe(false);
    expect(JSON.stringify(CONNECTORS)).not.toMatch(/x\.ai|api\.x\.ai/i);
    expect(microsoftEndpoint("outlook", "not a tenant!!!")).toBe("");
    expect(microsoftEndpoint("outlook", "common")).toContain("login.microsoftonline.com/common");
    const gmail = CONNECTORS.find((item) => item.id === "gmail");
    expect(gmail?.consent.scopes).toContain("https://www.googleapis.com/auth/gmail.readonly");
    expect(gmail?.consent.scopes.join(" ")).not.toContain("mail.google.com");
    expect(gmail?.tools.map((tool) => tool.id)).toEqual(["search", "read", "labels", "draft", "send"]);
    const outlook = CONNECTORS.find((item) => item.id === "outlook");
    expect(outlook && connectorEndpoint(outlook)).toBe("https://graph.microsoft.com/v1.0");
  });

  it("names the missing Google or Microsoft client ID instead of treating OAuth as ready", () => {
    const gmail = CONNECTORS.find((item) => item.id === "gmail")!;
    const outlook = CONNECTORS.find((item) => item.id === "outlook")!;
    expect(oauthClientConfigured(gmail, "", "")).toBe(false);
    expect(oauthClientConfigured(gmail, "123456789-abc.apps.googleusercontent.com", "")).toBe(true);
    expect(oauthClientConfigured(outlook, "123456789-abc.apps.googleusercontent.com", "")).toBe(false);
    expect(oauthClientHelp("google")).toMatch(/Sign-in apps/);
    expect(oauthClientHelp("google")).toMatch(/Desktop app/);
    expect(oauthClientHelp("microsoft")).toMatch(/Application \(client\) ID/);
    expect(oauthClientHelp("microsoft")).toMatch(/http:\/\/localhost\/callback/);
    expect(oauthClientHelp("microsoft")).toMatch(/Allow public client flows/);
    expect(oauthClientHelp("microsoft")).not.toMatch(/Google rejected/);
    expect(parseGoogleClientId("123456789-abc.apps.googleusercontent.com")).toBe("123456789-abc.apps.googleusercontent.com");
    expect(parseGoogleClientId("11111111-1111-1111-1111-111111111111")).toBe("");
    expect(parseMicrosoftClientId("11111111-1111-1111-1111-111111111111")).toBe("11111111-1111-1111-1111-111111111111");
    expect(parseMicrosoftClientId("123456789-abc.apps.googleusercontent.com")).toBe("");
    expect(oauthClientWrongProvider("microsoft", "123456789-abc.apps.googleusercontent.com")).toMatch(/Azure Application/);
    expect(oauthClientWrongProvider("google", "11111111-1111-1111-1111-111111111111")).toMatch(/Google Desktop/);
    expect(oauthClientWrongProvider("microsoft", "11111111-1111-1111-1111-111111111111")).toBe("");
    expect(oauthClientHelp("google")).toMatch(/same Client ID/);
    expect(oauthClientHelp("google")).toMatch(/Audience/);
    expect([...MICROSOFT_REDIRECT_URIS]).toEqual([
      "http://localhost",
      "http://localhost/callback",
      "http://127.0.0.1",
      "http://127.0.0.1/callback",
    ]);
    expect(MICROSOFT_REDIRECT_URIS.some((uri) => uri.endsWith("/"))).toBe(false);
    expect(parseOAuthClientId('{"client_id":"123456789-abc.apps.googleusercontent.com"}')).toBe("123456789-abc.apps.googleusercontent.com");
    expect(parseOAuthClientId("not a client id!!!")).toBe("");
    expect(parseOAuthClientSecret('{"installed":{"client_id":"123456789-abc.apps.googleusercontent.com","client_secret":"GOCSPX-desktopsecret"}}')).toBe("GOCSPX-desktopsecret");
    expect(parseOAuthClientSecret("123456789-abc.apps.googleusercontent.com")).toBe("");
  });

  it("stores a key as ciphertext and never returns it in the view", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vault-"));
    const vault = new ConnectorVault(dir, memoryCipher());
    vault.savePlain("github", "ghp_supersecretvalue");
    const view = vault.views(emptyProbe()).find((item) => item.id === "github");
    expect(view?.status).toBe("connected");
    expect(JSON.stringify(view)).not.toContain("ghp_");
    const onDisk = readFileSync(path.join(dir, "connector-secrets.json"), "utf8");
    expect(onDisk).not.toContain("ghp_");
    expect(vault.readToken("github")?.token).toBe("ghp_supersecretvalue");
    vault.addAccount("gmail", "Work");
    expect(vault.accounts().some((account) => account.id === "gmail-2" && account.label === "Work")).toBe(true);
  });
});

describe("Elevate OS MCP server", () => {
  it("lists tools and waits for a denial on a risky call", async () => {
    const listed = await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, {
      tools: () => [{ name: mcpToolName("gmail"), description: "Gmail. mail.", toolId: "gmail" }],
      call: async () => "nope",
    });
    expect(JSON.stringify(listed)).toContain("mybot_gmail");
    expect(mcpToolName("research_bot")).toBe("mybot_research_bot");
    expect(toolIdFromMcpName("mybot_research_bot")).toBe("research_bot");
    expect(mcpToolName("outlook-calendar")).toBe("mybot_outlook-calendar");
    expect(toolIdFromMcpName(mcpToolName("outlook-calendar"))).toBe("outlook-calendar");
    let ran = false;
    const denied = await handleMcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "mybot_gmail", arguments: { task: "send the note" } },
    }, {
      tools: () => [],
      call: async () => {
        ran = true;
        return "Denied. This step did not run.";
      },
    });
    expect(ran).toBe(true);
    expect(JSON.stringify(denied)).toContain("Denied.");
  });

  it("speaks newline-delimited JSON and the local HTTP server", async () => {
    const payload = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" });
    const frame = encodeFrame(payload);
    expect(frame.toString("utf8")).toBe(`${payload}\n`);
    expect(frame.toString("utf8")).not.toContain("Content-Length:");
    const split = { buffer: Buffer.alloc(0) };
    expect(pushFrames(split, Buffer.from(payload.slice(0, 12)))).toEqual([]);
    expect(pushFrames(split, Buffer.from(`${payload.slice(12)}\n`))).toEqual([JSON.parse(payload)]);
    const parsed = pushFrames({ buffer: Buffer.alloc(0) }, frame);
    expect(parsed).toHaveLength(1);
    const host = await startMcpHttp({
      token: "session-token",
      handle: async () => ({ jsonrpc: "2.0", id: 7, result: {} }),
    });
    const denied = await fetch(`http://127.0.0.1:${host.port}/mcp`, { method: "POST", body: "{}" });
    expect(denied.status).toBe(401);
    const dir = mkdtempSync(path.join(tmpdir(), "mcp-session-"));
    const sessionPath = path.join(dir, "mcp-session.json");
    writeFileSync(sessionPath, JSON.stringify({ port: host.port, token: "session-token" }));
    const input = Readable.from([frame], { objectMode: true });
    const chunks: Buffer[] = [];
    const stdout = new WritableCollect(chunks);
    await runStdioBridge({ sessionPath, stdin: input, stdout });
    const body = Buffer.concat(chunks).toString("utf8");
    expect(body).not.toContain("Content-Length:");
    expect(body.trim().startsWith("{")).toBe(true);
    expect(body.endsWith("\n")).toBe(true);
    expect(JSON.parse(body)).toMatchObject({ id: 7 });
    expect(body).not.toContain("session-token");
    removeMcpSession(sessionPath);
    expect(existsSync(sessionPath)).toBe(false);
    removeMcpSession(sessionPath);
    const quitCleanup = readFileSync("src/main/cleanup-before-quit.ts", "utf8");
    expect(quitCleanup).toContain("removeMcpSession");
    const main = readFileSync("src/main/index.ts", "utf8");
    expect(main).toMatch(/before-quit[\s\S]{0,200}cleanupBeforeQuit/);
    await host.close();
  });
});

describe("remote connectors", () => {
  it("refuses an OAuth discovery host on x.ai", async () => {
    const found = await discoverOAuth("https://api.x.ai/mcp", async () => new Response("{}", { status: 200 }));
    expect(found).toBeNull();
  });

  it("picks a remote tool and calls X without echoing the key", async () => {
    const chosen = chooseTool([
      { name: "list_messages", description: "List mail", schema: { properties: { query: { type: "string" } } } },
      { name: "send_message", description: "Send a message", schema: null },
    ], "send a message to sam");
    expect(chosen?.name).toBe("send_message");
    expect(argumentsFor({ properties: { query: { type: "string" } } }, "hello")).toEqual({ query: "hello" });
    expect(parseMcpBody("event: message\ndata: {\"result\":{\"content\":[{\"text\":\"ok\"}]}}\n")).toMatchObject({
      result: { content: [{ text: "ok" }] },
    });
    let header = "";
    const text = await callX({
      token: "ghp_shouldnotappear",
      input: "who am I",
      fetchImpl: async (_url, init) => {
        header = String((init?.headers as { authorization?: string } | undefined)?.authorization ?? "");
        return new Response(JSON.stringify({ data: { username: "chris" } }), { status: 200 });
      },
    });
    expect(header).toBe("Bearer ghp_shouldnotappear");
    expect(text).toBe("Signed in on X as @chris.");
    expect(text).not.toContain("ghp_");
  });
});

class WritableCollect extends Writable {
  constructor(private chunks: Buffer[]) {
    super();
  }

  override _write(chunk: Buffer, _encoding: string, callback: () => void) {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }
}
