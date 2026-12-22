import type { BrainAccessLevel } from "./brain-access";
import { opusScore } from "./brain";

export const T3_ONLY_ON_ELEVATION = "T3 Code is only on Elevation.";
export const T3_READONLY = "Read-only access: Elevate OS will not start coding jobs.";
export const T3_WAITING = "T3 is waiting for approval or an answer. Open T3 Code.";
export const T3_STILL_WAITING = "Still waiting in T3. The job continues there.";
export const T3_STOPPED = "Stopped.";
export const T3_CONNECTED_NOTE = "Connected Elevate OS to T3 Code.";
export const T3_NO_PROVIDER = "T3 has no signed-in Claude or Codex. Open T3 Code and sign in.";
export const T3_NOT_RUNNING = "T3 Code is not running. Open it.";
export const T3_NOT_STARTED = "T3 Code is not running, and it did not start.";
export const T3_NO_CLI = "The T3 command was not found.";
export const T3_NO_TOKEN = "Elevate OS is not signed in to T3. Connect.";
export const T3_TOKEN_REJECTED = "T3 Code did not accept Elevate OS. Connect again.";
export const T3_NOT_INSTALLED = "T3 Code is not installed on this computer.";
export const T3_LAUNCH_FAILED = "T3 Code could not start that job.";
export const T3_SEE_THREAD = "Open T3 Code to see the full thread.";
export const T3_HANDS_FREE_NOTE = "T3 uses each project's default mode. Set the project to Full access in T3 for hands-free runs.";

export type T3Reason = "ok" | "not-running" | "no-cli" | "no-token" | "token-rejected" | "unsupported-platform" | "error";

export type T3ProjectChoice = { id: string; title: string };
export type T3ModelChoice = { instanceId: string; id: string; label: string };

export type T3Status = {
  state: "connected" | "not-connected";
  reason: T3Reason;
  detail: string;
  origin: string;
  serverVersion: string;
  appRunning: boolean;
  cliFound: boolean;
  tokenSaved: boolean;
  projects: T3ProjectChoice[];
  models: T3ModelChoice[];
};

export type T3RunMode = "full-access" | "supervised";

export type T3Settings = {
  autoHandoff: boolean;
  defaultProject: string;
  runMode: T3RunMode;
  provider: string;
  model: string;
  maxMinutes: number;
};

export const DEFAULT_T3: T3Settings = {
  autoHandoff: true,
  defaultProject: "",
  runMode: "full-access",
  provider: "",
  model: "",
  maxMinutes: 45,
};

export type T3ModelSelection = {
  instanceId: string;
  model: string;
  options?: { id: string; value: string | boolean }[];
};

export type T3ProviderModel = {
  id: string;
  label?: string;
  options?: { id: string; values?: unknown[]; default?: unknown }[];
};

export type T3Provider = {
  providerInstanceId: string;
  driverKind?: string;
  displayName?: string;
  models?: T3ProviderModel[];
};

export type T3Capabilities = {
  runtimeMode?: string;
  providers?: T3Provider[];
};

export type T3Project = {
  id: string;
  title: string;
  workspaceRoot?: string;
  repositoryIdentity?: { name?: string; displayName?: string; canonicalKey?: string; owner?: string; provider?: string; rootPath?: string } | null;
};

export type T3Job = {
  request: string;
  task: string;
  access: BrainAccessLevel;
  settings: T3Settings;
  signal: AbortSignal;
  requestId: string;
  stepId: string;
  chatId: string;
  onProgress?: (line: string) => void;
  onNote?: (line: string) => void;
};

export class T3Fallback extends Error {
  readonly fallback = true;
  constructor(message: string) {
    super(message);
    this.name = "T3Fallback";
  }
}

const openThreads = new Set<string>();

export function noteT3Thread(chatId: string, active: boolean): void {
  const id = chatId.trim();
  if (!id) return;
  if (active) openThreads.add(id);
  else openThreads.delete(id);
}

export function t3ThreadOpen(chatId?: string): boolean {
  if (chatId) return openThreads.has(chatId);
  return openThreads.size > 0;
}

