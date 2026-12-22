import type { DeskCalendarWindow } from "../shared/desk-calendar-window";
import { defaultDeskCalendarWindow } from "../shared/desk-calendar-window";
import type { DeskCalendarEvent } from "../shared/desk-brief";
import {
  calendarFailureCopy,
  calendarSourceTitle,
  classifyCalendarHttpFailure,
  classifyCalendarThrownFailure,
  parseCalendarInstant,
  resolveCalendarPrefs,
  type DeskCalendarAccount,
  type DeskCalendarConnectorId,
  type DeskCalendarFailureKind,
  type DeskCalendarPrefs,
  type DeskCalendarRailSnapshot,
  type DeskCalendarSourceFailure,
  type DeskCalendarSourceView,
} from "../shared/desk-calendar";

const GOOGLE_PAGE_SIZE = 250;
const GOOGLE_MAX_PAGES = 10;
const OUTLOOK_PAGE_SIZE = 100;
const OUTLOOK_MAX_PAGES = 10;

type FetchLike = typeof fetch;

export type CalendarFetchResult = {
  events: DeskCalendarEvent[];
  failure: DeskCalendarFailureKind | null;
};

async function callJson(
  url: string,
  token: string,
  fetchImpl: FetchLike,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  headers.set("accept", "application/json");
  const response = await fetchImpl(url, { ...init, headers });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try { body = JSON.parse(text) as unknown; } catch { body = null; }
  }
  return { ok: response.ok, status: response.status, body };
}

function parseGoogleEvents(body: unknown, calendarName = "Primary", sourceId = "gcalendar"): DeskCalendarEvent[] {
  const items = ((body as { items?: Record<string, unknown>[] } | null)?.items) ?? [];
  return items.flatMap((row) => {
    if (row.status === "cancelled") return [];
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
      id: `google:${sourceId}:${id}`,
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
      sourceId,
    }];
  });
}

function parseOutlookEvents(body: unknown, calendarName = "Outlook", sourceId = "outlook-calendar"): DeskCalendarEvent[] {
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
      id: `outlook:${sourceId}:${id}`,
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
      sourceId,
    }];
  });
}

