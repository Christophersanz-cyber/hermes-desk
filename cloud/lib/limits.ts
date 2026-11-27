export const TEXT_LIMIT = 20_000;
export const EVENT_BYTES = 64 * 1024;
export const JSON_BYTES = 80_000;
export const JOB_TTL_MS = 10 * 60 * 1000;
export const LINK_TTL_MS = 10 * 60 * 1000;
export const ONLINE_MS = 60_000;
export const LINK_LIMIT = 8;
export const MAX_WAIT_SECONDS = 25;

export const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export const CLIENT_ID = /^[A-Za-z0-9_-]{1,80}$/;
export const APPROVAL_ID = /^[A-Za-z0-9:_-]{1,200}$/;

export const CAPABILITIES = ["ollama", "comfyui", "imagination", "files", "hermes"] as const;

export function filterCapabilities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set<string>(CAPABILITIES);
  const seen: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && allowed.has(item) && !seen.includes(item)) seen.push(item);
  }
  return seen;
}

export function cleanLabel(value: unknown, fallback: string): string {
  const text = String(value ?? "").replace(/[^\w .+-]/g, "").trim().slice(0, 40);
  return text || fallback;
}

export function cleanVersion(value: unknown): string {
  return String(value ?? "").replace(/[^\w.+-]/g, "").slice(0, 40);
}

export function waitSeconds(raw: string | null): number {
  if (raw === null || raw.trim() === "") return MAX_WAIT_SECONDS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(MAX_WAIT_SECONDS, parsed);
}