export function resetT3Threads(): void {
  openThreads.clear();
}

function cleanLabel(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text || text.length > max || /[\0\r\n]/.test(text)) return "";
  return text;
}

export function cleanT3Settings(value: unknown): T3Settings {
  const row = value && typeof value === "object" ? value as Partial<T3Settings> : {};
  const minutes = typeof row.maxMinutes === "number" ? Math.trunc(row.maxMinutes) : DEFAULT_T3.maxMinutes;
  return {
    autoHandoff: row.autoHandoff !== false,
    defaultProject: cleanLabel(row.defaultProject, 200),
    runMode: row.runMode === "supervised" ? "supervised" : "full-access",
    provider: cleanLabel(row.provider, 80),
    model: cleanLabel(row.model, 80),
    maxMinutes: minutes >= 1 && minutes <= 240 ? minutes : DEFAULT_T3.maxMinutes,
  };
}

export function unsupportedT3Status(): T3Status {
  return {
    state: "not-connected",
    reason: "unsupported-platform",
    detail: T3_ONLY_ON_ELEVATION,
    origin: "",
    serverVersion: "",
    appRunning: false,
    cliFound: false,
    tokenSaved: false,
    projects: [],
    models: [],
  };
}

const EXPLICIT_T3 = /\b(?:in t3|with t3|use t3|t3 code)\b/i;
const JOB_VERB = /\b(?:fix|implement|refactor|build|add|write|change|update|debug|edit|patch|rename)\b/i;
const CODE_OBJECT = /\b(?:repos?|code|codebase|projects?|apps?|functions?|bugs?|tests?|prs?|pull requests?|branch(?:es)?|files?|readme)\b/i;

export function wantsT3(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (EXPLICIT_T3.test(clean)) return true;
  if (/[?]\s*$/.test(clean)) return false;
  if (/^(?:how|what|why|when|who|where|explain|describe|tell me)\b/i.test(clean)) return false;
  if (/\bhow does\b/i.test(clean) || /\bwhat does\b/i.test(clean)) return false;
  return JOB_VERB.test(clean) && CODE_OBJECT.test(clean);
}

export function t3FollowUp(text: string): boolean {
  const clean = text.trim();
  if (/^continue\b/i.test(clean)) return true;
  if (/^also\b/i.test(clean) && (wantsT3(clean) || /\b(?:that|this|it|the (?:change|fix|thread|job|file))\b/i.test(clean))) return true;
  return false;
}

export function t3Title(text: string): string {
  const line = text.trim().split(/\r?\n/, 1)[0]?.replace(/\s+/g, " ").trim() ?? "";
  if (!line) return "Elevate OS";
  if (line.length <= 80) return line;
  return `${line.slice(0, 79).trimEnd()}…`;
}

export function t3Prompt(task: string, request: string): string {
  const short = task.trim().slice(0, 120_000);
  const original = request.trim().slice(0, 120_000);
  if (!original || original === short) return short;
  return `${short}\n\nOriginal request:\n${original}`.slice(0, 120_000);
}

export function runtimeFor(access: BrainAccessLevel, runMode: T3RunMode): "refuse" | "supervised" | "full-access" {
  if (access === "readonly") return "refuse";
  if (access === "standard" || runMode === "supervised") return "supervised";
  return "full-access";
}

export function namedCoder(text: string): "claude" | "cursor" | "codex" | null {
  if (/\bcodex\b/i.test(text)) return "codex";
  if (/\bcursor\b/i.test(text)) return "cursor";
  if (/\bclaude\b/i.test(text)) return "claude";
  return null;
}

function providerModels(provider: T3Provider): T3ProviderModel[] {
  return Array.isArray(provider.models) ? provider.models.filter((model) => typeof model?.id === "string" && model.id.trim()) : [];
}

export function listT3Models(capabilities: T3Capabilities | null | undefined): T3ModelChoice[] {
  const found: T3ModelChoice[] = [];
  for (const provider of capabilities?.providers ?? []) {
    const instanceId = provider.providerInstanceId?.trim();
    if (!instanceId) continue;
    for (const model of providerModels(provider)) {
      found.push({ instanceId, id: model.id.trim(), label: model.label?.trim() || model.id.trim() });
    }
  }
  return found;
}

