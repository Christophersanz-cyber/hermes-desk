import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectMailRecaps,
  isSilentRecap,
  listRecapFiles,
  mailCronOutputDirs,
  recapBody,
} from "../src/hermes/mail-recap";
import { createDesk } from "../src/hermes/service";
import type { Runner } from "../src/hermes/runner";
import { assertHermesArgs } from "../src/hermes/guard";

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
    expect(isSilentRecap("Filed 3 invoices to Finance.")).toBe(false);
    expect(recapBody("# Filing\n\n---\n\nFiled 3 invoices.")).toBe("Filed 3 invoices.");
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
    await expect(desk.setCronPaused("mail", "d7ee946531b9", true)).rejects.toThrow(/read-only/);
  });
});

describe("mail recap seen store", () => {
  it("writes the primed index next to My Bot data", async () => {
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
