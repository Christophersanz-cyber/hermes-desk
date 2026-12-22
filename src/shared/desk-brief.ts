export type DeskCalendarProvider = "google" | "outlook" | "demo";

export type DeskCalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  attendees?: string[];
  description?: string;
  meetingUrl?: string;
  calendarName?: string;
  organizer?: string;
  sourceUrl?: string;
  htmlLink?: string;
  provider?: DeskCalendarProvider;
  sourceId?: string;
};

export type DeskBriefSubItem = {
  id: string;
  title: string;
  detail?: string;
  start?: string;
  end?: string;
  sourceUrl?: string;
  kind: "calendar-event" | "line" | "link";
};

export type DeskBriefTask = {
  id: string;
  title: string;
  tool: string;
  status: string;
  detail: string;
  logs: string[];
  output?: string;
  createdAt: string;
  updatedAt?: string;
  botId?: string;
  conversationId?: string;
  sourceUrl?: string;
  subItems?: DeskBriefSubItem[];
};

export type DeskMailRecapItem = {
  id: string;
  title: string;
  preview: string;
  body: string;
  from?: string;
  subject?: string;
  at: string;
  filePath?: string;
  sourceUrl?: string;
  sourceLabel?: string;
};

export type DeskNotificationItem = {
  id: string;
  title: string;
  detail: string;
  kind: "approval" | "alert";
  at: string;
  actionUrl?: string;
  sourceLabel?: string;
  botId?: string;
  conversationId?: string;
};

export type DeskBriefSnapshot = {
  calendar: DeskCalendarEvent[];
  tasks: DeskBriefTask[];
  mail: DeskMailRecapItem[];
  notifications: DeskNotificationItem[];
  calendarDetail?: string;
};

export type DeskBriefDetail =
  | { kind: "calendar"; event: DeskCalendarEvent }
  | { kind: "task"; task: DeskBriefTask }
  | { kind: "mail"; mail: DeskMailRecapItem }
  | { kind: "notification"; item: DeskNotificationItem }
  | { kind: "sub"; parent: DeskBriefDetail; item: DeskBriefSubItem };

export function calendarOpenLabel(event: { provider?: string }): string {
  if (event.provider === "outlook") return "Open in Outlook";
  if (event.provider === "google") return "Open in Google Calendar";
  return "Open calendar";
}