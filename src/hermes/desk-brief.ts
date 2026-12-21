import type { DeskBriefSnapshot, DeskCalendarEvent, DeskMailRecapItem, DeskNotificationItem } from "../shared/desk-brief";
import { readRecapText, listRecapFiles, mailCronOutputDirs, plainMailRecap, loadRecapSeen } from "./mail-recap";
import type { TaskRecord } from "./orchestrator-store";

type BriefHost = {
  dataDir: string;
  hermesHome: string;
  mailDir: string;
  calendarEvents: () => Promise<DeskCalendarEvent[]>;
  pendingApprovals: () => DeskNotificationItem[];
};

export async function loadDeskBrief(host: BriefHost, runningTasks: TaskRecord[] = []): Promise<DeskBriefSnapshot> {
  const calendar = await host.calendarEvents().catch(() => [] as DeskCalendarEvent[]);
  const mail = loadRecentMailRecaps(host.dataDir, host.hermesHome, host.mailDir);
  const notifications = host.pendingApprovals();
  const tasks = tasksToBrief(runningTasks);
  return {
    calendar,
    tasks,
    mail,
    notifications,
    calendarDetail: calendar.length ? undefined : "Connect Google Calendar or Outlook Calendar in Settings → Connectors.",
  };
}

export function tasksToBrief(rows: TaskRecord[]): DeskBriefSnapshot["tasks"] {
  return rows.slice(0, 12).map((task) => ({
    id: task.id,
    title: task.title,
    tool: task.tool,
    status: task.status,
    detail: task.logs.slice(-2).join(" · ") || task.title,
    createdAt: task.createdAt,
  }));
}

function loadRecentMailRecaps(dataDir: string, hermesHome: string, mailDir: string): DeskMailRecapItem[] {
  const roots = mailCronOutputDirs(hermesHome, mailDir);
  const files = listRecapFiles(roots, null).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 8);
  const seen = loadRecapSeen(dataDir);
  void seen;
  const out: DeskMailRecapItem[] = [];
  for (const file of files) {
    const text = readRecapText(file.path);
    const plain = plainMailRecap(text, file.fileName);
    if (!plain) continue;
    const title = file.fileName.replace(/\.md$/i, "") || "Mail recap";
    out.push({
      id: file.relative,
      title,
      preview: plain.split("\n").map((line) => line.trim()).find(Boolean)?.slice(0, 160) ?? title,
      body: plain,
      at: new Date(file.mtimeMs).toISOString(),
    });
    if (out.length >= 6) break;
  }
  return out;
}

export function sampleCalendarForDemo(): DeskCalendarEvent[] {
  const start = new Date();
  start.setHours(14, 0, 0, 0);
  const end = new Date(start.getTime() + 45 * 60 * 1000);
  return [{
    id: "demo-cal-1",
    title: "Lender follow-up — Meridian Capital",
    start: start.toISOString(),
    end: end.toISOString(),
    location: "Teams · Elevation war room",
    attendees: ["Christopher Sanz", "Alex Rivera (Meridian)"],
    description: "Review updated QoE workbook, confirm borrower covenant timeline, and agree on next data request list for the sell-side team.",
    meetingUrl: "https://teams.microsoft.com/l/meetup-join/demo",
  }];
}