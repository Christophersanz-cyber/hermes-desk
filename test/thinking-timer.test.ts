import { mkdtempSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDesk } from "../src/hermes/service";
import { formatElapsed, formatWorked, spanMs, workedLabel } from "../src/shared/live-status";
import type { ChatEvent } from "../src/shared/types";

const PLAN = "{\"steps\":[],\"direct\":\"Done.\"}";

describe("thinking timer formatting", () => {
  it("shows a live m:ss counter and a short worked stamp", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(7_900)).toBe("0:07");
    expect(formatElapsed(72_000)).toBe("1:12");
    expect(formatElapsed(3_723_000)).toBe("1:02:03");
    expect(formatElapsed(-5)).toBe("0:00");
    expect(formatWorked(34_000)).toBe("34s");
    expect(formatWorked(72_000)).toBe("1m 12s");
    expect(formatWorked(120_000)).toBe("2m");
    expect(formatWorked(3_900_000)).toBe("1h 5m");
  });

  it("only uses real timestamps", () => {
    expect(spanMs("2026-11-29T17:00:00.000Z", "2026-11-29T17:01:12.000Z")).toBe(72_000);
    expect(spanMs("2026-11-29T17:00:00.000Z", Date.parse("2026-11-29T17:00:34.000Z"))).toBe(34_000);
    expect(spanMs(null, "2026-11-29T17:00:00.000Z")).toBeNull();
    expect(spanMs("garbage", Date.now())).toBeNull();
    expect(workedLabel({ startedAt: "2026-11-29T17:00:00.000Z", finishedAt: "2026-11-29T17:00:34.000Z" })).toBe("Worked for 34s");
    expect(workedLabel(undefined)).toBeNull();
    expect(workedLabel({ startedAt: "", finishedAt: "2026-11-29T17:00:34.000Z" })).toBeNull();
  });
});

function claudeDesk(dataDir: string, onRun?: () => void) {
  return createDesk({
    dataDir,
    env: { HERMES_HOME: path.join(dataDir, "missing-hermes") },
    modelAvailability: async () => ({ claude: true, claudeModels: ["claude-opus-5-5"], chatgpt: false, chatgptModels: [], grok: false, grokModels: [], nous: false, ollama: false, ollamaModels: [] }),
    readKey: async () => null,
    readOpenAIKey: async () => null,
    runCli: async () => {
      onRun?.();
      await new Promise((resolve) => setTimeout(resolve, 30));
      const stdout = JSON.stringify({ type: "result", subtype: "success", result: PLAN, session_id: "s-1", is_error: false });
      return { code: 0, stdout, stderr: "" };
    },
  });
}

describe("worked stamp persistence", () => {
  it("streams the real start, stamps the finished reply, and keeps it after a reload", async () => {
    const data = mkdtempSync(path.join(tmpdir(), "mybot-timer-"));
    let liveStart: string | null | undefined;
    const desk = claudeDesk(data, () => { liveStart = desk.liveActivity("my-bot").startedAt; });
    const events: ChatEvent[] = [];
    for await (const event of desk.streamChat("my-bot", "Run the tests", [])) events.push(event);
    const start = events.find((event) => event.type === "start") as { startedAt: string } | undefined;
    const done = events.find((event) => event.type === "done") as Extract<ChatEvent, { type: "done" }> | undefined;
    expect(start).toBeTruthy();
    expect(events.findIndex((event) => event.type === "start")).toBeLessThan(events.findIndex((event) => event.type === "done"));
    const user = desk.messages("my-bot").find((message) => message.role === "user");
    // The start is the moment the request was saved on this computer, not a phone clock.
    expect(start?.startedAt).toBe(user?.createdAt);
    expect(liveStart).toBe(user?.createdAt);
    expect(done?.worked?.startedAt).toBe(user?.createdAt);
    expect(spanMs(done?.worked?.startedAt, done?.worked?.finishedAt)).toBeGreaterThanOrEqual(25);
    const reply = desk.messages("my-bot").filter((message) => message.role === "assistant").at(-1);
    expect(reply?.worked).toEqual(done?.worked);
    expect(desk.liveActivity("my-bot").startedAt).toBeNull();
    // Reload from disk: the stamp is still there.
    const again = claudeDesk(data);
    const reloaded = again.messages("my-bot").filter((message) => message.role === "assistant").at(-1);
    expect(reloaded?.worked).toEqual(done?.worked);
    expect(workedLabel(reloaded?.worked)).toMatch(/^Worked for \d+s$/);
  });
});

