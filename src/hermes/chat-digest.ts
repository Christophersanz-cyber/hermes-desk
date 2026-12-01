import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ORCHESTRATOR_ID } from "../shared/registry";
import type { DeskSettings } from "../shared/types";
import { loadMessages } from "./messages";
import { redact } from "./redact";

type DigestHit = { stamp: string; privacy: string; text: string };

const digestCache = new Map<string, DigestHit>();

function chatStamp(dataDir: string): string {
  const dir = path.join(dataDir, "messages");
  if (!existsSync(dir)) return "";
  return readdirSync(dir).filter((file) => file.endsWith(".json")).sort().map((file) => {
    try {
      const info = statSync(path.join(dir, file));
      return `${file}:${info.mtimeMs}:${info.size}`;
    } catch {
      return `${file}:missing`;
    }
  }).join("|");
}

function privacyKey(settings: DeskSettings): string {
  const bots = settings.bots ?? {};
  return Object.keys(bots).sort().map((slug) => {
    const flag = bots[slug]?.privateChats;
    const mark = flag === true ? "1" : flag === false ? "0" : "";
    return `${slug}:${mark}`;
  }).join(",");
}

function buildDigest(dataDir: string, settings: DeskSettings): string {
  const dir = path.join(dataDir, "messages");
  if (!existsSync(dir)) return "";
  const lines: string[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const slug = file.slice(0, -5);
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug) || slug === ORCHESTRATOR_ID) continue;
    const privacy = settings.bots[slug]?.privateChats;
    if (privacy === true) continue;
    if (slug === "mail" && privacy !== false) continue;
    const recent = loadMessages(dataDir, slug).filter((message) => message.role === "user" || message.role === "assistant").slice(-4);
    if (!recent.length) continue;
    lines.push(`# ${slug}`);
    for (const message of recent) {
      lines.push(`${message.role}: ${redact(message.text).replace(/\s+/g, " ").slice(0, 280)}`);
    }
  }
  return lines.join("\n").slice(0, 6000);
}

export function otherChatDigest(dataDir: string, settings: DeskSettings): string {
  const id = path.resolve(dataDir);
  const stamp = chatStamp(dataDir);
  const privacy = privacyKey(settings);
  const hit = digestCache.get(id);
  if (hit && hit.stamp === stamp && hit.privacy === privacy) return hit.text;
  const text = buildDigest(dataDir, settings);
  digestCache.set(id, { stamp, privacy, text });
  if (digestCache.size > 8) {
    const oldest = digestCache.keys().next().value;
    if (oldest && oldest !== id) digestCache.delete(oldest);
  }
  return text;
}
