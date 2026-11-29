export const THINKING_TEXT = "Thinking…";

/** What the live line shows: the latest real step, or "Thinking…" when there is none yet. */
export function liveStatusText(latest: string | null | undefined): string {
  const clean = typeof latest === "string" ? latest.replace(/\s+/g, " ").trim() : "";
  return clean || THINKING_TEXT;
}

/** Milliseconds between two real ISO timestamps, or null when either is missing or bad. */
export function spanMs(startedAt: string | null | undefined, finishedAt: string | number | null | undefined): number | null {
  if (!startedAt || finishedAt === null || finishedAt === undefined) return null;
  const start = Date.parse(startedAt);
  const end = typeof finishedAt === "number" ? finishedAt : Date.parse(finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

/** The live counter next to the status line: m:ss, or h:mm:ss past an hour. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

/** The stamp on a finished reply: "34s", "1m 12s", "1h 5m". */
export function formatWorked(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

/** "Worked for 34s" from a saved span, or null when the reply has no real timestamps. */
export function workedLabel(worked: { startedAt: string; finishedAt: string } | null | undefined): string | null {
  const ms = worked ? spanMs(worked.startedAt, worked.finishedAt) : null;
  return ms === null ? null : `Worked for ${formatWorked(ms)}`;
}
