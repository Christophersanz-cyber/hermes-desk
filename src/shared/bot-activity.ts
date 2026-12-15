import type { DeskMessage } from "./types";
import { plainText } from "./plain-text";

export type ActivityRow = { id: string; text: string };

/** The tool name a tool message was filed under: the step's tool, else the text up to the first colon. */
function toolLabel(message: DeskMessage): string {
  const fromStep = message.step?.tool?.trim();
  if (fromStep) return fromStep;
  const head = message.text.split(":")[0] ?? "";
  return message.text.includes(":") && head.length <= 40 ? head.trim() : "";
}

/**
 * The Activity panel's rows for one bot: its own tool steps, in plain text and short. A step filed
 * under another bot's name or slug (the Mail bot, the Text Message Manager) belongs to that bot's
 * own panel and is left out, however it reached this chat.
 */
export const ACTIVITY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const ACTIVITY_RUNNING_MAX_AGE_MS = 2 * 60 * 60 * 1000;

/**
 * Whether a tool step still belongs in the panel. A step older than a day is history, not activity. A
 * "running" or "waiting" step is only live for a couple of hours, and not after a later step of the
 * same tool (2026-12-14 03:27: "T3 Code: Waiting for approval" stayed on screen a day after it finished).
 */
function stillRelevant(message: DeskMessage, later: readonly DeskMessage[], now: number): boolean {
  const at = Date.parse(message.createdAt);
  if (!Number.isFinite(at)) return true;
  if (now - at > ACTIVITY_MAX_AGE_MS) return false;
  if (message.step?.state !== "running") return true;
  if (now - at > ACTIVITY_RUNNING_MAX_AGE_MS) return false;
  const label = toolLabel(message).toLowerCase();
  return !later.some((next) => next.role === "tool" && toolLabel(next).toLowerCase() === label && next.step?.state !== "running");
}

export function botActivity(messages: readonly DeskMessage[], current: { slug: string; displayName?: string }, others: readonly string[], limit = 6, now = Date.now()): ActivityRow[] {
  const mine = new Set([current.slug, current.displayName ?? ""].map((name) => name.trim().toLowerCase()).filter(Boolean));
  const theirs = new Set(others.map((name) => name.trim().toLowerCase()).filter((name) => name && !mine.has(name)));
  return messages
    .filter((message, index, all) => message.role === "tool" && stillRelevant(message, all.slice(index + 1), now))
    .filter((message) => {
      const label = toolLabel(message).toLowerCase();
      return !label || mine.has(label) || !theirs.has(label);
    })
    .slice(-limit)
    .map((message) => ({ id: message.id, text: plainText(message.text, 90) }))
    .filter((row) => row.text);
}
