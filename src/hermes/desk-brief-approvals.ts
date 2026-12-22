import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { DeskNotificationItem } from "../shared/desk-brief";
import type { DeskMessage } from "../shared/types";
import { loadMessages } from "./messages";
import { ORCHESTRATOR_ID } from "../shared/registry";

function pendingFromMessages(slug: string, messages: DeskMessage[]): DeskNotificationItem[] {
  return messages.flatMap((message) => {
    if (message.approvalState !== "pending") return [];
    const parts = message.id.split(":");
    const botId = parts[0] || slug;
    return [{
      id: message.id,
      title: message.text.split(".")[0]?.slice(0, 120) || "Approval required",
      detail: message.text,
      kind: "approval" as const,
      at: message.createdAt,
      botId,
      conversationId: message.id,
      sourceLabel: slug === ORCHESTRATOR_ID ? "Elevate OS" : slug,
    }];
  });
}

function messageSlugs(dataDir: string): string[] {
  const dir = path.join(dataDir, "messages");
  if (!existsSync(dir)) return [ORCHESTRATOR_ID];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.replace(/\.json$/i, ""))
    .filter(Boolean);
}

export function loadPendingDeskApprovals(dataDir: string): DeskNotificationItem[] {
  const slugs = messageSlugs(dataDir);
  const unique = new Set<string>();
  const out: DeskNotificationItem[] = [];
  for (const slug of slugs) {
    for (const item of pendingFromMessages(slug, loadMessages(dataDir, slug))) {
      if (unique.has(item.id)) continue;
      unique.add(item.id);
      out.push(item);
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
}