export const BRAIN_ACCESS_LEVELS = ["readonly", "standard", "full"] as const;
export type BrainAccessLevel = (typeof BRAIN_ACCESS_LEVELS)[number];
/** Full access (no prompts). Standard and Read-only stay available in Settings. */
export const DEFAULT_BRAIN_ACCESS: BrainAccessLevel = "full";

const KEYS_DOC = "api keys for my bot.docx";

const SAFE_COMMANDS = [
  "npx", "node", "npm", "pnpm", "python", "python3", "py", "pip", "pip3",
  "dir", "ls", "type", "cat", "where", "where.exe", "which",
  "get-childitem", "get-content", "get-command", "get-item", "get-location", "select-string", "get-help",
];

export function brainAccessAllowed(value: string): value is BrainAccessLevel {
  return (BRAIN_ACCESS_LEVELS as readonly string[]).includes(value);
}

export function cleanBrainAccess(value: unknown): BrainAccessLevel {
  return typeof value === "string" && brainAccessAllowed(value) ? value : DEFAULT_BRAIN_ACCESS;
}

export function brainAccessLabel(level: BrainAccessLevel): string {
  if (level === "readonly") return "Read-only";
  if (level === "full") return "Full access (no prompts)";
  return "Standard";
}

export function extraReadRoots(env: Record<string, string | undefined> = {}): string[] {
  const roots = new Set<string>();
  for (const value of [env.USERPROFILE, env.HOME, env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : ""]) {
    if (value?.trim()) roots.add(value.trim());
  }
  return [...roots].filter((dir) => dir && !dir.includes("\0")).slice(0, 8);
}

function commandText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Commands that never auto-run: deny or show Elevate OS's approval card. */
export function commandBlocked(command: string): boolean {
  const text = commandText(command);
  if (!text) return false;
  if (text.toLowerCase().includes(KEYS_DOC)) return true;
  return (
    /\brm\s+-[a-zA-Z-]*r[a-zA-Z-]*f\b/i.test(text)
    || /\brm\s+-[a-zA-Z-]*f[a-zA-Z-]*r\b/i.test(text)
    || /\bdel\s+\/s\b/i.test(text)
    || /\b(rd|rmdir)\s+\/s\b/i.test(text)
    || /\bformat\s+[a-z]:/i.test(text)
    || /\bdiskpart\b/i.test(text)
    || /\breg\s+(delete|add)\b/i.test(text)
    || /\bgit\s+push\b[^\n]*\s(--force|--force-with-lease|-f)\b/i.test(text)
    || /\bshutdown(\.exe)?\b/i.test(text)
    || /\bremove-item\b[^\n]*-(recurse|force)\b/i.test(text)
  );
}

function argv0(command: string): string {
  const text = commandText(command).replace(/^(&\s*)?/, "");
  const token = text.split(" ")[0] || "";
  return token.replace(/^.*[/\\]/, "").replace(/\.exe$/i, "").toLowerCase();
}

export function commandAllowedAtStandard(command: string): boolean {
  if (commandBlocked(command)) return false;
  const name = argv0(command);
  if (name === "git") return !/\bpush\b[^\n]*\s(--force|--force-with-lease|-f)\b/i.test(command);
  return SAFE_COMMANDS.includes(name);
}

export function looksLikeShell(command: string): boolean {
  const name = argv0(command);
  if (!name) return false;
  if (SAFE_COMMANDS.includes(name) || name === "git" || name === "bash" || name === "cmd" || name === "powershell" || name === "pwsh") return true;
  return /\b(run|exec|shell|terminal|command)\b/i.test(command);
}

const STANDARD_BASH = ["npx", "node", "npm", "pnpm", "git", "python", "python3", "pip", "pip3", "dir", "ls", "type", "cat", "where"];
const READ_TOOLS = ["Read", "Glob", "Grep", "LS"];
const BLOCKED_TOOLS = [
  "Bash(rm:*)",
  "Bash(del:*)",
  "Bash(rd:*)",
  "Bash(rmdir:*)",
  "Bash(format:*)",
  "Bash(diskpart:*)",
  "Bash(reg:*)",
  "Bash(shutdown:*)",
];

