import { randomUUID } from "node:crypto";
import { phoneToolTimeoutMs, type PhoneToolCall, type PhoneToolName } from "../shared/phone-tools";
import { isDeskPhoneTool, type DeskPhoneToolName } from "../shared/phone-texts";

/** The phone long-polls this often. A poll inside the window counts as "connected". */
export const PHONE_ALIVE_MS = 45_000;
export const PHONE_POLL_MAX_MS = 25_000;
const RESULT_LIMIT = 40_000;

const DESK_TIMEOUT_MS = 60_000;
const CONFIRM_TIMEOUT_MS = 90_000;
const BRAIN_CALLS_KEPT = 30;

/** A sendSms the brain asked for that the phone has not answered yet. */
export type InflightDraft = { id: string; number: string; body: string; startedAt: number };
/** One brain call through callText, kept in memory only (never written to disk). */
export type BrainCall = { at: number; tool: string; args: Record<string, unknown>; result: string };

type Waiting = { resolve: (value: unknown) => void; timer: NodeJS.Timeout };

/**
 * Hands tool calls to a paired phone and waits for its answers.
 * The phone asks for work (poll) and posts results. Nothing is pushed to it.
 */
export class PhoneBridge {
  private queue: PhoneToolCall[] = [];
  private readonly waiting = new Map<string, Waiting>();
  private poller: { resolve: (calls: PhoneToolCall[]) => void; timer: NodeJS.Timeout } | null = null;
  private lastPoll = 0;
  private readonly inflight = new Map<string, InflightDraft>();
  private brainCalls: BrainCall[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  /** True while a paired phone has polled recently. */
  connected(): boolean {
    return this.lastPoll > 0 && this.now() - this.lastPoll < PHONE_ALIVE_MS;
  }

  /** The phone asks for work. Resolves at once when calls are queued, else after waitMs with none. */
  poll(waitMs: number): Promise<PhoneToolCall[]> {
    this.lastPoll = this.now();
    this.releasePoller();
    if (this.queue.length) {
      const calls = this.queue;
      this.queue = [];
      return Promise.resolve(calls);
    }
    const wait = Math.max(0, Math.min(waitMs, PHONE_POLL_MAX_MS));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.poller = null;
        this.lastPoll = this.now();
        resolve([]);
      }, wait);
      this.poller = { resolve, timer };
    });
  }

  /** The phone answered a call. False when nothing was waiting (late, repeated or unknown id). */
  resolve(id: string, result: unknown): boolean {
    const entry = this.waiting.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.waiting.delete(id);
    this.inflight.delete(id);
    entry.resolve(result);
    return true;
  }

  /** Runs one brain tool on the phone and returns its result, or an error object (never throws). Desk tools are refused. */
  call(tool: PhoneToolName, args: Record<string, unknown>): Promise<unknown> {
    if (isDeskPhoneTool(tool as string)) return Promise.resolve({ ok: false, error: "not_allowed" });
    return this.send(tool, args, phoneToolTimeoutMs(tool));
  }

  /** Desktop-only tools (list, edit, confirm, cancel pending texts). Used by PhoneTexts after the owner's click; never by MCP. */
  callDesk(tool: DeskPhoneToolName, args: Record<string, unknown>, timeoutMs?: number): Promise<unknown> {
    if (!isDeskPhoneTool(tool as string)) return Promise.resolve({ ok: false, error: "not_allowed" });
    return this.send(tool, args, timeoutMs ?? (tool === "confirmText" ? CONFIRM_TIMEOUT_MS : DESK_TIMEOUT_MS));
  }

  /** Text for the brain. Long answers are cut so one text thread cannot flood a turn. */
  async callText(tool: PhoneToolName, args: Record<string, unknown>): Promise<string> {
    const text = await this.textFor(tool, args);
    this.brainCalls.push({ at: this.now(), tool, args, result: text });
    if (this.brainCalls.length > BRAIN_CALLS_KEPT) this.brainCalls.shift();
    return text;
  }

  /** The exact string callText hands the brain, without counting as a brain call (for "what the bot sees"). */
  async textFor(tool: PhoneToolName, args: Record<string, unknown>): Promise<string> {
    const text = JSON.stringify(await this.call(tool, args)) ?? "null";
    return text.length > RESULT_LIMIT ? text.slice(0, RESULT_LIMIT) + "…(cut)" : text;
  }

  /** Texts the brain asked for that the phone has not answered yet, oldest first. */
  inflightDrafts(): InflightDraft[] {
    return [...this.inflight.values()].sort((a, b) => a.startedAt - b.startedAt);
  }

  /** The brain's last calls through callText, newest first. */
  recentBrainCalls(): BrainCall[] {
    return [...this.brainCalls].reverse();
  }

  private send(tool: PhoneToolCall["tool"], args: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (!this.connected()) return Promise.resolve({ ok: false, error: "phone_not_connected" });
    const id = randomUUID();
    const call: PhoneToolCall = { type: "tool_call", id, tool, args };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        this.inflight.delete(id);
        this.queue = this.queue.filter((item) => item.id !== id);
        resolve({ ok: false, error: "phone_timeout" });
      }, timeoutMs);
      this.waiting.set(id, { resolve, timer });
      if (tool === "sendSms") {
        this.inflight.set(id, { id, number: String(args.number ?? ""), body: String(args.body ?? ""), startedAt: this.now() });
      }
      if (this.poller) {
        const { resolve: deliver, timer: pollTimer } = this.poller;
        clearTimeout(pollTimer);
        this.poller = null;
        deliver([call]);
      } else {
        this.queue.push(call);
      }
    });
  }

  close(): void {
    this.releasePoller();
    for (const [id, entry] of this.waiting) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: "phone_not_connected" });
      this.waiting.delete(id);
    }
    this.inflight.clear();
    this.queue = [];
  }

  private releasePoller(): void {
    if (!this.poller) return;
    clearTimeout(this.poller.timer);
    this.poller.resolve([]);
    this.poller = null;
  }
}
