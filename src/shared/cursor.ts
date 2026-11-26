import { redact } from "../hermes/redact";

export const CURSOR_API = "https://api.cursor.com";

export type CursorAgentView = {
  id: string;
  name: string;
  status: string;
  url: string;
  latestRunId: string;
  repoUrl: string;
  branch: string;
  prUrl: string;
  summary: string;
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

const AGENT_ID = /^bc[-_][A-Za-z0-9_-]{4,120}$/;
const RUN_ID = /^run-[A-Za-z0-9-]{8,80}$/;
const TERMINAL = new Set(["FINISHED", "ERROR", "CANCELLED", "EXPIRED", "FAILED"]);
const RUNNING = new Set(["RUNNING", "CREATING", "ACTIVE"]);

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
  const row = raw as {
    id?: unknown;
    name?: unknown;
    status?: unknown;
    url?: unknown;
    latestRunId?: unknown;
    repos?: unknown;
    summary?: unknown;
    source?: unknown;
    target?: unknown;
  };
  const id = typeof row.id === "string" ? row.id : "";
  if (!agentIdOk(id)) return null;
  const source = row.source && typeof row.source === "object" ? row.source as { repository?: unknown; ref?: unknown } : null;
  const target = row.target && typeof row.target === "object" ? row.target as { branchName?: unknown; url?: unknown; prUrl?: unknown } : null;
  const repos = Array.isArray(row.repos) ? row.repos : [];
  const first = repos.find((item) => item && typeof item === "object" && safeHttps((item as { url?: unknown }).url));
  const repoUrl = safeHttps(source?.repository) || (first ? safeHttps((first as { url?: unknown }).url) : "");
  const branch = publicName(target?.branchName || source?.ref).slice(0, 120);
  const pulled = safeHttps(target?.prUrl);
  const prUrl = pulled && githubPull(pulled) ? pulled : "";
  const latest = typeof row.latestRunId === "string" && runIdOk(row.latestRunId) ? row.latestRunId : "";
  const status = publicName(row.status).slice(0, 40) || "UNKNOWN";
  return {
    id,
    name: publicName(row.name) || "Cursor agent",
    status,
    url: safeHttps(target?.url) || safeHttps(row.url) || `https://cursor.com/agents/${id}`,
    latestRunId: latest,
    repoUrl,
    branch,
    prUrl,
    summary: publicName(row.summary).slice(0, 500),
  };
}

export function publicConversationMessage(raw: unknown, index: number): CursorTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { id?: unknown; type?: unknown; text?: unknown };
  const text = typeof row.text === "string" ? redact(row.text).slice(0, 4000) : "";
  const type = typeof row.type === "string" ? row.type : "";
  if (!text && !type) return null;
  const id = typeof row.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(row.id) ? row.id : `m${index}`;
  const status = type === "user_message" ? "USER" : type === "assistant_message" ? "ASSISTANT" : (publicName(type).slice(0, 40) || "MESSAGE");
  return { id, status, text };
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
  if (RUNNING.has(agentStatus)) return false;
  if (agentStatus === "ARCHIVED" || agentStatus === "IDLE" || TERMINAL.has(agentStatus)) return true;
  return TERMINAL.has(runStatus);
}

export function runFinished(status: string): boolean {
  return TERMINAL.has(status);
}

export function assembleWatch(agent: CursorAgentView, turns: CursorTurn[], prUrl: string): CursorWatch {
  const latest = turns[turns.length - 1];
  const link = safeHttps(prUrl) || safeHttps(agent.prUrl);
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
  if (watch.agent.repoUrl) lines.push(`Repo: ${watch.agent.repoUrl}`);
  if (watch.agent.branch) lines.push(`Branch: ${watch.agent.branch}`);
  if (latest?.text.trim()) lines.push(latest.text.trim().slice(0, 2000));
  if (watch.prUrl || watch.agent.prUrl) lines.push(`Pull request: ${watch.prUrl || watch.agent.prUrl}`);
  if (watch.finished) lines.push("This agent finished.");
  return redact(lines.join("\n\n")).slice(0, 4000);
}

export function formatAgentList(agents: CursorAgentView[]): string {
  if (!agents.length) return "No Cursor cloud agents yet.";
  return agents.slice(0, 20).map((agent) => {
    const lines = [`${agent.name} · ${agent.status}`, `Id: ${agent.id}`];
    if (agent.repoUrl) lines.push(`Repo: ${agent.repoUrl}`);
    if (agent.branch) lines.push(`Branch: ${agent.branch}`);
    if (agent.prUrl) lines.push(`Pull request: ${agent.prUrl}`);
    return lines.join("\n");
  }).join("\n\n");
}

