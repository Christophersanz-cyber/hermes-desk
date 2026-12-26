import { connectorById } from "../shared/connectors";
import { endpointAllowed } from "../shared/registry";
import { defaultDeskCalendarWindow } from "../shared/desk-calendar-window";
import {
  calendarAskWindow,
  eventOverlapsWindow,
  formatCalendarAgenda,
  resolveAnswerTimeZone,
  type CalendarAnswerEvent,
} from "../shared/calendar-answer";
import {
  calendarReadTestSummary,
  fetchGoogleCalendarResult,
  fetchOutlookCalendarResult,
} from "./desk-brief-calendar";

type FetchLike = typeof fetch;

export type ConnectorFields = Record<string, string>;

export function connectorFields(input: string): ConnectorFields {
  const fields: ConnectorFields = {};
  const rest: string[] = [];
  for (const line of input.split("\n")) {
    const match = /^(query|id|to|subject|body|folder|from|name|path|owner|repo|title|start|end|text)\s*[:=]\s*(.*)$/i.exec(line.trim());
    if (match) fields[match[1].toLowerCase()] = match[2].trim();
    else if (line.trim()) rest.push(line.trim());
  }
  if (!fields.query && rest.length) fields.query = rest.join(" ").slice(0, 500);
  return fields;
}

function rawMail(to: string, subject: string, body: string): string {
  const text = `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`;
  return Buffer.from(text).toString("base64url");
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { text: text.slice(0, 400) };
  }
}

async function callJson(url: string, token: string, fetchImpl: FetchLike, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: unknown }> {
  if (!endpointAllowed(url)) return { ok: false, status: 0, body: null };
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  headers.set("accept", "application/json");
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetchImpl(url, { ...init, headers });
  const body = await readBody(response);
  return { ok: response.ok, status: response.status, body };
}

type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[]; headers?: { name?: string; value?: string }[] };

function decodeBase64Url(data: string): string {
  try {
    return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  } catch {
    return "";
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function extractGmailBody(part: GmailPart | undefined): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) {
    const text = decodeBase64Url(part.body.data).trim();
    if (text) return text;
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      if (child.mimeType === "text/plain" && child.body?.data) {
        const text = decodeBase64Url(child.body.data).trim();
        if (text) return text;
      }
    }
    for (const child of part.parts) {
      const nested = extractGmailBody(child);
      if (nested) return nested;
    }
  }
  if (part.mimeType === "text/html" && part.body?.data) {
    return stripHtml(decodeBase64Url(part.body.data));
  }
  if (part.body?.data) return decodeBase64Url(part.body.data).trim();
  return "";
}

