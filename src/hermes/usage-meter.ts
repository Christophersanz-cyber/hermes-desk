import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { BRAIN_ORDER, type BrainId } from "../shared/brain";
import type { BrainFailure } from "../shared/fallback";
import {
  freshMeter,
  parseCodexRateLimits,
  parseCodexRollout,
  unknownMeter,
  type MeterSnapshot,
} from "../shared/usage-meter";
import { resolveCliLaunch } from "./subscription-cli";

export type CodexProbe = () => Promise<unknown | null>;

const PROBE_EVERY_MS = 5 * 60_000;
const ROLLOUT_TAIL_BYTES = 256_000;

function defaultNote(brain: BrainId): MeterSnapshot {
  if (brain === "grok") {
    return unknownMeter("grok", "Grok Build does not share plan usage with other apps. See grok.com, Settings, Usage.", "Grok Build");
  }
  if (brain === "claude") return unknownMeter("claude", "Shows after Claude's next reply.", "Claude Code");
  if (brain === "chatgpt") return unknownMeter("chatgpt", "Codex has not reported plan usage yet. It shows after ChatGPT's next reply.", "Codex");
  if (brain === "nous") return unknownMeter("nous", "Shows after Nous's next reply.", "Hermes");
  return { brain: "ollama", state: "local", windows: [], source: "Ollama", fetchedAt: 0, note: "Runs on this computer." };
}

function newestFile(dir: string, depth: number): string | null {
  if (!existsSync(dir)) return null;
  let entries: string[];
  try {
    entries = readdirSync(dir).filter((name) => !name.startsWith(".")).sort().reverse();
  } catch {
    return null;
  }
  if (depth === 0) {
    const files = entries.filter((name) => /^rollout-.*\.jsonl$/.test(name));
    let best: { file: string; at: number } | null = null;
    for (const name of files.slice(0, 40)) {
      const file = path.join(dir, name);
      try {
        const at = statSync(file).mtimeMs;
        if (!best || at > best.at) best = { file, at };
      } catch {
        /* skip */
      }
    }
    return best?.file ?? null;
  }
  for (const name of entries.slice(0, 4)) {
    const found = newestFile(path.join(dir, name), depth - 1);
    if (found) return found;
  }
  return null;
}

/** Codex session logs, newest day first: CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl. Not a token file. */
export function readCodexRollout(env: NodeJS.ProcessEnv = process.env, now = Date.now()): MeterSnapshot | null {
  const home = env.CODEX_HOME?.trim() || path.join(env.USERPROFILE || env.HOME || homedir(), ".codex");
  const file = newestFile(path.join(home, "sessions"), 3);
  if (!file) return null;
  try {
    const size = statSync(file).size;
    const raw = readFileSync(file);
    const text = raw.subarray(Math.max(0, size - ROLLOUT_TAIL_BYTES)).toString("utf8");
    return parseCodexRollout(text, now);
  } catch {
    return null;
  }
}

/**
 * Ask Codex for the live plan windows: `codex app-server` → `account/rateLimits/read`.
 * Codex reads its own login; Elevate OS never touches Codex's auth file.
 */
export const probeCodexAppServer: CodexProbe = async () => {
  const launch = await resolveCliLaunch("codex", ["app-server"]);
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(launch.file, launch.args, { shell: false, windowsHide: true, windowsVerbatimArguments: launch.verbatim, stdio: ["pipe", "pipe", "ignore"] });
    } catch {
      resolve(null);
      return;
    }
    let buffer = "";
    let done = false;
    const finish = (value: unknown | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.stdin?.end(); } catch { /* closed */ }
      child.kill();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 15_000);
    const send = (message: unknown) => {
      try { child.stdin?.write(`${JSON.stringify(message)}\n`); } catch { finish(null); }
    };
    child.on("error", () => finish(null));
    child.on("close", () => finish(null));
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      if (buffer.length > 400_000) buffer = buffer.slice(-200_000);
      let index: number;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line.startsWith("{")) continue;
        let msg: Record<string, unknown>;
        try { msg = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
        if (msg.id === 1) {
          send({ method: "initialized" });
          send({ id: 2, method: "account/rateLimits/read" });
        } else if (msg.id === 2) {
          finish(msg.error ? null : msg.result ?? null);
        }
      }
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "my-bot-usage", version: "1" } } });
  });
};

