import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { callConnector } from "../src/hermes/connector-api";
import { connectorCapability, connectorById } from "../src/shared/connectors";
import {
  calendarAskWindow,
  formatCalendarAgenda,
  resolveAnswerTimeZone,
  zonedWallTime,
} from "../src/shared/calendar-answer";
import { Companion } from "../src/main/mobile-server";
import type { ChatEvent } from "../src/shared/types";
import type { ModelAvailability } from "../src/shared/models";

const ZONE = "America/New_York";
const NOW = new Date("2026-12-26T17:00:00.000Z");

const models: ModelAvailability = {
  claude: true,
  claudeModels: ["claude-opus-5-5"],
  chatgpt: false,
  chatgptModels: [],
  grok: false,
  grokModels: [],
  nous: false,
  ollama: false,
  ollamaModels: [],
  claudeCli: true,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function ymdInZone(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return { year: read("year"), month: read("month"), day: read("day") };
}

function todayEvents(now = new Date()) {
  const today = ymdInZone(now, ZONE);
  const start = zonedWallTime(today.year, today.month, today.day, 9, 0, 0, ZONE).toISOString();
  const end = zonedWallTime(today.year, today.month, today.day, 10, 0, 0, ZONE).toISOString();
  const later = zonedWallTime(today.year, today.month, today.day, 14, 30, 0, ZONE).toISOString();
  const laterEnd = zonedWallTime(today.year, today.month, today.day, 15, 0, 0, ZONE).toISOString();
  return {
    items: [
      { id: "e1", summary: "Site walk", start: { dateTime: start }, end: { dateTime: end } },
      { id: "e2", summary: "Budget review", start: { dateTime: later }, end: { dateTime: laterEnd } },
      { id: "old", summary: "Yesterday standup", start: { dateTime: "2026-12-24T08:00:00-05:00" }, end: { dateTime: "2026-12-24T08:30:00-05:00" } },
    ],
  };
}

function cliReply(text: string) {
  return {
    code: 0,
    stdout: JSON.stringify({ type: "result", subtype: "success", result: text, session_id: "s-1", is_error: false }),
    stderr: "",
  };
}

function planFor(tool: string, action: string, input: string) {
  return JSON.stringify({ steps: [{ tool, action, input }], direct: "" });
}

async function collect(desk: ReturnType<typeof createDesk>, text: string): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of desk.streamChat("my-bot", text, [])) events.push(event);
  return events;
}

function assistantText(desk: ReturnType<typeof createDesk>): string {
  return desk.messages("my-bot").filter((message) => message.role === "assistant").map((message) => message.text).join("\n");
}

describe("calendar answers for today", () => {
  it("uses America/New_York and lists only today's events with readable times", async () => {
    expect(resolveAnswerTimeZone("America/New_York")).toBe(ZONE);
    const window = calendarAskWindow("What's on my calendar for today", NOW, ZONE);
    expect(window.startIso).toBe(zonedWallTime(2026, 12, 26, 0, 0, 0, ZONE).toISOString());
    expect(window.endIso).toBe(zonedWallTime(2026, 12, 27, 0, 0, 0, ZONE).toISOString());
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gcalendar",
      action: "list",
      input: "What's on my calendar for today",
      token: "token-value",
      timezone: ZONE,
      now: NOW,
      fetchImpl: async (url) => {
        calls.push(String(url));
        return json(todayEvents(NOW));
      },
    });
    expect(calls[0]).toContain("timeMin=");
    expect(calls[0]).toContain("timeMax=");
    expect(calls[0]).toContain(encodeURIComponent(ZONE));
    expect(text).toContain("Google Calendar for today");
    expect(text).toContain("9:00 AM");
    expect(text).toContain("Site walk");
    expect(text).toContain("2:30 PM");
    expect(text).toContain("Budget review");
    expect(text).not.toContain("Yesterday standup");
    expect(text).not.toContain("2026-12-24T08:00:00-05:00");
    expect(text).not.toContain("token-value");
  });

  it("says when today is empty and when the calendar call fails", async () => {
    const empty = await callConnector({
      connectorId: "gcalendar",
      action: "list",
      input: "What's on my calendar for today",
      token: "token-value",
      timezone: ZONE,
      now: NOW,
      fetchImpl: async () => json({ items: [] }),
    });
    expect(empty).toBe("There are no events on your Google Calendar today.");
    const failed = await callConnector({
      connectorId: "gcalendar",
      action: "list",
      input: "What's on my calendar for today",
      token: "token-value",
      timezone: ZONE,
      now: NOW,
      fetchImpl: async () => json({ error: "nope" }, 503),
    });
    expect(failed).toMatch(/did not accept|could not be reached|refused/i);
    expect(formatCalendarAgenda([], calendarAskWindow("today", NOW, ZONE), ZONE)).toContain("no events");
  });
});

