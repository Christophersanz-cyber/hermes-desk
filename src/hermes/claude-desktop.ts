import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const CLAUDE_DESKTOP_KEY = "my-bot";

export function claudeDesktopConfigPath(appData: string): string {
  return path.join(appData, "Claude", "claude_desktop_config.json");
}

export function claudeDesktopLaunch(execPath: string, appPath: string, packaged: boolean): { command: string; args: string[] } {
  if (packaged) return { command: execPath, args: ["--mcp-stdio"] };
  return { command: execPath, args: [appPath, "--mcp-stdio"] };
}

export function backupFileName(now: string): string {
  const stamp = now.replace(/[:.]/g, "-");
  return `claude_desktop_config.json.bak-${stamp}`;
}

export function mergeClaudeConfig(raw: string | null, entry: { command: string; args: string[] }): string {
  let parsed: Record<string, unknown> = {};
  if (raw && raw.trim()) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error("Claude Desktop’s config is not valid JSON. My Bot did not change it.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Claude Desktop’s config is not a JSON object. My Bot did not change it.");
    }
    parsed = value as Record<string, unknown>;
  }
  const current = parsed.mcpServers;
  const servers = current && typeof current === "object" && !Array.isArray(current)
    ? { ...(current as Record<string, unknown>) }
    : {};
  servers[CLAUDE_DESKTOP_KEY] = { command: entry.command, args: entry.args };
  return `${JSON.stringify({ ...parsed, mcpServers: servers }, null, 2)}\n`;
}

export function writeClaudeDesktopConfig(options: {
  configPath: string;
  command: string;
  args: string[];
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
  const next = mergeClaudeConfig(existing, { command: options.command, args: options.args });
  writeFileSync(options.configPath, next, "utf8");
  return { backup };
}