function splitRecipients(raw: string): { emailAddress: { address: string } }[] {
  return raw
    .split(/[;,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((address) => ({ emailAddress: { address } }));
}

function formatFreeBusy(
  startIso: string,
  endIso: string,
  busyItems: { start: string; end: string; subject?: string }[],
): string {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const valid = busyItems
    .map((item) => ({ ...item, s: Date.parse(item.start), e: Date.parse(item.end) }))
    .filter((item) => !Number.isNaN(item.s) && !Number.isNaN(item.e) && item.e > item.s)
    .sort((a, b) => a.s - b.s);
  if (!valid.length) return "That window is free.";
  const merged: { s: number; e: number }[] = [];
  for (const item of valid) {
    const prev = merged[merged.length - 1];
    if (prev && item.s <= prev.e) prev.e = Math.max(prev.e, item.e);
    else merged.push({ s: item.s, e: item.e });
  }
  const freeSlots: string[] = [];
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
    let cursor = startMs;
    for (const block of merged) {
      const clippedStart = Math.max(startMs, block.s);
      const clippedEnd = Math.min(endMs, block.e);
      if (clippedStart > cursor) {
        freeSlots.push(`${new Date(cursor).toISOString()} to ${new Date(clippedStart).toISOString()}`);
      }
      if (clippedEnd > cursor) cursor = clippedEnd;
    }
    if (cursor < endMs) {
      freeSlots.push(`${new Date(cursor).toISOString()} to ${new Date(endMs).toISOString()}`);
    }
  }
  const busySummary = valid.slice(0, 6).map((b) => `${b.start}–${b.end}${b.subject ? ` (${b.subject})` : ""}`).join("; ");
  const freePart = freeSlots.length ? ` Free: ${freeSlots.slice(0, 6).join("; ")}.` : " No open slots in that window.";
  return `${valid.length} busy block(s): ${busySummary}.${freePart}`;
}

async function downloadFileSummary(url: string, token: string, fetchImpl: FetchLike): Promise<{ ok: boolean; status: number; summary: string }> {
  if (!endpointAllowed(url)) return { ok: false, status: 0, summary: "" };
  const response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) return { ok: false, status: response.status, summary: "" };
  const contentType = (response.headers?.get?.("content-type") ?? "").toLowerCase();
  const disp = response.headers?.get?.("content-disposition") ?? "";
  const nameMatch = /filename\*?=(?:UTF-8''|")?([^";\r\n"]+)/i.exec(disp);
  const fileName = nameMatch?.[1] ? decodeURIComponent(nameMatch[1].trim()) : "";
  const isText = /^(text\/|application\/(json|xml|csv|javascript|x-yaml|yaml))/.test(contentType) || contentType === "";
  const bytes = typeof response.arrayBuffer === "function"
    ? Buffer.from(await response.arrayBuffer())
    : Buffer.from(await response.text(), "utf8");
  const hasBinaryNul = bytes.subarray(0, Math.min(bytes.length, 4096)).includes(0);
  if (isText && !hasBinaryNul) {
    const text = bytes.toString("utf8").trim();
    if (!text) return { ok: true, status: response.status, summary: "Downloaded an empty file." };
    const capped = text.length > 4000 ? `${text.slice(0, 3997)}...` : text;
    return { ok: true, status: response.status, summary: capped };
  }
  const kind = contentType.split(";")[0] || "application/octet-stream";
  const label = fileName ? ` "${fileName}"` : "";
  return {
    ok: true,
    status: response.status,
    summary: `Downloaded binary file${label} (${kind}, ${bytes.length.toLocaleString("en-US")} bytes). Binary contents are not truncated to plain text.`,
  };
}

function failed(status: number): string {
  if (status === 401 || status === 403) return "The service refused the sign-in. Connect the account again.";
  return "The service did not accept the request.";
}

function textOf(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const row = value as { text?: unknown; snippet?: unknown; name?: unknown; subject?: unknown };
  if (typeof row.subject === "string") return row.subject;
  if (typeof row.name === "string") return row.name;
  if (typeof row.snippet === "string") return row.snippet;
  if (typeof row.text === "string") return row.text;
  return "";
}

function inboxAsk(query: string): boolean {
  const text = query.trim();
  if (!text) return true;
  if (/\b(from:|subject:|label:|in:)\b/i.test(text)) return false;
  return /\b(inbox|new mail|unread|any mail|my mail|e-?mails?|mailbox)\b/i.test(text);
}

async function gmail(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  const base = "https://gmail.googleapis.com/gmail/v1/users/me";
  if (action === "test" || action === "search") {
    const raw = fields.query || "";
    const query = encodeURIComponent(inboxAsk(raw) ? "in:inbox" : raw);
    const limit = action === "test" ? 1 : 5;
    const listed = await callJson(`${base}/messages?maxResults=${limit}&q=${query}`, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const messages = (listed.body as { messages?: { id?: string }[] } | null)?.messages ?? [];
    if (!messages.length) return inboxAsk(raw) ? "There are no messages in the inbox." : "No messages matched.";
    if (action === "search" && messages.length > 1) {
      const lines: string[] = [];
      for (const row of messages.slice(0, 5)) {
        if (!row.id) continue;
        const one = await callJson(`${base}/messages/${row.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, token, fetchImpl);
        if (!one.ok) continue;
        const headers = ((one.body as { payload?: { headers?: { name?: string; value?: string }[] } } | null)?.payload?.headers) ?? [];
        const subject = headers.find((item) => item.name === "Subject")?.value || "No subject";
        const from = headers.find((item) => item.name === "From")?.value || "";
        lines.push(`- ${subject}${from ? ` from ${from}` : ""}`);
      }
      if (lines.length) return `${inboxAsk(raw) ? "Inbox" : "Mail"} (${lines.length}):\n${lines.join("\n")}`;
    }
    const id = messages[0]?.id || "";
    const one = id ? await callJson(`${base}/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, token, fetchImpl) : listed;
    const headers = ((one.body as { payload?: { headers?: { name?: string; value?: string }[] } } | null)?.payload?.headers) ?? [];
    const subject = headers.find((item) => item.name === "Subject")?.value || "No subject";
    const from = headers.find((item) => item.name === "From")?.value || "";
    return `Found ${messages.length} message(s). ${subject}${from ? ` from ${from}` : ""}. id=${id}`;
  }
  if (action === "read") {
    const id = fields.id || fields.query;
    if (!id) return "Name the thread id.";
    let one = await callJson(`${base}/threads/${encodeURIComponent(id)}?format=full`, token, fetchImpl);
    let messages: { snippet?: string; payload?: GmailPart }[] = [];
    if (one.ok) {
      messages = ((one.body as { messages?: { snippet?: string; payload?: GmailPart }[] } | null)?.messages) ?? [];
    } else if (one.status === 404) {
      one = await callJson(`${base}/messages/${encodeURIComponent(id)}?format=full`, token, fetchImpl);
      if (one.ok && one.body) messages = [one.body as { snippet?: string; payload?: GmailPart }];
    }
    if (!one.ok) return failed(one.status);
    if (!messages.length) {
      const subject = textOf((one.body as { snippet?: string } | null)) || "Thread";
      return `${subject}. 0 message(s) in the thread.`;
    }
    const latest = messages[messages.length - 1];
    const headers = latest?.payload?.headers ?? messages[0]?.payload?.headers ?? [];
    const subject = headers.find((h) => h.name?.toLowerCase() === "subject")?.value || textOf(one.body) || "Thread";
    const from = headers.find((h) => h.name?.toLowerCase() === "from")?.value || "";
    const date = headers.find((h) => h.name?.toLowerCase() === "date")?.value || "";
    const body = extractGmailBody(latest?.payload) || latest?.snippet || "";
    const head = `${subject}${from ? ` from ${from}` : ""}${date ? ` (${date})` : ""} (${messages.length} message(s)).`;
    return body ? `${head}\n\n${body.slice(0, 3500)}` : head;
  }
  if (action === "labels") {
    const listed = await callJson(`${base}/labels`, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const labels = ((listed.body as { labels?: { id?: string; name?: string }[] } | null)?.labels ?? []);
    const wanted = fields.folder || fields.name || "";
    if (fields.id && wanted) {
      const match = labels.find((item) => item.name?.toLowerCase() === wanted.toLowerCase());
      if (!match?.id) return "That label is not on this account.";
      const saved = await callJson(`${base}/messages/${encodeURIComponent(fields.id)}/modify`, token, fetchImpl, {
        method: "POST",
        body: JSON.stringify({ addLabelIds: [match.id] }),
      });
      if (!saved.ok) return failed(saved.status);
      return `Added the label ${match.name}.`;
    }
    const names = labels.map((item) => item.name).filter(Boolean);
    return names.length ? `Labels: ${names.slice(0, 12).join(", ")}.` : "No labels.";
  }
  if (action === "draft" || action === "send") {
    const to = fields.to || "";
    const subject = fields.subject || fields.query || "Note";
    const body = fields.body || fields.query || "";
    if (!to) return "Add a To address.";
    const raw = rawMail(to, subject, body);
    const path = action === "send" ? `${base}/messages/send` : `${base}/drafts`;
    const payload = action === "send" ? { raw } : { message: { raw } };
    const saved = await callJson(path, token, fetchImpl, { method: "POST", body: JSON.stringify(payload) });
    if (!saved.ok) return failed(saved.status);
    return action === "send" ? "Sent the message." : "Saved a draft.";
  }
  return "That Gmail action is not available.";
}

type CalendarCall = { timeZone: string; now: Date; question: string };

async function gcalendar(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike, call: CalendarCall): Promise<string> {
  const base = "https://www.googleapis.com/calendar/v3";
  if (action === "test") {
    const result = await fetchGoogleCalendarResult(token, defaultDeskCalendarWindow(), fetchImpl);
    return calendarReadTestSummary("gcalendar", result);
  }
  if (action === "list" || action === "search" || action === "ask") {
    const window = calendarAskWindow(call.question || fields.query || "", call.now, call.timeZone);
    const listed = await callJson(
      `${base}/calendars/primary/events?maxResults=50&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(window.startIso)}&timeMax=${encodeURIComponent(window.endIso)}&timeZone=${encodeURIComponent(call.timeZone)}`,
      token,
      fetchImpl,
    );
    if (!listed.ok) return failed(listed.status);
    const items = ((listed.body as { items?: { summary?: string; status?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }[] } | null)?.items) ?? [];
    const events: CalendarAnswerEvent[] = items.flatMap((item) => {
      if (item.status === "cancelled") return [];
      const start = item.start?.dateTime || item.start?.date || "";
      if (!start) return [];
      return [{
        title: item.summary || "Untitled",
        start,
        end: item.end?.dateTime || item.end?.date,
        allDay: Boolean(item.start?.date && !item.start?.dateTime),
      }];
    }).filter((event) => eventOverlapsWindow(event, window, call.timeZone));
    return formatCalendarAgenda(events, window, call.timeZone, "Google Calendar");
  }
  if (action === "free") {
    const start = fields.start || new Date().toISOString();
    const end = fields.end || new Date(Date.now() + 86_400_000).toISOString();
    const result = await callJson(`${base}/freeBusy`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({ timeMin: start, timeMax: end, items: [{ id: "primary" }] }),
    });
    if (!result.ok) return failed(result.status);
    const busy = ((result.body as { calendars?: { primary?: { busy?: unknown[] } } } | null)?.calendars?.primary?.busy) ?? [];
    return busy.length ? `${busy.length} busy block(s) in that window.` : "That window is free.";
  }
  if (action === "create" || action === "send") {
    const start = fields.start || new Date(Date.now() + 3_600_000).toISOString();
    const end = fields.end || new Date(Date.now() + 7_200_000).toISOString();
    const created = await callJson(`${base}/calendars/primary/events`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({ summary: fields.title || fields.query || "Event", start: { dateTime: start }, end: { dateTime: end } }),
    });
    if (!created.ok) return failed(created.status);
    return "Created the event.";
  }
  return "That calendar action is not available.";
}

function recentDriveAsk(query: string): boolean {
  const text = query.trim();
  if (!text) return true;
  return /\b(what|which|list|show|any|recent|my)\b/i.test(text) && /\b(drive|files?|documents?)\b/i.test(text);
}

async function gdrive(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  const base = "https://www.googleapis.com/drive/v3";
  if (action === "test" || action === "search" || action === "ask") {
    const query = fields.query || "";
    const recent = recentDriveAsk(query);
    const q = !recent && query ? `name contains '${query.replace(/'/g, "")}'` : "";
    const order = recent ? "&orderBy=modifiedTime desc" : "";
    const listed = await callJson(`${base}/files?pageSize=8&fields=files(id,name)&q=${encodeURIComponent(q)}${order}`, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const files = ((listed.body as { files?: { id?: string; name?: string }[] } | null)?.files) ?? [];
    if (!files.length) return recent ? "There are no files in Google Drive to show." : "No files matched.";
    const names = files.slice(0, 8).map((file) => file.name).filter(Boolean);
    return recent ? `Recent Google Drive files:\n${names.map((name) => `- ${name}`).join("\n")}` : names.join(", ");
  }
  if (action === "download" || action === "read") {
    const id = fields.id || "";
    if (!id) return "Name the file id.";
    const file = await downloadFileSummary(`${base}/files/${encodeURIComponent(id)}?alt=media`, token, fetchImpl);
    if (!file.ok) return failed(file.status);
    return file.summary;
  }
  if (action === "upload") {
    const name = fields.name || "note.txt";
    const parent = fields.folder || fields.path || "";
    const boundary = "mybot";
    const meta = JSON.stringify({ name, parents: parent ? [parent] : undefined });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/plain\r\n\r\n${fields.body || fields.query || ""}\r\n--${boundary}--`;
    const saved = await callJson("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", token, fetchImpl, {
      method: "POST",
      headers: { "content-type": `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!saved.ok) return failed(saved.status);
    return `Uploaded ${name}.`;
  }
  return "That Drive action is not available.";
}

async function outlook(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  const base = "https://graph.microsoft.com/v1.0/me";
  if (action === "test" || action === "search" || action === "ask") {
    const query = fields.query ? `&$search=${encodeURIComponent(`"${fields.query}"`)}` : "";
    const listed = await callJson(`${base}/messages?$top=5${query}`, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const items = ((listed.body as { value?: { id?: string; subject?: string }[] } | null)?.value) ?? [];
    if (!items.length) return "No messages matched.";
    return `${items.length} message(s). First: ${items[0].subject || "No subject"}. id=${items[0].id || ""}`;
  }
  if (action === "read") {
    const id = fields.id || "";
    if (!id) return "Name the message id.";
    const one = await callJson(`${base}/messages/${encodeURIComponent(id)}?$select=subject,bodyPreview`, token, fetchImpl);
    if (!one.ok) return failed(one.status);
    const row = one.body as { subject?: string; bodyPreview?: string } | null;
    return `${row?.subject || "Message"}. ${row?.bodyPreview || ""}`.slice(0, 400);
  }
  if (action === "labels") {
    const listed = await callJson(`${base}/mailFolders`, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const names = ((listed.body as { value?: { displayName?: string }[] } | null)?.value ?? []).map((item) => item.displayName).filter(Boolean);
    return names.length ? `Folders: ${names.slice(0, 12).join(", ")}.` : "No folders.";
  }
  if (action === "draft") {
    const toRecipients = fields.to ? splitRecipients(fields.to) : [];
    const saved = await callJson(`${base}/messages`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({
        subject: fields.subject || fields.query || "Note",
        body: { contentType: "Text", content: fields.body || fields.query || "" },
        toRecipients,
      }),
    });
    if (!saved.ok) return failed(saved.status);
    return "Saved a draft.";
  }
  if (action === "send") {
    const toRecipients = splitRecipients(fields.to || "");
    if (!toRecipients.length) return "Add a To address.";
    const saved = await callJson(`${base}/sendMail`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({
        message: {
          subject: fields.subject || fields.query || "Note",
          body: { contentType: "Text", content: fields.body || fields.query || "" },
          toRecipients,
        },
      }),
    });
    if (!saved.ok) return failed(saved.status);
    return "Sent the message.";
  }
  return "That Outlook action is not available.";
}

async function outlookCalendar(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike, call: CalendarCall): Promise<string> {
  const base = "https://graph.microsoft.com/v1.0/me";
  if (action === "test") {
    const result = await fetchOutlookCalendarResult(token, defaultDeskCalendarWindow(), fetchImpl);
    return calendarReadTestSummary("outlook-calendar", result);
  }
  if (action === "list" || action === "search" || action === "ask") {
    const window = calendarAskWindow(call.question || fields.query || "", call.now, call.timeZone);
    const listed = await callJson(
      `${base}/calendarView?startDateTime=${encodeURIComponent(window.startIso)}&endDateTime=${encodeURIComponent(window.endIso)}&$top=50&$orderby=start/dateTime&$select=subject,start,end,isAllDay`,
      token,
      fetchImpl,
    );
    if (!listed.ok) return failed(listed.status);
    const items = ((listed.body as { value?: { subject?: string; isAllDay?: boolean; start?: { dateTime?: string }; end?: { dateTime?: string } }[] } | null)?.value) ?? [];
    const events: CalendarAnswerEvent[] = items.flatMap((item) => {
      const start = item.start?.dateTime || "";
      if (!start) return [];
      return [{ title: item.subject || "Untitled", start, end: item.end?.dateTime, allDay: item.isAllDay === true }];
    }).filter((event) => eventOverlapsWindow(event, window, call.timeZone));
    return formatCalendarAgenda(events, window, call.timeZone, "Outlook Calendar");
  }
  if (action === "free") {
    const start = fields.start || new Date().toISOString();
    const end = fields.end || new Date(Date.now() + 86_400_000).toISOString();
    const result = await callJson(`${base}/calendar/getSchedule`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({ schedules: [fields.to || "me"], startTime: { dateTime: start, timeZone: "UTC" }, endTime: { dateTime: end, timeZone: "UTC" } }),
    });
    if (!result.ok) return failed(result.status);
    type ScheduleItem = { status?: string; subject?: string; start?: { dateTime?: string }; end?: { dateTime?: string } };
    const schedules = ((result.body as { value?: { scheduleItems?: ScheduleItem[] }[] } | null)?.value) ?? [];
    const busyItems = schedules
      .flatMap((entry) => entry.scheduleItems ?? [])
      .filter((item) => item.status !== "free" && item.start?.dateTime && item.end?.dateTime)
      .map((item) => ({ start: item.start!.dateTime!, end: item.end!.dateTime!, subject: item.subject }));
    return formatFreeBusy(start, end, busyItems);
  }
  if (action === "create" || action === "send") {
    const start = fields.start || new Date(Date.now() + 3_600_000).toISOString();
    const end = fields.end || new Date(Date.now() + 7_200_000).toISOString();
    const created = await callJson(`${base}/events`, token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({
        subject: fields.title || fields.query || "Event",
        start: { dateTime: start, timeZone: "UTC" },
        end: { dateTime: end, timeZone: "UTC" },
      }),
    });
    if (!created.ok) return failed(created.status);
    return "Created the event.";
  }
  return "That calendar action is not available.";
}

async function onedrive(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  const base = "https://graph.microsoft.com/v1.0/me/drive";
  if (action === "test" || action === "search" || action === "ask") {
    const path = fields.query ? `${base}/root/search(q='${encodeURIComponent(fields.query)}')?$top=5` : `${base}/root/children?$top=5`;
    const listed = await callJson(path, token, fetchImpl);
    if (!listed.ok) return failed(listed.status);
    const items = ((listed.body as { value?: { name?: string }[] } | null)?.value) ?? [];
    if (!items.length) return "No files matched.";
    return items.slice(0, 5).map((item) => item.name).filter(Boolean).join(", ");
  }
  if (action === "download" || action === "read") {
    const id = fields.id || "";
    if (!id) return "Name the file id.";
    const file = await downloadFileSummary(`${base}/items/${encodeURIComponent(id)}/content`, token, fetchImpl);
    if (!file.ok) return failed(file.status);
    return file.summary;
  }
  if (action === "upload") {
    const folder = (fields.folder || "My Bot").replace(/[^A-Za-z0-9 _.-]/g, "");
    const name = (fields.name || "note.txt").replace(/[^A-Za-z0-9._-]/g, "");
    const saved = await callJson(`${base}/root:/${encodeURIComponent(folder)}/${encodeURIComponent(name)}:/content`, token, fetchImpl, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: fields.body || fields.query || "",
    });
    if (!saved.ok) return failed(saved.status);
    return `Uploaded ${name}.`;
  }
  return "That OneDrive action is not available.";
}

