import { isDateOnlyCalendarValue, parseCalendarInstant } from "./desk-calendar";
import { timezoneAllowed } from "./time";

export type CalendarAskWindow = {
  startIso: string;
  endIso: string;
  label: string;
  empty: string;
};

export type CalendarAnswerEvent = {
  title: string;
  start: string;
  end?: string;
  allDay?: boolean;
};

type ZoneParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

/** Prefer a saved IANA zone. "system" uses this computer, then America/New_York. */
export function resolveAnswerTimeZone(timezone: string | undefined): string {
  const value = (timezone ?? "").trim();
  if (value && value !== "system" && timezoneAllowed(value)) return value;
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (local && timezoneAllowed(local)) return local;
  return "America/New_York";
}

function zoneParts(date: Date, timeZone: string): ZoneParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

/** Instant of a wall-clock time in `timeZone`. */
export function zonedWallTime(year: number, month: number, day: number, hour: number, minute: number, second: number, timeZone: string): Date {
  let guess = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 4; i += 1) {
    const seen = zoneParts(new Date(guess), timeZone);
    const seenUtc = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second);
    const wanted = Date.UTC(year, month - 1, day, hour, minute, second);
    const delta = wanted - seenUtc;
    if (delta === 0) break;
    guess += delta;
  }
  return new Date(guess);
}

function addDays(year: number, month: number, day: number, days: number): { year: number; month: number; day: number } {
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

function dayBounds(year: number, month: number, day: number, timeZone: string): { start: Date; end: Date } {
  const start = zonedWallTime(year, month, day, 0, 0, 0, timeZone);
  const tomorrow = addDays(year, month, day, 1);
  const end = zonedWallTime(tomorrow.year, tomorrow.month, tomorrow.day, 0, 0, 0, timeZone);
  return { start, end };
}

function dayLabel(year: number, month: number, day: number, timeZone: string): string {
  const noon = zonedWallTime(year, month, day, 12, 0, 0, timeZone);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(noon);
}

/**
 * Window for a calendar question. "Today" and a plain "what's on my calendar"
 * both mean the local calendar day. Tomorrow and this week are recognised too.
 */
export function calendarAskWindow(text: string, now: Date, timeZone: string): CalendarAskWindow {
  const zone = resolveAnswerTimeZone(timeZone);
  const today = zoneParts(now, zone);
  const hay = text.toLowerCase();
  if (/\btomorrow\b/.test(hay)) {
    const next = addDays(today.year, today.month, today.day, 1);
    const bounds = dayBounds(next.year, next.month, next.day, zone);
    return {
      startIso: bounds.start.toISOString(),
      endIso: bounds.end.toISOString(),
      label: `tomorrow (${dayLabel(next.year, next.month, next.day, zone)})`,
      empty: "There are no events on your calendar tomorrow.",
    };
  }
  if (/\b(this week|next 7 days|coming week)\b/.test(hay)) {
    const start = dayBounds(today.year, today.month, today.day, zone).start;
    const last = addDays(today.year, today.month, today.day, 7);
    const end = dayBounds(last.year, last.month, last.day, zone).start;
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      label: "the next 7 days",
      empty: "There are no events on your calendar in the next 7 days.",
    };
  }
  const bounds = dayBounds(today.year, today.month, today.day, zone);
  return {
    startIso: bounds.start.toISOString(),
    endIso: bounds.end.toISOString(),
    label: `today (${dayLabel(today.year, today.month, today.day, zone)})`,
    empty: "There are no events on your calendar today.",
  };
}

function clockLabel(value: string, timeZone: string): string {
  const date = parseCalendarInstant(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatCalendarEventWhen(event: CalendarAnswerEvent, timeZone: string): string {
  if (event.allDay || isDateOnlyCalendarValue(event.start)) return "All day";
  const start = clockLabel(event.start, timeZone);
  if (!event.end || isDateOnlyCalendarValue(event.end)) return start;
  const end = clockLabel(event.end, timeZone);
  return start === end ? start : `${start} – ${end}`;
}

export function eventOverlapsWindow(event: CalendarAnswerEvent, window: CalendarAskWindow, timeZone: string): boolean {
  const zone = resolveAnswerTimeZone(timeZone);
  const startMs = isDateOnlyCalendarValue(event.start)
    ? zonedWallTime(Number(event.start.slice(0, 4)), Number(event.start.slice(5, 7)), Number(event.start.slice(8, 10)), 0, 0, 0, zone).getTime()
    : parseCalendarInstant(event.start).getTime();
  const endRaw = event.end || event.start;
  const endMs = isDateOnlyCalendarValue(endRaw)
    ? zonedWallTime(Number(endRaw.slice(0, 4)), Number(endRaw.slice(5, 7)), Number(endRaw.slice(8, 10)), 0, 0, 0, zone).getTime()
    : parseCalendarInstant(endRaw).getTime();
  if (Number.isNaN(startMs)) return false;
  const windowStart = Date.parse(window.startIso);
  const windowEnd = Date.parse(window.endIso);
  const finish = Number.isNaN(endMs) ? startMs : endMs;
  return startMs < windowEnd && finish > windowStart;
}

export function formatCalendarAgenda(
  events: CalendarAnswerEvent[],
  window: CalendarAskWindow,
  timeZone: string,
  calendarName = "Google Calendar",
): string {
  if (!events.length) {
    return window.empty.replace("your calendar", `your ${calendarName}`);
  }
  const lines = events.map((event) => `- ${formatCalendarEventWhen(event, timeZone)}  ${event.title.trim() || "Untitled"}`);
  const count = events.length === 1 ? "1 event" : `${events.length} events`;
  return `${calendarName} for ${window.label}: ${count}.\n${lines.join("\n")}`;
}

/** True when a reply promised to follow up instead of answering. */
export function looksLikeUnansweredFollowUp(text: string): boolean {
  return /\b(currently running|give it a moment|i(?:'ll| will) update you|once it completes|started fetching|still running|running in tasks|please wait)\b/i.test(text);
}