describe("Elevate OS basic questions", () => {
  function deskWith(fetchImpl: typeof fetch, reply: (input: string) => string | Promise<string>) {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-answers-"));
    const tools = ["gcalendar", "gmail", "gdrive"].map((id) => connectorCapability(connectorById(id)!, true)!);
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => models,
      readKey: async () => null,
      readOpenAIKey: async () => null,
      fetchImpl,
      listConnectors: () => tools,
      readConnectorSecret: async () => "token-value",
      runCli: async (request) => cliReply(await reply(request.input)),
    });
    desk.updateSettings({ timezone: ZONE });
    return desk;
  }

  it("answers today's calendar in the chat, including empty and error results", async () => {
    const desk = deskWith(async (url) => {
      if (String(url).includes("/calendars/primary/events")) return json(todayEvents());
      return json({}, 404);
    }, (input) => {
      if (input.includes("Choose tools") || input.includes("JSON only")) return planFor("gcalendar", "list", "What's on my calendar for today");
      if (input.includes("Write the final answer")) {
        return "I've started fetching your Google Calendar information. The task is currently running. Please give it a moment.";
      }
      return "Hello.";
    });
    const events = await collect(desk, "What's on my calendar for today");
    const done = events.find((event) => event.type === "done");
    const answer = done && done.type === "done" ? done.text : "";
    expect(answer).toContain("Site walk");
    expect(answer).toContain("9:00 AM");
    expect(answer).not.toMatch(/currently running|give it a moment/i);
    expect(answer).not.toMatch(/^Google Calendar:\s*Google Calendar/i);
    expect(assistantText(desk)).toContain("Budget review");
    expect(assistantText(desk)).not.toMatch(/^Google Calendar:\s*Google Calendar/im);
    const saved = desk.messages("my-bot");
    expect(saved.some((message) => /Running in Tasks/i.test(message.text))).toBe(false);
    expect(saved.some((message) => /is working/i.test(message.text))).toBe(false);
    expect(saved.filter((message) => message.role === "tool").every((message) => !message.text.includes("Site walk"))).toBe(true);
    expect(saved.filter((message) => message.role === "assistant" && message.text.includes("Site walk"))).toHaveLength(1);

    const emptyDesk = deskWith(async () => json({ items: [] }), (input) => {
      if (input.includes("Choose tools") || input.includes("JSON only")) return planFor("gcalendar", "list", "today");
      if (input.includes("Write the final answer")) return "There are no events on your Google Calendar today.";
      return "Hello.";
    });
    await collect(emptyDesk, "What's on my calendar for today");
    expect(assistantText(emptyDesk)).toContain("no events on your Google Calendar today");

    const failDesk = deskWith(async () => json({ error: "down" }, 503), (input) => {
      if (input.includes("Choose tools") || input.includes("JSON only")) return planFor("gcalendar", "list", "today");
      if (input.includes("Write the final answer")) return "Google Calendar could not be read. The service did not accept the request.";
      return "Hello.";
    });
    await collect(failDesk, "What's on my calendar for today");
    expect(assistantText(failDesk)).toMatch(/could not|did not accept|refused/i);
  });

  it("answers inbox, Drive, and a general question in the chat", async () => {
    const desk = deskWith(async (url) => {
      const href = String(url);
      if (href.includes("/gmail/") && href.includes("/messages?")) return json({ messages: [{ id: "m1" }, { id: "m2" }] });
      if (href.includes("/messages/m1")) return json({ payload: { headers: [{ name: "Subject", value: "Lease draft" }, { name: "From", value: "alex@example.com" }] } });
      if (href.includes("/messages/m2")) return json({ payload: { headers: [{ name: "Subject", value: "Site photos" }, { name: "From", value: "sam@example.com" }] } });
      if (href.includes("/drive/")) return json({ files: [{ id: "f1", name: "Offer letter.pdf" }, { id: "f2", name: "Punch list.xlsx" }] });
      return json({}, 404);
    }, (input) => {
      const asked = input.split("User:").pop() ?? input;
      if (input.includes("Choose tools") || input.includes("JSON only")) {
        if (/drive/i.test(asked)) return planFor("gdrive", "search", "What's in my Google Drive");
        return planFor("gmail", "search", "What's in my inbox");
      }
      if (input.includes("Write the final answer")) {
        if (input.includes("Offer letter")) return "Recent Google Drive files: Offer letter.pdf, Punch list.xlsx.";
        return "Inbox: Lease draft from alex@example.com; Site photos from sam@example.com.";
      }
      if (asked.includes("2+2")) return "4.";
      return "Hello.";
    });
    await collect(desk, "What's in my inbox");
    expect(assistantText(desk)).toContain("Lease draft");
    await collect(desk, "What's in my Google Drive");
    expect(assistantText(desk)).toContain("Offer letter.pdf");
    await collect(desk, "What is 2+2?");
    expect(assistantText(desk)).toContain("4.");
  });

  it("puts a delegated task result in the chat when it finishes before or after the first reply", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-delegate-"));
    let release: (() => void) | null = null;
    let mode: "fast" | "slow" | "fail" = "fast";
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const send = (status: number, body: string) => {
        res.writeHead(status, { "content-type": "text/plain" });
        res.end(body);
      };
      if (mode === "fail") {
        send(500, "nope");
        return;
      }
      if (mode === "slow") {
        void new Promise<void>((resolve) => { release = resolve; }).then(() => {
          send(200, "The roof inspection moved to 4:00 PM.");
        });
        return;
      }
      send(200, "The roof inspection is booked for 3:00 PM.");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => models,
      readKey: async () => null,
      readOpenAIKey: async () => null,
      runCli: async (request) => {
        if (request.input.includes("Choose tools") || request.input.includes("JSON only")) {
          return cliReply(planFor("deskjob", "ask", "use deskjob"));
        }
        if (request.input.includes("Write the final answer")) {
          if (mode === "fast") await new Promise((resolve) => setTimeout(resolve, 40));
          return cliReply("I've started fetching that. The task is currently running. Please give it a moment.");
        }
        return cliReply("Hello.");
      },
    });
    const added = desk.addCapability({ name: "Deskjob", kind: "task", invoke: "http", target: `http://127.0.0.1:${port}/run` });
    expect(added.id).toBe("deskjob");

    mode = "fast";
    await collect(desk, "use deskjob");
    expect(assistantText(desk)).toContain("roof inspection is booked for 3:00 PM");
    expect(assistantText(desk)).not.toMatch(/currently running/i);

    mode = "slow";
    const slow = collect(desk, "use deskjob");
    await slow;
    expect(assistantText(desk)).toMatch(/still working|result will appear/i);
    expect(desk.liveActivity("my-bot").busy).toBe(true);
    const waitStarted = Date.now();
    while (!release && Date.now() - waitStarted < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(release).toBeTruthy();
    release?.();
    const started = Date.now();
    while (Date.now() - started < 3000 && !assistantText(desk).includes("4:00 PM")) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(assistantText(desk)).toContain("The roof inspection moved to 4:00 PM.");
    expect(desk.liveActivity("my-bot").busy).toBe(false);

    mode = "fail";
    await collect(desk, "use deskjob");
    const failStarted = Date.now();
    let failed = desk.messages("my-bot").filter((message) => message.role === "assistant" || message.role === "error").at(-1);
    while (Date.now() - failStarted < 3000 && !/could not finish|did not accept/i.test(failed?.text ?? "")) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      failed = desk.messages("my-bot").filter((message) => message.role === "assistant" || message.role === "error").at(-1);
    }
    expect(failed?.text).toMatch(/could not finish|did not accept/i);
    expect(failed?.text).not.toMatch(/currently running|give it a moment/i);

    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
});

