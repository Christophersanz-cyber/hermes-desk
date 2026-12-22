import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectMailRecaps,
  isSilentRecap,
  looksLikeSkillDump,
  plainMailRecap,
  summarizeFilingCsv,
  listLiveRunCsvs,
  filingLogDirs,
  listRecapFiles,
  mailCronOutputDirs,
  recapBody,
} from "../src/hermes/mail-recap";
import { createDesk } from "../src/hermes/service";
import { connectWebSocket } from "../src/hermes/gateway";
import type { Runner } from "../src/hermes/runner";
import { assertHermesArgs } from "../src/hermes/guard";
import type { ChatEvent } from "../src/shared/types";

const SKILL_DUMP = `## Review, logs, and undo (when asked to check or fix a filing)

Every pass writes a CSV under C:\\Users\\chris\\Scripts\\hermes-mail\\logs\\

- Dry-run: plan-yyyyMMdd-HHmmss.csv
- Live: run-yyyyMMdd-HHmmss.csv

If the script prints OUTLOOK_NOT_RUNNING, classic Outlook is closed.

\`\`\`
powershell -NoProfile -ExecutionPolicy Bypass -File C:\\Users\\chris\\Scripts\\hermes-mail\\outlook-file.ps1
\`\`\`

Default -Undo is a dry-run preview (UNDO_PLAN lines). Category fallback (no named rule and no usable match).
`;

const SAMPLE_CSV = `timestamp,mailbox,sender,subject,from-folder,to-folder,rule,flag,mark-read,status
2026-11-28 09:02:00,chris@live.com,Acme Inc,Invoice 12,Inbox,Pending,acme,false,true,MOVED
2026-11-28 09:02:01,chris@live.com,Bob Smith,Q4 report,Inbox,Pending,bob,false,true,MOVED
2026-11-28 09:02:02,chris@live.com,Contoso,NDA,Inbox,Pending,contoso,false,true,MOVED
2026-11-28 09:02:03,chris@live.com,Dana Lee,Receipt,Inbox,Finance,dana,false,true,MOVED
2026-11-28 09:02:04,chris@live.com,Ed Holt,Spam,Inbox,Pending,ed,false,true,MOVED
`;

const servers: WebSocketServer[] = [];

afterEach(() => {
  for (const server of servers) server.close();
  servers.length = 0;
});

function tempHome() {
  const root = mkdtempSync(path.join(tmpdir(), "mail-recap-"));
  const home = path.join(root, "hermes");
  const data = path.join(root, "data");
  mkdirSync(path.join(home, "profiles"), { recursive: true });
  mkdirSync(data, { recursive: true });
  return { root, home, data };
}

