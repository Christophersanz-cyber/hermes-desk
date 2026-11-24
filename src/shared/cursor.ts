import { redact } from "../hermes/redact";

export const CURSOR_API = "https://api.cursor.com";

export type CursorAgentView = {
  id: string;
  name: string;
  status: string;
  url: string;
  latestRunId: string;
  repoUrl: string;
};

export type CursorTurn = {
  id: string;
  status: string;
  text: string;
};

export type CursorWatch = {
  agent: CursorAgentView;
  turns: CursorTurn[];
  prUrl: string;
  finished: boolean;
};

export type CursorSession = {
  id: string;
  name: string;
  prUrl: string;
};

const AGENT_ID = /^bc-[A-Za-z0-9-]{8,80}$/;
const RUN_ID = /^run-[A-Za-z0-9-]{8,80}$/;
const TERMINAL = new Set(["FINISHED", "ERROR", "CANCELLED", "EXPIRED"]);

function blockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "x.ai" || host.endsWith(".x.ai") || host === "api.x.ai" || host === "grok.com" || host.endsWith(".grok.com");
}

export function agentIdOk(value: string): boolean {
  return AGENT_ID.test(value);
}

export function runIdOk(value: string): boolean {
  return RUN_ID.test(value);
}

export function safeHttps(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || blockedHost(url.hostname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function repoUrlAllowed(value: string): boolean {
  return safeHttps(value).length > 0;
}

export function hideKey(text: string, key: string): string {
  const secret = key.trim();
  if (secret.length < 4) return text;
  return text.split(secret).join("[redacted]");
}

export function publicError(body: string, key: string): string {
  const hidden = redact(hideKey(body, key)).replace(/\s+/g, " ").trim();
  return hidden.slice(0, 180) || "Cursor did not accept the request.";
}

export function asksToMerge(text: string): boolean {
  return /\bmerge\b[^.]{0,40}\b(pr|pull request)\b/i.test(text);
}

export function githubPull(prUrl: string): { owner: string; repo: string; number: number } | null {
  const safe = safeHttps(prUrl);
  if (!safe) return null;
  let url: URL;
  try {
    url = new URL(safe);
  } catch {
    return null;
  }
  if (url.hostname !== "github.com") return null;
  const match = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)\/?$/.exec(url.pathname);
  if (!match) return null;
  if (match[1].includes("..") || match[2].includes("..")) return null;
  return { owner: match[1], repo: match[2], number: Number(match[3]) };
}

export function publicName(value: unknown): string {
  const letters = [...String(value ?? "")].filter((char) => {
    const code = char.charCodeAt(0);
    return code > 31 && code !== 127;
  });
  return letters.join("").trim().slice(0, 120);
}

function pullFromGit(git: unknown): string {
  if (!git || typeof git !== "object") return "";
  const branches = (git as { branches?: unknown }).branches;
  if (!Array.isArray(branches)) return "";
  for (const branch of branches) {
    if (!branch || typeof branch !== "object") continue;
    const link = safeHttps((branch as { prUrl?: unknown }).prUrl);
    if (link && githubPull(link)) return link;
  }
  return "";
}

export function publicAgent(raw: unknown): CursorAgentView | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { id?: unknown; name?: unknown; status?: unknown; url?: unknown; latestRunId?: unknown; repos?: unknown };
  const id = typeof row.id === "string" ? row.id : "";
  if (!agentIdOk(id)) return null;
  const repos = Array.isArray(row.repos) ? row.repos : [];
  const first = repos.find((item) => item && typeof item === "object" && safeHttps((item as { url?: unknown }).url));
  const repoUrl = first ? safeHttps((first as { url?: unknown }).url) : "";
  const latest = typeof row.latestRunId === "string" && runIdOk(row.latestRunId) ? row.latestRunId : "";
  const status = publicName(row.status).slice(0, 40) || "UNKNOWN";
  return {
    id,
    name: publicName(row.name) || "Cursor agent",
    status,
    url: safeHttps(row.url) || `https://cursor.com/agents/${id}`,
    latestRunId: latest,
    repoUrl,
  };
}

export function publicTurn(raw: unknown): CursorTurn & { prUrl: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { id?: unknown; status?: unknown; result?: unknown; git?: unknown };
  const id = typeof row.id === "string" ? row.id : "";
  if (!runIdOk(id)) return null;
  const text = typeof row.result === "string" ? redact(row.result).slice(0, 4000) : "";
  return {
    id,
    status: publicName(row.status).slice(0, 40) || "UNKNOWN",
    text,
    prUrl: pullFromGit(row.git),
  };
}