export function formatConversation(watch: CursorWatch): string {
  const lines = [`${watch.agent.name} · ${watch.agent.status}`];
  if (watch.agent.repoUrl) lines.push(`Repo: ${watch.agent.repoUrl}`);
  if (watch.agent.branch) lines.push(`Branch: ${watch.agent.branch}`);
  if (watch.prUrl) lines.push(`Pull request: ${watch.prUrl}`);
  for (const turn of watch.turns) {
    if (!turn.text.trim()) continue;
    lines.push(`${turn.status === "USER" ? "You" : "Agent"}: ${turn.text.trim()}`);
  }
  if (!watch.turns.some((turn) => turn.text.trim()) && watch.agent.summary) lines.push(watch.agent.summary);
  return redact(lines.join("\n")).slice(0, 4000);
}

export function firstRepo(text: string): string {
  const match = text.match(/https:\/\/[^\s)]+/i);
  if (!match) return "";
  const candidate = match[0].replace(/[.,]+$/, "");
  return repoUrlAllowed(candidate) ? safeHttps(candidate) : "";
}

export function namedAgentId(text: string): string {
  const named = text.match(/\b(bc[-_][A-Za-z0-9_-]{4,120})\b/);
  return named && agentIdOk(named[1]) ? named[1] : "";
}

export type CursorCommand =
  | { kind: "list" }
  | { kind: "read"; id: string }
  | { kind: "watch"; id: string }
  | { kind: "stop"; id: string }
  | { kind: "follow"; id: string; prompt: string }
  | { kind: "launch"; repo: string; prompt: string; ref: string }
  | { kind: "need-id"; action: "read" | "watch" | "stop" | "follow" }
  | { kind: "need-repo" }
  | { kind: "none" };

export function cursorCommand(text: string, activeId = ""): CursorCommand {
  const explicit = namedAgentId(text);
  const id = explicit || (agentIdOk(activeId) ? activeId : "");
  const repo = firstRepo(text);
  const refMatch = text.match(/\b(?:branch|ref)\s+([A-Za-z0-9._/-]{1,80})\b/i);
  const ref = refMatch && !refMatch[1].includes("..") ? refMatch[1] : "";
  const prompt = text.trim().slice(0, 8000);
  const cloud = /\b(cloud agents?|cursor agents?|cursor cloud)\b/i.test(text);
  if (/\b(list|show)\b/i.test(text) && /\b(cloud agents?|cursor agents?)\b/i.test(text)) return { kind: "list" };
  if (/\bstop\b/i.test(text) && (cloud || Boolean(explicit))) {
    return id ? { kind: "stop", id } : { kind: "need-id", action: "stop" };
  }
  if (/\bwatch\b/i.test(text) && (cloud || Boolean(explicit))) {
    return id ? { kind: "watch", id } : { kind: "need-id", action: "watch" };
  }
  if (/\b(conversation|transcript)\b/i.test(text) && (cloud || Boolean(explicit) || /\bagent\b/i.test(text))) {
    return id ? { kind: "read", id } : { kind: "need-id", action: "read" };
  }
  if (/\b(follow up|follow-up|follow)\b/i.test(text) && (cloud || Boolean(explicit) || agentIdOk(activeId))) {
    return id ? { kind: "follow", id, prompt } : { kind: "need-id", action: "follow" };
  }
  if (/\b(launch|start)\b/i.test(text) && cloud) {
    return repo ? { kind: "launch", repo, prompt, ref } : { kind: "need-repo" };
  }
  return { kind: "none" };
}

export function wantsCursorCloud(text: string, activeId = ""): boolean {
  if (cursorCommand(text, activeId).kind !== "none") return true;
  if (/\b(cloud agents?|cursor agents?|cursor cloud)\b/i.test(text)) return true;
  if (/\b(tell the cursor|answer the cursor|reply to cursor)\b/i.test(text)) return true;
  if (/\bcursor\b/i.test(text) && (Boolean(firstRepo(text)) || Boolean(namedAgentId(text)) || /\b(launch|start|list|watch|stop|follow)\b/i.test(text))) return true;
  return false;
}

export function cursorIntent(text: string, activeId: string):
  | { kind: "follow"; id: string; prompt: string }
  | { kind: "launch"; repo: string; prompt: string }
  | { kind: "need-repo" } {
  const explicit = namedAgentId(text);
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