function writeProfile(home: string, slug: string) {
  const dir = path.join(home, "profiles", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SOUL.md"), "Mail\n");
  return dir;
}

function scripted(handler: (args: string[]) => { code?: number; stdout?: string; stderr?: string } = () => ({})): Runner {
  return {
    async run(args) {
      assertHermesArgs(args);
      const result = handler(args);
      return { code: result.code ?? 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    },
  };
}

function writeOutput(dir: string, jobId: string, name: string, body: string, mtimeMs: number) {
  const folder = path.join(dir, jobId);
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, name);
  writeFileSync(file, `# Filing\n\n**Timestamp:** 2026-11-28 09:02:00\n\n**Job ID:** ${jobId}\n\n---\n\n${body}\n`);
  const at = mtimeMs / 1000;
  utimesSync(file, at, at);
  return file;
}

describe("mail recap parsing", () => {
  it("treats empty and [SILENT] bodies as quiet", () => {
    expect(isSilentRecap("")).toBe(true);
    expect(isSilentRecap("[SILENT]")).toBe(true);
    expect(isSilentRecap("# Job\n\n---\n\n[SILENT]\n")).toBe(true);
    expect(isSilentRecap("Nothing moved.\n[SILENT]", "run.md")).toBe(true);
    expect(isSilentRecap("hello", "20261128_090200.silent.md")).toBe(true);
    expect(isSilentRecap("Nothing moved.")).toBe(true);
    expect(isSilentRecap("Hermes took too long.")).toBe(true);
    expect(isSilentRecap("Filed 3 invoices to Finance.")).toBe(false);
    expect(recapBody("# Filing\n\n---\n\nFiled 3 invoices.")).toBe("Filed 3 invoices.");
    expect(plainMailRecap("[SILENT]")).toBeNull();
    expect(plainMailRecap("Nothing moved.")).toBeNull();
  });

  it("skips outlook-filing skill dumps and script jargon", () => {
    expect(looksLikeSkillDump(SKILL_DUMP)).toBe(true);
    expect(looksLikeSkillDump("# Notes\n", "SKILL.md")).toBe(true);
    expect(looksLikeSkillDump("Filed 3 invoices to Finance.")).toBe(false);
    expect(plainMailRecap(SKILL_DUMP, "20261128_090200.md")).toBeNull();
    expect(plainMailRecap(`# Filing\n\n---\n\n${SKILL_DUMP}`, "20261128_091000.md")).toBeNull();
    expect(plainMailRecap("Filed 2 invoices to Finance.")).toBe("Filed 2 invoices to Finance.");
  });

  it("turns a live filing CSV into a plain recap", () => {
    const recap = summarizeFilingCsv(SAMPLE_CSV, "run-20261128-090200.csv") ?? "";
    expect(recap).toContain("Moved 5 emails at 9:02 AM ET, and 4 need your eyes.");
    expect(recap).toContain("Needs your attention (Pending):");
    expect(recap).toContain('- Acme Inc, "Invoice 12"');
    expect(recap).toContain('- Bob Smith, "Q4 report"');
    expect(recap).toContain("Also filed:");
    expect(recap).toContain('Finance (1 email): "Receipt" from Dana Lee');
    expect(recap).toContain("No filing errors.");
    expect(recap).toContain("Undo file: run-20261128-090200.csv.");
    expect(summarizeFilingCsv("timestamp,sender,to-folder,status\n2026-11-28,Acme Inc,Pending,PLANNED\n")).toBeNull();
    expect(plainMailRecap(SAMPLE_CSV, "run-20261128-090200.csv")).toContain("4 need your eyes");
    expect(plainMailRecap("sender,to-folder,status\nAcme,Pending,PLANNED\n", "plan-20261128-090200.csv")).toBeNull();
    const arrows = plainMailRecap("- Acme Inc -> Pending\n- Contoso -> Finance") ?? "";
    expect(arrows).toContain("Needs your attention (Pending):");
    expect(arrows).toContain("- Acme Inc");
    expect(arrows).toContain("Also filed:");
    expect(arrows).toContain("Finance (1 email): Contoso");
  });

  it("names senders, leftovers, and errors in the recap", () => {
    const csv = `Timestamp,Mode,Mailbox,Sender,SenderName,Subject,FromFolder,ToFolder,Rule,Flag,MarkRead,Status
2026-11-30 14:00:50,LIVE,chris@live.com,updates@example.com,Kaj Turunen,November SBA loan payment,Inbox,Elevation HFC Pending,Kaj Turunen / Rosalita -> Pending,,keep-unread-state,MOVED
2026-11-30 14:00:50,LIVE,chris@live.com,mcinfo@ups.com,UPS,Your package is out for delivery,Inbox,UPS My Choice,UPS My Choice -> live Tech/UPS My Choice,,true,MOVED
2026-11-30 14:00:50,LIVE,chris@live.com,no-reply@organizations.oci.oraclecloud.com,Oracle Cloud,Oracle Cloud Services: your subscription(s) has been updated,Inbox,(leave in inbox),LEFT_IN_INBOX(no rule, no folder history, no category guess),,,LEFT_IN_INBOX(no rule, no folder history, no category guess)
2026-11-30 14:00:51,LIVE,chris@live.com,alerts@bank.test,First Bank,Wire failed,Inbox,Financial,Finance senders -> live Financial,,true,ERROR: dest folder locked
`;
    const recap = summarizeFilingCsv(csv, "run-20261130-140038.csv") ?? "";
    expect(recap).toContain("Moved 2 emails at 2:00 PM ET, and 1 needs your eyes.");
    expect(recap).toContain("Needs your attention (Elevation HFC Pending):");
    expect(recap).toContain('- Kaj Turunen, "November SBA loan payment" (left unread)');
    expect(recap).toContain("Also filed:");
    expect(recap).toContain('UPS My Choice (1 email): "Your package is out for delivery" from UPS');
    expect(recap).toContain("Left in your inbox (no matching rule):");
    expect(recap).toContain('- Oracle Cloud, "Oracle Cloud Services: your subscription(s) has been updated"');
    expect(recap).toContain("Error:");
    expect(recap).toContain('- First Bank, "Wire failed"');
    expect(recap).toContain("Undo file: run-20261130-140038.csv.");
    expect(recap).not.toMatch(/updates@example\.com|no-reply@organizations/);
  });

  it("reads profile-scoped output and skips foreign jobs in the shared folder", () => {
    const { home } = tempHome();
    const mailDir = writeProfile(home, "mail");
    const now = Date.UTC(2026, 10, 28, 14, 40, 0);
    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "20261128_090200.md", "Filed 2 messages.", now);
    writeOutput(path.join(home, "cron", "output"), "brief1", "20261128_080000.md", "Weekday brief.", now);
    writeOutput(path.join(home, "cron", "output"), "d7ee946531b9", "20261128_090200.md", "Shared copy.", now);
    const files = listRecapFiles(mailCronOutputDirs(home, mailDir), ["d7ee946531b9"]);
    expect(files.map((file) => file.jobId).sort()).toEqual(["d7ee946531b9", "d7ee946531b9"]);
    expect(files.some((file) => file.jobId === "brief1")).toBe(false);
  });

  it("does not ingest silent files or old history on the first pass", () => {
    const now = Date.UTC(2026, 10, 28, 14, 40, 0);
    const files = [
      {
        path: "/tmp/old.md",
        relative: "old.md",
        jobId: "d7ee",
        mtimeMs: now - 48 * 60 * 60 * 1000,
        size: 20,
        fileName: "old.md",
      },
      {
        path: "/tmp/silent.md",
        relative: "silent.md",
        jobId: "d7ee",
        mtimeMs: now,
        size: 12,
        fileName: "silent.md",
      },
      {
        path: "/tmp/fresh.md",
        relative: "fresh.md",
        jobId: "d7ee",
        mtimeMs: now - 60 * 60 * 1000,
        size: 40,
        fileName: "fresh.md",
      },
    ];
    const texts: Record<string, string> = {
      "/tmp/old.md": "Old recap from yesterday.",
      "/tmp/silent.md": "[SILENT]",
      "/tmp/fresh.md": "Filed 3 invoices to Finance.",
    };
    const collected = collectMailRecaps({
      files,
      existingIds: new Set(),
      seen: { primed: false, files: {} },
      nowMs: now,
      readText: (filePath) => texts[filePath] ?? "",
    });
    expect(collected.messages.map((message) => message.text)).toEqual(["Filed 3 invoices to Finance."]);
    expect(collected.skippedSilent).toBe(1);
    expect(collected.seen.primed).toBe(true);
    expect(collected.seen.files["old.md"]).toEqual({ mtimeMs: now - 48 * 60 * 60 * 1000, size: 20 });
  });

  it("skips skill dumps even when a new timestamped file appears", () => {
    const now = Date.UTC(2026, 10, 28, 14, 40, 0);
    const dump = {
      path: "/tmp/20261128_140000.md",
      relative: "d7ee/20261128_140000.md",
      jobId: "d7ee",
      mtimeMs: now,
      size: SKILL_DUMP.length,
      fileName: "20261128_140000.md",
    };
    const collected = collectMailRecaps({
      files: [dump],
      existingIds: new Set(),
      existingTexts: [SKILL_DUMP],
      seen: { primed: true, files: {} },
      nowMs: now,
      readText: () => `# Filing\n\n---\n\n${SKILL_DUMP}`,
    });
    expect(collected.messages).toEqual([]);
    expect(collected.skippedDump).toBe(1);
  });

  it("prefers a live CSV over a skill-dump cron file from the same pass", () => {
    const now = Date.UTC(2026, 10, 28, 14, 40, 0);
    const collected = collectMailRecaps({
      files: [{
        path: "/tmp/cron/20261128_090200.md",
        relative: "d7ee/20261128_090200.md",
        jobId: "d7ee",
        mtimeMs: now,
        size: 400,
        fileName: "20261128_090200.md",
      }],
      csvFiles: [{
        path: "/tmp/logs/run-20261128-090200.csv",
        relative: "run-20261128-090200.csv",
        jobId: "run",
        mtimeMs: now,
        size: SAMPLE_CSV.length,
        fileName: "run-20261128-090200.csv",
      }],
      existingIds: new Set(),
      seen: { primed: true, files: {} },
      nowMs: now,
      readText: (filePath) => filePath.endsWith(".csv") ? SAMPLE_CSV : SKILL_DUMP,
    });
    expect(collected.messages).toHaveLength(1);
    expect(collected.messages[0]?.text).toContain("4 need your eyes");
    expect(collected.messages[0]?.text).not.toMatch(/powershell|Review, logs, and undo/i);
    expect(collected.skippedDump).toBe(0);
  });
});