export async function fetchGoogleCalendarResult(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
  calendarName = "Primary",
  sourceId = "gcalendar",
): Promise<CalendarFetchResult> {
  if (!token) return { events: [], failure: "sign-in" };
  const events: DeskCalendarEvent[] = [];
  const seen = new Set<string>();
  let pageToken = "";
  try {
    for (let page = 0; page < GOOGLE_MAX_PAGES; page += 1) {
      const params = new URLSearchParams({
        maxResults: String(GOOGLE_PAGE_SIZE),
        singleEvents: "true",
        orderBy: "startTime",
        timeMin: window.startIso,
        timeMax: window.endIso,
      });
      if (pageToken) params.set("pageToken", pageToken);
      const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`;
      const listed = await callJson(url, token, fetchImpl);
      if (!listed.ok) {
        return { events, failure: classifyCalendarHttpFailure("gcalendar", listed.status, listed.body) };
      }
      for (const event of parseGoogleEvents(listed.body, calendarName, sourceId)) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        events.push(event);
      }
      const next = (listed.body as { nextPageToken?: unknown } | null)?.nextPageToken;
      if (typeof next !== "string" || !next) return { events, failure: null };
      pageToken = next;
    }
    return { events, failure: null };
  } catch (error) {
    return { events: [], failure: classifyCalendarThrownFailure(error) };
  }
}

function outlookNextLink(body: unknown): string {
  const next = (body as { "@odata.nextLink"?: unknown } | null)?.["@odata.nextLink"];
  if (typeof next !== "string" || !next) return "";
  try {
    const parsed = new URL(next);
    if (parsed.protocol === "https:" && parsed.hostname === "graph.microsoft.com") return next;
  } catch {
    return "";
  }
  return "";
}

export async function fetchOutlookCalendarResult(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
  calendarName = "Outlook",
  sourceId = "outlook-calendar",
): Promise<CalendarFetchResult> {
  if (!token) return { events: [], failure: "sign-in" };
  const start = encodeURIComponent(window.startIso);
  const end = encodeURIComponent(window.endIso);
  let url = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${start}&endDateTime=${end}&$top=${OUTLOOK_PAGE_SIZE}&$orderby=start/dateTime&$select=id,subject,start,end,location,bodyPreview,body,webLink,onlineMeetingUrl,organizer,attendees`;
  const events: DeskCalendarEvent[] = [];
  const seen = new Set<string>();
  try {
    for (let page = 0; page < OUTLOOK_MAX_PAGES; page += 1) {
      const listed = await callJson(url, token, fetchImpl);
      if (!listed.ok) {
        return { events, failure: classifyCalendarHttpFailure("outlook-calendar", listed.status, listed.body) };
      }
      for (const event of parseOutlookEvents(listed.body, calendarName, sourceId)) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        events.push(event);
      }
      const next = outlookNextLink(listed.body);
      if (!next) return { events, failure: null };
      url = next;
    }
    return { events, failure: null };
  } catch (error) {
    return { events: [], failure: classifyCalendarThrownFailure(error) };
  }
}

export function calendarReadTestSummary(
  connectorId: DeskCalendarConnectorId,
  result: CalendarFetchResult,
): string {
  if (result.failure) {
    const copy = calendarFailureCopy(result.failure, connectorId);
    return `${copy.message} ${copy.nextStep}`;
  }
  const calendar = connectorId === "gcalendar" ? "primary calendar" : "calendar";
  if (!result.events.length) return `Read the ${calendar}. No events in the current calendar window.`;
  const first = result.events[0]!;
  return `Read the ${calendar}. ${result.events.length} event(s) in the current calendar window. Next: ${first.title} ${first.start}.`;
}

export async function fetchGoogleCalendarEvents(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  return (await fetchGoogleCalendarResult(token, window, fetchImpl)).events;
}

export async function fetchOutlookCalendarEvents(
  token: string,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  return (await fetchOutlookCalendarResult(token, window, fetchImpl)).events;
}

export type DeskCalendarFetchHost = {
  tokenForConnector: (connectorId: DeskCalendarConnectorId) => Promise<string>;
  listAccounts?: () => Promise<DeskCalendarAccount[]>;
  tokenForAccount?: (accountId: string) => Promise<string>;
  prefs?: DeskCalendarPrefs;
};

function sourceViews(accounts: DeskCalendarAccount[], prefs: DeskCalendarPrefs): DeskCalendarSourceView[] {
  const resolved = resolveCalendarPrefs(prefs, accounts);
  return accounts.map((account) => ({
    id: account.id,
    connectorId: account.connectorId,
    name: calendarSourceTitle(account),
    identity: account.identity,
    visible: !resolved.hidden.includes(account.id),
    main: resolved.main === account.id,
  }));
}

function failureFor(account: DeskCalendarAccount, kind: DeskCalendarFailureKind): DeskCalendarSourceFailure {
  const copy = calendarFailureCopy(kind, account.connectorId);
  return {
    sourceId: account.id,
    connectorId: account.connectorId,
    name: calendarSourceTitle(account),
    kind,
    message: copy.message,
    nextStep: copy.nextStep,
  };
}

export async function fetchDeskCalendarSnapshot(
  host: DeskCalendarFetchHost,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarRailSnapshot> {
  const accounts = host.listAccounts
    ? await host.listAccounts()
    : ([
      { id: "gcalendar", connectorId: "gcalendar" as const, label: "", identity: "", status: "connected" as const },
      { id: "outlook-calendar", connectorId: "outlook-calendar" as const, label: "", identity: "", status: "connected" as const },
    ]);
  const prefs = resolveCalendarPrefs(host.prefs ?? { hidden: [], main: "" }, accounts);
  const sources = sourceViews(accounts, prefs);
  const failures: DeskCalendarSourceFailure[] = [];
  const events: DeskCalendarEvent[] = [];

  await Promise.all(accounts.map(async (account) => {
    const visible = !prefs.hidden.includes(account.id);
    if (account.status === "needs-sign-in") {
      if (visible) failures.push(failureFor(account, "sign-in"));
      return;
    }
    const token = host.tokenForAccount
      ? await host.tokenForAccount(account.id)
      : await host.tokenForConnector(account.connectorId);
    if (!token) {
      if (visible && account.status !== "not-connected") failures.push(failureFor(account, "offline"));
      return;
    }
    const calendarName = calendarSourceTitle(account);
    const result = account.connectorId === "gcalendar"
      ? await fetchGoogleCalendarResult(token, window, fetchImpl, calendarName, account.id)
      : await fetchOutlookCalendarResult(token, window, fetchImpl, calendarName, account.id);
    if (result.failure && visible) failures.push(failureFor(account, result.failure));
    if (visible) events.push(...result.events);
  }));

  const mainId = prefs.main;
  events.sort((a, b) => {
    const delta = parseCalendarInstant(a.start).getTime() - parseCalendarInstant(b.start).getTime();
    if (delta) return delta;
    if (a.sourceId === mainId && b.sourceId !== mainId) return -1;
    if (b.sourceId === mainId && a.sourceId !== mainId) return 1;
    return 0;
  });
  failures.sort((a, b) => a.name.localeCompare(b.name));
  return { events, sources, failures, prefs };
}

export async function fetchDeskCalendarEvents(
  tokenForConnector: (connectorId: "gcalendar" | "outlook-calendar") => Promise<string>,
  window: DeskCalendarWindow = defaultDeskCalendarWindow(),
  fetchImpl: FetchLike = fetch,
): Promise<DeskCalendarEvent[]> {
  const snapshot = await fetchDeskCalendarSnapshot({ tokenForConnector }, window, fetchImpl);
  return snapshot.events;
}
