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
export function botActivity(messages: readonly DeskMessage[], current: { slug: string; displayName?: string }, others: readonly string[], limit = 6): ActivityRow[] {
  const mine = new Set([current.slug, current.displayName ?? ""].map((name) => name.trim().toLowerCase()).filter(Boolean));
  const theirs = new Set(others.map((name) => name.trim().toLowerCase()).filter((name) => name && !mine.has(name)));
  return messages
    .filter((message) => message.role === "tool")
    .filter((message) => {
      const label = toolLabel(message).toLowerCase();
      return !label || mine.has(label) || !theirs.has(label);
    })
    .slice(-limit)
    .map((message) => ({ id: message.id, text: plainText(message.text, 90) }))
    .filter((row) => row.text);
}
