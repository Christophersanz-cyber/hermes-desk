import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { brainReadDirs, brainWorkdir, claudePrintArgs, resolveCliLaunch } from "./subscription-cli";
import { ClaudeStreamParser } from "./stream-parse";
import type { BrainAccessLevel } from "../shared/brain-access";
import { extraReadRoots } from "../shared/brain-access";

const IDLE_MS = 5 * 60 * 1000;
const TURN_MS = 120_000;

export type WarmTurn = {
  slug: string;
  model: string;
  access: BrainAccessLevel;
  prompt: string;
  sessionId: string | null;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  extraDirs?: string[];
  onText?: (cumulative: string) => void;
};

export type WarmResult =
  | { ok: true; text: string; sessionId: string | null }
  | { ok: false; fallback: true };

type WarmChild = {
  stdin: { write: (chunk: string) => void };
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill: () => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener: (event: string, listener: (...args: unknown[]) => void) => void;
};

export type WarmSpawn = (spec: { command: string; args: string[]; cwd?: string; env?: NodeJS.ProcessEnv; verbatim?: boolean }) => WarmChild;

type Slot = {
  key: string;
  child: WarmChild;
  busy: Promise<void>;
  idle: ReturnType<typeof setTimeout> | null;
  sessionId: string | null;
};

function userLine(prompt: string): string {
  return `${JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "text", text: prompt }] },
  })}\n`;
}

function realSpawn(spec: { command: string; args: string[]; cwd?: string; env?: NodeJS.ProcessEnv; verbatim?: boolean }): WarmChild {
  const child = spawn(spec.command, spec.args, {
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments: spec.verbatim ?? false,
    stdio: ["pipe", "pipe", "pipe"],
    ...(spec.cwd ? { cwd: spec.cwd } : {}),
    ...(spec.env ? { env: spec.env } : {}),
  }) as ChildProcessWithoutNullStreams;
  return child as unknown as WarmChild;
}

/**
 * One long-lived `claude -p --input-format stream-json` process per slug, model, and access level.
 * Any protocol error, timeout, or non-zero exit falls back to a normal per-turn spawn.
 * The process owns the Claude session; the caller writes the session id back to subscription-sessions.json.
 */
export function createClaudeWarm(options: { spawn?: WarmSpawn; idleMs?: number } = {}) {
  const launch = options.spawn ?? realSpawn;
  const idleMs = options.idleMs ?? IDLE_MS;
  const slots = new Map<string, Slot>();

  const drop = (slot: Slot) => {
    if (slot.idle) clearTimeout(slot.idle);
    slots.delete(slot.key);
    try { slot.child.kill(); } catch { /* already gone */ }
  };

  const armIdle = (slot: Slot) => {
    if (slot.idle) clearTimeout(slot.idle);
    slot.idle = setTimeout(() => drop(slot), idleMs);
    slot.idle.unref?.();
  };

  async function run(turn: WarmTurn): Promise<WarmResult> {
    const key = `${turn.slug}\0${turn.model}\0${turn.access}`;
    let slot = slots.get(key);
    if (!slot) {
      let child: WarmChild;
      try {
        const full = claudePrintArgs(turn.model, turn.sessionId, turn.access, brainReadDirs(turn.extraDirs ?? extraReadRoots(turn.env ?? process.env)), { partial: true });
        const withInput = ["-p", "--input-format", "stream-json", ...full.slice(1)];
        const resolved = options.spawn ? { file: "claude", args: withInput, verbatim: false } : await resolveCliLaunch("claude", withInput);
        child = launch({
          command: resolved.file,
          args: resolved.args,
          cwd: brainWorkdir(turn.env ?? process.env),
          env: turn.env,
          verbatim: resolved.verbatim,
        });
      } catch {
        return { ok: false, fallback: true };
      }
      slot = { key, child, busy: Promise.resolve(), idle: null, sessionId: turn.sessionId };
      slots.set(key, slot);
      child.on("exit", () => {
        if (slots.get(key) === slot) slots.delete(key);
      });
      child.on("error", () => drop(slot!));
    }
    const current = slot;
    if (current.idle) {
      clearTimeout(current.idle);
      current.idle = null;
    }
    const previous = current.busy;
    let release: () => void = () => undefined;
    current.busy = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      const result = await oneTurn(current, turn);
      if (!result.ok) {
        drop(current);
        return result;
      }
      current.sessionId = result.sessionId ?? current.sessionId;
      if (slots.has(key)) armIdle(current);
      return result;
    } finally {
      release();
    }
  }

  function killSlug(slug: string) {
    for (const slot of [...slots.values()]) {
      if (slot.key.startsWith(`${slug}\0`)) drop(slot);
    }
  }

  function killAll() {
    for (const slot of [...slots.values()]) drop(slot);
  }

  return { run, killSlug, killAll, size: () => slots.size };
}

function oneTurn(slot: Slot, turn: WarmTurn): Promise<WarmResult> {
  return new Promise((resolve) => {
    const parser = new ClaudeStreamParser();
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: WarmResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      turn.signal?.removeEventListener("abort", stop);
      slot.child.stdout.removeListener("data", onOut);
      slot.child.stderr.removeListener("data", onErr);
      slot.child.removeListener("exit", onExit);
      resolve(result);
    };
    const stop = () => {
      try { slot.child.kill(); } catch { /* already gone */ }
      finish({ ok: false, fallback: true });
    };
    const timer = setTimeout(stop, TURN_MS);
    const onOut = (chunk: Buffer | string) => {
      const text = chunk.toString();
      if (stdout.length < 200_000) stdout += text;
      const next = parser.feed(text);
      if (next !== null) turn.onText?.(next);
      if (stdout.includes("\n")) {
        const lines = stdout.split(/\r?\n/);
        stdout = lines.pop() ?? "";
        for (const line of lines) {
          const done = readResult(line);
          if (!done) continue;
          if (done.error) {
            finish({ ok: false, fallback: true });
            return;
          }
          turn.onText?.(done.text);
          finish({ ok: true, text: done.text, sessionId: done.sessionId });
          return;
        }
      }
    };
    const onErr = (chunk: Buffer | string) => {
      if (stderr.length < 20_000) stderr += chunk.toString();
    };
    const onExit = () => finish({ ok: false, fallback: true });
    turn.signal?.addEventListener("abort", stop);
    slot.child.stdout.on("data", onOut);
    slot.child.stderr.on("data", onErr);
    slot.child.on("exit", onExit);
    try {
      slot.child.stdin.write(userLine(turn.prompt));
    } catch {
      finish({ ok: false, fallback: true });
    }
    void stderr;
  });
}

function readResult(line: string): { text: string; sessionId: string | null; error: boolean } | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const row = JSON.parse(trimmed) as { type?: unknown; result?: unknown; is_error?: unknown; session_id?: unknown };
    if (row.type !== "result" || typeof row.result !== "string") return null;
    const session = typeof row.session_id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(row.session_id) ? row.session_id : null;
    return { text: row.result.trim(), sessionId: session, error: row.is_error === true };
  } catch {
    return null;
  }
}

export const WARM_IDLE_MS = IDLE_MS;
