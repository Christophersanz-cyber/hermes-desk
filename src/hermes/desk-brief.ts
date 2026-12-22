import type { DeskCalendarWindow } from "../shared/desk-calendar-window";
import { defaultDeskCalendarWindow } from "../shared/desk-calendar-window";
import type { DeskBriefSnapshot, DeskCalendarEvent, DeskMailRecapItem, DeskNotificationItem } from "../shared/desk-brief";
import { readRecapText, listRecapFiles, mailCronOutputDirs, plainMailRecap, loadRecapSeen } from "./mail-recap";
import type { TaskRecord } from "./orchestrator-store";
import { fetchDeskCalendarSnapshot, type DeskCalendarFetchHost } from "./desk-brief-calendar";
import { deskBriefDemoCalendarActive, mailSourceUrl, tasksToBrief } from "./desk-brief-utils";
import { loadPendingDeskApprovals } from "./desk-brief-approvals";
import { calendarFailureCopy, type DeskCalendarRailSnapshot } from "../shared/desk-calendar";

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
  const outlookStart = new Date(start.getTime() + 90 * 60 * 1000);
  const outlookEnd = new Date(outlookStart.getTime() + 30 * 60 * 1000);
  return [{
    id: "demo-cal-google",
    title: "Lender follow-up — Meridian Capital",
    start: start.toISOString(),
    end: end.toISOString(),
    location: "Meet · sample room",
    attendees: ["Alex Rivera (Meridian)"],
    description: "Review the sample QoE workbook and agree the next data request list.",
    meetingUrl: "https://meet.google.com/demo-sample",
    provider: "google",
    sourceId: "gcalendar",
    sourceUrl: "https://calendar.google.com/",
    calendarName: "Google Calendar · Primary",
  }, {
    id: "demo-cal-outlook",
    title: "Internal pipeline stand-up",
    start: outlookStart.toISOString(),
    end: outlookEnd.toISOString(),
    location: "Teams · sample war room",
    attendees: ["Jordan Hale"],
    description: "Walk the sample pipeline and confirm Friday's document checklist.",
    meetingUrl: "https://teams.microsoft.com/l/meetup-join/demo",
    provider: "outlook",
    sourceId: "outlook-calendar",
    sourceUrl: "https://outlook.office.com/calendar/",
    calendarName: "Outlook Calendar · Work",
  }];
}

export function sampleCalendarRailForDemo(failGoogle = false): DeskCalendarRailSnapshot {
  const events = sampleCalendarForDemo().filter((event) => !(failGoogle && event.provider === "google"));
  const googleFail = failGoogle ? calendarFailureCopy("api-disabled", "gcalendar") : null;
  return {
    events,
    sources: [
      { id: "gcalendar", connectorId: "gcalendar", name: "Google Calendar · Primary", identity: "advisor@example.com", visible: true, main: true },
      { id: "outlook-calendar", connectorId: "outlook-calendar", name: "Outlook Calendar · Work", identity: "advisor@example.com", visible: true, main: false },
    ],
    failures: googleFail ? [{
      sourceId: "gcalendar",
      connectorId: "gcalendar",
      name: "Google Calendar · Primary",
      kind: "api-disabled",
      message: googleFail.message,
      nextStep: googleFail.nextStep,
    }] : [],
    prefs: { hidden: [], main: "gcalendar" },
  };
}

export type DeskBriefCalendarHost = DeskCalendarFetchHost;

export async function resolveDeskCalendarSnapshot(
  host: DeskBriefCalendarHost,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
): Promise<DeskCalendarRailSnapshot> {
  if (deskBriefDemoCalendarActive()) {
    return sampleCalendarRailForDemo(process.env.HERMES_DESK_CALENDAR_DEMO_FAIL === "1");
  }
  return fetchDeskCalendarSnapshot(host, window);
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
    calendarEvents: async () => (await resolveDeskCalendarSnapshot({ tokenForConnector: options.tokenForConnector })).events,
    pendingApprovals: () => loadPendingDeskApprovals(options.dataDir),
  };
}

export { tasksToBrief } from "./desk-brief-utils";