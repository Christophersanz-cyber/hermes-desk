import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const CLAUDE_DESKTOP_KEY = "my-bot";

export function claudeDesktopConfigPath(appData: string): string {
  return path.join(appData, "Claude", "claude_desktop_config.json");
}

export type ClaudeDesktopEntry = { command: string; args: string[]; env?: Record<string, string> };

export function claudeDesktopLaunch(execPath: string, appPath: string, _packaged: boolean, dataDir?: string): ClaudeDesktopEntry {
  const script = path.join(appPath, "dist", "main", "mcp-stdio.js");
  const args = [script, "--mcp-stdio", ...(dataDir ? ["--data", path.resolve(dataDir)] : [])];
  return { command: execPath, args, env: { ELECTRON_RUN_AS_NODE: "1" } };
}

export function backupFileName(now: string): string {
  const stamp = now.replace(/[:.]/g, "-");
  return `claude_desktop_config.json.bak-${stamp}`;
}

export function mergeClaudeConfig(raw: string | null, entry: ClaudeDesktopEntry): string {
  let parsed: Record<string, unknown> = {};
  if (raw && raw.trim()) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error("Claude Desktop’s config is not valid JSON. Elevate OS did not change it.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Claude Desktop’s config is not a JSON object. Elevate OS did not change it.");
    }
    parsed = value as Record<string, unknown>;
  }
  const current = parsed.mcpServers;
  const servers = current && typeof current === "object" && !Array.isArray(current)
    ? { ...(current as Record<string, unknown>) }
    : {};
  servers[CLAUDE_DESKTOP_KEY] = {
    command: entry.command,
    args: entry.args,
    ...(entry.env && Object.keys(entry.env).length ? { env: entry.env } : {}),
  };
  return `${JSON.stringify({ ...parsed, mcpServers: servers }, null, 2)}\n`;
}

export function writeClaudeDesktopConfig(options: {
  configPath: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  now: string;
}): { backup: string | null } {
  const dir = path.dirname(options.configPath);
  mkdirSync(dir, { recursive: true });
  let existing: string | null = null;
  let backup: string | null = null;
  if (existsSync(options.configPath)) {
    existing = readFileSync(options.configPath, "utf8");
    backup = path.join(dir, backupFileName(options.now));
    copyFileSync(options.configPath, backup);
  }
  const next = mergeClaudeConfig(existing, { command: options.command, args: options.args, env: options.env });
  writeFileSync(options.configPath, next, "utf8");
  return { backup };
}
