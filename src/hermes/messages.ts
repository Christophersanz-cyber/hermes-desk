import { plainText } from "../shared/plain-text";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { DeskMessage } from "../shared/types";
import { atomicWrite } from "./atomic";

type CacheEntry = { mtimeMs: number; size: number; messages: DeskMessage[] };

const cache = new Map<string, CacheEntry>();
let revision = 0;

function fileFor(dataDir: string, slug: string): string {
  return path.join(dataDir, "messages", `${slug.replace(/[^a-z0-9_-]/gi, "")}.json`);
}

function cacheKey(dataDir: string, slug: string): string {
  return path.resolve(fileFor(dataDir, slug));
}

function copyMessages(messages: DeskMessage[]): DeskMessage[] {
  return structuredClone(messages);
}

/** Bumps on every successful save so the bot list drops its 2s memo. */
export function messagesRevision(): number {
  return revision;
}

export function loadMessages(dataDir: string, slug: string): DeskMessage[] {
  const file = fileFor(dataDir, slug);
  const key = cacheKey(dataDir, slug);
  if (!existsSync(file)) {
    cache.delete(key);
    return [];
  }
  let info;
  try {
    info = statSync(file);
  } catch {
    cache.delete(key);
    return [];
  }
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return copyMessages(hit.messages);
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as DeskMessage[];
    const messages = Array.isArray(parsed) ? parsed : [];
    cache.set(key, { mtimeMs: info.mtimeMs, size: info.size, messages: copyMessages(messages) });
    return copyMessages(messages);
  } catch {
    cache.delete(key);
    return [];
  }
}

export function saveMessages(dataDir: string, slug: string, messages: DeskMessage[]): void {
  mkdirSync(path.join(dataDir, "messages"), { recursive: true });
  const file = fileFor(dataDir, slug);
  atomicWrite(file, `${JSON.stringify(messages, null, 2)}\n`);
  const info = statSync(file);
  cache.set(cacheKey(dataDir, slug), { mtimeMs: info.mtimeMs, size: info.size, messages: copyMessages(messages) });
  revision += 1;
}

export function lastPreview(messages: DeskMessage[]): { text: string; at: string | null } {
  const last = [...messages].reverse().find((message) => message.role !== "status" && message.text.trim());
  if (!last) return { text: "", at: null };
  return { text: plainText(last.text, 140), at: last.createdAt };
}
