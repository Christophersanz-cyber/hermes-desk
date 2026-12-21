import type { DeskCalendarWindow } from "../shared/desk-calendar-window";
import { defaultDeskCalendarWindow } from "../shared/desk-calendar-window";
import type { DeskCalendarEvent } from "../shared/desk-brief";

type FetchLike = typeof fetch;

async function callJson(
  url: string,
  token: string,
  fetchImpl: FetchLike,
  init: RequestInit = {},
): Promise<{ ok: boolean; body: unknown }> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  headers.set("accept", "application/json");
  const response = await fetchImpl(url, { ...init, headers });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try { body = JSON.parse(text) as unknown; } catch { body = { text: text.slice(0, 400) }; }
  }
  return { ok: response.ok, body };
}

function parseGoogleEvents(body: unknown, calendarName = "Primary"): DeskCalendarEvent[] {
  const items = ((body as { items?: Record<string, unknown>[] } | null)?.items) ?? [];
  return items.flatMap((row) => {
    const id = typeof row.id === "string" ? row.id : "";
    const title = typeof row.summary === "string" ? row.summary : "Untitled";
    const startObj = row.start as { dateTime?: string; date?: string } | undefined;
    const endObj = row.end as { dateTime?: string; date?: string } | undefined;
    const start = startObj?.dateTime ?? startObj?.date;
    const end = endObj?.dateTime ?? endObj?.date;
    if (!id || !start || !end) return [];
    const location = typeof row.location === "string" ? row.location : undefined;
    const description = typeof row.description === "string" ? row.description : undefined;
    const htmlLink = typeof row.htmlLink === "string" ? row.htmlLink : undefined;
    const hangout = row.conferenceData as { entryPoints?: { entryPointType?: string; uri?: string }[] } | undefined;
    const meetingUrl = hangout?.entryPoints?.find((entry) => entry.entryPointType === "video")?.uri
      ?? (typeof row.hangoutLink === "string" ? row.hangoutLink : undefined);
    const organizer = row.organizer as { displayName?: string; email?: string } | undefined;
    const attendees = Array.isArray(row.attendees)
      ? row.attendees.flatMap((person) => {
        const rowPerson = person as { displayName?: string; email?: string };
        const label = rowPerson.displayName || rowPerson.email;
        return label ? [label] : [];
      })
      : undefined;
    return [{
      id: `google:${id}`,
      title,
      start,
      end,
      location,
      description,
      meetingUrl,
      calendarName,
      organizer: organizer?.displayName || organizer?.email,
      attendees,
      sourceUrl: htmlLink,
      htmlLink,
      provider: "google" as const,
    }];
  });
}

function parseOutlookEvents(body: unknown, calendarName = "Outlook"): DeskCalendarEvent[] {
  const items = ((body as { value?: Record<string, unknown>[] } | null)?.value) ?? [];
  return items.flatMap((row) => {
    const id = typeof row.id === "string" ? row.id : "";
    const title = typeof row.subject === "string" ? row.subject : "Untitled";
    const startObj = row.start as { dateTime?: string; timeZone?: string } | undefined;
    const endObj = row.end as { dateTime?: string; timeZone?: string } | undefined;
    const start = startObj?.dateTime;
    const end = endObj?.dateTime;
    if (!id || !start || !end) return [];
    const location = typeof row.location === "object" && row.location && typeof (row.location as { displayName?: string }).displayName === "string"
      ? (row.location as { displayName: string }).displayName
      : undefined;
    const description = typeof row.bodyPreview === "string" ? row.bodyPreview
      : typeof (row.body as { content?: string } | undefined)?.content === "string" ? (row.body as { content: string }).content : undefined;
    const webLink = typeof row.webLink === "string" ? row.webLink : undefined;
    const meetingUrl = typeof row.onlineMeetingUrl === "string" ? row.onlineMeetingUrl : undefined;
    const organizer = row.organizer as { emailAddress?: { name?: string; address?: string } } | undefined;
    const attendees = Array.isArray(row.attendees)
      ? row.attendees.flatMap((person) => {
        const rowPerson = person as { emailAddress?: { name?: string; address?: string } };
        const label = rowPerson.emailAddress?.name || rowPerson.emailAddress?.address;
        return label ? [label] : [];
      })
      : undefined;
    return [{
      id: `outlook:${id}`,
      title,
      start,
      end,
      location,
      description,
      meetingUrl,
      calendarName,
      organizer: organizer?.emailAddress?.name || organizer?.emailAddress?.address,
      attendees,
      sourceUrl: webLink,
      htmlLink: webLink,
      provider: "outlook" as const,
    }];
  });
}

export async function fetchGoogleCalendarEvents(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  if (!token) return [];
  const timeMin = encodeURIComponent(window.startIso);
  const timeMax = encodeURIComponent(window.endIso);
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=100&singleEvents=true&orderBy=startTime&timeMin=${timeMin}&timeMax=${timeMax}`;
  const listed = await callJson(url, token, fetchImpl);
  if (!listed.ok) return [];
  return parseGoogleEvents(listed.body);
}

export async function fetchOutlookCalendarEvents(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  if (!token) return [];
  const start = encodeURIComponent(window.startIso);
  const end = encodeURIComponent(window.endIso);
  const url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${start}&endDateTime=${end}&$top=100&$orderby=start/dateTime&$select=id,subject,start,end,location,bodyPreview,body,webLink,onlineMeetingUrl,organizer,attendees`;
  const listed = await callJson(url, token, fetchImpl);
  if (!listed.ok) return [];
  return parseOutlookEvents(listed.body);
}

export async function fetchDeskCalendarEvents(
  tokenForConnector: (connectorId: "gcalendar" | "outlook-calendar") => Promise<string>,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  const [googleToken, outlookToken] = await Promise.all([
    tokenForConnector("gcalendar"),
    tokenForConnector("outlook-calendar"),
  ]);
  const [google, outlook] = await Promise.all([
    googleToken ? fetchGoogleCalendarEvents(googleToken, window, fetchImpl) : Promise.resolve([]),
    outlookToken ? fetchOutlookCalendarEvents(outlookToken, window, fetchImpl) : Promise.resolve([]),
  ]);
  return [...google, ...outlook].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}