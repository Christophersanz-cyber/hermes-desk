import type { CalendarRailView } from "../../shared/desk-calendar-window";
import type { DeskCalendarEvent } from "../../shared/desk-brief";
import type { DeskCalendarPrefs, DeskCalendarSourceFailure, DeskCalendarSourceView } from "../../shared/desk-calendar";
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
  sources = [],
  failures = [],
  prefs,
  chooserOpen = false,
  onToggleChooser,
  onPrefs,
  onOpenConnectors,
}: {
  view: CalendarRailView;
  onView: (next: CalendarRailView) => void;
  anchor: Date;
  selected: Date;
  onAnchor: (next: Date) => void;
  onSelect: (next: Date) => void;
  events: DeskCalendarEvent[];
  sources?: DeskCalendarSourceView[];
  failures?: DeskCalendarSourceFailure[];
  prefs?: DeskCalendarPrefs;
  chooserOpen?: boolean;
  onToggleChooser?: () => void;
  onPrefs?: (next: DeskCalendarPrefs) => void;
  onOpenConnectors?: () => void;
}) {
  const today = startOfDay(new Date());
  const title = calendarRangeTitle(view, anchor, selected);
  const current = prefs ?? { hidden: [], main: sources.find((source) => source.main)?.id ?? "" };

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
      <div className="calendar-source-bar">
        <button
          type="button"
          className="text-btn calendar-source-toggle"
          aria-expanded={chooserOpen}
          aria-controls="calendar-source-chooser"
          onClick={() => onToggleChooser?.()}
        >
          Calendars
        </button>
        {onOpenConnectors && (
          <button type="button" className="text-btn" onClick={onOpenConnectors}>
            Connector settings
          </button>
        )}
      </div>
      {chooserOpen && (
        <div id="calendar-source-chooser" className="calendar-source-chooser" role="group" aria-label="Calendar sources">
          {sources.length === 0 && (
            <p className="calendar-source-empty">No calendar accounts are connected yet.</p>
          )}
          {sources.map((source) => {
            const visible = !current.hidden.includes(source.id);
            return (
              <div key={source.id} className="calendar-source-row">
                <label>
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => {
                      const hidden = visible
                        ? [...current.hidden, source.id]
                        : current.hidden.filter((id) => id !== source.id);
                      onPrefs?.({ hidden, main: current.main || source.id });
                    }}
                  />
                  <span>{source.name}</span>
                </label>
                <button
                  type="button"
                  className={current.main === source.id ? "text-btn on" : "text-btn"}
                  aria-pressed={current.main === source.id}
                  onClick={() => onPrefs?.({ hidden: current.hidden, main: source.id })}
                >
                  {current.main === source.id ? "Main" : "Make main"}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {failures.map((failure) => (
        <div key={failure.sourceId} className="calendar-source-failure" role="status">
          <strong>{failure.name}</strong>
          <p>{failure.message}</p>
          <p>{failure.nextStep}</p>
        </div>
      ))}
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
