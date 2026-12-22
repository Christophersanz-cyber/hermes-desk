import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseMcpBody } from "./mcp-client";
import { atomicWrite } from "./atomic";
import { redact } from "./redact";
import { APP_VERSION } from "../shared/types";
import {
  T3_CONNECTED_NOTE,
  T3_LAUNCH_FAILED,
  T3_NO_CLI,
  T3_NO_PROVIDER,
  T3_NO_TOKEN,
  T3_NOT_INSTALLED,
  T3_NOT_RUNNING,
  T3_NOT_STARTED,
  T3_READONLY,
  T3_SEE_THREAD,
  T3_STILL_WAITING,
  T3_STOPPED,
  T3_TOKEN_REJECTED,
  T3_WAITING,
  activityLine,
  clientRequestId,
  lastAssistantText,
  listT3Models,
  loopbackOrigin,
  matchT3Project,
  myBotSessionIds,
  noteT3Thread,
  parseRuntimeFile,
  parseToolPayload,
  pickT3Model,
  runtimeFor,
  t3FollowUp,
  t3ProcessLaunch,
  t3Prompt,
  t3Title,
  type T3Capabilities,
  type T3Item,
  type T3ModelSelection,
  type T3Project,
  type T3RuntimeFile,
  type T3Status,
  unsupportedT3Status,
  T3Fallback,
  type T3Job,
} from "../shared/t3";

export type T3RunResult = { code: number; stdout: string; stderr: string };
export type T3Spawn = (launch: { file: string; args: string[]; verbatim: boolean }, stdin: string) => Promise<T3RunResult>;

const ISSUE_ARGS = [
  "auth", "session", "issue",
  "--subject", "mcp-client",
  "--scope", "orchestration:read",
  "--scope", "orchestration:operate",
  "--ttl", "30d",
  "--label", "My Bot",
  "--token-only",
];

export function redactToken(text: string, token: string): string {
  const secret = token.trim();
  const hidden = secret.length >= 8 ? text.split(secret).join("[redacted]") : text;
  return redact(hidden);
}

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function readT3Runtime(home: string, alive: (pid: number) => boolean = pidAlive, read: (file: string) => string = (file) => readFileSync(file, "utf8")): T3RuntimeFile | null {
  const file = path.join(home, ".t3", "userdata", "server-runtime.json");
  try {
    return parseRuntimeFile(read(file), alive);
  } catch {
    return null;
  }
}

export function resolveT3Cli(options: {
  platform: string;
  env: NodeJS.ProcessEnv;
  exists: (file: string) => boolean;
  where: (name: string) => string;
}): string {
  if (options.platform !== "win32") {
    const found = options.where("t3").split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
    return found && options.exists(found) ? found : "";
  }
  const fromWhere = options.where("t3.cmd").split(/\r?\n/).map((line) => line.trim().replace(/^"+|"+$/g, "")).find((line) => line.toLowerCase().endsWith("t3.cmd"));
  if (fromWhere && options.exists(fromWhere)) return fromWhere;
  const home = options.env.USERPROFILE || options.env.HOME || "";
  if (!home) return "";
  const fallback = path.win32.join(home, ".t3", "bin", "t3.cmd");
  return options.exists(fallback) ? fallback : "";
}

export async function issueT3Token(spawn: T3Spawn, cli: string, platform: string): Promise<string> {
  const result = await spawn(t3ProcessLaunch(cli, ISSUE_ARGS, platform), "");
  const token = result.stdout.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? "";
  if (result.code !== 0 || !token || token.length > 4000 || /\s/.test(token)) {
    throw new Error(T3_NO_TOKEN);
  }
  return token;
}