export function pickT3Model(capabilities: T3Capabilities | null | undefined, settings: T3Settings): T3ModelSelection | null {
  const providers = (capabilities?.providers ?? []).filter((provider) => provider.providerInstanceId?.trim());
  if (!providers.length) return null;
  const wantedModel = settings.model.trim();
  const wantedProvider = settings.provider.trim();
  if (wantedModel) {
    const host = providers.find((provider) => provider.providerInstanceId === wantedProvider && providerModels(provider).some((model) => model.id === wantedModel))
      ?? providers.find((provider) => providerModels(provider).some((model) => model.id === wantedModel));
    if (host) return { instanceId: host.providerInstanceId, model: wantedModel };
  }
  const claude = providers.find((provider) => provider.providerInstanceId === "claudeAgent" || /claude/i.test(provider.providerInstanceId));
  if (claude) {
    const ranked = providerModels(claude)
      .map((model) => ({ id: model.id, score: opusScore(model.id) }))
      .filter((model): model is { id: string; score: number } => model.score !== null)
      .sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
    if (ranked[0]) return { instanceId: claude.providerInstanceId, model: ranked[0].id };
  }
  const codex = providers.find((provider) => provider.providerInstanceId === "codex") ?? providers.find((provider) => providerModels(provider).length);
  const first = codex ? providerModels(codex)[0] : undefined;
  if (codex && first) return { instanceId: codex.providerInstanceId, model: first.id };
  return null;
}

export function matchT3Project(projects: readonly T3Project[], request: string, defaultProject: string): T3Project | null {
  const hay = request.toLowerCase();
  const named = projects.filter((project) => {
    const names = [project.title, project.repositoryIdentity?.name, project.repositoryIdentity?.displayName]
      .map((item) => item?.trim() ?? "")
      .filter((item) => item.length >= 3);
    return names.some((name) => hay.includes(name.toLowerCase()));
  });
  if (named.length) {
    named.sort((a, b) => b.title.length - a.title.length);
    return named[0];
  }
  const fallback = defaultProject.trim().toLowerCase();
  if (!fallback) return null;
  return projects.find((project) => {
    const names = [project.id, project.title, project.workspaceRoot, project.repositoryIdentity?.name, project.repositoryIdentity?.displayName];
    return names.some((item) => item?.trim().toLowerCase() === fallback);
  }) ?? null;
}

export type T3ToolFailure = { ok: false; code: string; message: string };
export type T3ToolSuccess = { ok: true; value: unknown };

function textFromContent(result: { content?: unknown }): string {
  const content = Array.isArray(result.content) ? result.content : [];
  return content.map((item) => {
    if (!item || typeof item !== "object") return "";
    const text = (item as { text?: unknown }).text;
    return typeof text === "string" ? text : "";
  }).filter(Boolean).join("\n");
}

export function parseToolPayload(body: unknown): T3ToolSuccess | T3ToolFailure {
  if (!body || typeof body !== "object") return { ok: false, code: "rpc", message: "T3 Code sent an empty reply." };
  if ("error" in body && (body as { error?: unknown }).error) {
    const error = (body as { error?: { message?: unknown; code?: unknown } }).error ?? {};
    const message = typeof error.message === "string" && error.message.trim() ? error.message.trim() : "T3 Code rejected the request.";
    return { ok: false, code: typeof error.code === "string" || typeof error.code === "number" ? String(error.code) : "rpc", message };
  }
  const result = "result" in body ? (body as { result?: { content?: unknown; isError?: unknown } }).result : null;
  if (!result || typeof result !== "object") return { ok: false, code: "rpc", message: "T3 Code sent an empty reply." };
  const text = textFromContent(result);
  let value: unknown = text;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      value = JSON.parse(trimmed);
    } catch {
      value = text;
    }
  }
  if (result.isError === true) {
    const record = value && typeof value === "object" ? value as { code?: unknown; message?: unknown } : {};
    const message = typeof record.message === "string" && record.message.trim() ? record.message.trim() : (text || "T3 Code could not finish that.");
    const code = typeof record.code === "string" && record.code.trim() ? record.code.trim() : "error";
    return { ok: false, code, message };
  }
  return { ok: true, value };
}