export type UsageMeterOptions = {
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  probeCodex?: CodexProbe;
  readRollout?: () => MeterSnapshot | null;
  ollamaUp?: () => Promise<boolean>;
};

export class UsageMeterService {
  private snapshots = new Map<BrainId, MeterSnapshot>();
  private listeners = new Set<(snapshot: MeterSnapshot) => void>();
  private lastProbe = 0;
  private probing: Promise<void> | null = null;
  private readonly now: () => number;

  constructor(private readonly options: UsageMeterOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  onChange(listener: (snapshot: MeterSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  observe(snapshot: MeterSnapshot | null): void {
    if (!snapshot) return;
    const prior = this.snapshots.get(snapshot.brain);
    // A bare "unknown" never replaces a real reading.
    if (snapshot.state === "unknown" && prior && prior.windows.length && !snapshot.windows.length) return;
    this.snapshots.set(snapshot.brain, snapshot);
    for (const listener of this.listeners) listener(snapshot);
  }

  noteFailure(failure: BrainFailure): void {
    const now = this.now();
    if (failure.reason === "limit") {
      const prior = this.snapshots.get(failure.brain);
      const label = failure.window || "Plan";
      const windows = (prior?.windows ?? []).filter((window) => window.label !== label);
      windows.unshift({ label, usedPercent: 100, resetsAt: failure.resetsAt ?? null });
      this.observe({ brain: failure.brain, state: "limited", windows, source: prior?.source || "", fetchedAt: now,
        note: failure.resetsAt ? undefined : "The reset time was not given." });
    } else if (failure.reason === "offline" && failure.brain === "ollama") {
      this.observe({ brain: "ollama", state: "offline", windows: [], source: "Ollama", fetchedAt: now, note: "Ollama is not running on this computer." });
    }
  }

  get(brain: BrainId): MeterSnapshot {
    const found = this.snapshots.get(brain);
    return found ? freshMeter(found, this.now()) : defaultNote(brain);
  }

  all(): MeterSnapshot[] {
    return BRAIN_ORDER.map((brain) => this.get(brain));
  }

  /** After a Codex turn: the session log already has the newest windows. Free, no network. */
  afterCodexTurn(): void {
    const read = this.options.readRollout ?? (() => readCodexRollout(this.options.env, this.now()));
    this.observe(read());
  }

  /** On chat open or brain switch. Never runs a model turn; the live probe runs at most every 5 min. */
  async refresh(brain: BrainId, force = false): Promise<MeterSnapshot> {
    if (brain === "chatgpt") {
      if (!this.snapshots.has("chatgpt")) this.afterCodexTurn();
      const due = force || this.now() - this.lastProbe >= PROBE_EVERY_MS;
      const probe = this.options.probeCodex;
      if (due && probe && !this.probing) {
        this.lastProbe = this.now();
        this.probing = probe().then((result) => {
          this.observe(parseCodexRateLimits(result, this.now(), "Codex"));
        }).catch(() => undefined).finally(() => { this.probing = null; });
      }
      if (this.probing) await this.probing;
    }
    if (brain === "ollama" && this.options.ollamaUp) {
      const up = await this.options.ollamaUp().catch(() => false);
      this.observe(up
        ? { brain: "ollama", state: "local", windows: [], source: "Ollama", fetchedAt: this.now(), note: "Runs on this computer." }
        : { brain: "ollama", state: "offline", windows: [], source: "Ollama", fetchedAt: this.now(), note: "Ollama is not running on this computer." });
    }
    return this.get(brain);
  }
}
