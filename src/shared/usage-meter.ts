import type { BrainId } from "./brain";
import { brainName, formatClock } from "./fallback";

export type MeterWindow = {
  label: string;
  usedPercent: number;
  /** Epoch ms. */
  resetsAt: number | null;
};

export type MeterState = "ok" | "warning" | "limited" | "unknown" | "local" | "offline";

export type MeterSnapshot = {
  brain: BrainId;
  state: MeterState;
  windows: MeterWindow[];
  /** Where the numbers came from, in plain words. */
  source: string;
  /** Epoch ms of the reading; 0 when nothing was read. */
  fetchedAt: number;
  note?: string;
};

const WARN_AT = 80;

function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

/** Seconds or milliseconds since the epoch, or an ISO string, to epoch ms. */
export function toEpochMs(value: unknown): number | null {
  if (typeof value === "string" && value.trim() && !/^\d+(\.\d+)?$/.test(value.trim())) {
    const at = Date.parse(value);
    return Number.isFinite(at) ? at : null;
  }
  const n = finite(value);
  if (n === null || n <= 0) return null;
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
}

export function stateFor(windows: MeterWindow[], limited = false): MeterState {
  if (limited) return "limited";
  if (!windows.length) return "unknown";
  const top = Math.max(...windows.map((window) => window.usedPercent));
  if (top >= 100) return "limited";
  if (top >= WARN_AT) return "warning";
  return "ok";
}

export function unknownMeter(brain: BrainId, note: string, source = ""): MeterSnapshot {
  return { brain, state: "unknown", windows: [], source, fetchedAt: 0, note };
}

/** Drop windows whose reset already passed: the old percentage no longer holds. */
export function freshMeter(snapshot: MeterSnapshot, now = Date.now()): MeterSnapshot {
  if (snapshot.state === "local" || snapshot.state === "offline") return snapshot;
  const windows = snapshot.windows.filter((window) => window.resetsAt === null || window.resetsAt > now);
  if (windows.length === snapshot.windows.length) return snapshot;
  if (!windows.length) {
    return { ...snapshot, state: "unknown", windows: [], note: "A limit reset since the last reading. It updates after the next reply." };
  }
  return { ...snapshot, windows, state: stateFor(windows) };
}

const CLAUDE_LABELS: Record<string, string> = {
  five_hour: "5-hour",
  seven_day: "Weekly",
  seven_day_opus: "Opus weekly",
  seven_day_sonnet: "Sonnet weekly",
  seven_day_overage_included: "Weekly (extra usage)",
};

function utilizationPercent(value: unknown): number | null {
  const n = finite(value);
  if (n === null || n < 0) return null;
  return clampPercent(n <= 1 ? n * 100 : n);
}

function jsonLines(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) rows.push(parsed as Record<string, unknown>);
    } catch {
      /* not a JSON line */
    }
  }
  return rows;
}

/**
 * Claude Code `-p --output-format stream-json` emits `rate_limit_event` lines. The per-window
 * numbers (`unifiedWindows`) are on the wire but undocumented, so every field is optional here.
 */