describe("phone leaving mid-reply", () => {
  it("does not stop the run on the laptop, and the reply still finishes", async () => {
    const { Companion } = await import("../src/main/mobile-server");
    const { DEFAULT_MODEL_CHOICE } = await import("../src/shared/models");
    const dir = mkdtempSync(path.join(tmpdir(), "mybot-bg-"));
    let stops = 0;
    let finished = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const worked = { startedAt: "2026-11-29T17:00:00.000Z", finishedAt: "2026-11-29T17:00:34.000Z" };
    const companion = new Companion({
      dataDir: dir,
      staticDir: path.resolve("mobile"),
      version: "0.10.2",
      accountName: () => "C",
      tools: () => [],
      desk: {
        listBots: () => [{ slug: "front-desk", displayName: "Front desk", title: "", avatar: "F", pinned: true, hidden: false, preview: "", protected: false, unread: 0 }],
        messages: () => [{ id: "a1", role: "assistant" as const, text: "ok", createdAt: worked.finishedAt, model: null, parentId: "u1", attachments: [], worked }],
        markRead: () => undefined,
        streamChat: async function* () {
          yield { type: "start" as const, startedAt: worked.startedAt };
          yield { type: "activity" as const, text: "Searching mail…" };
          await gate;
          yield { type: "delta" as const, text: "still going" };
          finished = true;
          yield { type: "done" as const, text: "ok", worked };
        },
        stop: () => { stops += 1; },
        liveActivity: () => ({ busy: !finished, text: "Searching mail…", startedAt: worked.startedAt }),
        answerApproval: () => false,
        skills: () => ({ skills: [], configError: null, protected: false }),
        readSkill: () => ({ text: "", binary: false }),
        saveSkill: () => ({ ok: true, errors: [], backups: [] }),
        saveHelper: () => ({ ok: true, errors: [], backups: [] }),
        chatModel: () => DEFAULT_MODEL_CHOICE,
        setChatModel: (_slug: string, choice: typeof DEFAULT_MODEL_CHOICE) => choice,
        modelCatalog: () => [],
      } as never,
    });
    await companion.setEnabled(true);
    const port = companion.status().port;
    await companion.openPairing(`http://127.0.0.1:${port}/`);
    const code = new URL(companion.status().pairingUrl ?? "").searchParams.get("pair") ?? "";
    const pair = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const token = String((await pair.json() as { token?: string }).token ?? "");
    const auth = { authorization: `Bearer ${token}` };

    // The phone sends, reads the first events, then disappears (app switched, socket dropped).
    const firstChunk = await new Promise<string>((resolve, reject) => {
      const body = JSON.stringify({ slug: "front-desk", text: "Any invoices?" });
      const req = http.request({ host: "127.0.0.1", port, path: "/api/chat", method: "POST", headers: { ...auth, "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (res) => {
        let seen = "";
        res.on("data", (chunk: Buffer) => {
          seen += chunk.toString();
          if (seen.includes("event: activity")) { req.destroy(); resolve(seen); }
        });
      });
      req.on("error", () => undefined);
      req.on("close", () => undefined);
      setTimeout(() => reject(new Error("no events")), 3_000);
      req.end(body);
    });
    expect(firstChunk).toContain("\"startedAt\":\"2026-11-29T17:00:00.000Z\"");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stops).toBe(0);
    release();
    for (let i = 0; i < 50 && !finished; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(finished).toBe(true);
    expect(stops).toBe(0);

    // Coming back, the phone catches up: idle activity and the saved reply with its stamp.
    const live = await (await fetch(`http://127.0.0.1:${port}/api/activity?slug=front-desk`, { headers: auth })).json();
    expect(live).toEqual({ busy: false, text: "", startedAt: null });
    const history = await (await fetch(`http://127.0.0.1:${port}/api/messages?slug=front-desk`, { headers: auth })).json() as { messages: { worked?: unknown }[] };
    expect(history.messages.at(-1)?.worked).toEqual(worked);
    await companion.shutdown();
  });

  it("still stops the run when the phone presses Stop", async () => {
    const source = (await import("node:fs")).readFileSync(path.resolve("src/main/mobile-server.ts"), "utf8");
    expect(source).toMatch(/\/api\/stop[\s\S]{0,400}desk\.stop\(/);
  });
});
