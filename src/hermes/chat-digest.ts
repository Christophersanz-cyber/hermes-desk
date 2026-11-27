import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { ORCHESTRATOR_ID } from "../shared/registry";
import type { DeskSettings } from "../shared/types";
import { loadMessages } from "./messages";
import { redact } from "./redact";

export function otherChatDigest(dataDir: string, settings: DeskSettings): string {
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