export function parseClaudeRateLimit(stdout: string, now = Date.now()): MeterSnapshot | null {
  const events = jsonLines(stdout).filter((row) => row.type === "rate_limit_event");
  const last = events.at(-1);
  if (!last) return null;
  const info = last.rate_limit_info && typeof last.rate_limit_info === "object" ? last.rate_limit_info as Record<string, unknown> : null;
  if (!info) return null;
  const windows: MeterWindow[] = [];
  const unified = info.unifiedWindows && typeof info.unifiedWindows === "object" ? info.unifiedWindows as Record<string, unknown> : null;
  if (unified) {
    for (const [key, raw] of Object.entries(unified)) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const used = utilizationPercent(row.utilization);
      if (used === null) continue;
      windows.push({ label: CLAUDE_LABELS[key] ?? key.replace(/_/g, " "), usedPercent: used, resetsAt: toEpochMs(row.resetsAt) });
    }
  }
  const type = typeof info.rateLimitType === "string" ? info.rateLimitType : "";
  const single = utilizationPercent(info.utilization);
  if (!windows.length && single !== null) {
    windows.push({ label: CLAUDE_LABELS[type] ?? (type || "Plan"), usedPercent: single, resetsAt: toEpochMs(info.resetsAt) });
  }
  const status = typeof info.status === "string" ? info.status : "";
  const covered = info.isUsingOverage === true;
  const limited = status === "rejected" && !covered;
  if (limited) {
    const label = CLAUDE_LABELS[type] ?? "Plan";
    const resetsAt = toEpochMs(info.resetsAt);
    const hit = windows.find((window) => window.label === label);
    if (hit) hit.usedPercent = 100;
    else windows.push({ label, usedPercent: 100, resetsAt });
  }
  let state = stateFor(windows, limited);
  if (status === "allowed_warning" && state === "ok") state = "warning";
  if (!windows.length) {
    return { brain: "claude", state: limited ? "limited" : "unknown", windows: [], source: "Claude Code", fetchedAt: now,
      note: "Claude Code did not report how much of the plan is used." };
  }
  return { brain: "claude", state, windows: orderWindows(windows), source: "Claude Code", fetchedAt: now };
}

/** The window Claude ran out of, from a parsed rate-limit snapshot. */
export function limitedWindow(snapshot: MeterSnapshot | null): { label: string; resetsAt: number | null } | null {
  if (!snapshot) return null;
  const full = snapshot.windows.filter((window) => window.usedPercent >= 100);
  if (!full.length) return null;
  const latest = full.reduce((a, b) => ((b.resetsAt ?? 0) > (a.resetsAt ?? 0) ? b : a));
  return { label: latest.label, resetsAt: latest.resetsAt };
}