export async function revokeT3Sessions(spawn: T3Spawn, cli: string, platform: string): Promise<void> {
  const listed = await spawn(t3ProcessLaunch(cli, ["auth", "session", "list"], platform), "");
  const ids = myBotSessionIds(listed.stdout);
  for (const id of ids) {
    await spawn(t3ProcessLaunch(cli, ["auth", "session", "revoke", id], platform), "");
  }
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class T3Session {
  private sessionId = "";
  private next = 1;
  private retriedAuth = false;
  private retriedSession = false;
  private tokenValue: string;
  private caps: { at: number; value: T3Capabilities } | null = null;

  constructor(private readonly options: {
    origin: string;
    token: string;
    fetchImpl: FetchLike;
    issueToken?: () => Promise<string>;
    now?: () => number;
    cache?: { capabilities?: { at: number; value: T3Capabilities } };
  }) {
    this.tokenValue = options.token;
  }

  token(): string {
    return this.tokenValue;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${this.tokenValue}`,
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    return headers;
  }

  private async post(body: unknown, signal: AbortSignal | undefined, allowEmpty: boolean): Promise<{ status: number; json: unknown; sessionId: string }> {
    const origin = loopbackOrigin(this.options.origin);
    if (!origin) throw new Error("T3 Code is not on this computer.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort);
    try {
      const response = await this.options.fetchImpl(`${origin}/mcp`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const sessionId = response.headers.get("mcp-session-id") ?? "";
      if (response.status === 401) {
        if (this.retriedAuth || !this.options.issueToken) throw new Error(T3_TOKEN_REJECTED);
        this.retriedAuth = true;
        this.tokenValue = await this.options.issueToken();
        return this.post(body, signal, allowEmpty);
      }
      const raw = await response.text();
      if (response.status === 202 && allowEmpty) return { status: 202, json: null, sessionId };
      const json = parseMcpBody(raw);
      if (response.status === 404 || (response.status >= 400 && /session/i.test(raw))) {
        if (this.retriedSession) throw new Error("T3 Code dropped the session.");
        this.retriedSession = true;
        this.sessionId = "";
        await this.initialize(signal);
        return this.post(body, signal, allowEmpty);
      }
      if (!response.ok) throw new Error(redactToken(raw.slice(0, 300) || "T3 Code did not accept the request.", this.tokenValue));
      return { status: response.status, json, sessionId };
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = error instanceof Error ? error.message : "T3 Code could not be reached.";
      const clean = redactToken(message, this.tokenValue);
      if (error instanceof Error) error.message = clean;
      throw new Error(clean, { cause: error });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async initialize(signal?: AbortSignal): Promise<void> {
    const opened = await this.post({
      jsonrpc: "2.0",
      id: this.next++,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "My Bot", version: APP_VERSION },
      },
    }, signal, false);
    if (opened.sessionId) this.sessionId = opened.sessionId;
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, signal, true);
  }

  async call(tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const sent = await this.post({
      jsonrpc: "2.0",
      id: this.next++,
      method: "tools/call",
      params: { name: tool, arguments: args },
    }, signal, false);
    const parsed = parseToolPayload(sent.json);
    if (!parsed.ok) {
      const failure = new Error(redactToken(parsed.message, this.tokenValue));
      (failure as Error & { code?: string }).code = parsed.code;
      throw failure;
    }
    return parsed.value;
  }

  async projects(signal?: AbortSignal): Promise<T3Project[]> {
    const all: T3Project[] = [];
    let cursor: number | undefined = 0;
    for (let page = 0; page < 20; page += 1) {
      const value = await this.call("t3_project_list", { cursor, limit: 50 }, signal) as { projects?: T3Project[]; nextCursor?: number | null };
      const rows = Array.isArray(value?.projects) ? value.projects : [];
      all.push(...rows.filter((project) => project && typeof project.id === "string" && typeof project.title === "string"));
      if (value?.nextCursor == null) break;
      cursor = value.nextCursor;
    }
    return all;
  }

  async capabilities(signal?: AbortSignal): Promise<T3Capabilities> {
    const now = this.options.now?.() ?? Date.now();
    const cached = this.caps ?? this.options.cache?.capabilities ?? null;
    if (cached && now - cached.at < 10 * 60_000) return cached.value;
    const value = await this.call("orchestrator_capabilities", {}, signal) as T3Capabilities;
    this.caps = { at: now, value };
    if (this.options.cache) this.options.cache.capabilities = this.caps;
    return value;
  }

  launch(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_launch", args, signal);
  }

  list(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_list", args, signal);
  }

  read(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_read", args, signal);
  }

  send(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_send", args, signal);
  }

  wait(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_wait", args, signal);
  }

  interrupt(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.call("t3_thread_interrupt", args, signal);
  }
}

function threadIdFrom(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const id = (value as { threadId?: unknown }).threadId;
  return typeof id === "string" ? id.trim() : "";
}

export function threadIdFromStdout(stdout: string): string {
  const lines = stdout.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const id = threadIdFrom(JSON.parse(lines[i]));
      if (id) return id;
    } catch {
      // Ignore the CLI banner and keep the JSON line.
    }
  }
  return "";
}

export async function cliStart(spawn: T3Spawn, cli: string, platform: string, project: string, message: string, title: string, model: T3ModelSelection): Promise<string> {
  const launch = t3ProcessLaunch(cli, ["thread", "start", project, "-", "--provider", model.instanceId, "--model", model.model, "--title", title, "--json"], platform);
  const result = await spawn(launch, message);
  const id = threadIdFromStdout(result.stdout);
  if (result.code !== 0 || !id) throw new T3Fallback(T3_LAUNCH_FAILED);
  return id;
}

export async function cliSend(spawn: T3Spawn, cli: string, platform: string, threadId: string, message: string): Promise<void> {
  const launch = t3ProcessLaunch(cli, ["thread", "send", threadId, "-", "--json"], platform);
  const result = await spawn(launch, message);
  if (result.code !== 0) throw new Error(T3_LAUNCH_FAILED);
}

type StoredThread = { threadId: string; title: string; projectId: string; model: string };

function sessionFile(dataDir: string): string {
  return path.join(dataDir, "t3-session.json");
}

export function readT3Chat(dataDir: string, chatId: string): StoredThread | null {
  try {
    const parsed = JSON.parse(readFileSync(sessionFile(dataDir), "utf8")) as { chats?: Record<string, StoredThread> };
    const row = parsed.chats?.[chatId];
    if (!row || typeof row.threadId !== "string" || !/^[\w.-]{6,128}$/.test(row.threadId)) return null;
    return { threadId: row.threadId, title: String(row.title ?? "").slice(0, 80), projectId: String(row.projectId ?? ""), model: String(row.model ?? "") };
  } catch {
    return null;
  }
}

export function writeT3Chat(dataDir: string, chatId: string, thread: StoredThread | null): void {
  let chats: Record<string, StoredThread> = {};
  try {
    const parsed = JSON.parse(readFileSync(sessionFile(dataDir), "utf8")) as { chats?: Record<string, StoredThread> };
    if (parsed.chats && typeof parsed.chats === "object") chats = parsed.chats;
  } catch {
    chats = {};
  }
  if (thread) chats[chatId] = thread;
  else delete chats[chatId];
  atomicWrite(sessionFile(dataDir), `${JSON.stringify({ chats }, null, 2)}\n`);
  noteT3Thread(chatId, Boolean(thread));
}

export type { T3Job } from "../shared/t3";

export type T3Deps = {
  platform?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  dataDir?: string;
  fetchImpl?: FetchLike;
  readRuntime?: () => T3RuntimeFile | null;
  resolveCli?: () => string;
  appInstalled?: () => boolean;
  spawn?: T3Spawn;
  readToken?: () => Promise<string | null>;
  writeToken?: (token: string) => Promise<void>;
  clearToken?: () => Promise<void>;
  startApp?: () => Promise<boolean>;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  cache?: { capabilities?: { at: number; value: T3Capabilities } };
};

const TERMINAL = new Set(["completed", "failed", "interrupted", "cancelled", "rolled_back"]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

export async function probeT3(deps: T3Deps): Promise<T3Status> {
  const platform = deps.platform ?? process.platform;
  if (platform !== "win32") return unsupportedT3Status();
  const runtime = deps.readRuntime?.() ?? null;
  const cli = deps.resolveCli?.() ?? "";
  const token = (await deps.readToken?.())?.trim() ?? "";
  const base = {
    origin: runtime?.origin ?? "",
    serverVersion: runtime?.serverVersion ?? "",
    appRunning: Boolean(runtime),
    cliFound: Boolean(cli),
    tokenSaved: Boolean(token),
    projects: [] as T3Status["projects"],
    models: [] as T3Status["models"],
  };
  if (!runtime && !cli && deps.appInstalled?.() !== true) {
    return { state: "not-connected", reason: "no-cli", detail: T3_NO_CLI, ...base };
  }
  if (!runtime) return { state: "not-connected", reason: "not-running", detail: T3_NOT_RUNNING, ...base };
  if (!token) return { state: "not-connected", reason: "no-token", detail: T3_NO_TOKEN, ...base };
  try {
    const session = new T3Session({
      origin: runtime.origin,
      token,
      fetchImpl: deps.fetchImpl ?? fetch,
      now: deps.now,
      cache: deps.cache,
    });
    await session.initialize();
    const capabilities = await session.capabilities();
    const projects = await session.projects();
    const version = runtime.serverVersion || "T3 Code";
    return {
      state: "connected",
      reason: "ok",
      detail: runtime.serverVersion ? `T3 Code ${runtime.serverVersion} on this computer` : "T3 Code on this computer",
      ...base,
      serverVersion: version === "T3 Code" ? "" : version,
      projects: projects.map((project) => ({ id: project.id, title: project.title })),
      models: listT3Models(capabilities),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : T3_TOKEN_REJECTED;
    if (message === T3_TOKEN_REJECTED || /did not accept/i.test(message)) {
      return { state: "not-connected", reason: "token-rejected", detail: T3_TOKEN_REJECTED, ...base };
    }
    return { state: "not-connected", reason: "error", detail: redactToken(message, token).slice(0, 240), ...base };
  }
}

export async function runT3Job(deps: T3Deps, job: T3Job): Promise<string> {
  const mode = runtimeFor(job.access, job.settings.runMode);
  if (mode === "refuse") return T3_READONLY;
  const platform = deps.platform ?? process.platform;
  const signal = job.signal;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const readRuntime = deps.readRuntime ?? (() => null);
  let runtime = readRuntime();
  if (!runtime) {
    const cli = deps.resolveCli?.() ?? "";
    const installed = deps.appInstalled?.() === true || Boolean(cli);
    if (!installed) throw new T3Fallback(T3_NOT_INSTALLED);
    const started = deps.startApp ? await deps.startApp() : false;
    if (!started) throw new T3Fallback(T3_NOT_STARTED);
    const deadline = now() + 20_000;
    while (!runtime && now() < deadline) {
      if (signal.aborted) return T3_STOPPED;
      await sleep(500, signal);
      runtime = readRuntime();
    }
    if (!runtime) throw new T3Fallback(T3_NOT_STARTED);
  }
  let token = (await deps.readToken?.())?.trim() ?? "";
  const cli = deps.resolveCli?.() ?? "";
  if (!token) {
    if (!cli || !deps.spawn) throw new T3Fallback(T3_NO_CLI);
    token = await issueT3Token(deps.spawn, cli, platform);
    await deps.writeToken?.(token);
    job.onNote?.(T3_CONNECTED_NOTE);
  }
  const issue = async () => {
    if (!cli || !deps.spawn) throw new Error(T3_TOKEN_REJECTED);
    const next = await issueT3Token(deps.spawn, cli, platform);
    await deps.writeToken?.(next);
    return next;
  };
  const session = new T3Session({
    origin: runtime.origin,
    token,
    fetchImpl: deps.fetchImpl ?? fetch,
    issueToken: cli ? issue : undefined,
    now,
    cache: deps.cache,
  });
  try {
    await session.initialize(signal);
  } catch (error) {
    if (signal.aborted) return T3_STOPPED;
    const message = error instanceof Error ? error.message : T3_TOKEN_REJECTED;
    if (!cli) throw new T3Fallback(T3_TOKEN_REJECTED);
    throw new T3Fallback(redactToken(message, token));
  }
  const capabilities = await session.capabilities(signal);
  const model = pickT3Model(capabilities, job.settings);
  if (!model) throw new T3Fallback(T3_NO_PROVIDER);
  const projects = await session.projects(signal);
  const project = matchT3Project(projects, `${job.request}\n${job.task}`, job.settings.defaultProject);
  const prompt = t3Prompt(job.task, job.request);
  const title = t3Title(job.request || job.task);
  const dataDir = deps.dataDir ?? "";
  const saved = dataDir ? readT3Chat(dataDir, job.chatId) : null;
  if (t3FollowUp(job.request) && !saved) return "There is no T3 thread in this chat yet.";
  const follow = Boolean(saved && t3FollowUp(job.request));
  let threadId = saved?.threadId ?? "";
  let runId = "";
  if (follow && saved) {
    if (mode === "full-access") {
      if (!cli || !deps.spawn) throw new T3Fallback(T3_NO_CLI);
      await cliSend(deps.spawn, cli, platform, saved.threadId, prompt);
    } else {
      const sent = asRecord(await session.send({ threadId: saved.threadId, message: prompt, clientRequestId: clientRequestId(job.requestId, job.stepId) }, signal));
      runId = typeof sent.runId === "string" ? sent.runId : "";
    }
  } else if (mode === "full-access") {
    if (!project) throw new T3Fallback("T3 has no matching project. Name the repo, or set a default project in Settings.");
    if (!cli || !deps.spawn) throw new T3Fallback(T3_NO_CLI);
    threadId = await cliStart(deps.spawn, cli, platform, project.id, prompt, title, model);
  } else {
    let launched: Record<string, unknown>;
    try {
      launched = asRecord(await session.launch({
        ...(project ? { projectId: project.id } : { scratch: true }),
        title,
        message: prompt,
        modelSelection: { instanceId: model.instanceId, model: model.model },
        runtimeMode: "approval-required",
        clientRequestId: clientRequestId(job.requestId, job.stepId),
      }, signal));
    } catch (error) {
      if (signal.aborted) return T3_STOPPED;
      const message = error instanceof Error ? error.message : T3_LAUNCH_FAILED;
      throw new T3Fallback(message || T3_LAUNCH_FAILED);
    }
    threadId = threadIdFrom(launched);
    runId = typeof launched.runId === "string" ? launched.runId : "";
    if (!threadId) throw new T3Fallback(T3_LAUNCH_FAILED);
  }
  if (dataDir && threadId) {
    writeT3Chat(dataDir, job.chatId, { threadId, title, projectId: project?.id ?? "", model: model.model });
  }
  const deadline = now() + Math.max(1, job.settings.maxMinutes) * 60_000;
  let toldWaiting = false;
  let waitingUntil = 0;
  let lastProgress = 0;
  let status = "";
  while (now() < deadline) {
    if (signal.aborted) {
      await session.interrupt({ threadId, stop: true, reason: "Stopped in Elevate OS." }).catch(() => undefined);
      return T3_STOPPED;
    }
    let waited: Record<string, unknown>;
    try {
      waited = asRecord(await session.wait({ threadId, ...(runId ? { runId } : {}), timeoutMs: 25_000 }, signal));
    } catch (error) {
      if (signal.aborted) {
        await session.interrupt({ threadId, stop: true, reason: "Stopped in Elevate OS." }).catch(() => undefined);
        return T3_STOPPED;
      }
      throw error;
    }
    status = typeof waited.status === "string" ? waited.status : "";
    if (typeof waited.runId === "string" && waited.runId) runId = waited.runId;
    const read = asRecord(await session.read({ threadId, view: "activity", limit: 5 }, signal).catch(() => ({})));
    const thread = asRecord(read.thread);
    const pending = Number(thread.pendingRequestCount ?? 0);
    if (status === "waiting" || pending > 0) {
      if (!toldWaiting) {
        job.onNote?.(T3_WAITING);
        toldWaiting = true;
        waitingUntil = now() + 10 * 60_000;
      }
      if (waitingUntil && now() >= waitingUntil) return T3_STILL_WAITING;
    }
    if (now() - lastProgress >= 45_000) {
      const line = activityLine(Array.isArray(read.items) ? read.items as T3Item[] : []);
      if (line) job.onProgress?.(line);
      lastProgress = now();
    }
    if (TERMINAL.has(status) && waited.timedOut !== true) break;
  }
  if (!TERMINAL.has(status)) return T3_STILL_WAITING;
  if (status !== "completed") return status === "interrupted" ? "T3 interrupted the job." : `T3 ${status.replace(/_/g, " ")}.`;
  const done = asRecord(await session.read({ threadId, view: "messages", runLimit: 1, limit: 20, maxCharsPerItem: 20_000 }, signal));
  const text = lastAssistantText(Array.isArray(done.items) ? done.items as T3Item[] : [], runId);
  const headline = `${title} · ${model.model}`;
  return [headline, text || "T3 finished.", "", T3_SEE_THREAD].join("\n");
}

export function rememberT3Sessions(dataDir: string): void {
  try {
    const parsed = JSON.parse(readFileSync(sessionFile(dataDir), "utf8")) as { chats?: Record<string, { threadId?: string }> };
    for (const [chatId, row] of Object.entries(parsed.chats ?? {})) {
      if (row?.threadId) noteT3Thread(chatId, true);
    }
  } catch {
    // No saved thread yet.
  }
}

export function t3RuntimePath(home: string): string {
  return path.join(home, ".t3", "userdata", "server-runtime.json");
}

export function runtimeFileExists(home: string): boolean {
  return existsSync(t3RuntimePath(home));
}
