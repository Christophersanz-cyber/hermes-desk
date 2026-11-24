import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DeskMessage } from "../shared/types";
import { atomicWrite } from "./atomic";

function fileFor(dataDir: string, slug: string): string {
  return path.join(dataDir, "messages", `${slug.replace(/[^a-z0-9_-]/gi, "")}.json`);
}

export function loadMessages(dataDir: string, slug: string): DeskMessage[] {
  const file = fileFor(dataDir, slug);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as DeskMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMessages(dataDir: string, slug: string, messages: DeskMessage[]): void {
  mkdirSync(path.join(dataDir, "messages"), { recursive: true });
  atomicWrite(fileFor(dataDir, slug), `${JSON.stringify(messages, null, 2)}\n`);
}

export function lastPreview(messages: DeskMessage[]): { text: string; at: string | null } {
  const last = [...messages].reverse().find((message) => message.role !== "status" && message.text.trim());
  if (!last) return { text: "", at: null };
  return { text: last.text.replace(/\s+/g, " ").slice(0, 140), at: last.createdAt };
}