export function codexWindowLabel(minutes: number | null): string {
  if (minutes === null) return "Plan";
  if (minutes === 300) return "5-hour";
  if (minutes === 10080) return "Weekly";
  if (minutes >= 40_000 && minutes <= 45_000) return "Monthly";
  if (minutes === 1440) return "Daily";
  if (minutes % 1440 === 0) return `${minutes / 1440}-day`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour`;
  return `${minutes}-minute`;
}

function orderWindows(windows: MeterWindow[]): MeterWindow[] {
  const rank = (label: string) => (label === "5-hour" ? 0 : label === "Weekly" ? 1 : label === "Monthly" ? 2 : 3);
  return [...windows].sort((a, b) => rank(a.label) - rank(b.label));
}

/**
 * Codex rate limits in either shape: app-server `account/rateLimits/read` (camelCase) or the
 * `token_count.rate_limits` object Codex writes to its session files (snake_case).
 */
export function parseCodexRateLimits(raw: unknown, now = Date.now(), source = "Codex"): MeterSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const snap = (record.rateLimits ?? record.rate_limits ?? record) as Record<string, unknown>;
  if (!snap || typeof snap !== "object") return null;
  const windows: MeterWindow[] = [];
  for (const slot of ["primary", "secondary"]) {
    const row = snap[slot];
    if (!row || typeof row !== "object") continue;
    const w = row as Record<string, unknown>;
    const used = finite(w.usedPercent ?? w.used_percent);
    if (used === null || used < 0) continue;
    const minutes = finite(w.windowDurationMins ?? w.window_minutes ?? w.windowMinutes);
    windows.push({ label: codexWindowLabel(minutes), usedPercent: clampPercent(used), resetsAt: toEpochMs(w.resetsAt ?? w.resets_at) });
  }
  const reached = snap.rateLimitReachedType ?? snap.rate_limit_reached_type;
  const limited = reached !== null && reached !== undefined && reached !== "";
  if (!windows.length && !limited) return null;
  return { brain: "chatgpt", state: stateFor(windows, limited), windows: orderWindows(windows), source, fetchedAt: now };
}

/** The newest `token_count` rate-limit snapshot in a Codex session file. */
export function parseCodexRollout(text: string, now = Date.now()): MeterSnapshot | null {
  const rows = jsonLines(text);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    const payload = row.payload && typeof row.payload === "object" ? row.payload as Record<string, unknown> : null;
    if (!payload || payload.type !== "token_count" || !payload.rate_limits) continue;
    const parsed = parseCodexRateLimits({ rate_limits: payload.rate_limits }, now, "Codex session log");
    if (parsed) {
      const stamp = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
      return { ...parsed, fetchedAt: Number.isFinite(stamp) ? stamp : now };
    }
  }
  return null;
}

/** Hermes `session.usage` → `plan_gauge` (Nous window plans): `used_bp` is basis points. */
export function parseHermesPlanGauge(payload: unknown, brain: BrainId, now = Date.now()): MeterSnapshot | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const usage = record.usage && typeof record.usage === "object" ? record.usage as Record<string, unknown> : record;
  const gauge = (usage.plan_gauge ?? record.plan_gauge) as Record<string, unknown> | undefined;
  if (!gauge || typeof gauge !== "object") return null;
  const bp = finite(gauge.used_bp);
  if (bp === null || bp < 0) return null;
  const label = typeof gauge.label === "string" && gauge.label.trim() ? gauge.label.trim().slice(0, 40) : "Plan";
  const windows = [{ label, usedPercent: clampPercent(bp / 100), resetsAt: toEpochMs(gauge.resets_at_ms) }];
  return { brain, state: stateFor(windows), windows, source: "Hermes", fetchedAt: now };
}

/** Hermes `model.options` provider row → `usage.windows` (anthropic, openai-codex, nous...). */
export function parseHermesUsageWindows(row: unknown, brain: BrainId, now = Date.now()): MeterSnapshot | null {
  if (!row || typeof row !== "object") return null;
  const usage = (row as Record<string, unknown>).usage as Record<string, unknown> | undefined;
  const list = usage && Array.isArray(usage.windows) ? usage.windows : [];
  const windows: MeterWindow[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const w = item as Record<string, unknown>;
    if (w.scope === "model") continue;
    const used = finite(w.used_percent);
    if (used === null) continue;
    const label = typeof w.label === "string" ? w.label.replace(/^Current session$/i, "5-hour").replace(/^Current week$/i, "Weekly").slice(0, 40) : "Plan";
    windows.push({ label, usedPercent: clampPercent(used), resetsAt: toEpochMs(w.resets_at) });
  }
  if (!windows.length) return null;
  return { brain, state: stateFor(windows), windows: orderWindows(windows), source: "Hermes", fetchedAt: now };
}

export function meterPercent(snapshot: MeterSnapshot): number | null {
  if (!snapshot.windows.length) return snapshot.state === "limited" ? 100 : null;
  return Math.max(...snapshot.windows.map((window) => window.usedPercent));
}

/** Tooltip lines, e.g. "5-hour: 62% used · resets 3:40 PM". */
export function meterLines(snapshot: MeterSnapshot, now = Date.now(), timeZone?: string): string[] {
  const name = brainName(snapshot.brain);
  if (snapshot.state === "local") return [`${name}: local, no limit`];
  if (snapshot.state === "offline") return [`${name}: offline`, ...(snapshot.note ? [snapshot.note] : [])];
  const lines = [name];
  for (const window of snapshot.windows) {
    const reset = window.resetsAt && window.resetsAt > now ? ` · resets ${formatClock(window.resetsAt, now, timeZone)}` : "";
    lines.push(`${window.label}: ${Math.round(window.usedPercent)}% used${reset}`);
  }
  if (!snapshot.windows.length) lines.push(snapshot.state === "limited" ? "At its limit" : "No usage data");
  if (snapshot.note) lines.push(snapshot.note);
  if (snapshot.fetchedAt > 0) {
    const mins = Math.max(0, Math.round((now - snapshot.fetchedAt) / 60_000));
    lines.push(`${mins < 1 ? "Updated just now" : `Updated ${mins} min ago`}${snapshot.source ? ` · ${snapshot.source}` : ""}`);
  } else if (snapshot.source) {
    lines.push(snapshot.source);
  }
  return lines;
}

export function cleanMeterSnapshot(value: unknown): MeterSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as MeterSnapshot;
  if (typeof v.brain !== "string" || !Array.isArray(v.windows)) return null;
  return v;
}
