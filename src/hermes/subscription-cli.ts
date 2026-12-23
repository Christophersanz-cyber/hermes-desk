import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  claudeFallbackModel,
  claudeHelpSupportsPartial,
  claudeModelRejected,
  claudeRejectedPartialFlag,
  noteClaudeModel,
  readPartialSupport,
  writePartialSupport,
} from "./claude-model";
import { ClaudeStreamParser, CodexStreamParser } from "./stream-parse";
import {
  claudeAccessArgs,
  cleanBrainAccess,
  codexAccessArgs,
  DEFAULT_BRAIN_ACCESS,
  extraReadRoots,
  grokAccessArgs,
  type BrainAccessLevel,
} from "../shared/brain-access";
import { cliActivityStream, cliThinkingStream } from "./activity";
import { contextBeforeLatest, contextSinceOwnReply, HISTORY_CHAR_BUDGET } from "./conversation";
import { MYBOT_MCP_NAME } from "../shared/session-mcp";
import { authFromProbe, isWindowsCli, programBase, programMissing, readAuthState, windowsSubscriptionLaunch, type AuthView, type WindowsCliName } from "../shared/subscription-auth";

export { authStatusLabel, loginTerminalPlans, readAuthState, type AuthView } from "../shared/subscription-auth";

export type CliRequest = {
  file: string;
  args: string[];
  input: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  verbatim?: boolean;
  env?: NodeJS.ProcessEnv;
  /** Working directory for the CLI. User profile when that folder exists. */
  cwd?: string;
  /** Raw stdout as it arrives, for the live status line. Never changes the result. */
  onStdout?: (chunk: string) => void;
};

export type CliResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  missing?: boolean;
  aborted?: boolean;
};

export type CliRun = (request: CliRequest) => Promise<CliResult>;

export type SubscriptionReason = "missing" | "signed-out" | "limit" | "offline" | "failed";

export type SubscriptionTurn =
  | { ok: true; text: string; sessionId: string | null; raw: string }
  | { ok: false; reason: SubscriptionReason; raw: string };

/** Paid API keys a subscription CLI would quietly bill instead of the user's plan. */
export const PAID_KEY_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "XAI_API_KEY", "GROK_API_KEY"] as const;

/** The environment for a fallback CLI run: the same as ours minus any paid API key. */
export function subscriptionOnlyEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env };
  for (const name of PAID_KEY_ENV) delete next[name];
  return next;
}

const SESSION_ID = /^[A-Za-z0-9_-]{8,80}$/;

export function claudePrintArgs(
  model: string,
  sessionId: string | null,
  access: BrainAccessLevel = DEFAULT_BRAIN_ACCESS,
  extraDirs: string[] = extraReadRoots(process.env),
  options: { partial?: boolean; persist?: boolean; /** Path to a JSON file for `--mcp-config` (no secrets in it). */ mcpConfig?: string } = {},
): string[] {
  const args = ["-p", "--output-format", "stream-json", "--verbose"];
  // The subscription CLI uses the chosen id. canonicalClaudeModel stays on the API-key route.
  const name = model.trim();
  if (name) args.push("--model", name);
  const persist = options.persist !== false;
  if (sessionId && persist) args.push("--resume", sessionId);
  if (options.partial !== false) args.push("--include-partial-messages");
  if (!persist) args.push("--no-session-persistence");
  const mcp = Boolean(options.mcpConfig && !options.mcpConfig.includes("\0"));
  if (mcp) args.push("--mcp-config", options.mcpConfig as string);
  args.push(...claudeAccessArgs(cleanBrainAccess(access), extraDirs));
  // Standard and Read-only list the allowed tools, and headless `claude -p` refuses anything else
  // without asking. Elevate OS's phone tools must be on that list, or texting fails at the first call.
  // (sendSms still only sends after the owner taps Send on the phone.)
  if (mcp) args.push("--allowedTools", `mcp__${MYBOT_MCP_NAME}`);
  return args;
}