export type T3Item = {
  position?: number;
  type?: string;
  status?: string;
  title?: string;
  text?: string;
  runId?: string;
  createdBy?: string;
};

export function lastAssistantText(items: readonly T3Item[], runId?: string): string {
  const rows = items.filter((item) => !runId || !item.runId || item.runId === runId);
  const assistants = rows.filter((item) => {
    const who = `${item.createdBy ?? ""} ${item.type ?? ""}`.toLowerCase();
    if (/\buser\b/.test(who)) return false;
    return who.includes("assistant") || who.includes("agent") || item.type === "message";
  });
  const picked = [...assistants].reverse().find((item) => item.text?.trim());
  return picked?.text?.trim() ?? "";
}

export function activityLine(items: readonly T3Item[]): string {
  const item = [...items].reverse().find((row) => row.title?.trim() || row.text?.trim());
  const text = (item?.title || item?.text || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > 180 ? `${text.slice(0, 179).trimEnd()}…` : text;
}

export function clientRequestId(requestId: string, stepId: string): string {
  const raw = `mybot-${requestId}-${stepId}`.replace(/[^\w.:-]+/g, "-");
  return raw.slice(0, 256);
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

export function loopbackOrigin(value: string): string {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (url.protocol !== "http:" || !LOOPBACK.has(host) || url.username || url.password) return "";
    return url.origin;
  } catch {
    return "";
  }
}

export type T3RuntimeFile = {
  origin: string;
  pid: number;
  serverVersion: string;
};

export function parseRuntimeFile(text: string, pidAlive: (pid: number) => boolean): T3RuntimeFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as { host?: unknown; origin?: unknown; pid?: unknown; serverVersion?: unknown };
  const host = typeof row.host === "string" ? row.host.trim().toLowerCase() : "";
  const origin = typeof row.origin === "string" ? loopbackOrigin(row.origin) : "";
  const pid = typeof row.pid === "number" ? row.pid : Number(row.pid);
  if (!LOOPBACK.has(host) || !origin || !Number.isInteger(pid) || pid <= 0) return null;
  if (!pidAlive(pid)) return null;
  const serverVersion = typeof row.serverVersion === "string" ? row.serverVersion.trim().slice(0, 40) : "";
  return { origin, pid, serverVersion };
}

/** Quote one cmd.exe argument. The message never goes here; it stays on stdin. */
export function quoteT3Arg(value: string): string {
  if (value.length === 0) return "\"\"";
  if (/[\s"&|<>^%]/.test(value)) return `"${value.replace(/"/g, "\"\"")}"`;
  return value;
}

export function t3ProcessLaunch(cli: string, args: string[], platform: string): { file: string; args: string[]; verbatim: boolean } {
  if (platform === "win32" || /\.(cmd|bat)$/i.test(cli)) {
    const command = [cli, ...args].map(quoteT3Arg).join(" ");
    return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], verbatim: true };
  }
  return { file: cli, args, verbatim: false };
}

export function myBotSessionIds(text: string): string[] {
  const ids = new Set<string>();
  const take = (row: unknown) => {
    if (!row || typeof row !== "object") return;
    const record = row as { sessionId?: unknown; id?: unknown; label?: unknown; clientLabel?: unknown; client?: { label?: unknown } };
    const label = String(record.label ?? record.clientLabel ?? record.client?.label ?? "");
    const id = String(record.sessionId ?? record.id ?? "");
    if (label === "My Bot" && /^[\w.-]{6,128}$/.test(id)) ids.add(id);
  };
  try {
    const parsed = JSON.parse(text) as unknown;
    const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? (parsed as { sessions?: unknown; items?: unknown }).sessions ?? (parsed as { items?: unknown }).items : [];
    if (Array.isArray(rows)) rows.forEach(take);
  } catch {
    // A text table is handled below.
  }
  return [...ids];
}
