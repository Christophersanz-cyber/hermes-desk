import { redact } from "./redact";
import {
  CURSOR_API,
  agentIdOk,
  applyStreamEvent,
  assembleWatch,
  asksToMerge,
  cursorIntent,
  githubPull,
  hideKey,
  parseSseChunk,
  publicAgent,
  publicError,
  publicTurn,
  repoUrlAllowed,
  runIdOk,
  safeHttps,
  type CursorAgentView,
  type CursorSession,
  type CursorTurn,
  type CursorWatch,
} from "../shared/cursor";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class CursorRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CursorRequestError";
    this.status = status;
  }
}

async function cursorFetch(key: string, path: string, init: { method?: string; body?: string; accept?: string }, fetchImpl: FetchLike): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${key}`,
    accept: init.accept ?? "application/json",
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
    throw new CursorRequestError(response.status, "Cursor returned a response My Bot could not read.");
  }
}

function itemsOf(body: unknown): unknown[] {
  if (!body || typeof body !== "object") return [];
  const items = (body as { items?: unknown }).items;
  return Array.isArray(items) ? items : [];
}

export async function listCursorAgents(key: string, fetchImpl: FetchLike = fetch): Promise<CursorAgentView[]> {
  const body = await cursorJson(key, "/v1/agents?limit=20", {}, fetchImpl);
  return itemsOf(body).map(publicAgent).filter((item): item is CursorAgentView => item !== null);
}

export async function getCursorAgent(key: string, id: string, fetchImpl: FetchLike = fetch): Promise<CursorAgentView> {
  if (!agentIdOk(id)) throw new CursorRequestError(400, "That Cursor agent id is not valid.");
  const body = await cursorJson(key, `/v1/agents/${id}`, {}, fetchImpl);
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
  const repo: { url: string; startingRef?: string } = { url: safeHttps(options.repo) };
  const ref = (options.ref ?? "").trim();
  if (ref && /^[A-Za-z0-9._/-]{1,80}$/.test(ref) && !ref.includes("..")) repo.startingRef = ref;
  const body = await cursorJson(options.key, "/v1/agents", {
    method: "POST",
    body: JSON.stringify({
      prompt: { text: options.prompt.slice(0, 8000) },
      repos: [repo],
      autoCreatePR: true,
    }),
  }, fetchImpl);
  const record = body as { agent?: unknown; run?: unknown };
  const agent = publicAgent(record.agent);
  if (!agent) throw new CursorRequestError(502, "Cursor did not start an agent.");
  const run = publicTurn(record.run);
  const turns: CursorTurn[] = run ? [{ id: run.id, status: run.status, text: run.text }] : [];
  if (!agent.latestRunId && run) agent.latestRunId = run.id;
  return assembleWatch(agent, turns, run?.prUrl ?? "");
}

async function postFollow(key: string, id: string, prompt: string, steer: boolean, fetchImpl: FetchLike): Promise<CursorTurn | null> {
  const payload: { prompt: { text: string }; delivery?: "steer" } = { prompt: { text: prompt.slice(0, 8000) } };
  if (steer) payload.delivery = "steer";
  const body = await cursorJson(key, `/v1/agents/${id}/runs`, { method: "POST", body: JSON.stringify(payload) }, fetchImpl);
  const record = body as { run?: unknown; id?: unknown };
  return publicTurn(record.run ?? body);
}

export async function followCursorAgent(options: {
  key: string;
  id: string;
  prompt: string;
  fetchImpl?: FetchLike;
}): Promise<CursorTurn | null> {
  if (!agentIdOk(options.id)) throw new CursorRequestError(400, "That Cursor agent id is not valid.");
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    return await postFollow(options.key, options.id, options.prompt, false, fetchImpl);
  } catch (error) {
    if (error instanceof CursorRequestError && error.status === 409) {
      return await postFollow(options.key, options.id, options.prompt, true, fetchImpl);
    }
    throw error;
  }
}

export async function cursorConversation(key: string, id: string, fetchImpl: FetchLike = fetch): Promise<CursorWatch> {
  const agent = await getCursorAgent(key, id, fetchImpl);
  const listed = await cursorJson(key, `/v1/agents/${id}/runs?limit=6`, {}, fetchImpl);
  const turns: CursorTurn[] = [];
  let prUrl = "";
  for (const item of itemsOf(listed).slice(0, 6).reverse()) {
    const brief = publicTurn(item);
    if (!brief || !runIdOk(brief.id)) continue;
    const full = publicTurn(await cursorJson(key, `/v1/agents/${id}/runs/${brief.id}`, {}, fetchImpl)) ?? brief;
    turns.push({ id: full.id, status: full.status, text: full.text });
    if (full.prUrl) prUrl = full.prUrl;
  }
  if (agent.latestRunId && !turns.some((turn) => turn.id === agent.latestRunId)) {
    const latest = publicTurn(await cursorJson(key, `/v1/agents/${id}/runs/${agent.latestRunId}`, {}, fetchImpl));
    if (latest) {
      turns.push({ id: latest.id, status: latest.status, text: latest.text });
      if (latest.prUrl) prUrl = latest.prUrl;
    }
  }
  return assembleWatch(agent, turns, prUrl);
}

async function streamRun(options: {
  key: string;
  id: string;
  runId: string;
  fetchImpl: FetchLike;
  signal?: AbortSignal;
  onEvent: (event: string, data: string) => void;
}): Promise<void> {
  const response = await options.fetchImpl(`${CURSOR_API}/v1/agents/${options.id}/runs/${options.runId}/stream`, {
    method: "GET",
    headers: { authorization: `Bearer ${options.key}`, accept: "text/event-stream" },
    signal: options.signal,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new CursorRequestError(response.status, publicError(text, options.key));
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (!options.signal?.aborted) {
      const step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      const parsed = parseSseChunk(buffer);
      buffer = parsed.rest;
      for (const item of parsed.events) options.onEvent(item.event, item.data);
    }
    if (buffer.trim()) {
      const parsed = parseSseChunk(`${buffer}\n\n`);
      for (const item of parsed.events) options.onEvent(item.event, item.data);
    }
  } finally {
    reader.releaseLock();
  }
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
  await options.onUpdate(current);
  if (current.finished || options.signal?.aborted) return current;
  const polls = options.polls ?? 30;
  for (let attempt = 0; attempt < polls && !current.finished && !options.signal?.aborted; attempt += 1) {
    const runId = current.agent.latestRunId;
    if (runIdOk(runId)) {
      try {
        await streamRun({
          key: options.key,
          id: options.id,
          runId,
          fetchImpl,
          signal: options.signal,
          onEvent: (event, data) => {
            current = applyStreamEvent(current, event, data);
            void options.onUpdate(current);
          },
        });
      } catch (error) {
        if (options.signal?.aborted) return current;
        if (!(error instanceof CursorRequestError)) throw error;
      }
    }
    if (options.signal?.aborted) return current;
    current = await cursorConversation(options.key, options.id, fetchImpl);
    await publish(current);
    if (current.finished) return current;
    await delay(options.intervalMs ?? 3000, options.signal);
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

export async function runCursorTurn(options: {
  key: string;
  text: string;
  active: CursorSession | null;
  fetchImpl?: FetchLike;
  approveMerge: (prUrl: string) => Promise<boolean>;
  githubToken: () => Promise<string>;
  onStarted: (watch: CursorWatch) => void;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  if (asksToMerge(options.text)) {
    const prUrl = options.active?.prUrl ?? "";
    if (!githubPull(prUrl)) return "There is no pull request to merge yet.";
    const approved = await options.approveMerge(prUrl);
    if (!approved) return "Denied. The pull request was not merged.";
    const result = await mergePullRequest({
      prUrl,
      token: await options.githubToken(),
      approved: true,
      fetchImpl,
    });
    return result.message;
  }
  const intent = cursorIntent(options.text, options.active?.id ?? "");
  try {
    if (intent.kind === "need-repo") return "Add a repository URL, such as https://github.com/org/repo, so Cursor knows where to work.";
    if (intent.kind === "follow") {
      await followCursorAgent({ key: options.key, id: intent.id, prompt: intent.prompt, fetchImpl });
      const agent = options.active && options.active.id === intent.id
        ? { id: options.active.id, name: options.active.name || "Cursor agent", status: "ACTIVE", url: `https://cursor.com/agents/${intent.id}`, latestRunId: "", repoUrl: "" }
        : await getCursorAgent(options.key, intent.id, fetchImpl);
      options.onStarted(assembleWatch({ ...agent, status: "ACTIVE" }, [], options.active?.prUrl ?? ""));
      return `Sent that to Cursor agent ${agent.name}. The reply will show in this chat.`;
    }
    const started = await createCursorAgent({ key: options.key, prompt: intent.prompt, repo: intent.repo, fetchImpl });
    options.onStarted(started);
    return `Started Cursor agent ${started.agent.name}. Progress will show in this chat.`;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cursor did not accept the request.";
    return `Cursor could not start. ${redact(hideKey(message, options.key)).slice(0, 180)}`;
  }
}
