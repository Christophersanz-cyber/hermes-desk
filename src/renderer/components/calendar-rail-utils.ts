import type { CalendarRailView } from "../../shared/desk-calendar-window";
import type { DeskCalendarEvent } from "../../shared/desk-brief";

export function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function sameCalendarDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function eventOccursOnDay(event: DeskCalendarEvent, day: Date): boolean {
  const start = new Date(event.start);
  return sameCalendarDay(start, day);
}

export function eventsOnDay(events: DeskCalendarEvent[] | undefined, day: Date): DeskCalendarEvent[] {
  return (events ?? []).filter((event) => eventOccursOnDay(event, day)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

export function weekDays(anchor: Date): Date[] {
  const day = startOfDay(anchor);
  const weekday = day.getDay();
  const mondayOffset = (weekday + 6) % 7;
  const monday = new Date(day);
  monday.setDate(day.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, index) => {
    const next = new Date(monday);
    next.setDate(monday.getDate() + index);
    return next;
  });
}

export function monthGridDays(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, index) => {
    const next = new Date(start);
    next.setDate(start.getDate() + index);
    return next;
  });
}

export function calendarRangeTitle(view: CalendarRailView, anchor: Date, selected: Date): string {
  if (view === "day") return selected.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  if (view === "week") {
    const days = weekDays(anchor);
    const first = days[0]!;
    const last = days[6]!;
    return `${first.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${last.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export function listEventsForView(view: CalendarRailView, anchor: Date, selected: Date, events: DeskCalendarEvent[] | undefined): DeskCalendarEvent[] {
  const rows = events ?? [];
  if (view === "day") return eventsOnDay(rows, selected);
  if (view === "week") {
    const days = weekDays(anchor);
    const start = days[0]!.getTime();
    const end = days[6]!.getTime() + 86_400_000;
    return rows.filter((event) => {
      const ts = new Date(event.start).getTime();
      return ts >= start && ts < end;
    }).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  }
  return eventsOnDay(rows, selected);
}

export function shiftAnchor(view: CalendarRailView, anchor: Date, delta: number): Date {
  const next = new Date(anchor);
  if (view === "day") next.setDate(next.getDate() + delta);
  else if (view === "week") next.setDate(next.getDate() + delta * 7);
  else next.setMonth(next.getMonth() + delta);
  return next;
}