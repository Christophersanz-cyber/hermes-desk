import { describe, expect, it, vi } from "vitest";
import { monthCalendarWindow } from "../src/shared/desk-calendar-window";
import {
  fetchGoogleCalendarEvents,
  fetchOutlookCalendarEvents,
} from "../src/hermes/desk-brief-calendar";

describe("desk brief calendar window", () => {
  it("queries Google Calendar with timeMin and timeMax", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ items: [] }),
    })) as unknown as typeof fetch;
    await fetchGoogleCalendarEvents("token", window, fetchImpl);
    const url = String((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] ?? "");
    expect(url).toContain("timeMin=");
    expect(url).toContain("timeMax=");
    expect(url).toContain("singleEvents=true");
    expect(url).toContain("orderBy=startTime");
    expect(url).toContain("calendars/primary/events");
  });

  it("uses Outlook calendarView with encoded start and end", async () => {
    const window = monthCalendarWindow(new Date("2026-12-15T12:00:00.000Z"));
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ value: [] }),
    })) as unknown as typeof fetch;
    await fetchOutlookCalendarEvents("token", window, fetchImpl);
    const url = String((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] ?? "");
    expect(url).toContain("/me/calendarView?");
    expect(url).toContain("startDateTime=");
    expect(url).toContain("endDateTime=");
    expect(url).not.toContain("/me/events?");
  });
});