/**
 * `codex exec` flags, then `resume <id>` when the chat already has a Codex session. The sandbox,
 * --add-dir and --color flags belong to `exec`: `codex exec resume` rejects them after the
 * subcommand ("unexpected argument"), which used to fail every resumed turn, so each follow-up
 * started over in a new session (a second, slower run that only saw the pasted recap).
 */
export function codexExecArgs(model: string, sessionId: string | null, access: BrainAccessLevel = DEFAULT_BRAIN_ACCESS, extraDirs: string[] = extraReadRoots(process.env), mcpArgs: string[] = []): string[] {
  const args = ["exec", "--json", "--skip-git-repo-check", "--color", "never"];
  const name = model.trim();
  if (name && name !== "chatgpt") args.push("--model", name);
  args.push(...codexAccessArgs(cleanBrainAccess(access), extraDirs), ...mcpArgs);
  if (sessionId) args.push("resume", sessionId);
  return args;
}

export function grokPrintArgs(model: string, sessionId: string | null, prompt: string, access: BrainAccessLevel = DEFAULT_BRAIN_ACCESS): string[] {
  const args = ["--no-auto-update", "--no-alt-screen", ...grokAccessArgs(cleanBrainAccess(access)), "--output-format", "json"];
  const name = model.trim();
  if (name && name !== "grok" && name !== "fast") args.push("-m", name);
  if (sessionId) args.push("-r", sessionId);
  args.push("-p", prompt);
  return args;
}

/**
 * What a brain CLI receives. A new session gets the chat's recent messages. A resumed session already
 * holds its own turns, so it gets only `missed`: what was said since it last answered (turns another
 * model answered in the meantime, which its session never saw).
 */
export function subscriptionInput(prompt: string, history: string, resume: boolean, missed = "", preamble = ""): string {
  if (resume) {
    if (!missed.trim()) return prompt;
    return `Messages in this chat since your last reply (another model answered them):\n${missed.trim()}\n\n${prompt}`;
  }
  // A new session gets the bot's persona and memory once; a resumed one already has them.
  return [
    preamble.trim(),
    history.trim() ? `Earlier messages:\n${history.trim()}` : "",
    prompt,
  ].filter(Boolean).join("\n\n");
}

/**
 * The chat turns after this brain's last reply, without the new message (the last one). `routes` are
 * the labels Elevate OS saved on this brain's replies (for example "Claude, your subscription"). When the
 * brain never answered in this chat, the recent messages are returned, as for a new session.
 */
export function missedTranscript(messages: { role: string; text: string; model?: string | null }[], routes: readonly string[]): string {
  return contextSinceOwnReply(messages, (model) => Boolean(model && routes.includes(model)));
}

/** The chat before the newest message: recent turns in full, older ones as a short digest. See conversation.ts. */
export function earlierTranscript(messages: { role: string; text: string }[], budget = HISTORY_CHAR_BUDGET): string {
  return contextBeforeLatest(messages, budget);
}

export function subscriptionNotice(provider: "claude" | "chatgpt" | "grok", reason: "missing" | "signed-out" | "limit" | "offline", _hasKey = false): string {
  // Elevate OS never falls back to a paid API key, so the notice says only what happened.
  if (provider === "grok") {
    if (reason === "missing") return "Grok Build is not installed. Elevate OS does not call xAI without the grok CLI.";
    if (reason === "signed-out") return "Grok Build is not signed in. Sign in from Settings.";
    if (reason === "offline") return "Grok Build could not reach xAI.";
    return "Grok Build hit its plan limit.";
  }
  const app = provider === "claude" ? "Claude Code" : "Codex";
  const why = reason === "missing" ? "is not installed" : reason === "signed-out" ? "is not signed in" : reason === "offline" ? "could not reach the internet" : "hit its plan limit";
  return `${app} ${why}.`;
}

