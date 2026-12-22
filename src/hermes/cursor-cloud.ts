import { redact } from "./redact";
import {
  CURSOR_API,
  agentIdOk,
  assembleWatch,
  asksToMerge,
  cursorCommand,
  cursorIntent,
  formatAgentList,
  formatConversation,
  githubPull,
  hideKey,
  publicAgent,
  publicConversationMessage,
  publicError,
  publicName,
  repoUrlAllowed,
  safeHttps,
  type CursorAgentView,
  type CursorCommand,
  type CursorSession,
  type CursorTurn,
  type CursorWatch,
} from "../shared/cursor";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type CursorAccount = {
  connected: boolean;
  name: string;
  email: string;
};

export type CursorReply = {
  text: string;
  question?: { prompt: string; options: string[] };
};

export class CursorRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CursorRequestError";
    this.status = status;
  }
}

function basicAuth(key: string): string {
  return `Basic ${Buffer.from(`${key}:`, "utf8").toString("base64")}`;
}

async function cursorFetch(key: string, path: string, init: { method?: string; body?: string }, fetchImpl: FetchLike): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = {
    authorization: basicAuth(key),
    accept: "application/json",
  };
  if (init.body) headers["content-type"] = "application/json";
  const response = await fetchImpl(`${CURSOR_API}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body,
  });
  const text = await response.text();
  return { status: response.status, text };
}

async function cursorJson(key: string, path: string, init: { method?: string; body?: string }, fetchImpl: FetchLike): Promise<unknown> {
  const response = await cursorFetch(key, path, init, fetchImpl);
  if (response.status < 200 || response.status >= 300) {
    throw new CursorRequestError(response.status, publicError(response.text, key));
  }
  if (!response.text) return {};
  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    throw new CursorRequestError(response.status, "Cursor returned a response Elevate OS could not read.");
  }
}

function agentsOf(body: unknown): unknown[] {
  if (!body || typeof body !== "object") return [];
  const agents = (body as { agents?: unknown }).agents;
  return Array.isArray(agents) ? agents : [];
}

function messagesOf(body: unknown): unknown[] {
  if (!body || typeof body !== "object") return [];
  const messages = (body as { messages?: unknown }).messages;
  return Array.isArray(messages) ? messages : [];
}

export async function cursorAccount(key: string, fetchImpl: FetchLike = fetch): Promise<CursorAccount> {
  if (!key.trim()) return { connected: false, name: "", email: "" };
  try {
    const body = await cursorJson(key, "/v0/me", {}, fetchImpl);
    const row = body && typeof body === "object" ? body as { apiKeyName?: unknown; userEmail?: unknown } : {};
    return {
      connected: true,
      name: publicName(row.apiKeyName).slice(0, 80),
      email: publicName(row.userEmail).slice(0, 120),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes(key)) return { connected: false, name: "", email: "" };
    return { connected: false, name: "", email: "" };
  }
}

export async function listCursorAgents(key: string, fetchImpl: FetchLike = fetch): Promise<CursorAgentView[]> {
  const body = await cursorJson(key, "/v0/agents?limit=20", {}, fetchImpl);
  return agentsOf(body).map(publicAgent).filter((item): item is CursorAgentView => item !== null);
}

export async function getCursorAgent(key: string, id: string, fetchImpl: FetchLike = fetch): Promise<CursorAgentView> {
  if (!agentIdOk(id)) throw new CursorRequestError(400, "That Cursor agent id is not valid.");
  const body = await cursorJson(key, `/v0/agents/${encodeURIComponent(id)}`, {}, fetchImpl);
  const agent = publicAgent(body);
  if (!agent) throw new CursorRequestError(502, "Cursor did not return that agent.");
  return agent;
}

export async function createCursorAgent(options: {
  key: string;
  prompt: string;
  repo: string;
  ref?: string;
  fetchImpl?: FetchLike;
}): Promise<CursorWatch> {
  if (!repoUrlAllowed(options.repo)) throw new CursorRequestError(400, "The repository address must be an https URL.");
  const fetchImpl = options.fetchImpl ?? fetch;
  const source: { repository: string; ref?: string } = { repository: safeHttps(options.repo) };
  const ref = (options.ref ?? "").trim();
  if (ref && /^[A-Za-z0-9._/-]{1,80}$/.test(ref) && !ref.includes("..")) source.ref = ref;
  const body = await cursorJson(options.key, "/v0/agents", {
    method: "POST",
    body: JSON.stringify({
      prompt: { text: options.prompt.slice(0, 8000) },
      source,
      target: { autoCreatePr: true },
    }),
  }, fetchImpl);
  const agent = publicAgent(body);
  if (!agent) throw new CursorRequestError(502, "Cursor did not start an agent.");
  return assembleWatch(agent, [], agent.prUrl);
}

export async function followCursorAgent(options: {
  key: string;
  id: string;
  prompt: string;
  fetchImpl?: FetchLike;
}): Promise<CursorTurn | null> {
  if (!agentIdOk(options.id)) throw new CursorRequestError(400, "That Cursor agent id is not valid.");
  const fetchImpl = options.fetchImpl ?? fetch;
  const body = await cursorJson(options.key, `/v0/agents/${encodeURIComponent(options.id)}/followup`, {
    method: "POST",
    body: JSON.stringify({ prompt: { text: options.prompt.slice(0, 8000) } }),
  }, fetchImpl);
  const record = body && typeof body === "object" ? body as { id?: unknown } : {};
  const id = typeof record.id === "string" && agentIdOk(record.id) ? record.id : options.id;
  return { id, status: "RUNNING", text: "" };
}

export async function stopCursorAgent(options: {
  key: string;
  id: string;
  fetchImpl?: FetchLike;
}): Promise<CursorAgentView> {
  if (!agentIdOk(options.id)) throw new CursorRequestError(400, "That Cursor agent id is not valid.");
  const fetchImpl = options.fetchImpl ?? fetch;
  await cursorJson(options.key, `/v0/agents/${encodeURIComponent(options.id)}/stop`, { method: "POST" }, fetchImpl);
  return getCursorAgent(options.key, options.id, fetchImpl);
}

export async function cursorConversation(key: string, id: string, fetchImpl: FetchLike = fetch): Promise<CursorWatch> {
  const agent = await getCursorAgent(key, id, fetchImpl);
  const listed = await cursorJson(key, `/v0/agents/${encodeURIComponent(id)}/conversation`, {}, fetchImpl);
  const turns = messagesOf(listed).map(publicConversationMessage).filter((item): item is CursorTurn => item !== null);
  return assembleWatch(agent, turns, agent.prUrl);
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

export async function watchCursorAgent(options: {
  key: string;
  id: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  polls?: number;
  intervalMs?: number;
  onUpdate: (watch: CursorWatch) => void | Promise<void>;
  onFinished?: (watch: CursorWatch) => void | Promise<void>;
}): Promise<CursorWatch> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let current = await cursorConversation(options.key, options.id, fetchImpl);
  let announced = false;
  const publish = async (watch: CursorWatch) => {
    current = watch;
    await options.onUpdate(watch);
    if (watch.finished && !announced) {
      announced = true;
      await options.onFinished?.(watch);
    }
  };
  await publish(current);
  if (current.finished || options.signal?.aborted) return current;
  const polls = options.polls ?? 40;
  for (let attempt = 0; attempt < polls && !current.finished && !options.signal?.aborted; attempt += 1) {
    await delay(options.intervalMs ?? 3000, options.signal);
    if (options.signal?.aborted) return current;
    const agent = await getCursorAgent(options.key, options.id, fetchImpl);
    const changed = agent.status !== current.agent.status || agent.summary !== current.agent.summary || agent.prUrl !== current.prUrl || agent.branch !== current.agent.branch;
    if (!changed && !agent.status) continue;
    if (changed) {
      const next = await cursorConversation(options.key, options.id, fetchImpl);
      await publish(next);
    }
  }
  return current;
}

export async function mergePullRequest(options: {
  prUrl: string;
  token: string;
  approved: boolean;
  fetchImpl?: FetchLike;
}): Promise<{ ok: boolean; message: string }> {
  if (options.approved !== true) return { ok: false, message: "Denied. The pull request was not merged." };
  const pull = githubPull(options.prUrl);
  if (!pull) return { ok: false, message: "That pull request link is not a GitHub pull request." };
  const token = options.token.trim();
  if (!token) return { ok: false, message: "GitHub is not connected, so the pull request was not merged. Open the link to merge it there." };
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(`https://api.github.com/repos/${encodeURIComponent(pull.owner)}/${encodeURIComponent(pull.repo)}/pulls/${pull.number}/merge`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ merge_method: "merge" }),
  });
  if (!response.ok) return { ok: false, message: "GitHub did not merge that pull request." };
  return { ok: true, message: `Merged ${safeHttps(options.prUrl)}` };
}