async function github(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "My-Bot" };
  const get = async (url: string) => {
    const response = await fetchImpl(url, { headers });
    const body = await readBody(response);
    return { ok: response.ok, status: response.status, body };
  };
  if (action === "test" || action === "repos" || action === "ask" || action === "search") {
    const listed = await get("https://api.github.com/user/repos?per_page=5&sort=updated");
    if (!listed.ok) return failed(listed.status);
    const names = (Array.isArray(listed.body) ? listed.body : []).map((item) => (item as { full_name?: string }).full_name).filter(Boolean);
    return names.length ? `Repositories: ${names.join(", ")}.` : "No repositories.";
  }
  const owner = fields.owner || "";
  const repo = fields.repo || "";
  if (!owner || !repo) return "Name the owner and repo.";
  const kind = action === "pulls" ? "pulls" : "issues";
  const listed = await get(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${kind}?per_page=5`);
  if (!listed.ok) return failed(listed.status);
  const titles = (Array.isArray(listed.body) ? listed.body : []).map((item) => (item as { title?: string }).title).filter(Boolean);
  return titles.length ? titles.join(", ") : `No ${kind}.`;
}

async function vercel(action: string, token: string, fetchImpl: FetchLike): Promise<string> {
  const path = action === "deployments" ? "/v6/deployments?limit=5" : "/v9/projects?limit=5";
  if (action === "deploy") return "This connection lists projects and deployments. It does not start a deployment.";
  if (action === "test") {
    const user = await callJson("https://api.vercel.com/v2/user", token, fetchImpl);
    if (!user.ok) return failed(user.status);
    const name = (user.body as { user?: { username?: string } } | null)?.user?.username || "the account";
    return `Signed in on Vercel as ${name}.`;
  }
  const listed = await callJson(`https://api.vercel.com${path}`, token, fetchImpl);
  if (!listed.ok) return failed(listed.status);
  const projects = ((listed.body as { projects?: { name?: string }[]; deployments?: { name?: string }[] } | null)?.projects
    ?? (listed.body as { deployments?: { name?: string }[] } | null)?.deployments
    ?? []);
  const names = projects.map((item) => item.name).filter(Boolean);
  return names.length ? names.slice(0, 5).join(", ") : "Nothing was listed.";
}

