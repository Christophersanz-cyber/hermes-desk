import type { Bot, Chat, Device, Job, JobApproval, JobStatus, Message, MessageRole, MessageStatus, Profile, StoredEvent, Worker } from "./types";

export type Row = Record<string, unknown>;

export function asRow(value: unknown): Row | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Row;
}

export function rowsOf(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.map(asRow).filter((row): row is Row => row !== null);
}

export function iso(value: unknown, fallback = ""): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return fallback;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function bool(value: unknown): boolean {
  return value === true;
}

export function profileFromRow(row: Row): Profile {
  return {
    id: text(row.id),
    displayName: text(row.display_name),
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  };
}

export function botFromRow(row: Row): Bot {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    slug: text(row.slug),
    displayName: text(row.display_name),
    title: text(row.title),
    avatarUrl: text(row.avatar_url),
    systemPrompt: text(row.system_prompt),
    model: row.model == null || row.model === "" ? null : text(row.model),
    needsLaptop: bool(row.needs_laptop),
    pinned: bool(row.pinned),
    protected: bool(row.protected),
    source: row.source === "laptop" ? "laptop" : "cloud",
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  };
}

export function chatFromRow(row: Row): Chat {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    botId: text(row.bot_id),
    title: text(row.title),
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  };
}

export function messageFromRow(row: Row): Message {
  const role = text(row.role);
  const status = text(row.status);
  return {
    id: text(row.id),
    userId: text(row.user_id),
    chatId: text(row.chat_id),
    role: (role === "assistant" || role === "system" || role === "tool" ? role : "user") as MessageRole,
    text: text(row.text),
    status: (["pending", "streaming", "done", "error", "stopped"].includes(status) ? status : "done") as MessageStatus,
    provider: row.provider == null ? null : text(row.provider),
    model: row.model == null ? null : text(row.model),
    tokensIn: Number(row.tokens_in ?? 0) || 0,
    tokensOut: Number(row.tokens_out ?? 0) || 0,
    jobId: row.job_id == null ? null : text(row.job_id),
    clientId: row.client_id == null ? null : text(row.client_id),
    createdAt: iso(row.created_at),
  };
}

export function deviceFromRow(row: Row): Device {
  const kind = row.kind === "android" ? "android" : "web";
  return {
    id: text(row.id),
    userId: text(row.user_id),
    kind,
    label: text(row.label),
    lastSeenAt: iso(row.last_seen_at),
    pushToken: row.push_token == null ? null : text(row.push_token),
    revokedAt: row.revoked_at == null ? null : iso(row.revoked_at),
    createdAt: iso(row.created_at),
  };
}

export function capabilitiesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function workerFromRow(row: Row): Worker {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    label: text(row.label),
    tokenHash: text(row.token_hash),
    capabilities: capabilitiesOf(row.capabilities),
    version: text(row.version),
    lastSeenAt: iso(row.last_seen_at),
    revokedAt: row.revoked_at == null ? null : iso(row.revoked_at),
    createdAt: iso(row.created_at),
  };
}

export function parseApproval(value: unknown): JobApproval | null {
  const row = asRow(value);
  if (!row || typeof row.id !== "string") return null;
  return { id: row.id, approve: row.approve === true, delivered: row.delivered === true };
}

export function splitResult(value: unknown): { result: Record<string, unknown> | null; approval: JobApproval | null } {
  const row = asRow(value);
  if (!row) return { result: null, approval: null };
  const approval = parseApproval(row._approval);
  const rest: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(row)) {
    if (key !== "_approval") rest[key] = item;
  }
  return { result: Object.keys(rest).length ? rest : null, approval };
}

const JOB_STATUSES: JobStatus[] = ["queued", "claimed", "running", "done", "error", "cancelled", "expired"];

export function jobFromRow(row: Row): Job {
  const status = text(row.status);
  const split = splitResult(row.result);
  const payload = asRow(row.payload) ?? {};
  return {
    id: text(row.id),
    userId: text(row.user_id),
    workerId: row.worker_id == null ? null : text(row.worker_id),
    kind: text(row.kind),
    payload,
    status: (JOB_STATUSES.includes(status as JobStatus) ? status : "queued") as JobStatus,
    result: split.result,
    approval: split.approval,
    claimedAt: row.claimed_at == null ? null : iso(row.claimed_at),
    finishedAt: row.finished_at == null ? null : iso(row.finished_at),
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
  };
}

export function eventFromRow(row: Row, parse: (value: unknown) => StoredEvent["event"] | null): StoredEvent | null {
  const event = parse(row.event);
  if (!event) return null;
  return {
    id: text(row.id),
    userId: text(row.user_id),
    jobId: text(row.job_id),
    seq: Number(row.seq),
    event,
    createdAt: iso(row.created_at),
  };
}

export function resultWithApproval(result: Record<string, unknown> | null, approval: JobApproval | null): Record<string, unknown> | null {
  if (!approval) return result;
  return { ...(result ?? {}), _approval: approval };
}
