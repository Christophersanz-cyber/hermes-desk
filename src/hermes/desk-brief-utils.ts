import type { DeskBriefSubItem, DeskBriefTask } from "../shared/desk-brief";
import type { TaskRecord } from "./orchestrator-store";
import { ORCHESTRATOR_ID } from "../shared/registry";

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

export function deskBriefDemoCalendarActive(): boolean {
  return process.env.HERMES_ELEVATION_DEMO === "1" || process.env.HERMES_DESK_ELEVATION_DEMO === "1";
}

export function extractHttpsUrls(text: string): string[] {
  const hits = text.match(URL_RE) ?? [];
  return [...new Set(hits.map((url) => url.replace(/[),.]+$/, "")))];
}

export function firstSourceUrl(...chunks: string[]): string | undefined {
  for (const chunk of chunks) {
    const url = extractHttpsUrls(chunk)[0];
    if (url) return url;
  }
  return undefined;
}

export function taskOutputText(task: TaskRecord): string | undefined {
  if (!task.logs.length) return undefined;
  const joined = task.logs.join("\n");
  if (joined.length < 120 && task.logs.length <= 2) return undefined;
  return joined;
}

export function inferTaskSourceUrl(task: TaskRecord, output?: string): string | undefined {
  const hay = [task.title, ...task.logs, output ?? ""].join("\n");
  const urls = extractHttpsUrls(hay);
  const calendar = urls.find((url) => /calendar\.google\.com|google\.com\/calendar|outlook\.(live|office)\.com/i.test(url));
  if (calendar) return calendar;
  const github = urls.find((url) => /github\.com/i.test(url));
  if (github) return github;
  const mail = urls.find((url) => /mail\.google\.com|outlook\.(live|office)\.com\/mail/i.test(url));
  if (mail) return mail;
  return urls[0];
}

const EVENT_LINE = /^(?:[-•*]|\d+[.)])\s*(.+?)\s+(?:@|—|-|at)\s+(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/i;

export function parseTaskSubItems(task: TaskRecord, output?: string): DeskBriefSubItem[] {
  const text = output ?? task.logs.join("\n");
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const items: DeskBriefSubItem[] = [];
  let index = 0;
  for (const line of lines) {
    const eventMatch = EVENT_LINE.exec(line);
    if (eventMatch) {
      const day = eventMatch[2];
      const time = eventMatch[3] ?? "09:00";
      items.push({
        id: `${task.id}-sub-${index++}`,
        title: eventMatch[1].trim(),
        detail: line,
        start: `${day}T${time}:00.000Z`,
        kind: "calendar-event",
        sourceUrl: firstSourceUrl(line, text),
      });
      continue;
    }
    if (/^[-•*]\s+/.test(line) && line.length > 4) {
      items.push({
        id: `${task.id}-sub-${index++}`,
        title: line.replace(/^[-•*]\s+/, "").slice(0, 160),
        detail: line,
        kind: "line",
        sourceUrl: firstSourceUrl(line),
      });
    }
  }
  for (const url of extractHttpsUrls(text).slice(0, 6)) {
    items.push({
      id: `${task.id}-link-${index++}`,
      title: url.replace(/^https?:\/\//, "").slice(0, 80),
      sourceUrl: url,
      kind: "link",
    });
  }
  const seen = new Set<string>();
  return items.filter((row) => {
    const key = `${row.kind}:${row.title}:${row.sourceUrl ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 24);
}

export function tasksToBrief(rows: TaskRecord[], defaultBotId = ORCHESTRATOR_ID): DeskBriefTask[] {
  return rows.slice(0, 12).map((task) => {
    const output = taskOutputText(task);
    const sourceUrl = inferTaskSourceUrl(task, output);
    const subItems = parseTaskSubItems(task, output);
    const updatedAt = task.finishedAt ?? task.createdAt;
    return {
      id: task.id,
      title: task.title,
      tool: task.tool,
      status: task.status,
      detail: output?.split("\n").slice(-4).join(" · ") || task.logs.slice(-2).join(" · ") || task.title,
      logs: [...task.logs],
      output,
      createdAt: task.createdAt,
      updatedAt,
      botId: defaultBotId,
      conversationId: task.id,
      sourceUrl,
      subItems: subItems.length ? subItems : undefined,
    };
  });
}

export function mailSourceUrl(profile: "gmail" | "outlook" | "unknown"): string | undefined {
  if (profile === "gmail") return "https://mail.google.com";
  if (profile === "outlook") return "https://outlook.live.com/mail/";
  return undefined;
}
