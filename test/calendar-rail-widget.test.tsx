// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { CalendarRailWidget } from "../src/renderer/components/CalendarRailWidget";
import { listEventsForView } from "../src/renderer/components/calendar-rail-utils";
import type { DeskCalendarEvent } from "../src/shared/desk-brief";

const sampleEvents: DeskCalendarEvent[] = [{
  id: "evt-1",
  title: "Standup",
  start: "2026-12-21T15:00:00.000Z",
  end: "2026-12-21T15:30:00.000Z",
  provider: "google",
}];

describe("calendar rail widget", () => {
  it("renders Day Week Month controls and filters events for the selected day", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const anchor = new Date("2026-12-21T12:00:00.000Z");
    act(() => {
      root.render(createElement(CalendarRailWidget, {
        view: "month",
        onView: () => undefined,
        anchor,
        selected: anchor,
        onAnchor: () => undefined,
        onSelect: () => undefined,
        events: sampleEvents,
      }));
    });
    expect(host.querySelector(".calendar-rail-switch")).toBeTruthy();
    expect(host.textContent).toContain("Month");
    expect(host.textContent).toContain("Calendars");
    const dayRows = listEventsForView("day", anchor, anchor, sampleEvents);
    expect(dayRows).toHaveLength(1);
    act(() => { root.unmount(); });
  });
});