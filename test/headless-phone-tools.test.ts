import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { syncHermesMcp } from "../src/hermes/hermes-mcp";
import { bridgeDataDir, nodeBridgeLaunch } from "../src/hermes/node-bridge";
import { runStdioBridge } from "../src/hermes/stdio-bridge";
import { headlessBridgeLaunch, startHeadlessMcp } from "../src/main/headless-mcp";
import { PHONE_TOOLS, phoneMcpName } from "../src/shared/phone-tools";
import { claudeBrainMcpConfig } from "../src/shared/session-mcp";

const headless = readFileSync("src/main/headless.ts", "utf8");

async function rpc(port: number, token: string, method: string, client?: "brain") {
  const response = await fetch(`http://127.0.0.1:${port}/mcp${client ? "?client=brain" : ""}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method }),
  });
  return (await response.json()) as { result: { tools: { name: string }[] } };
}

describe("headless phone tools", () => {
  it("wires the MCP host, phoneTools and Hermes sync into headless", () => {
    expect(headless).toContain("startHeadlessMcp");
    expect(headless).toContain("phoneTools: {");
    expect(headless).toContain("companion.phone.connected()");
    expect(headless).toContain("headlessBridgeLaunch(dataDir)");
    expect(headless).toContain("desk.syncPhoneMcp()");
    expect(headless).toContain("mcpHost.close()");
  });

  it("serves only the phone tools to a brain while the phone is connected, none otherwise", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-hl-"));
    let connected = false;
    const host = await startHeadlessMcp({
      dataDir: dir,
      phone: () => ({ connected: () => connected, callText: async () => '{"ok":true}' }),
    });
    try {
      const file = path.join(dir, "mcp-session.json");
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const session = JSON.parse(readFileSync(file, "utf8")) as { port: number; token: string };
      expect(session.port).toBe(host.port);

      expect((await rpc(session.port, session.token, "tools/list", "brain")).result.tools).toEqual([]);
      connected = true;
      const names = (await rpc(session.port, session.token, "tools/list", "brain")).result.tools.map((t) => t.name);
      expect(names).toEqual(PHONE_TOOLS.map((t) => phoneMcpName(t.name)));
      expect(names).toHaveLength(4);
    } finally {
      await host.close();
    }
    expect(existsSync(path.join(dir, "mcp-session.json"))).toBe(false);
  });

  it("builds a plain-Node bridge launch and reads the data folder from the flag or env", () => {
    const launch = headlessBridgeLaunch("/data/mybot", "/usr/bin/node", "/opt/mybot/hermes-desk/dist/main");
    expect(launch).toEqual({
      command: "/usr/bin/node",
      args: ["/opt/mybot/hermes-desk/dist/main/mcp-stdio.js", "--mcp-stdio", "--data", "/data/mybot"],
    });
    expect(nodeBridgeLaunch({ nodePath: "node", scriptPath: "/a/b.js", dataDir: "/d" }).args[0]).toBe("/a/b.js");
    expect(bridgeDataDir(["--mcp-stdio", "--data", "/x", "--brain"], {})).toBe("/x");
    expect(bridgeDataDir(["--mcp-stdio"], { HERMES_DESK_DATA: "/env" })).toBe("/env");
  });

  it("runs the stdio bridge with client=brain against the node host", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-hl-"));
    const host = await startHeadlessMcp({
      dataDir: dir,
      phone: () => ({ connected: () => true, callText: async () => "{}" }),
    });
    try {
      const urls: string[] = [];
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const out: Buffer[] = [];
      stdout.on("data", (chunk: Buffer) => out.push(chunk));
      const done = runStdioBridge({
        sessionPath: path.join(dir, "mcp-session.json"),
        client: "brain",
        stdin,
        stdout,
        fetchImpl: (url, init) => {
          urls.push(String(url));
          return fetch(url, init);
        },
      });
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
      stdin.end(`${body}\n`);
      await done;
      expect(urls[0]).toMatch(/\/mcp\?client=brain$/);
      expect(Buffer.concat(out).toString("utf8")).toContain("mybot_phone");
    } finally {
      await host.close();
    }
  });

  it("writes the node launch into Hermes profiles without any token", () => {
    const home = mkdtempSync(path.join(tmpdir(), "mybot-hermes-"));
    mkdirSync(path.join(home, "profiles", "scout"), { recursive: true });
    mkdirSync(path.join(home, "profiles", "mail"), { recursive: true });
    writeFileSync(path.join(home, "profiles", "scout", "config.yaml"), "model: x\n");
    writeFileSync(path.join(home, "profiles", "mail", "config.yaml"), "model: y\n");
    const launch = headlessBridgeLaunch("/data/mybot", "/usr/bin/node", "/opt/mybot/hermes-desk/dist/main");
    const rows = syncHermesMcp({ hermesHome: home, launch });
    expect(rows.find((r) => r.slug === "mail")?.skipped).toBeTruthy();
    const text = readFileSync(path.join(home, "profiles", "scout", "config.yaml"), "utf8");
    const entry = (parse(text) as { mcp_servers: Record<string, { command: string; args: string[] }> }).mcp_servers["my-bot"];
    expect(entry.command).toBe("/usr/bin/node");
    expect(entry.args).toEqual([...launch.args, "--brain"]);
    expect(text).not.toMatch(/token|Bearer/i);
    expect(claudeBrainMcpConfig([], launch)).not.toMatch(/token|Bearer/i);
  });
});
