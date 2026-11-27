import type { ChatEvent, JobStatus } from "./types";

/**
 * The laptop worker's `seq` is the 0-based index of the first event in the
 * batch. The first batch is 0. The next batch is that seq plus the batch
 * length. An empty batch is a ping and does not advance seq.
 * Stored rows use seq + 1 because the existing check requires seq > 0.
 */
export type EventDecision =
  | { action: "closed" | "conflict" | "replay" | "ping" }
  | { action: "append"; rows: { seq: number; event: ChatEvent }[] };

export function decideEvents(status: JobStatus, existing: { seq: number; event: ChatEvent }[], seq: number, events: ChatEvent[]): EventDecision {
  if (status === "done" || status === "error" || status === "cancelled" || status === "expired") return { action: "closed" };
  if (status === "queued") return { action: "conflict" };
  const ordered = [...existing].sort((a, b) => a.seq - b.seq);
  const next = ordered.length ? ordered[ordered.length - 1].seq : 0;
  if (events.length === 0) return seq > next ? { action: "conflict" } : { action: "ping" };
  if (seq < next) {
    const start = seq + 1;
    const slice = ordered.filter((item) => item.seq >= start && item.seq < start + events.length);
    const same = slice.length === events.length && slice.every((item, index) => item.seq === start + index && JSON.stringify(item.event) === JSON.stringify(events[index]));
    return { action: same ? "replay" : "conflict" };
  }
  if (seq !== next) return { action: "conflict" };
  return { action: "append", rows: events.map((event, index) => ({ seq: seq + index + 1, event })) };
}

/** A cancel from the laptop is an error finish with result.cancelled. */
export function finishStatus(current: JobStatus, requested: "done" | "error", result: Record<string, unknown>): JobStatus {
  if (current === "done" || current === "error" || current === "expired") return current;
  if (current === "cancelled") return "cancelled";
  if (requested === "error" && result.cancelled === true) return "cancelled";
  return requested;
}