function flagList(flag: string, values: string[]): string[] {
  return values.flatMap((value) => [flag, value]);
}

export function claudeAccessArgs(level: BrainAccessLevel, extraDirs: string[] = []): string[] {
  const dirs = extraDirs.filter((dir) => dir && !dir.includes("\0")).slice(0, 8);
  const add = flagList("--add-dir", dirs);
  const blocked = flagList("--disallowedTools", BLOCKED_TOOLS);
  if (level === "readonly") {
    return ["--permission-mode", "plan", ...flagList("--allowedTools", READ_TOOLS), ...blocked, ...add];
  }
  if (level === "full") {
    // bypassPermissions alone can be refused in headless `claude -p` unless the skip flag is present.
    return ["--permission-mode", "bypassPermissions", "--dangerously-skip-permissions", ...blocked, ...add];
  }
  const allowed = [...READ_TOOLS, "Edit", "Write", ...STANDARD_BASH.map((name) => `Bash(${name}:*)`)];
  return ["--permission-mode", "acceptEdits", ...flagList("--allowedTools", allowed), ...blocked, ...add];
}

export function codexAccessArgs(level: BrainAccessLevel, extraDirs: string[] = []): string[] {
  const dirs = extraDirs.filter((dir) => dir && !dir.includes("\0")).slice(0, 8);
  if (level === "full") {
    // Documented no-prompt path: no sandbox and no approval. PowerShell and Command Prompt stay available.
    return ["--dangerously-bypass-approvals-and-sandbox", "-c", "approval_policy=never", ...flagList("--add-dir", dirs)];
  }
  const sandbox = level === "readonly" ? "read-only" : "workspace-write";
  const args = ["--sandbox", sandbox, "-c", "approval_policy=never"];
  if (level === "standard" && dirs.length) {
    args.push("-c", `sandbox_workspace_write.writable_roots=${JSON.stringify(dirs)}`);
  }
  return args;
}

export function grokAccessArgs(level: BrainAccessLevel): string[] {
  if (level === "readonly") return [];
  return ["--always-approve"];
}

export function hermesAccessHint(level: BrainAccessLevel): string {
  if (level === "readonly") {
    return "Elevate OS Brain access is Read-only: you may read and search files on this computer. Do not run commands.";
  }
  if (level === "full") {
    return "Elevate OS Brain access is Full access (no prompts). You may read files and run commands on this computer without waiting. Do not run rm -rf, del /s, format, diskpart, registry edits, git push --force, shutdown, or touch api keys for my bot.docx. Sending, deploying, and deleting still need the user's OK in Elevate OS.";
  }
  return "Elevate OS Brain access is Standard: you may read files and run safe commands (npx, node, npm, pnpm, git without force-push, python, pip, dir/ls, type/cat, where) without waiting. Other commands wait for the user. Never run rm -rf, del /s, format, diskpart, registry edits, git push --force, shutdown, or touch api keys for my bot.docx.";
}

/** Sending, deploying, and deleting still stop for Elevate OS's own OK, even at full access. */
export function needsInAppOk(command: string): boolean {
  return /\b(send|deploy|delete|spend)\b/i.test(commandText(command));
}

export function accessDecision(level: BrainAccessLevel, command: string, review: "allow" | "ask" | "default"): "once" | "deny" | "ask" {
  if (commandBlocked(command)) return "deny";
  if (review === "ask") return "ask";
  if (level === "readonly" && looksLikeShell(command)) return "deny";
  if (level === "standard" && commandAllowedAtStandard(command)) return "once";
  if (review === "allow") return "once";
  if (level === "full" && !needsInAppOk(command)) return "once";
  return "ask";
}
