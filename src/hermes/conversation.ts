import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listMemories } from "./memory";
import { trimMemoryLines } from "./memory-trim";

/**
 * What a brain is told about the chat so far. Every brain gets the recent turns word for word and a
 * short digest of anything older, inside a fixed character budget (about 4 characters a token), so a
 * long chat never turns into a slow, huge prompt.
 */
export type ChatTurn = { role: string; text: string; model?: string | null };

/** Recent turns plus the digest: about 2,500 tokens. */
export const HISTORY_CHAR_BUDGET = 10_000;
/** Planner and summary calls only need the gist. */
export const PLANNER_HISTORY_BUDGET = 3_000;
export const RECENT_TURNS = 12;
const TURN_CAP = 2_000;
const DIGEST_SHARE = 0.25;
const DIGEST_LINE = 160;

function spoken(messages: readonly ChatTurn[]): ChatTurn[] {
  return messages.filter((message) => (message.role === "user" || message.role === "assistant") && typeof message.text === "string" && message.text.trim());
}

function who(turn: ChatTurn): string {
  return turn.role === "user" ? "User" : "Elevate OS";
}

function clip(text: string, cap: number): string {
  const flat = text.trim();
  return flat.length > cap ? `${flat.slice(0, cap - 1).trimEnd()}…` : flat;
}

function line(turn: ChatTurn, cap = TURN_CAP): string {
  return `${who(turn)}: ${clip(turn.text, cap)}`;
}

function gist(turn: ChatTurn): string {
  const flat = turn.text.replace(/\s+/g, " ").trim();
  const sentence = flat.match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? flat;
  return `- ${who(turn)}: ${clip(sentence, DIGEST_LINE)}`;
}

/**
 * The turns before the newest message (the newest is the one being answered, and is sent on its
 * own). Recent turns come in full, up to the budget; older ones as a one-line-each digest.
 */
export function chatContext(turns: readonly ChatTurn[], budget = HISTORY_CHAR_BUDGET, recentTurns = RECENT_TURNS): string {
  const list = spoken(turns);
  if (!list.length) return "";
  const recentBudget = Math.floor(budget * (1 - DIGEST_SHARE));
  const recent: string[] = [];
  let used = 0;
  let index = list.length - 1;
  for (; index >= 0 && recent.length < recentTurns; index -= 1) {
    const text = line(list[index]);
    // Always keep the last exchange, even when it is long.
    if (recent.length >= 2 && used + text.length > recentBudget) break;
    recent.unshift(text);
    used += text.length + 1;
  }
  const older = list.slice(0, index + 1);
  if (!older.length) return recent.join("\n");
  const digestBudget = Math.max(400, budget - used);
  const digest: string[] = [];
  let size = 0;
  for (let at = older.length - 1; at >= 0; at -= 1) {
    const text = gist(older[at]);
    if (size + text.length > digestBudget) break;
    digest.unshift(text);
    size += text.length + 1;
  }
  const skipped = older.length - digest.length;
  const head = skipped > 0 ? `Earlier in this chat (${skipped} older message${skipped === 1 ? "" : "s"} not shown), in short:` : "Earlier in this chat, in short:";
  return [head, ...digest, "", "Most recent messages:", ...recent].join("\n");
}

/** The chat so far, without the newest message. */
export function contextBeforeLatest(messages: readonly ChatTurn[], budget = HISTORY_CHAR_BUDGET): string {
  return chatContext(spoken(messages).slice(0, -1), budget);
}

/**
 * The turns after this brain's own last reply, without the newest message: what a resumed session
 * did not see because another brain answered. `own` says which assistant replies were this brain's.
 * When it never answered here, this is the same as contextBeforeLatest.
 */
export function contextSinceOwnReply(messages: readonly ChatTurn[], own: (model: string | null | undefined) => boolean, budget = HISTORY_CHAR_BUDGET): string {
  const turns = spoken(messages).slice(0, -1);
  let since = 0;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role === "assistant" && own(turn.model)) {
      since = index + 1;
      break;
    }
  }
  return chatContext(turns.slice(since), budget);
}

const PERSONA_CAP = 1_500;
const BOT_MEMORY_CAP = 2_000;

function readSmall(file: string): string {
  try {
    if (!existsSync(file)) return "";
    const info = statSync(file);
    if (!info.isFile() || info.size > 200_000) return "";
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * A bot's own persona (SOUL.md) and saved memory, for brains that are not Hermes. Hermes reads these
 * itself; Claude, ChatGPT, Grok and Ollama would otherwise answer as a stranger with no memory.
 * Only lines that matter to the message are kept once the memory is long.
 */
export function botContextBlock(profileDir: string | null, query: string, defaultSoul = ""): string {
  if (!profileDir) return "";
  const parts: string[] = [];
  const soul = readSmall(path.join(profileDir, "SOUL.md")).trim();
  if (soul && !(defaultSoul && soul.startsWith(defaultSoul) && soul.length < defaultSoul.length + 40)) {
    parts.push(`This bot's persona and rules:\n${clip(soul, PERSONA_CAP)}`);
  }
  try {
    const lines = listMemories(profileDir).entries.map((entry) => `- ${entry.label}: ${entry.text.replace(/\s+/g, " ").trim()}`);
    const full = lines.join("\n");
    const memory = full.length <= BOT_MEMORY_CAP ? full : trimMemoryLines(lines, query, BOT_MEMORY_CAP);
    if (memory.trim()) parts.push(`This bot's saved memory:\n${memory}`);
  } catch {
    /* No readable memory files. */
  }
  return parts.join("\n\n");
}
