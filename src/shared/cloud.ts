/**
 * Types for the My Bot Cloud API contract (docs/CLOUD_PLAN.md section 4).
 * The contract file is the source of truth. Keep these in step with it.
 */
import type { ChatEvent } from "./types";
import { normalizePairingCode, formatPairingCode } from "./mobile";

export type { ChatEvent };

/** Plain error body for every 4xx/5xx response. */
export type CloudError = { error: string };

// 4.1 Auth

export type CloudConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  googleEnabled: boolean;
  version: string;
};

// 4.2 Phone / web endpoints (user JWT)

export type CloudLaptop = { online: boolean; label: string | null; lastSeenAt: string | null };

export type CloudSession = { version: string; accountName: string; laptop: CloudLaptop };

export type CloudBot = {
  slug: string;
  displayName: string;
  title: string;
  avatar: string;
  pinned: boolean;
  protected: boolean;
  unread: number;
  needsLaptop: boolean;
  available: boolean;
};

export type CloudBotsResponse = { bots: CloudBot[] };

export type CloudMessageStatus = "pending" | "streaming" | "done" | "error" | "stopped";

export type CloudMessage = {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  text: string;
  createdAt: string;
  status: CloudMessageStatus;
  approvalState: null;
  attachments: [];
};

export type CloudMessagesResponse = { messages: CloudMessage[] };

export type CloudChatRequest = { slug: string; text: string; clientId: string };
export type CloudStopRequest = { slug: string };
export type CloudApprovalRequest = { id: string; approve: boolean };
export type CloudOk = { ok: true };

/** The only two labels a connector or link may show. */
export type ConnectionLabel = "Connected" | "Not connected";

export type CloudConnector = { id: string; name: string; state: ConnectionLabel };
export type CloudConnectorsResponse = { connectors: CloudConnector[] };

export type CloudDeviceRequest = { kind: "android" | "web"; label: string };
export type CloudDeviceResponse = { id: string };

export type CloudLinkCode = { code: string; expiresAt: string };

/** Text the cloud sends when a bot needs the laptop and it is off. */
export const LAPTOP_OFFLINE = "Laptop offline";

// 4.3 Laptop worker endpoints

export const WORKER_CAPABILITIES = ["ollama", "comfyui", "imagination", "files", "hermes"] as const;
export type WorkerCapability = (typeof WORKER_CAPABILITIES)[number];

export type WorkerLinkRequest = { code: string; label: string; version: string; capabilities: WorkerCapability[] };
export type WorkerLinkResponse = { workerId: string; token: string };

export type WorkerBot = { slug: string; displayName: string; title: string; pinned: boolean; protected: boolean };

export type WorkerHeartbeatRequest = { version: string; capabilities: WorkerCapability[]; bots: WorkerBot[] };

export type ChatJobPayload = { slug: string; text: string; history?: { role: string; text: string }[] };
export type OllamaChatJobPayload = { model: string; messages: { role: string; content: string }[] };
export type ImaginationRenderJobPayload = { prompt: string; options?: Record<string, unknown> };
export type FileReadJobPayload = { path: string };

export type WorkerJob =
  | { id: string; kind: "chat"; payload: ChatJobPayload }
  | { id: string; kind: "ollama_chat"; payload: OllamaChatJobPayload }
  | { id: string; kind: "imagination_render"; payload: ImaginationRenderJobPayload }
  | { id: string; kind: "file_read"; payload: FileReadJobPayload };

export type WorkerJobKind = WorkerJob["kind"];

/** What the long-poll returns with status 200. Kind is a plain string because the cloud may add kinds later. */
export type WorkerJobsResponse = { job: { id: string; kind: string; payload: unknown } };

export type WorkerEventsRequest = { events: ChatEvent[]; seq: number };
export type WorkerEventsResponse = { ok: true; cancel: boolean };

export type WorkerFinishRequest = { status: "done" | "error"; result: Record<string, unknown> };

export type ImaginationRenderResult = { fileUrl?: string; note: string };
export type FileReadResult = { name: string; size: number; encoding: "utf8" | "base64"; content: string; truncated: boolean };

// 4.4 Limits

export const MESSAGE_TEXT_LIMIT = 20_000;
export const JOB_EXPIRY_MS = 10 * 60 * 1000;
export const EVENT_BATCH_LIMIT_BYTES = 64 * 1024;

// Worker timing (section 6)

export const HEARTBEAT_MS = 30_000;
export const LONG_POLL_WAIT_S = 25;
export const ONLINE_WINDOW_MS = 60_000;
export const EVENT_FLUSH_MS = 250;
export const BACKOFF_MIN_MS = 1_000;
export const BACKOFF_MAX_MS = 60_000;

/** Exponential backoff from 1 s to 60 s with full jitter in the upper half. attempt starts at 0. */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const step = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** Math.max(0, Math.min(attempt, 16)));
  const jitter = 0.5 + random() * 0.5;
  return Math.max(BACKOFF_MIN_MS, Math.min(BACKOFF_MAX_MS, Math.round(step * jitter)));
}

/** The worker only talks HTTPS. Returns the origin without a trailing slash, or null. */
export function cleanCloudUrl(value: string): string | null {
  const raw = String(value || "").trim();
  if (!raw || raw.length > 300) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return null;
  return url.origin;
}

/** A link code in the shared pairing format, or null. */
export function cleanLinkCode(value: string): string | null {
  const normal = normalizePairingCode(value);
  return normal.length === 8 ? formatPairingCode(normal) : null;
}

export function isLaptopOnline(lastSeenAt: string | null, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const at = Date.parse(lastSeenAt);
  return Number.isFinite(at) && now - at < ONLINE_WINDOW_MS;
}

// Desktop bridge between the renderer and the worker (not part of the HTTP contract)

export type CloudWorkerStatus = {
  linked: boolean;
  state: ConnectionLabel;
  url: string;
  label: string;
  lastHeartbeatAt: string | null;
  folders: string[];
  note: string;
};

export type CloudBridge = {
  status: () => Promise<CloudWorkerStatus>;
  link: (url: string, code: string) => Promise<CloudWorkerStatus>;
  unlink: () => Promise<CloudWorkerStatus>;
  addFolder: () => Promise<CloudWorkerStatus>;
  removeFolder: (folder: string) => Promise<CloudWorkerStatus>;
  onStatus: (listener: (status: CloudWorkerStatus) => void) => () => void;
};

export function connectionLabel(connected: boolean): ConnectionLabel {
  return connected ? "Connected" : "Not connected";
}
