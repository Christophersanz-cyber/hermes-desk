import { endpointAllowed } from "./registry";

export type SessionMcpServer = {
  id: string;
  url: string;
  token: string;
};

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
