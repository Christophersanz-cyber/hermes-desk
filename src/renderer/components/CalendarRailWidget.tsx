import type { CalendarRailView } from "../../shared/desk-calendar-window";
import type { DeskCalendarEvent } from "../../shared/desk-brief";
import {
  calendarRangeTitle,
  eventOccursOnDay,
  monthGridDays,
  sameCalendarDay,
  startOfDay,
  weekDays,
} from "./calendar-rail-utils";

const WEEK_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarRailWidget({
  view,
  onView,
  anchor,
  selected,
  onAnchor,
  onSelect,
  events,
}: {
  view: CalendarRailView;
  onView: (next: CalendarRailView) => void;
  anchor: Date;
  selected: Date;
  onAnchor: (next: Date) => void;
  onSelect: (next: Date) => void;
  events: DeskCalendarEvent[];
}) {
  const today = startOfDay(new Date());
  const title = calendarRangeTitle(view, anchor, selected);

  return (
    <div className="calendar-rail-widget" aria-label="Calendar views">
      <div className="calendar-rail-switch" role="tablist" aria-label="Calendar view">
        {(["day", "week", "month"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={view === mode}
            className={view === mode ? "on" : ""}
            onClick={() => onView(mode)}
          >
            {mode[0]!.toUpperCase() + mode.slice(1)}
          </button>
        ))}
      </div>
      <div className="calendar-rail-nav">
        <button type="button" className="text-btn" aria-label="Previous" onClick={() => {
          const next = new Date(anchor);
          if (view === "day") next.setDate(next.getDate() - 1);
          else if (view === "week") next.setDate(next.getDate() - 7);
          else next.setMonth(next.getMonth() - 1);
          onAnchor(next);
          onSelect(next);
        }}>&lt;</button>
        <button type="button" className="text-btn" onClick={() => {
          const now = new Date();
          onAnchor(now);
          onSelect(now);
        }}>Today</button>
        <button type="button" className="text-btn" aria-label="Next" onClick={() => {
          const next = new Date(anchor);
          if (view === "day") next.setDate(next.getDate() + 1);
          else if (view === "week") next.setDate(next.getDate() + 7);
          else next.setMonth(next.getMonth() + 1);
          onAnchor(next);
          onSelect(next);
        }}>&gt;</button>
        <strong className="calendar-rail-title">{title}</strong>
      </div>
      {view === "month" && (
        <div className="calendar-month-grid" role="grid" aria-label="Month view">
          {WEEK_LABELS.map((label) => <span key={label} className="calendar-dow">{label}</span>)}
          {monthGridDays(anchor).map((day) => {
            const inMonth = day.getMonth() === anchor.getMonth();
            const hasEvents = events.some((event) => eventOccursOnDay(event, day));
            const isToday = sameCalendarDay(day, today);
            const isSelected = sameCalendarDay(day, selected);
            return (
              <button
                key={day.toISOString()}
                type="button"
                className={`calendar-day${inMonth ? "" : " outside"}${isToday ? " today" : ""}${isSelected ? " selected" : ""}`}
                onClick={() => onSelect(day)}
                aria-label={day.toLocaleDateString()}
              >
                <span>{day.getDate()}</span>
                {hasEvents && <i className="calendar-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
      {view === "week" && (
        <div className="calendar-week-strip" role="list" aria-label="Week view">
          {weekDays(anchor).map((day) => {
            const hasEvents = events.some((event) => eventOccursOnDay(event, day));
            const isToday = sameCalendarDay(day, today);
            const isSelected = sameCalendarDay(day, selected);
            return (
              <button
                key={day.toISOString()}
                type="button"
                role="listitem"
                className={`calendar-week-day${isToday ? " today" : ""}${isSelected ? " selected" : ""}`}
                onClick={() => onSelect(day)}
              >
                <span className="calendar-week-label">{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                {hasEvents && <i className="calendar-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
      {view === "day" && (
        <div className="calendar-day-focus" aria-label="Day view">
          <p className="meta">{selected.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
        </div>
      )}
    </div>
  );
}