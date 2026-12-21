export type DeskCalendarWindow = {
  startIso: string;
  endIso: string;
};

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

export function monthCalendarWindow(anchor = new Date(), bufferDays = 7): DeskCalendarWindow {
  const start = startOfDay(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  start.setDate(start.getDate() - bufferDays);
  const end = endOfDay(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
  end.setDate(end.getDate() + bufferDays);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export function weekCalendarWindow(anchor = new Date(), bufferDays = 1): DeskCalendarWindow {
  const day = startOfDay(anchor);
  const weekday = day.getDay();
  const mondayOffset = (weekday + 6) % 7;
  const start = new Date(day);
  start.setDate(day.getDate() - mondayOffset - bufferDays);
  const end = endOfDay(new Date(start));
  end.setDate(start.getDate() + 6 + bufferDays * 2);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export function dayCalendarWindow(anchor = new Date(), bufferDays = 1): DeskCalendarWindow {
  const start = startOfDay(anchor);
  start.setDate(start.getDate() - bufferDays);
  const end = endOfDay(anchor);
  end.setDate(end.getDate() + bufferDays);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export type CalendarRailView = "day" | "week" | "month";

export function calendarWindowForView(view: CalendarRailView, anchor = new Date()): DeskCalendarWindow {
  if (view === "day") return dayCalendarWindow(anchor);
  if (view === "week") return weekCalendarWindow(anchor);
  return monthCalendarWindow(anchor);
}

export function defaultDeskCalendarWindow(): DeskCalendarWindow {
  return monthCalendarWindow(new Date());
}