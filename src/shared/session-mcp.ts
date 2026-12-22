import { endpointAllowed } from "./registry";

export type SessionMcpServer = {
  id: string;
  url: string;
  token: string;
};

/** Elevate OS's own MCP server, reached through the stable stdio bridge (`MyBot.exe --mcp-stdio`). */
export type LocalMcpLaunch = {
  command: string;
  args: string[];
  /**
   * Extra environment for the bridge. The desktop sets ELECTRON_RUN_AS_NODE=1 so MyBot.exe runs the
   * small bridge script as plain Node instead of starting a second copy of the whole app.
   */
  env?: Record<string, string>;
};

/** The server name every brain sees for Elevate OS's own tools. */
export const MYBOT_MCP_NAME = "my-bot";
/** Added to the bridge's arguments for brains: it then lists only the phone tools, so a brain can never call a brain. */
export const BRAIN_CLIENT_FLAG = "--brain";

export type CodexLaunch = {
  args: string[];
  env: Record<string, string>;
};

function serverName(id: string): string {
  const name = id.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(name)) return "";
  return name;
}

export function usableMcpServers(servers: readonly SessionMcpServer[]): SessionMcpServer[] {
  const seen = new Set<string>();
  const next: SessionMcpServer[] = [];
  for (const server of servers) {
    const name = serverName(server.id);
    const token = server.token.trim();
    if (!name || seen.has(name) || !token || token.length > 4000 || /[\r\n]/.test(token)) continue;
    if (!endpointAllowed(server.url) || !server.url.startsWith("https:")) continue;
    seen.add(name);
    next.push({ id: name, url: server.url, token });
  }
  return next;
}

export function claudeMcpConfig(servers: readonly SessionMcpServer[]): string {
  const mcpServers: Record<string, { type: "http"; url: string; headers: { Authorization: string } }> = {};
  for (const server of usableMcpServers(servers)) {
    mcpServers[server.id] = {
      type: "http",
      url: server.url,
      headers: { Authorization: `Bearer ${server.token}` },
    };
  }
  return `${JSON.stringify({ mcpServers }, null, 2)}\n`;
}

export function codexMcpLaunch(servers: readonly SessionMcpServer[]): CodexLaunch {
  const args: string[] = [];
  const env: Record<string, string> = {};
  for (const server of usableMcpServers(servers)) {
    const envName = `MYBOT_MCP_${server.id.toUpperCase()}`;
    args.push("-c", `mcp_servers.${server.id}.url=${JSON.stringify(server.url)}`);
    args.push("-c", `mcp_servers.${server.id}.bearer_token_env_var=${JSON.stringify(envName)}`);
    env[envName] = server.token;
  }
  return { args, env };
}

/** The bridge launch for a brain client. The HTTP token is never here: the bridge reads it from mcp-session.json. */
export function brainBridgeLaunch(launch: LocalMcpLaunch): LocalMcpLaunch {
  return {
    command: launch.command,
    args: launch.args.includes(BRAIN_CLIENT_FLAG) ? [...launch.args] : [...launch.args, BRAIN_CLIENT_FLAG],
    ...(launch.env && Object.keys(launch.env).length ? { env: { ...launch.env } } : {}),
  };
}

/** `--mcp-config` JSON for Claude: the https vault servers plus, when given, Elevate OS's stdio entry. */
export function claudeBrainMcpConfig(servers: readonly SessionMcpServer[], local?: LocalMcpLaunch): string {
  const parsed = JSON.parse(claudeMcpConfig(servers)) as { mcpServers: Record<string, unknown> };
  if (local) {
    const bridge = brainBridgeLaunch(local);
    parsed.mcpServers[MYBOT_MCP_NAME] = { type: "stdio", command: bridge.command, args: bridge.args, ...(bridge.env ? { env: bridge.env } : {}) };
  }
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

/** `-c` overrides that give Codex Elevate OS's stdio entry. */
export function codexLocalMcpArgs(local: LocalMcpLaunch): string[] {
  const bridge = brainBridgeLaunch(local);
  const name = MYBOT_MCP_NAME.replace(/-/g, "_");
  const args = [
    "-c", `mcp_servers.${name}.command=${JSON.stringify(bridge.command)}`,
    "-c", `mcp_servers.${name}.args=${JSON.stringify(bridge.args)}`,
  ];
  // TOML inline table: {ELECTRON_RUN_AS_NODE="1"}
  const env = Object.entries(bridge.env ?? {}).filter(([key]) => /^[A-Z_][A-Z0-9_]*$/.test(key));
  if (env.length) args.push("-c", `mcp_servers.${name}.env={${env.map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(",")}}`);
  return args;
}