export function failureKind(result: CliResult): SubscriptionReason | null {
  if (result.aborted) return "failed";
  if (result.missing || programMissing(`${result.stderr}\n${result.stdout}`, result.code)) return "missing";
  const text = `${result.stderr}\n${result.stdout}`;
  if (/usage limit|rate limit|hit your|plan limit|quota|too many requests|\b429\b|extra usage/i.test(text)) return "limit";
  // Signed-out is not inferred from turn text. A permission denial, a 401/403, or the word "sign"
  // used to match here and Elevate OS switched brains. Only an auth-status probe may say signed-out.
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network (is )?unreachable|could not resolve host|getaddrinfo|no internet|you are offline|connection (refused|reset|timed out)|failed to connect/i.test(text)) return "offline";
  return null;
}

/** Folders the brain may read besides its cwd. Always includes the home folder, even for a filtered env. */
export function brainReadDirs(dirs: string[]): string[] {
  if (dirs.length) return dirs;
  try {
    const home = os.homedir();
    return home ? [home] : [];
  } catch {
    return [];
  }
}

/** The home folder (user profile first) when that directory exists. */
function brainHome(env: NodeJS.ProcessEnv): string | undefined {
  const candidates = [
    env.USERPROFILE,
    env.HOME,
    env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : "",
  ];
  try {
    candidates.push(os.homedir());
  } catch {
    /* No home directory in this environment. */
  }
  const seen = new Set<string>();
  for (const raw of candidates) {
    const dir = raw?.trim() ?? "";
    if (!dir || dir.includes("\0") || seen.has(dir)) continue;
    seen.add(dir);
    try {
      if (existsSync(dir) && statSync(dir).isDirectory()) return dir;
    } catch {
      /* Skip a path we cannot stat. */
    }
  }
  return undefined;
}

/**
 * Folder brain CLIs run in: "My Bot" inside the home folder, so Claude Code files its sessions
 * under a "My Bot" project instead of the home folder. Falls back to home if it cannot be made.
 */
export function brainWorkdir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const home = brainHome(env);
  if (!home) return undefined;
  const dir = path.join(home, "My Bot");
  try {
    mkdirSync(dir, { recursive: true });
    if (statSync(dir).isDirectory()) return dir;
  } catch {
    /* A file named "My Bot", or no permission: keep the home folder. */
  }
  return home;
}

export function authProbeLaunch(provider: "claude" | "chatgpt" | "grok"): { file: string; args: string[] } {
  if (provider === "claude") return { file: "claude", args: ["auth", "status"] };
  if (provider === "chatgpt") return { file: "codex", args: ["login", "status"] };
  return { file: "grok", args: ["models"] };
}

async function probeSubscriptionAuth(
  provider: "claude" | "chatgpt" | "grok",
  run: CliRun,
  signal?: AbortSignal,
  env?: NodeJS.ProcessEnv,
  cwd?: string,
): Promise<ReturnType<typeof authFromProbe>> {
  if (signal?.aborted) return "unknown";
  const launch = authProbeLaunch(provider);
  try {
    const result = await run({
      file: launch.file,
      args: launch.args,
      input: "",
      timeoutMs: 8000,
      signal,
      ...(env ? { env } : {}),
      ...(cwd ? { cwd } : {}),
    });
    return authFromProbe(`${result.stdout}\n${result.stderr}`, result.code, result.missing === true);
  } catch {
    return "unknown";
  }
}

function cleanSession(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return SESSION_ID.test(id) ? id : null;
}

function readJsonLines(stdout: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object") rows.push(parsed as Record<string, unknown>);
    } catch {
      /* A partial line is not a result. */
    }
  }
  return rows;
}

export function claudeStreamText(stdout: string): { text: string; sessionId: string | null } {
  let text = "";
  let sessionId: string | null = null;
  for (const row of readJsonLines(stdout)) {
    sessionId = cleanSession(row.session_id) ?? sessionId;
    // An error result ("You've hit your limit") is not an answer; failureKind reads it instead.
    if (row.type === "result" && typeof row.result === "string" && row.is_error !== true) text = row.result;
  }
  if (!text) {
    for (const row of readJsonLines(stdout)) {
      if (row.type !== "assistant" || !row.message || typeof row.message !== "object") continue;
      const content = (row.message as { content?: unknown }).content;
      if (!Array.isArray(content)) continue;
      const chunk = content.flatMap((block) => {
        if (!block || typeof block !== "object") return [];
        const part = block as { type?: unknown; text?: unknown };
        return part.type === "text" && typeof part.text === "string" ? [part.text] : [];
      }).join("");
      if (chunk.trim()) text = chunk;
    }
  }
  return { text: text.trim(), sessionId };
}

