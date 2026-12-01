import { brainAllowed, type BrainId } from "./brain";

/** Why a brain could not answer. Only the first four move a chat to the next brain. */
export type FailReason = "limit" | "signed_out" | "missing" | "offline" | "failed" | "stopped";

export type BrainFailure = {
  brain: BrainId;
  reason: FailReason;
  /** Epoch ms the provider said the limit lifts, when it said. */
  resetsAt?: number | null;
  /** Window that ran out, e.g. "5-hour" or "Weekly". */
  window?: string | null;
  detail?: string;
  /** The CLI's own auth status said signed out. Show Sign in and do not switch brains. */
  signIn?: boolean;
};

export type FallbackSettings = {
  enabled: boolean;
  order: BrainId[];
};

/**
 * Subscriptions first, then the free options. Paid API keys are never in this list:
 * a fallback only ever moves to the user's own subscriptions or to free brains.
 */
export const DEFAULT_FALLBACK_ORDER: BrainId[] = ["claude", "chatgpt", "grok", "nous", "ollama"];

export const DEFAULT_FALLBACK: FallbackSettings = { enabled: true, order: [...DEFAULT_FALLBACK_ORDER] };

/** Fallback never moves to a paid API key. There is no setting that turns this on. */
export const PAID_KEY_FALLBACK = false as const;

export function shouldAdvance(reason: FailReason): boolean {
  return reason === "limit" || reason === "signed_out" || reason === "missing" || reason === "offline";
}

export function cleanFallbackOrder(value: unknown): BrainId[] {
  const seen = new Set<BrainId>();
  if (Array.isArray(value)) {
    for (const item of value) {
      const id = String(item);
      if (brainAllowed(id) && !seen.has(id)) seen.add(id);
    }
  }
  for (const id of DEFAULT_FALLBACK_ORDER) if (!seen.has(id)) seen.add(id);
  return [...seen];
}

export function cleanFallback(value: unknown): FallbackSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_FALLBACK, order: [...DEFAULT_FALLBACK_ORDER] };
  const record = value as { enabled?: unknown; order?: unknown };
  return { enabled: record.enabled !== false, order: cleanFallbackOrder(record.order) };
}

const MIN_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const MAX_COOLDOWN_MS = 8 * 24 * 60 * 60_000;

/** Remembers which brains are capped, until their reset time or a growing backoff. */
export class Cooldowns {
  private until = new Map<BrainId, { at: number; strikes: number; failure: BrainFailure }>();

  constructor(private readonly now: () => number = Date.now) {}

  note(failure: BrainFailure): number {
    const now = this.now();
    const prior = this.until.get(failure.brain);
    const strikes = prior && prior.at > now - MAX_BACKOFF_MS ? prior.strikes + 1 : 1;
    let at: number;
    if (typeof failure.resetsAt === "number" && Number.isFinite(failure.resetsAt) && failure.resetsAt > now) {
      at = Math.min(failure.resetsAt, now + MAX_COOLDOWN_MS);
    } else {
      at = now + Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (strikes - 1));
    }
    this.until.set(failure.brain, { at, strikes, failure });
    return at;
  }

  clear(brain: BrainId): void {
    this.until.delete(brain);
  }

  active(brain: BrainId): BrainFailure | null {
    const row = this.until.get(brain);
    if (!row) return null;
    if (row.at <= this.now()) {
      this.until.delete(brain);
      return null;
    }
    return { ...row.failure, resetsAt: row.failure.resetsAt ?? row.at };
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [brain, row] of this.until) if (row.at > this.now()) out[brain] = row.at;
    return out;
  }
}

/**
 * The brains to try, in order: the chosen one, then the user's order. Brains that are not
 * eligible (not connected through a subscription or free route) and brains still cooling down
 * are left out. `skipped` lists the cooled ones so the chat can say why.
 */
export function fallbackChain(
  primary: BrainId,
  settings: FallbackSettings,
  eligible: (brain: BrainId) => boolean,
  cooldowns: Cooldowns,
): { chain: BrainId[]; skipped: BrainFailure[] } {
  const wanted = settings.enabled ? [primary, ...cleanFallbackOrder(settings.order).filter((id) => id !== primary)] : [primary];
  const chain: BrainId[] = [];
  const skipped: BrainFailure[] = [];
  for (const brain of wanted) {
    if (brain !== primary && !eligible(brain)) continue;
    const cooling = cooldowns.active(brain);
    if (cooling && settings.enabled) {
      skipped.push(cooling);
      continue;
    }
    chain.push(brain);
  }
  // Every brain is cooling: still try the chosen one rather than refuse outright.
  if (!chain.length) chain.push(primary);
  return { chain, skipped };
}

export type Attempt<T> = { ok: true; value: T } | { ok: false; failure: BrainFailure };