export async function runCursorCommand(options: {
  key: string;
  command: CursorCommand;
  fetchImpl?: FetchLike;
  onStarted?: (watch: CursorWatch) => void;
}): Promise<CursorReply> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const command = options.command;
  if (command.kind === "none") return { text: "" };
  if (command.kind === "need-repo") return { text: "Add a repository URL, such as https://github.com/org/repo, so Cursor knows where to work." };
  if (command.kind === "need-id") {
    const agents = await listCursorAgents(options.key, fetchImpl);
    const verb = command.action === "read" ? "read conversation" : command.action === "follow" ? "follow up" : command.action;
    const choices = agents.slice(0, 8).map((agent) => `${verb} ${agent.id}`);
    return {
      text: agents.length
        ? `${formatAgentList(agents)}\n\nPick one.`
        : `Name the agent id, such as bc_abc123, to ${command.action} it.`,
      question: choices.length ? { prompt: `Which agent should I ${command.action}?`, options: choices } : undefined,
    };
  }
  if (command.kind === "list") return { text: formatAgentList(await listCursorAgents(options.key, fetchImpl)) };
  if (command.kind === "read") return { text: formatConversation(await cursorConversation(options.key, command.id, fetchImpl)) };
  if (command.kind === "watch") {
    const watch = await cursorConversation(options.key, command.id, fetchImpl);
    options.onStarted?.(watch);
    return { text: `Watching ${watch.agent.name}.\n${formatConversation(watch)}\n\nUpdates will appear in this chat when the status changes, and again when it finishes.` };
  }
  if (command.kind === "stop") {
    const agent = await stopCursorAgent({ key: options.key, id: command.id, fetchImpl });
    return { text: `Stopped ${agent.name}. Status: ${agent.status}.` };
  }
  if (command.kind === "follow") {
    await followCursorAgent({ key: options.key, id: command.id, prompt: command.prompt, fetchImpl });
    const agent = await getCursorAgent(options.key, command.id, fetchImpl);
    options.onStarted?.(assembleWatch(agent, [], agent.prUrl));
    return { text: `Sent that to Cursor agent ${agent.name}. Updates will appear in this chat when it finishes.` };
  }
  const started = await createCursorAgent({ key: options.key, prompt: command.prompt, repo: command.repo, ref: command.ref, fetchImpl });
  options.onStarted?.(started);
  const repo = started.agent.repoUrl ? ` Repo: ${started.agent.repoUrl}.` : "";
  return { text: `Started Cursor agent ${started.agent.name}.${repo} Updates will appear in this chat when it finishes.` };
}

