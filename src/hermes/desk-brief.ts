import type { DeskCalendarWindow } from "../shared/desk-calendar-window";
import { defaultDeskCalendarWindow } from "../shared/desk-calendar-window";
import type { DeskBriefSnapshot, DeskCalendarEvent, DeskMailRecapItem, DeskNotificationItem } from "../shared/desk-brief";
import { readRecapText, listRecapFiles, mailCronOutputDirs, plainMailRecap, loadRecapSeen } from "./mail-recap";
import type { TaskRecord } from "./orchestrator-store";
import { fetchDeskCalendarEvents } from "./desk-brief-calendar";
import { deskBriefDemoCalendarActive, mailSourceUrl, tasksToBrief } from "./desk-brief-utils";
import { loadPendingDeskApprovals } from "./desk-brief-approvals";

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
    provider: "demo",
    sourceUrl: "https://calendar.google.com/",
    calendarName: "Demo calendar",
  }];
}

export type DeskBriefCalendarHost = {
  tokenForConnector: (connectorId: "gcalendar" | "outlook-calendar") => Promise<string>;
};

export async function resolveDeskCalendarEvents(
  host: DeskBriefCalendarHost,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
): Promise<DeskCalendarEvent[]> {
  if (deskBriefDemoCalendarActive()) return sampleCalendarForDemo();
  return fetchDeskCalendarEvents(host.tokenForConnector, window);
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
    const firstLine = plain.split("\n").map((line) => line.trim()).find(Boolean) ?? title;
    const fromMatch = /^from:\s*(.+)$/im.exec(plain);
    const subjectMatch = /^subject:\s*(.+)$/im.exec(plain);
    const profile = /outlook/i.test(plain) || /outlook/i.test(file.fileName) ? "outlook" as const : /gmail|google/i.test(plain) ? "gmail" as const : "unknown" as const;
    out.push({
      id: file.relative,
      title,
      preview: firstLine.slice(0, 160),
      body: plain,
      from: fromMatch?.[1]?.trim(),
      subject: subjectMatch?.[1]?.trim() ?? title,
      at: new Date(file.mtimeMs).toISOString(),
      filePath: file.path,
      sourceUrl: mailSourceUrl(profile),
      sourceLabel: profile === "gmail" ? "Gmail" : profile === "outlook" ? "Outlook" : "Mail recap",
    });
    if (out.length >= 6) break;
  }
  return out;
}

export function createDeskBriefHost(options: {
  dataDir: string;
  hermesHome: string;
  mailDir: string;
  tokenForConnector: (connectorId: "gcalendar" | "outlook-calendar") => Promise<string>;
}): BriefHost {
  return {
    dataDir: options.dataDir,
    hermesHome: options.hermesHome,
    mailDir: options.mailDir,
    calendarEvents: () => resolveDeskCalendarEvents({ tokenForConnector: options.tokenForConnector }),
    pendingApprovals: () => loadPendingDeskApprovals(options.dataDir),
  };
}

export { tasksToBrief } from "./desk-brief-utils";