export async function runWithFallback<T>(options: {
  chain: BrainId[];
  attempt: (brain: BrainId, index: number) => Promise<Attempt<T>>;
  cooldowns: Cooldowns;
  signal?: AbortSignal;
  onSwitch?: (failure: BrainFailure, next: BrainId) => void;
}): Promise<{ ok: true; value: T; brain: BrainId; failures: BrainFailure[] } | { ok: false; failures: BrainFailure[] }> {
  const failures: BrainFailure[] = [];
  for (let index = 0; index < options.chain.length; index += 1) {
    const brain = options.chain[index];
    if (options.signal?.aborted) return { ok: false, failures: [...failures, { brain, reason: "stopped" }] };
    const result = await options.attempt(brain, index);
    if (result.ok) {
      options.cooldowns.clear(brain);
      return { ok: true, value: result.value, brain, failures };
    }
    const failure = { ...result.failure, brain };
    failures.push(failure);
    if (options.signal?.aborted || failure.reason === "stopped") return { ok: false, failures };
    if (failure.signIn || !shouldAdvance(failure.reason)) return { ok: false, failures };
    if (failure.reason === "limit" || failure.reason === "offline") options.cooldowns.note(failure);
    const next = options.chain[index + 1];
    if (next) options.onSwitch?.(failure, next);
  }
  return { ok: false, failures };
}

export const BRAIN_NAMES: Record<BrainId, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  grok: "Grok",
  nous: "Nous",
  ollama: "Ollama",
};

export function brainName(brain: string): string {
  return brainAllowed(brain) ? BRAIN_NAMES[brain] : brain;
}

export function formatClock(at: number, now: number, timeZone?: string): string {
  const zone = timeZone && timeZone !== "system" ? timeZone : undefined;
  const date = new Date(at);
  const sameDay = new Date(now).toLocaleDateString("en-US", { timeZone: zone }) === date.toLocaleDateString("en-US", { timeZone: zone });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  if (sameDay) return time;
  const day = date.toLocaleDateString("en-US", { weekday: "short", timeZone: zone });
  if (at - now < 6 * 24 * 60 * 60_000) return `${day} ${time}`;
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: zone })} ${time}`;
}

function why(failure: BrainFailure, now: number, timeZone?: string): string {
  const name = brainName(failure.brain);
  if (failure.reason === "limit") {
    const window = failure.window ? `its ${failure.window} limit` : "its plan limit";
    const reset = typeof failure.resetsAt === "number" && failure.resetsAt > now ? `, resets ${formatClock(failure.resetsAt, now, timeZone)}` : "";
    return `${name} hit ${window}${reset}.`;
  }
  if (failure.reason === "signed_out") return `${name} is signed out.`;
  if (failure.reason === "missing") return `${name} is not installed.`;
  if (failure.reason === "offline") return `${name} is offline.`;
  return `${name} could not answer.`;
}

/** "Claude signed out — Sign in". Only after an auth-status probe says so. */
export function signInPrompt(brain: BrainId): string {
  return `${brainName(brain)} signed out — Sign in`;
}

export function signInProvider(text: string): "claude" | "chatgpt" | "grok" | null {
  const trimmed = text.trim();
  if (trimmed === signInPrompt("claude")) return "claude";
  if (trimmed === signInPrompt("chatgpt")) return "chatgpt";
  if (trimmed === signInPrompt("grok")) return "grok";
  return null;
}

/** "Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT." */
export function fallbackNote(failure: BrainFailure, next: BrainId | null, now = Date.now(), timeZone?: string): string {
  const head = why(failure, now, timeZone);
  return next ? `${head} Switched to ${brainName(next)}.` : `${head} No other subscription or free brain could take over.`;
}

/** "Claude is still at its limit until 3:40 PM. Using ChatGPT." */
export function skippedNote(failure: BrainFailure, next: BrainId, now = Date.now(), timeZone?: string): string {
  const name = brainName(failure.brain);
  const until = typeof failure.resetsAt === "number" && failure.resetsAt > now ? ` until ${formatClock(failure.resetsAt, now, timeZone)}` : "";
  const state = failure.reason === "offline" ? "offline" : "at its limit";
  return `${name} is still ${state}${until}. Using ${brainName(next)}.`;
}

const UNIT_MS: Record<string, number> = {
  s: 1000, sec: 1000, second: 1000, m: 60_000, min: 60_000, minute: 60_000,
  h: 3_600_000, hr: 3_600_000, hour: 3_600_000, d: 86_400_000, day: 86_400_000,
};

/** Best-effort reset time from provider text: ISO stamps, epoch seconds, "in 2 hours 5 minutes". */
export function parseResetHint(text: string, now = Date.now()): number | null {
  if (!text) return null;
  const iso = /\b(20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d))\b/.exec(text);
  if (iso) {
    const at = Date.parse(iso[1]);
    if (Number.isFinite(at) && at > now) return at;
  }
  const epoch = /\b(?:resets?_?at|reset|resetsAt|retry_?after_?at)["':=\s]+(1[6-9]\d{8})\b/i.exec(text);
  if (epoch) {
    const at = Number(epoch[1]) * 1000;
    if (at > now) return at;
  }
  const relative = /\b(?:in|after)\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b[\s,and]*)+)/i.exec(text);
  if (relative) {
    let total = 0;
    for (const part of relative[1].matchAll(/(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi)) {
      const raw = part[2].toLowerCase();
      const unit = raw.length > 1 ? raw.replace(/s$/, "") : raw;
      const ms = UNIT_MS[unit] ?? UNIT_MS[unit.slice(0, 1)];
      if (ms) total += Number(part[1]) * ms;
    }
    if (total > 0) return now + total;
  }
  const retry = /retry[- ]after["':=\s]+(\d{1,6})\b/i.exec(text);
  if (retry) return now + Number(retry[1]) * 1000;
  return null;
}