/** A one-line "I'll ..." is a preamble, not the answer that followed a tool. */
export function isCodexPreamble(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 220 || trimmed.includes("\n")) return false;
  return /^I['’]ll\b/i.test(trimmed);
}

/**
 * When a turn used tools and opened with a short "I'll ..." line, the answer is the last
 * assistant message. Joining that line in front of the answer, or keeping only the first
 * message when a long tool log pushed the rest past the captured stdout, drops the list.
 */
export function codexAnswer(parts: string[], usedTools: boolean): string {
  const cleaned = parts.map((part) => part.trim()).filter(Boolean);
  if (!cleaned.length) return "";
  if (usedTools && cleaned.length > 1 && isCodexPreamble(cleaned[0])) return cleaned[cleaned.length - 1];
  return cleaned.join("\n").trim();
}

export function codexStreamText(stdout: string): { text: string; sessionId: string | null } {
  const parts: string[] = [];
  let sessionId: string | null = null;
  let usedTools = false;
  for (const row of readJsonLines(stdout)) {
    sessionId = cleanSession(row.thread_id) ?? sessionId;
    if ((row.type !== "item.completed" && row.type !== "item.started") || !row.item || typeof row.item !== "object") continue;
    const item = row.item as { type?: unknown; text?: unknown };
    if (typeof item.type === "string" && item.type !== "agent_message" && item.type !== "reasoning") usedTools = true;
    if (row.type === "item.completed" && item.type === "agent_message" && typeof item.text === "string" && item.text.trim()) parts.push(item.text.trim());
  }
  return { text: codexAnswer(parts, usedTools), sessionId };
}

function grokTextField(row: Record<string, unknown>): string {
  for (const key of ["agentResult", "agent_result", "result", "text", "output", "message"]) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const content = row.content;
  if (content && typeof content === "object" && !Array.isArray(content)) {
    const text = (content as { text?: unknown }).text;
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return "";
}

export function grokStreamText(stdout: string): { text: string; sessionId: string | null } {
  let text = "";
  let sessionId: string | null = null;
  const chunks: string[] = [];
  const take = (row: Record<string, unknown>) => {
    sessionId = cleanSession(row.sessionId) ?? cleanSession(row.session_id) ?? sessionId;
    const update = row.sessionUpdate ?? row.session_update;
    if (update === "agent_message_chunk") {
      const chunk = grokTextField(row);
      if (chunk) chunks.push(chunk);
      return;
    }
    const next = grokTextField(row);
    if (next) text = next;
  };
  const trimmed = stdout.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) take(parsed as Record<string, unknown>);
    } catch {
      /* A partial object is read as JSON lines instead. */
    }
  }
  if (!text && !chunks.length) {
    for (const row of readJsonLines(stdout)) take(row);
  }
  if (!text && chunks.length) text = chunks.join("");
  return { text: text.trim(), sessionId };
}

function sessionsPath(dataDir: string): string {
  return path.join(dataDir, "subscription-sessions.json");
}

export function readSubscriptionSession(dataDir: string, key: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(sessionsPath(dataDir), "utf8")) as Record<string, unknown>;
    return cleanSession(parsed[key]);
  } catch {
    return null;
  }
}