describe("mail recap ingest", () => {
  it("posts a real recap onto the mail chat and stays quiet for [SILENT]", async () => {
    const { home, data } = tempHome();
    const mailDir = writeProfile(home, "mail");
    const now = Date.now();
    const notices: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        if (args.includes("cron") && args.includes("list")) {
          return { stdout: JSON.stringify({ jobs: [{ id: "d7ee946531b9", name: "Outlook filing", schedule: "*/30 6-9 * * 1-5" }] }) };
        }
        return { stdout: "" };
      }),
      onInbox: (slug, preview) => notices.push(`${slug}:${preview}`),
    });
    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "silent.md", "[SILENT]", now);
    const quiet = await desk.ingestMailRecaps(now);
    expect(quiet).toEqual([]);
    expect(desk.messages("mail")).toEqual([]);
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.unread).toBe(0);
    expect(notices).toEqual([]);

    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "20261128_090200.md", "Filed 2 invoices to Finance.", now);
    const posted = await desk.ingestMailRecaps(now);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.text).toContain("Filed 2 invoices to Finance.");
    expect(posted[0]?.role).toBe("assistant");
    expect(posted[0]?.model).toBe("Mail recap");
    expect(desk.messages("mail")).toHaveLength(1);
    expect(desk.listBots().find((bot) => bot.slug === "mail")?.unread).toBe(1);
    expect(notices).toEqual(["mail:Filed 2 invoices to Finance."]);

    const again = await desk.ingestMailRecaps(now);
    expect(again).toEqual([]);
    expect(desk.messages("mail")).toHaveLength(1);
  });

  it("does not change mail cron jobs while ingesting", async () => {
    const { home, data } = tempHome();
    writeProfile(home, "mail");
    const calls: string[][] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted((args) => {
        calls.push(args);
        if (args.includes("cron") && args.includes("list")) {
          return { stdout: JSON.stringify({ jobs: [{ id: "d7ee946531b9", name: "Outlook filing" }] }) };
        }
        return { stdout: "" };
      }),
    });
    await desk.ingestMailRecaps();
    expect(calls.every((args) => !args.includes("edit") && !args.includes("pause") && !args.includes("create"))).toBe(true);
    expect(calls.every((args) => !args.includes("list"))).toBe(true);
    await expect(desk.setCronPaused("mail", "d7ee946531b9", true)).rejects.toThrow(/read-only/);
  });

  it("does not post a skill dump or notify", async () => {
    const { home, data } = tempHome();
    const mailDir = writeProfile(home, "mail");
    const now = Date.now();
    const notices: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted(() => ({ stdout: JSON.stringify({ jobs: [{ id: "d7ee946531b9", name: "Outlook filing" }] }) })),
      onInbox: (slug, preview) => notices.push(`${slug}:${preview}`),
    });
    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "20261128_140000.md", SKILL_DUMP, now);
    const posted = await desk.ingestMailRecaps(now);
    expect(posted).toEqual([]);
    expect(desk.messages("mail")).toEqual([]);
    expect(notices).toEqual([]);
  });

  it("posts a CSV recap when the cron file is a skill dump", async () => {
    const { root, home, data } = tempHome();
    const mailDir = writeProfile(home, "mail");
    const now = Date.now();
    const logs = path.join(root, "Scripts", "hermes-mail", "logs");
    mkdirSync(logs, { recursive: true });
    const csv = path.join(logs, "run-20261128-090200.csv");
    writeFileSync(csv, SAMPLE_CSV);
    const at = now / 1000;
    utimesSync(csv, at, at);
    const notices: string[] = [];
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home, USERPROFILE: root, HOME: root },
      runner: scripted(() => ({ stdout: "" })),
      onInbox: (slug, preview) => notices.push(`${slug}:${preview}`),
    });
    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "20261128_090200.md", SKILL_DUMP, now);
    expect(listLiveRunCsvs(filingLogDirs({ USERPROFILE: root }))).toHaveLength(1);
    const posted = await desk.ingestMailRecaps(now);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.text).toContain("4 need your eyes");
    expect(posted[0]?.text).not.toMatch(/powershell|SKILL|ExecutionPolicy/i);
    expect(desk.messages("mail")).toHaveLength(1);
    expect(notices[0]).toMatch(/^mail:Moved /);
  });

  it("does not keep a skill dump from a timed-out Mail turn", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const wss = new WebSocketServer({
      server: http,
      handleProtocols: (protocols) => (protocols.has("hermes-gateway-v1") ? "hermes-gateway-v1" : false),
    });
    servers.push(wss);
    wss.on("connection", (socket) => {
      socket.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { id?: string; method?: string };
        if (msg.method === "runtime.describe") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { methods: [] } }));
          return;
        }
        if (msg.method === "session.create") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { session_id: "sess-mail" } }));
          return;
        }
        if (msg.method === "prompt.submit") {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { status: "queued" } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "message.delta", payload: { delta: SKILL_DUMP } } }));
          socket.send(JSON.stringify({ jsonrpc: "2.0", method: "event", params: { type: "error", payload: { error: "Hermes took too long." } } }));
        }
      });
    });
    const { home, data } = tempHome();
    writeProfile(home, "mail");
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      connect: connectWebSocket,
      runner: scripted((args) => {
        if (args.includes("attach")) {
          return { stdout: JSON.stringify({ url: `ws://127.0.0.1:${address.port}/api/ws`, protocols: ["hermes-gateway-v1"] }) };
        }
        return { stdout: "" };
      }),
    });
    const events: ChatEvent[] = [];
    for await (const event of desk.streamChat("mail", "File the inbox", [])) events.push(event);
    expect(events.some((event) => event.type === "error")).toBe(true);
    const texts = desk.messages("mail").map((message) => message.text).join("\n");
    expect(texts).not.toMatch(/Review, logs, and undo|powershell -NoProfile|Category fallback/i);
    expect(desk.messages("mail").some((message) => message.role === "assistant" && looksLikeSkillDump(message.text))).toBe(false);
    http.close();
  });
});

describe("mail recap seen store", () => {
  it("writes the primed index next to Elevate OS data", async () => {
    const { home, data } = tempHome();
    const mailDir = writeProfile(home, "mail");
    const now = Date.now();
    writeOutput(path.join(mailDir, "cron", "output"), "d7ee946531b9", "20261128_090200.md", "[SILENT]", now);
    const desk = createDesk({
      dataDir: data,
      env: { HERMES_HOME: home },
      runner: scripted(() => ({ stdout: JSON.stringify({ jobs: [{ id: "d7ee946531b9", name: "Outlook filing" }] }) })),
    });
    await desk.ingestMailRecaps(now);
    const stored = JSON.parse(readFileSync(path.join(data, "mail-recaps.json"), "utf8")) as { primed: boolean };
    expect(stored.primed).toBe(true);
    expect(desk.messages("mail")).toEqual([]);
  });
});
