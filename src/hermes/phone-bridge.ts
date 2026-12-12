import { randomUUID } from "node:crypto";
import { phoneToolTimeoutMs, type PhoneToolCall, type PhoneToolName } from "../shared/phone-tools";

/** The phone long-polls this often. A poll inside the window counts as "connected". */
export const PHONE_ALIVE_MS = 45_000;
export const PHONE_POLL_MAX_MS = 25_000;
const RESULT_LIMIT = 40_000;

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
    entry.resolve(result);
    return true;
  }

  /** Runs one tool on the phone and returns its result, or an error object (never throws). */
  call(tool: PhoneToolName, args: Record<string, unknown>): Promise<unknown> {
    if (!this.connected()) return Promise.resolve({ ok: false, error: "phone_not_connected" });
    const id = randomUUID();
    const call: PhoneToolCall = { type: "tool_call", id, tool, args };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        this.queue = this.queue.filter((item) => item.id !== id);
        resolve({ ok: false, error: "phone_timeout" });
      }, phoneToolTimeoutMs(tool));
      this.waiting.set(id, { resolve, timer });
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

  /** Text for the brain. Long answers are cut so one text thread cannot flood a turn. */
  async callText(tool: PhoneToolName, args: Record<string, unknown>): Promise<string> {
    const text = JSON.stringify(await this.call(tool, args)) ?? "null";
    return text.length > RESULT_LIMIT ? text.slice(0, RESULT_LIMIT) + "…(cut)" : text;
  }

  close(): void {
    this.releasePoller();
    for (const [id, entry] of this.waiting) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: "phone_not_connected" });
      this.waiting.delete(id);
    }
    this.queue = [];
  }

  private releasePoller(): void {
    if (!this.poller) return;
    clearTimeout(this.poller.timer);
    this.poller.resolve([]);
    this.poller = null;
  }
}