export function writeSubscriptionSession(dataDir: string, key: string, sessionId: string | null): void {
  mkdirSync(dataDir, { recursive: true });
  let current: Record<string, string> = {};
  try {
    const parsed = JSON.parse(readFileSync(sessionsPath(dataDir), "utf8")) as Record<string, unknown>;
    for (const [name, value] of Object.entries(parsed)) {
      const clean = cleanSession(value);
      if (clean) current[name] = clean;
    }
  } catch {
    current = {};
  }
  const clean = cleanSession(sessionId);
  if (clean) current[key] = clean;
  else delete current[key];
  writeFileSync(sessionsPath(dataDir), `${JSON.stringify(current)}\n`, { mode: 0o600 });
}

export async function runSubscriptionTurn(options: {
  provider: "claude" | "chatgpt" | "grok";
  command: string;
  model: string;
  prompt: string;
  history: string;
  /** Turns since this brain last answered, sent only when its session is resumed. See missedTranscript. */
  missed?: string;
  /** The bot's persona and saved memory, sent only when a new session starts. */
  preamble?: string;
  sessionId: string | null;
  signal?: AbortSignal;
  run: CliRun;
  forgetSession?: () => void;
  env?: NodeJS.ProcessEnv;
  access?: BrainAccessLevel;
  extraDirs?: string[];
  /** Called with each real step the CLI reports (tool calls, commands, file reads). */
  onActivity?: (text: string) => void;
  /** Cumulative thinking/reasoning text the CLI actually reported. */
  onThinking?: (cumulative: string) => void;
  /** Cumulative reply text as it arrives. Omitted for planner calls. */
  onText?: (cumulative: string) => void;
  /** When set, a rejected Claude 5.5 id is recorded here and retried once as 4.6. */
  dataDir?: string;
  /** Include Claude partial messages. A cached `claude --help` result can turn this off. */
  partial?: boolean;
  /** Planner and summary calls do not resume or persist the user's session. */
  persist?: boolean;
  /** Elevate OS's own MCP bridge for this turn (the phone tools). Claude reads the file, Codex the `-c` args; Grok has no MCP wiring. */
  mcp?: { claudeConfig: string; codexArgs: string[] };
  /** How long the CLI may run. Default 2 minutes; a turn with the phone tools waits for the owner's tap on Send. */
  timeoutMs?: number;
}): Promise<SubscriptionTurn> {
  const parse = options.provider === "claude" ? claudeStreamText : options.provider === "grok" ? grokStreamText : codexStreamText;
  const access = cleanBrainAccess(options.access);
  const dirs = brainReadDirs(options.extraDirs ?? extraReadRoots(options.env ?? process.env));
  const cwd = brainWorkdir(options.env ?? process.env);
  const persist = options.persist !== false;
  let partial = options.provider !== "claude"
    ? false
    : options.partial ?? (options.dataDir ? readPartialSupport(options.dataDir) ?? true : true);
  if (options.provider === "claude" && options.dataDir && options.run === spawnCli && readPartialSupport(options.dataDir) === null) {
    try {
      const help = await options.run({ file: options.command, args: ["--help"], input: "", timeoutMs: 8000, signal: options.signal });
      const supported = claudeHelpSupportsPartial(`${help.stdout}\n${help.stderr}`);
      writePartialSupport(options.dataDir, supported);
      partial = supported;
    } catch {
      partial = true;
    }
  }
  const once = async (sessionId: string | null, modelName: string, partialFlag: boolean) => {
    const input = subscriptionInput(options.prompt, options.history, Boolean(sessionId && persist), options.missed ?? "", options.preamble ?? "");
    const args = options.provider === "claude"
      ? claudePrintArgs(modelName, sessionId, access, dirs, { partial: partialFlag, persist, mcpConfig: options.mcp?.claudeConfig })
      : options.provider === "grok"
        ? grokPrintArgs(modelName, persist ? sessionId : null, input, access)
        : codexExecArgs(modelName, persist ? sessionId : null, access, dirs, options.mcp?.codexArgs ?? []);
    const parser = options.onText
      ? options.provider === "claude"
        ? new ClaudeStreamParser()
        : options.provider === "chatgpt"
          ? new CodexStreamParser()
          : null
      : null;
    const activity = options.onActivity ? cliActivityStream(options.provider, options.onActivity) : null;
    const thinking = options.onThinking && (options.provider === "claude" || options.provider === "chatgpt")
      ? cliThinkingStream(options.provider, options.onThinking)
      : null;
    const watch = Boolean(parser || activity || thinking);
    const result = await options.run({
      file: options.command,
      args,
      input: options.provider === "grok" ? "" : input,
      signal: options.signal,
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(cwd ? { cwd } : {}),
      ...(watch ? {
        onStdout: (chunk: string) => {
          activity?.(chunk);
          thinking?.(chunk);
          if (!parser || !options.onText) return;
          const next = parser.feed(chunk);
          if (next !== null) options.onText(next);
        },
      } : {}),
    });
    const parsedRaw = parse(result.stdout);
    let text = parsedRaw.text;
    // stdout is kept only up to 200,000 characters. A long tool log can leave the
    // preamble in that slice and the real answer only in the live parser.
    if (parser instanceof CodexStreamParser && isCodexPreamble(text)) {
      const preferred = codexAnswer(parser.messages(), parser.sawTools());
      if (preferred && !isCodexPreamble(preferred)) text = preferred;
    }
    const parsed = text === parsedRaw.text ? parsedRaw : { ...parsedRaw, text };
    if (options.onText && parsed.text && parsed.text !== parser?.cumulative()) options.onText(parsed.text);
    return { result, parsed, modelName };
  };
  const attempt = async (sessionId: string | null) => {
    let outcome = await once(sessionId, options.model, partial);
    if (options.provider === "claude" && partial && claudeRejectedPartialFlag(`${outcome.result.stderr}\n${outcome.result.stdout}`)) {
      partial = false;
      if (options.dataDir) writePartialSupport(options.dataDir, false);
      outcome = await once(sessionId, outcome.modelName, false);
    }
    const fallback = options.provider === "claude" ? claudeFallbackModel(outcome.modelName) : null;
    if (fallback && claudeModelRejected(`${outcome.result.stderr}\n${outcome.result.stdout}`)) {
      if (options.dataDir) noteClaudeModel(options.dataDir, options.model, fallback);
      outcome = await once(sessionId, fallback, partial);
    } else if (outcome.parsed.text && options.dataDir && options.provider === "claude") {
      noteClaudeModel(options.dataDir, options.model, outcome.modelName);
    }
    return outcome;
  };
  let { result, parsed } = await attempt(persist ? options.sessionId : null);
  const rawOf = () => `${result.stdout}\n${result.stderr}`;
  if (result.aborted || options.signal?.aborted) return { ok: false, reason: "failed", raw: rawOf() };
  // A clean exit with an answer is an answer, even when the answer talks about rate limits.
  const classify = () => (result.code === 0 && parsed.text ? null : failureKind(result));
  let kind = classify();
  const unusable = Boolean(kind) || !parsed.text;
  if (options.sessionId && persist && unusable && kind !== "missing" && kind !== "signed-out" && kind !== "limit" && kind !== "offline") {
    options.forgetSession?.();
    ({ result, parsed } = await attempt(null));
    if (result.aborted || options.signal?.aborted) return { ok: false, reason: "failed", raw: rawOf() };
    kind = classify();
  }
  if (!kind && !(result.code === 0 && parsed.text) && !result.aborted && !options.signal?.aborted) {
    const auth = await probeSubscriptionAuth(options.provider, options.run, options.signal, options.env, brainWorkdir(options.env ?? process.env));
    if (auth === "signed-out") kind = "signed-out";
    else if (auth === "missing") kind = "missing";
  }
  if (kind === "missing" || kind === "signed-out" || kind === "limit" || kind === "offline") return { ok: false, reason: kind, raw: rawOf() };
  if (!parsed.text) return { ok: false, reason: "failed", raw: rawOf() };
  return { ok: true, text: parsed.text, sessionId: parsed.sessionId, raw: rawOf() };
}