export function watchFinished(agentStatus: string, runStatus: string): boolean {
  if (agentStatus === "ACTIVE") return false;
  if (agentStatus === "ARCHIVED") return true;
  return agentStatus === "IDLE" || TERMINAL.has(runStatus);
}

export function runFinished(status: string): boolean {
  return TERMINAL.has(status);
}

export function assembleWatch(agent: CursorAgentView, turns: CursorTurn[], prUrl: string): CursorWatch {
  const latest = turns[turns.length - 1];
  const link = safeHttps(prUrl);
  return {
    agent,
    turns,
    prUrl: link && githubPull(link) ? link : "",
    finished: watchFinished(agent.status, latest?.status ?? ""),
  };
}

export function progressNote(watch: CursorWatch): string {
  const latest = [...watch.turns].reverse().find((turn) => turn.text.trim()) ?? watch.turns[watch.turns.length - 1];
  const lines = [`Cursor · ${watch.agent.name} · ${watch.agent.status}`];
  if (latest?.text.trim()) lines.push(latest.text.trim().slice(0, 2000));
  if (watch.prUrl) lines.push(`Pull request: ${watch.prUrl}`);
  return redact(lines.join("\n\n")).slice(0, 4000);
}

export function firstRepo(text: string): string {
  const match = text.match(/https:\/\/[^\s)]+/i);
  if (!match) return "";
  const candidate = match[0].replace(/[.,]+$/, "");
  return repoUrlAllowed(candidate) ? safeHttps(candidate) : "";
}

export function cursorIntent(text: string, activeId: string):
  | { kind: "follow"; id: string; prompt: string }
  | { kind: "launch"; repo: string; prompt: string }
  | { kind: "need-repo" } {
  const named = text.match(/\b(bc-[A-Za-z0-9-]{8,80})\b/);
  const explicit = named && agentIdOk(named[1]) ? named[1] : "";
  const id = explicit || (agentIdOk(activeId) ? activeId : "");
  const repo = firstRepo(text);
  const follow = /\b(follow up|correction|tell the cursor|answer the cursor|reply to cursor)\b/i.test(text);
  const prompt = text.trim().slice(0, 8000);
  if (id && (follow || !repo)) return { kind: "follow", id, prompt };
  if (repo) return { kind: "launch", repo, prompt };
  return { kind: "need-repo" };
}

export type SseEvent = { event: string; data: string };

export function parseSseChunk(buffer: string): { events: SseEvent[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: SseEvent[] = [];
  for (const part of parts) {
    let event = "message";
    const data: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim().slice(0, 40);
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    if (data.length) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

function replaceLatest(watch: CursorWatch, patch: Partial<CursorTurn>, prUrl?: string): CursorWatch {
  const turns = watch.turns.length ? [...watch.turns] : [{ id: watch.agent.latestRunId || "run-pending", status: "RUNNING", text: "" }];
  const last = { ...turns[turns.length - 1], ...patch };
  if (patch.text !== undefined) last.text = redact(patch.text).slice(0, 4000);
  turns[turns.length - 1] = last;
  return assembleWatch(watch.agent, turns, prUrl || watch.prUrl);
}

export function applyStreamEvent(watch: CursorWatch, event: string, data: string): CursorWatch {
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(data) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return watch;
    payload = parsed as Record<string, unknown>;
  } catch {
    return watch;
  }
  if (event === "assistant" && typeof payload.text === "string") {
    const prior = watch.turns[watch.turns.length - 1]?.text ?? "";
    return replaceLatest(watch, { text: `${prior}${payload.text}` });
  }
  if (event === "tool_call" && payload.status === "running" && typeof payload.name === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(payload.name)) {
    const prior = watch.turns[watch.turns.length - 1]?.text ?? "";
    return replaceLatest(watch, { text: `${prior}\nUsing ${payload.name}\n` });
  }
  if (event === "status" && typeof payload.status === "string") {
    return replaceLatest(watch, { status: publicName(payload.status).slice(0, 40) });
  }
  if (event === "result") {
    const text = typeof payload.text === "string" ? payload.text : (watch.turns[watch.turns.length - 1]?.text ?? "");
    const status = typeof payload.status === "string" ? publicName(payload.status).slice(0, 40) : "FINISHED";
    const prUrl = pullFromGit(payload.git) || watch.prUrl;
    const agent = runFinished(status) ? { ...watch.agent, status: "IDLE" } : watch.agent;
    return assembleWatch(agent, replaceLatest({ ...watch, agent }, { text, status }, prUrl).turns, prUrl);
  }
  return watch;
}