export async function runCursorTurn(options: {
  key: string;
  text: string;
  active: CursorSession | null;
  fetchImpl?: FetchLike;
  approveMerge: (prUrl: string) => Promise<boolean>;
  githubToken: () => Promise<string>;
  onStarted: (watch: CursorWatch) => void;
}): Promise<CursorReply> {
  const fetchImpl = options.fetchImpl ?? fetch;
  if (asksToMerge(options.text)) {
    const prUrl = options.active?.prUrl ?? "";
    if (!githubPull(prUrl)) return { text: "There is no pull request to merge yet." };
    const approved = await options.approveMerge(prUrl);
    if (!approved) return { text: "Denied. The pull request was not merged." };
    const result = await mergePullRequest({
      prUrl,
      token: await options.githubToken(),
      approved: true,
      fetchImpl,
    });
    return { text: result.message };
  }
  const command = cursorCommand(options.text, options.active?.id ?? "");
  try {
    if (command.kind !== "none") {
      return await runCursorCommand({ key: options.key, command, fetchImpl, onStarted: options.onStarted });
    }
    const intent = cursorIntent(options.text, options.active?.id ?? "");
    if (intent.kind === "need-repo") return { text: "Add a repository URL, such as https://github.com/org/repo, so Cursor knows where to work." };
    if (intent.kind === "follow") {
      await followCursorAgent({ key: options.key, id: intent.id, prompt: intent.prompt, fetchImpl });
      const agent = await getCursorAgent(options.key, intent.id, fetchImpl).catch(() => null);
      const view: CursorAgentView = agent ?? {
        id: intent.id,
        name: options.active?.name || "Cursor agent",
        status: "RUNNING",
        url: `https://cursor.com/agents/${intent.id}`,
        latestRunId: "",
        repoUrl: "",
        branch: "",
        prUrl: options.active?.prUrl ?? "",
        summary: "",
      };
      options.onStarted(assembleWatch({ ...view, status: view.status || "RUNNING" }, [], view.prUrl));
      return { text: `Sent that to Cursor agent ${view.name}. Updates will appear in this chat when it finishes.` };
    }
    const started = await createCursorAgent({ key: options.key, prompt: intent.prompt, repo: intent.repo, fetchImpl });
    options.onStarted(started);
    return { text: `Started Cursor agent ${started.agent.name}. Updates will appear in this chat when it finishes.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cursor did not accept the request.";
    return { text: `Cursor could not do that. ${redact(hideKey(message, options.key)).slice(0, 180)}` };
  }
}
