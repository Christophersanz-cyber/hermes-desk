export const THINKING_TEXT = "Thinking…";

/** What the live line shows: the latest real step, or "Thinking…" when there is none yet. */
export function liveStatusText(latest: string | null | undefined): string {
  const clean = typeof latest === "string" ? latest.replace(/\s+/g, " ").trim() : "";
  return clean || THINKING_TEXT;
}