async function supabase(token: string, fetchImpl: FetchLike): Promise<string> {
  const listed = await callJson("https://api.supabase.com/v1/projects", token, fetchImpl);
  if (!listed.ok) return failed(listed.status);
  const names = (Array.isArray(listed.body) ? listed.body : []).map((item) => (item as { name?: string }).name).filter(Boolean);
  return names.length ? `Projects: ${names.slice(0, 8).join(", ")}.` : "No projects.";
}

async function resend(action: string, fields: ConnectorFields, token: string, fetchImpl: FetchLike): Promise<string> {
  if (action === "send") {
    const from = (fields.from || fields.folder || "").trim();
    if (!from || /onboarding@resend\.dev/i.test(from)) {
      return "Resend needs a From address on a domain you verified. Nothing was sent.";
    }
    const saved = await callJson("https://api.resend.com/emails", token, fetchImpl, {
      method: "POST",
      body: JSON.stringify({
        from,
        to: fields.to,
        subject: fields.subject || fields.query || "Note",
        text: fields.body || fields.query || "",
      }),
    });
    if (!saved.ok) return failed(saved.status);
    return "Sent the message.";
  }
  const listed = await callJson("https://api.resend.com/domains", token, fetchImpl);
  if (!listed.ok) return failed(listed.status);
  const names = ((listed.body as { data?: { name?: string }[] } | null)?.data ?? []).map((item) => item.name).filter(Boolean);
  return names.length ? `Domains: ${names.join(", ")}.` : "No domains.";
}

