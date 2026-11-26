import { EVENT_BATCH_LIMIT_BYTES, EVENT_FLUSH_MS, type ChatEvent } from "../shared/cloud";
import { UnauthorizedError } from "./client";

/** Room for the `{ "events": [...], "seq": n }` wrapper. */
const BATCH_BUDGET = EVENT_BATCH_LIMIT_BYTES - 1024;
const TEXT_CAP = 16_000;

function size(event: ChatEvent): number {
  return Buffer.byteLength(JSON.stringify(event), "utf8") + 1;
}

/** Splits long text events so no single event can break the 64 KB batch limit. */
export function splitEvent(event: ChatEvent): ChatEvent[] {
  if (event.type === "delta" && event.text.length > TEXT_CAP) {
    const parts: ChatEvent[] = [];
    for (let at = 0; at < event.text.length; at += TEXT_CAP) parts.push({ type: "delta", text: event.text.slice(at, at + TEXT_CAP) });
    return parts;
  }
  if (event.type === "done" && event.text.length > TEXT_CAP) {
    // The reply already streamed as deltas; the done event keeps the end of it short.
    return [{ type: "done", text: event.text.slice(0, TEXT_CAP) }];
  }
  if (event.type === "step") {
    return [{ ...event, input: event.input.slice(0, 4000), result: event.result.slice(0, 8000) }];
  }
  if ((event.type === "status" || event.type === "error" || event.type === "approval") && event.text.length > TEXT_CAP) {
    return [{ ...event, text: event.text.slice(0, TEXT_CAP) }];
  }
  return [event];
}

/** Takes as many queued events as fit in one batch. Always takes at least one. */
export function takeBatch(queue: ChatEvent[]): ChatEvent[] {
  let used = 0;
  let count = 0;
  for (const event of queue) {
    const next = size(event);
    if (count > 0 && used + next > BATCH_BUDGET) break;
    used += next;
    count += 1;
  }
  return queue.splice(0, count);
}

export type SendEvents = (events: ChatEvent[], seq: number) => Promise<{ cancel: boolean }>;

/**
 * Streams one job's events to the cloud in batches every 250 ms, and pings with
 * an empty batch while the job is quiet so a cancel from the phone is seen.
 * `seq` is the index of the first event in the batch (0, then +events.length).
 */
export class EventPipe {
  private queue: ChatEvent[] = [];
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private failures = 0;
  private closed = false;

  constructor(
    private readonly send: SendEvents,
    private readonly onCancel: () => void,
    private readonly onRevoked: () => void,
    private readonly timing: { flushMs?: number; pingMs?: number } = {},
  ) {
    const pingMs = timing.pingMs ?? 3000;
    this.ping = setInterval(() => {
      if (this.queue.length === 0) this.enqueueSend(true);
    }, pingMs);
  }

  push(event: ChatEvent): void {
    if (this.closed) return;
    this.queue.push(...splitEvent(event));
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.enqueueSend(false); }, this.timing.flushMs ?? EVENT_FLUSH_MS);
  }

  get sent(): number {
    return this.seq;
  }

  private enqueueSend(pingOnly: boolean): Promise<void> {
    this.chain = this.chain.then(() => this.sendOnce(pingOnly));
    return this.chain;
  }

  private async sendOnce(pingOnly: boolean): Promise<void> {
    if (!pingOnly && this.queue.length === 0) return;
    const batch = pingOnly ? [] : takeBatch(this.queue);
    try {
      const answer = await this.send(batch, this.seq);
      this.seq += batch.length;
      this.failures = 0;
      if (answer.cancel) this.onCancel();
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        this.closed = true;
        this.queue = [];
        this.onRevoked();
        return;
      }
      this.failures += 1;
      // Keep the order: put the batch back in front and try again on the next flush.
      this.queue.unshift(...batch);
    }
    if (this.queue.length > 0 && !this.timer && !this.closed) {
      const wait = Math.min(5000, (this.timing.flushMs ?? EVENT_FLUSH_MS) * 2 ** this.failures);
      this.timer = setTimeout(() => { this.timer = null; this.enqueueSend(false); }, wait);
    }
  }

  /** Stops the ping and sends what is left, with a few retries. */
  async close(): Promise<void> {
    this.closed = true;
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.chain;
    for (let attempt = 0; attempt < 6 && this.queue.length > 0; attempt += 1) {
      const before = this.queue.length;
      await this.enqueueSend(false);
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      if (this.queue.length >= before) await new Promise((resolve) => setTimeout(resolve, Math.min(5000, 250 * 2 ** attempt)));
    }
  }
}
