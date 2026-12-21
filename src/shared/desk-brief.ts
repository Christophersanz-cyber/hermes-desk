export type DeskCalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  attendees?: string[];
  description?: string;
  meetingUrl?: string;
};

export type DeskBriefTask = {
  id: string;
  title: string;
  tool: string;
  status: string;
  detail: string;
  createdAt: string;
};

export type DeskMailRecapItem = {
  id: string;
  title: string;
  preview: string;
  body: string;
  at: string;
};

export type DeskNotificationItem = {
  id: string;
  title: string;
  detail: string;
  kind: "approval" | "alert";
  at: string;
  actionUrl?: string;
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
  | { kind: "notification"; item: DeskNotificationItem };