export async function callConnector(options: {
  connectorId: string;
  action: string;
  input: string;
  token: string;
  fetchImpl?: FetchLike;
  timezone?: string;
  now?: Date;
}): Promise<string> {
  const token = options.token.trim();
  if (!token) return "Connect that account in Settings, on the Connectors page.";
  const def = connectorById(options.connectorId);
  if (!def) return "That connector is not available.";
  const fetchImpl = options.fetchImpl ?? fetch;
  const fields = connectorFields(options.input);
  const action = options.action.trim().toLowerCase() || "test";
  const call: CalendarCall = {
    timeZone: resolveAnswerTimeZone(options.timezone),
    now: options.now ?? new Date(),
    question: options.input,
  };
  try {
    if (def.id === "gmail") return await gmail(action, fields, token, fetchImpl);
    if (def.id === "gcalendar") return await gcalendar(action, fields, token, fetchImpl, call);
    if (def.id === "gdrive") return await gdrive(action, fields, token, fetchImpl);
    if (def.id === "outlook") return await outlook(action, fields, token, fetchImpl);
    if (def.id === "outlook-calendar") return await outlookCalendar(action, fields, token, fetchImpl, call);
    if (def.id === "onedrive") return await onedrive(action, fields, token, fetchImpl);
    if (def.id === "github") return await github(action, fields, token, fetchImpl);
    if (def.id === "vercel") return await vercel(action, token, fetchImpl);
    if (def.id === "supabase") return await supabase(token, fetchImpl);
    if (def.id === "resend") return await resend(action, fields, token, fetchImpl);
    return "That connector is not available.";
  } catch {
    return "The service could not be reached.";
  }
}