const whereCache = new Map<string, string>();

export function clearWhereCache(): void {
  whereCache.clear();
}

function rememberWhere(name: string, text: string): string {
  if (text.trim()) whereCache.set(name, text);
  else whereCache.delete(name);
  return text;
}

function lookupWhere(name: WindowsCliName): Promise<string> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("where.exe", [name], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      resolve("");
      return;
    }
    let stdout = "";
    let settled = false;
    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(text);
    };
    const timer = setTimeout(() => { child.kill(); finish(stdout); }, 4000);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 8000) stdout += chunk.toString("utf8");
    });
    child.on("error", () => finish(""));
    child.on("close", () => finish(stdout));
  });
}

export function whereCommandOutput(name: WindowsCliName, lookup: (name: WindowsCliName) => Promise<string> = lookupWhere): Promise<string> {
  const cached = whereCache.get(name);
  if (cached) return Promise.resolve(cached);
  return lookup(name).then((text) => rememberWhere(name, text), () => rememberWhere(name, ""));
}

/** The file and args to spawn for a CLI, resolving Windows .cmd shims the same way chats do. */
export async function resolveCliLaunch(file: string, args: string[]): Promise<{ file: string; args: string[]; verbatim: boolean }> {
  const name = programBase(file);
  if (process.platform === "win32" && isWindowsCli(name)) {
    const output = await whereCommandOutput(name);
    return windowsSubscriptionLaunch(name, args, output);
  }
  return { file, args, verbatim: false };
}