describe("phone companion gets the same chat answer", () => {
  it("streams today's calendar answer to the Android chat API", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-phone-answer-"));
    const tools = [connectorCapability(connectorById("gcalendar")!, true)!];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: path.join(data, "missing-hermes") },
      modelAvailability: async () => models,
      readKey: async () => null,
      fetchImpl: async (url) => {
        if (String(url).includes("/calendars/primary/events")) return json(todayEvents());
        return json({}, 404);
      },
      listConnectors: () => tools,
      readConnectorSecret: async () => "token-value",
      runCli: async (request) => {
        if (request.input.includes("Choose tools") || request.input.includes("JSON only")) {
          return cliReply(planFor("gcalendar", "list", "What's on my calendar for today"));
        }
        if (request.input.includes("Write the final answer")) {
          return cliReply("I've started fetching your Google Calendar information. The task is currently running.");
        }
        return cliReply("Hello.");
      },
    });
    desk.updateSettings({ timezone: ZONE });
    const companion = new Companion({
      dataDir: data,
      staticDir: path.resolve("mobile"),
      version: "0.16.27",
      accountName: () => "Desk",
      tools: () => [],
      desk,
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    expect(port).toBeTruthy();
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    expect(token).toBeTruthy();
    const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ slug: "my-bot", text: "What's on my calendar for today" }),
    });
    const body = await response.text();
    expect(body).toContain("Site walk");
    expect(body).toContain("9:00 AM");
    expect(body).not.toMatch(/currently running/i);
    const listed = await fetch(`http://127.0.0.1:${port}/api/messages?slug=my-bot`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const payload = await listed.json() as { messages: { role: string; text: string }[] };
    expect(payload.messages.some((message) => message.role === "assistant" && message.text.includes("Budget review"))).toBe(true);
    expect(payload.messages.some((message) => /is working/i.test(message.text))).toBe(false);
    expect(payload.messages.filter((message) => message.role === "assistant" && message.text.includes("Site walk"))).toHaveLength(1);
    expect(payload.messages.some((message) => message.role === "assistant" && /^Google Calendar:\s*Google Calendar/i.test(message.text))).toBe(false);
    expect(payload.messages.filter((message) => message.role === "tool").every((message) => !message.text.includes("Site walk"))).toBe(true);
    await companion.shutdown();
  });
});