export function spawnCli(request: CliRequest): Promise<CliResult> {
  const name = programBase(request.file);
  if (process.platform === "win32" && isWindowsCli(name)) {
    return whereCommandOutput(name).then((output) => {
      const launch = windowsSubscriptionLaunch(name, request.args, output);
      return spawnDirect({ ...request, file: launch.file, args: launch.args, verbatim: launch.verbatim });
    });
  }
  return spawnDirect(request);
}

function spawnDirect(request: CliRequest): Promise<CliResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      const cwd = request.cwd ?? brainWorkdir(request.env ?? process.env);
      child = spawn(request.file, request.args, {
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: request.verbatim === true,
        stdio: ["pipe", "pipe", "pipe"],
        ...(cwd ? { cwd } : {}),
        ...(request.env ? { env: request.env } : {}),
      });
    } catch {
      resolve({ code: null, stdout: "", stderr: "", missing: true });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: CliResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", stop);
      resolve(result);
    };
    const stop = () => {
      child.kill();
      finish({ code: null, stdout, stderr, aborted: true });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, stdout, stderr });
    }, request.timeoutMs ?? 120_000);
    request.signal?.addEventListener("abort", stop);
    child.stdout?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      if (stdout.length < 200_000) stdout += text;
      if (request.onStdout) {
        try { request.onStdout(text); } catch { /* the status line never breaks a turn */ }
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 20_000) stderr += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({ code: null, stdout, stderr, missing: error.code === "ENOENT" });
    });
    child.on("close", (code) => {
      finish({ code, stdout, stderr, missing: programMissing(`${stdout}\n${stderr}`, code) });
    });
    if (request.input) child.stdin?.write(request.input);
    child.stdin?.end();
  });
}

export async function readSubscriptionAuth(run: CliRun): Promise<{ claude: AuthView; chatgpt: AuthView; grok: AuthView }> {
  const probe = async (file: string, args: string[]) => {
    const result = await run({ file, args, input: "", timeoutMs: 8000 });
    return readAuthState(`${result.stdout}\n${result.stderr}`, result.code, result.missing === true);
  };
  const claudeProbe = authProbeLaunch("claude");
  const chatgptProbe = authProbeLaunch("chatgpt");
  const grokProbe = authProbeLaunch("grok");
  const [claude, chatgpt, grok] = await Promise.all([
    probe(claudeProbe.file, claudeProbe.args),
    probe(chatgptProbe.file, chatgptProbe.args),
    probe(grokProbe.file, grokProbe.args),
  ]);
  return { claude, chatgpt, grok };
}
