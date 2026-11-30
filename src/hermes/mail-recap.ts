import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import type { DeskMessage } from "../shared/types";
import { atomicWrite } from "./atomic";
import { redactLog } from "./redact";

export const MAIL_SLUG = "mail";
export const RECAP_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 500_000;
const MAX_NEW_PER_PASS = 20;
const TEXT_EXT = new Set([".md", ".txt"]);
const SILENT_LINE = /^(?:\[SILENT\]|SILENT|NO_REPLY|NO REPLY)\s*$/i;
const STAMPED = /^([A-Za-z0-9_-]+)_(\d{8}_\d{6})/;
const RUN_CSV = /^run-(\d{8})-(\d{6})\.csv$/i;
const PLAN_CSV = /^plan-(\d{8})-(\d{6})\.csv$/i;
const STAMP_IN_NAME = /(\d{8})[-_](\d{6})/;
const NOTHING_MOVED =
  /nothing (?:was )?moved|no (?:mail|messages?|items?|emails?) (?:were )?(?:moved|filed)|(?:^|\n)\s*0 (?:emails?|messages?|items?) (?:moved|filed)/i;
const TIMEOUT_LINE = /hermes took too long|did not finish the reply in time/i;
const SKILL_MARKERS = [
  /review,\s*logs,\s*and undo/i,
  /category fallback/i,
  /outlook-file(?:-live)?\.(?:ps1|cmd)/i,
  /powershell\s+-noprofile/i,
  /executionpolicy\s+bypass/i,
  /outlook_not_running/i,
  /undo_plan/i,
  /hermes-mail\\logs/i,
  /c:\\users\\[^\\\s]+\\scripts\\hermes-mail/i,
  /if christopher(?: later)? asks/i,
  /do not launch outlook/i,
  /dry-run preview/i,
  /never permanently delete/i,
  /name:\s*outlook-filing/i,
  /use this live wrapper/i,
  /default -undo is a dry-run/i,
  /entryids and storeids/i,
  /to put mail back \(preview first/i,
];

export type RecapFile = {
  path: string;
  relative: string;
  jobId: string | null;
  mtimeMs: number;
  size: number;
  fileName: string;
};

export type RecapSeen = {
  primed: boolean;
  files: Record<string, { mtimeMs: number; size: number }>;
};

type RecapRoots = {
  dir: string;
  scoped: boolean;
};

type FiledItem = {
  sender: string;
  subject: string;
  folder: string;
  kind?: "moved" | "left" | "error";
  why?: string;
  time?: string;
  unread?: boolean;
};

function seenPath(dataDir: string): string {
  return path.join(dataDir, "mail-recaps.json");
}

export function loadRecapSeen(dataDir: string): RecapSeen {
  const file = seenPath(dataDir);
  if (!existsSync(file)) return { primed: false, files: {} };
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as RecapSeen;
    if (!parsed || typeof parsed !== "object") return { primed: false, files: {} };
    const files = parsed.files && typeof parsed.files === "object" ? parsed.files : {};
    const clean: RecapSeen["files"] = {};
    for (const [key, value] of Object.entries(files)) {
      if (!value || typeof value.mtimeMs !== "number" || typeof value.size !== "number") continue;
      clean[key] = { mtimeMs: value.mtimeMs, size: value.size };
    }
    return { primed: parsed.primed === true, files: clean };
  } catch {
    return { primed: false, files: {} };
  }
}

export function saveRecapSeen(dataDir: string, seen: RecapSeen): void {
  atomicWrite(seenPath(dataDir), `${JSON.stringify(seen, null, 2)}\n`);
}

export function recapMessageId(filePath: string): string {
  const hash = createHash("sha1").update(filePath.replace(/\\/g, "/").toLowerCase()).digest("hex").slice(0, 16);
  return `mail-recap-${hash}`;
}

export function recapBody(text: string): string {
  const normalized = String(text ?? "").replace(/\r\n/g, "\n");
  const cut = normalized.indexOf("\n---\n");
  return (cut >= 0 ? normalized.slice(cut + 5) : normalized).trim();
}

export function looksLikeSkillDump(text: string, fileName = ""): boolean {
  if (/^skill\.md$/i.test(path.basename(fileName))) return true;
  const raw = String(text ?? "");
  const body = recapBody(raw);
  const hay = `${raw}\n${body}`;
  if (SKILL_MARKERS.some((marker) => marker.test(hay))) return true;
  const headings = body.match(/^#{1,3} /gm) ?? [];
  if (headings.length >= 3 && /undo|dry-run|powershell|outlook/i.test(body)) return true;
  if ((body.match(/```/g) ?? []).length >= 2 && /powershell|executionpolicy|outlook-file/i.test(body)) return true;
  return false;
}

export function isSilentRecap(text: string, fileName = ""): boolean {
  if (/\.silent\./i.test(fileName)) return true;
  if (PLAN_CSV.test(path.basename(fileName))) return true;
  const body = recapBody(text);
  if (!body) return true;
  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return true;
  if (lines.length === 1 && SILENT_LINE.test(lines[0])) return true;
  if (SILENT_LINE.test(lines[0]) || SILENT_LINE.test(lines[lines.length - 1])) return true;
  if (lines.length <= 2 && lines.every((line) => TIMEOUT_LINE.test(line))) return true;
  if (NOTHING_MOVED.test(body)) return true;
  return false;
}

function jobIdFrom(filePath: string, outputRoot: string): string | null {
  const rel = path.relative(outputRoot, filePath).split(path.sep).join("/");
  const parts = rel.split("/");
  if (parts.length >= 2) {
    const folder = parts[0];
    if (folder && folder !== "misc" && /^[A-Za-z0-9_-]{2,80}$/.test(folder)) return folder;
  }
  const match = STAMPED.exec(path.basename(filePath));
  return match?.[1] ?? null;
}

function walkOutput(dir: string, root: string, into: RecapFile[], depth: number): void {
  if (depth > 4 || into.length > 400) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    let info;
    try {
      info = statSync(full);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      walkOutput(full, root, into, depth + 1);
      continue;
    }
    if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
    const ext = path.extname(entry).toLowerCase();
    if (!TEXT_EXT.has(ext)) continue;
    into.push({
      path: full,
      relative: path.relative(root, full).split(path.sep).join("/"),
      jobId: jobIdFrom(full, root),
      mtimeMs: info.mtimeMs,
      size: info.size,
      fileName: entry,
    });
  }
}

export function mailCronOutputDirs(hermesHome: string, mailDir: string): RecapRoots[] {
  const shared = path.resolve(path.join(hermesHome, "cron", "output"));
  const scoped = path.resolve(path.join(mailDir, "cron", "output"));
  if (shared === scoped) return [{ dir: scoped, scoped: true }];
  return [
    { dir: scoped, scoped: true },
    { dir: shared, scoped: false },
  ];
}

export function listRecapFiles(roots: RecapRoots[], jobIds: string[] | null): RecapFile[] {
  const allowed = jobIds ? new Set(jobIds) : null;
  const found: RecapFile[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    if (!existsSync(root.dir)) continue;
    const batch: RecapFile[] = [];
    walkOutput(root.dir, root.dir, batch, 0);
    for (const file of batch) {
      const key = file.path.replace(/\\/g, "/").toLowerCase();
      if (seen.has(key)) continue;
      if (!root.scoped) {
        if (!allowed || !file.jobId || !allowed.has(file.jobId)) continue;
      }
      seen.add(key);
      found.push(file);
    }
  }
  found.sort((a, b) => a.mtimeMs - b.mtimeMs || a.relative.localeCompare(b.relative));
  return found;
}

export function filingLogDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs: string[] = [];
  const home = (env.USERPROFILE || env.HOME || homedir() || "").trim();
  if (home) dirs.push(path.join(home, "Scripts", "hermes-mail", "logs"));
  const local = (env.LOCALAPPDATA || "").trim();
  if (local) dirs.push(path.join(local, "hermes", "logs"));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const dir of dirs) {
    const key = path.resolve(dir).replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(dir);
  }
  return unique;
}

export function listLiveRunCsvs(dirs: string[]): RecapFile[] {
  const found: RecapFile[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!RUN_CSV.test(entry)) continue;
      const full = path.join(dir, entry);
      let info;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
      const key = full.replace(/\\/g, "/").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({
        path: full,
        relative: entry,
        jobId: "run",
        mtimeMs: info.mtimeMs,
        size: info.size,
        fileName: entry,
      });
    }
  }
  found.sort((a, b) => a.mtimeMs - b.mtimeMs || a.relative.localeCompare(b.relative));
  return found;
}

export function readRecapText(filePath: string): string {
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

export function recapMessage(file: RecapFile, text: string): DeskMessage {
  return {
    id: recapMessageId(file.path),
    role: "assistant",
    text: redactLog(text).trim(),
    createdAt: new Date(file.mtimeMs).toISOString(),
    parentId: null,
    attachments: [],
    reactions: [],
    model: "Mail recap",
  };
}

function runStamp(fileName: string): { full: string; minute: string } | null {
  const match = STAMP_IN_NAME.exec(fileName);
  if (!match) return null;
  const full = `${match[1]}${match[2]}`;
  return { full, minute: full.slice(0, 12) };
}

function cleanCell(value: string): string {
  return value.replace(/^["']|["']$/g, "").replace(/\s+/g, " ").trim();
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const raw = String(text ?? "").replace(/^\uFEFF/, "");
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quoted) {
      if (ch === "\"" && raw[i + 1] === "\"") {
        cell += "\"";
        i += 1;
      } else if (ch === "\"") {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === "\"") {
      quoted = true;
      continue;
    }
    if (ch === "," || ch === "\t") {
      row.push(cleanCell(cell));
      cell = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cleanCell(cell));
      cell = "";
      if (row.some((item) => item)) rows.push(row);
      row = [];
      continue;
    }
    if (ch !== "\r") cell += ch;
  }
  row.push(cleanCell(cell));
  if (row.some((item) => item)) rows.push(row);
  return rows;
}

function headerKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function pickCell(row: Record<string, string>, names: string[]): string {
  for (const name of names) {
    const value = row[name];
    if (value) return value;
  }
  return "";
}

function displayName(sender: string): string {
  const trimmed = sender.trim();
  const angled = trimmed.match(/^(.*)<[^>]+>\s*$/);
  if (angled && angled[1].trim()) return cleanCell(angled[1]);
  const email = trimmed.match(/^[^@\s]+@[^@\s]+$/);
  if (email) return trimmed.split("@")[0] || trimmed;
  return trimmed;
}

function preferredSender(row: Record<string, string>): string {
  const named = pickCell(row, ["sendername", "fromname", "displayname", "fromdisplay"]);
  if (named) return displayName(named);
  return displayName(pickCell(row, ["sender", "from", "fromaddress"]));
}

function isPendingFolder(folder: string): boolean {
  return /pending/i.test(folder);
}

function isLeftStatus(status: string): boolean {
  return /LEFT_IN|KEEP|NO_RULE|NO RULE/i.test(status.trim());
}

function isErrorStatus(status: string): boolean {
  return /ERROR|FAIL/i.test(status.trim());
}

function parsePassTime(value: string): Date | null {
  const raw = value.trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? "0"),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatPassTime(items: FiledItem[]): string {
  const times = items
    .map((item) => parsePassTime(item.time ?? ""))
    .filter((value): value is Date => Boolean(value))
    .sort((a, b) => a.getTime() - b.getTime());
  if (!times.length) return "";
  const date = times[0];
  let hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const minute = minutes.toString().padStart(2, "0");
  return `${hours}:${minute} ${suffix} ET`;
}

function quotedSubject(subject: string): string {
  const trimmed = subject.replace(/^["']|["']$/g, "").trim();
  if (!trimmed) return "";
  return `"${trimmed}"`;
}

function itemHeadline(item: FiledItem): string {
  const subject = quotedSubject(item.subject);
  if (item.sender && subject) return `${item.sender}, ${subject}`;
  if (item.sender) return item.sender;
  if (subject) return subject;
  return "an email";
}

function shortWhy(why: string): string {
  return why
    .replace(/^LEFT_IN_INBOX\(?/i, "")
    .replace(/\)$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function displayFolder(folder: string): string {
  const trimmed = folder.replace(/\\/g, "/").replace(/^["']|["']$/g, "").trim();
  const parts = trimmed.split("/").map((part) => part.trim()).filter(Boolean);
  return parts[parts.length - 1] || trimmed;
}

function isMovedStatus(status: string): boolean {
  const text = status.trim().toUpperCase();
  if (!text) return true;
  if (/PLANNED|DRY|SKIP|UNCHANGED|ERROR|FAIL|NOOP|UNDO/.test(text)) return false;
  return /MOVED|FILED|LIVE/.test(text);
}

function folderGroupLine(folder: string, group: FiledItem[]): string {
  const noun = group.length === 1 ? "email" : "emails";
  const details = group.slice(0, 5).map((item) => {
    const subject = quotedSubject(item.subject);
    if (item.sender && subject) return `${subject} from ${item.sender}`;
    if (item.sender) return item.sender;
    if (subject) return subject;
    return "an email";
  });
  const extra = group.length > 5 ? `, and ${group.length - 5} more` : "";
  const listed = details.length ? `: ${details.join("; ")}${extra}` : "";
  return `${folder} (${group.length} ${noun})${listed}`;
}

export function formatPassRecap(items: FiledItem[], fileName = ""): string | null {
  const moved = items.filter((item) => (item.kind ?? "moved") === "moved" && item.folder);
  const pending = moved.filter((item) => isPendingFolder(item.folder));
  const other = moved.filter((item) => !isPendingFolder(item.folder));
  const left = items.filter((item) => item.kind === "left");
  const errors = items.filter((item) => item.kind === "error");
  if (!moved.length && !left.length && !errors.length) return null;

  const when = formatPassTime(items);
  const at = when ? ` at ${when}` : "";
  const emailWord = moved.length === 1 ? "email" : "emails";
  const lines: string[] = [];
  if (!moved.length) {
    const leftWord = left.length === 1 ? "message was" : "messages were";
    if (left.length) {
      lines.push(`No mail was filed${at}, but ${left.length} ${leftWord} left in your inbox.`);
    } else {
      lines.push(`No mail was filed${at}.`);
    }
  } else if (pending.length) {
    const need = pending.length === 1 ? "1 needs your eyes" : `${pending.length} need your eyes`;
    lines.push(`Moved ${moved.length} ${emailWord}${at}, and ${need}.`);
  } else {
    lines.push(`Moved ${moved.length} ${emailWord}${at}, and nothing new needs your eyes.`);
  }

  if (pending.length) {
    const folder = pending[0]?.folder || "Pending";
    lines.push("");
    lines.push(`Needs your attention (${folder}):`);
    for (const item of pending) {
      const unread = item.unread ? " (left unread)" : "";
      lines.push(`- ${itemHeadline(item)}${unread}`);
    }
  }

  if (other.length) {
    const byFolder = new Map<string, FiledItem[]>();
    for (const item of other) {
      const list = byFolder.get(item.folder) ?? [];
      list.push(item);
      byFolder.set(item.folder, list);
    }
    lines.push("");
    lines.push(pending.length ? "Also filed:" : "Filed:");
    for (const [folder, group] of byFolder) {
      lines.push(`- ${folderGroupLine(folder, group)}`);
    }
  }

  if (left.length) {
    lines.push("");
    lines.push("Left in your inbox (no matching rule):");
    const seen = new Set<string>();
    for (const item of left) {
      const key = `${item.sender}|${item.subject}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const why = shortWhy(item.why ?? "");
      const suffix = why ? ` — ${why}` : "";
      lines.push(`- ${itemHeadline(item)}${suffix}`);
    }
  }

  if (errors.length) {
    lines.push("");
    lines.push(errors.length === 1 ? "Error:" : "Errors:");
    for (const item of errors) {
      const why = shortWhy(item.why ?? item.folder ?? "filing error");
      lines.push(`- ${itemHeadline(item)} — ${why}`);
    }
  } else if (moved.length) {
    lines.push("");
    lines.push("No filing errors.");
  }

  const run = /^(run-\d{8}-\d{6}\.csv)$/i.exec(path.basename(fileName));
  if (run) {
    lines.push(`Undo file: ${run[1]}.`);
  }

  return lines.join("\n").trim();
}

export function formatFiledRecap(items: FiledItem[]): string | null {
  return formatPassRecap(items);
}

function rowsToItems(rows: Record<string, string>[]): FiledItem[] {
  const items: FiledItem[] = [];
  for (const row of rows) {
    const status = pickCell(row, ["status", "result", "action", "state"]);
    const folder = displayFolder(pickCell(row, ["tofolder", "destination", "dest", "folder", "movedto"]));
    const mark = pickCell(row, ["markread", "mark-read", "read"]).toLowerCase();
    const unread = !mark || /keep-unread|false|no|unread/.test(mark);
    const base = {
      sender: preferredSender(row),
      subject: pickCell(row, ["subject", "title"]),
      folder,
      why: pickCell(row, ["rule", "why", "reason", "status"]),
      time: pickCell(row, ["timestamp", "time", "date"]),
      unread,
    };
    if (isErrorStatus(status)) {
      items.push({ ...base, kind: "error", folder: folder || "error" });
      continue;
    }
    if (isLeftStatus(status) || folder.replace(/\\/g, "/").toLowerCase() === "(leave in inbox)") {
      items.push({ ...base, kind: "left", folder: "inbox" });
      continue;
    }
    if (!isMovedStatus(status)) continue;
    if (!folder) continue;
    items.push({ ...base, kind: "moved" });
  }
  return items;
}

export function summarizeFilingCsv(text: string, fileName = ""): string | null {
  const table = parseCsvRows(text);
  if (table.length < 2) return null;
  const headers = table[0].map(headerKey);
  if (!headers.some((name) => name === "tofolder" || name === "destination" || name === "folder" || name === "status")) {
    if (!headers.some((name) => name.includes("folder") || name === "to")) return null;
  }
  const rows: Record<string, string>[] = [];
  for (const cells of table.slice(1)) {
    const row: Record<string, string> = {};
    headers.forEach((name, index) => {
      if (name) row[name] = cells[index] ?? "";
    });
    rows.push(row);
  }
  return formatPassRecap(rowsToItems(rows), fileName);
}

function extractArrowMoves(body: string): FiledItem[] {
  const items: FiledItem[] = [];
  const arrow = /^\s*(?:[-*]\s*)?(.+?)\s*(?:->|→)\s+(.+?)\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = arrow.exec(body))) {
    const left = cleanCell(match[1] ?? "");
    const folder = displayFolder(match[2] ?? "");
    if (!left || !folder) continue;
    if (/sender|subject|from-folder|to-folder/i.test(left)) continue;
    items.push({ sender: displayName(left), subject: "", folder });
  }
  return items;
}

function looksLikeJargon(text: string): boolean {
  if (looksLikeSkillDump(text)) return true;
  if (/powershell|executionpolicy|undo_plan|outlook_not_running/i.test(text)) return true;
  if (/[A-Za-z]:\\Users\\[^\\\n]+\\Scripts\\hermes-mail/i.test(text)) return true;
  return false;
}

export function plainMailRecap(text: string, fileName = ""): string | null {
  if (isSilentRecap(text, fileName)) return null;
  if (looksLikeSkillDump(text, fileName)) return null;
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".csv") return summarizeFilingCsv(text, fileName);
  const body = recapBody(text);
  if (!body) return null;
  const fromCsv = summarizeFilingCsv(body);
  if (fromCsv) return fromCsv;
  const arrows = extractArrowMoves(body);
  const fromArrows = formatFiledRecap(arrows);
  if (fromArrows) return fromArrows;
  if (looksLikeJargon(body) || TIMEOUT_LINE.test(body)) return null;
  const compact = body.replace(/\n{3,}/g, "\n\n").trim();
  if (compact.length > 400) return null;
  if (/```|powershell|-NoProfile|SKILL\.md/i.test(compact)) return null;
  return compact;
}

function csvForCron(file: RecapFile, csvFiles: RecapFile[]): RecapFile | null {
  const stamp = runStamp(file.fileName);
  if (!stamp) return null;
  const exact = csvFiles.find((csv) => runStamp(csv.fileName)?.full === stamp.full);
  if (exact) return exact;
  const sameMinute = csvFiles.filter((csv) => runStamp(csv.fileName)?.minute === stamp.minute);
  if (!sameMinute.length) return null;
  return sameMinute.sort((a, b) => Math.abs(a.mtimeMs - file.mtimeMs) - Math.abs(b.mtimeMs - file.mtimeMs))[0];
}

function sourcesForPass(cronFiles: RecapFile[], csvFiles: RecapFile[]): RecapFile[] {
  const used = new Set<string>();
  const sources: RecapFile[] = [];
  for (const file of cronFiles) {
    const csv = csvForCron(file, csvFiles);
    if (csv) {
      if (!used.has(csv.path)) {
        sources.push(csv);
        used.add(csv.path);
      }
      continue;
    }
    sources.push(file);
  }
  for (const csv of csvFiles) {
    if (used.has(csv.path)) continue;
    sources.push(csv);
    used.add(csv.path);
  }
  sources.sort((a, b) => a.mtimeMs - b.mtimeMs || a.relative.localeCompare(b.relative));
  return sources;
}

export function collectMailRecaps(input: {
  files: RecapFile[];
  csvFiles?: RecapFile[];
  existingIds: Set<string>;
  existingTexts?: string[];
  seen: RecapSeen;
  nowMs: number;
  readText?: (filePath: string) => string;
}): { messages: DeskMessage[]; seen: RecapSeen; skippedSilent: number; skippedDump: number } {
  const readText = input.readText ?? readRecapText;
  const next: RecapSeen = {
    primed: true,
    files: { ...input.seen.files },
  };
  const messages: DeskMessage[] = [];
  let skippedSilent = 0;
  let skippedDump = 0;
  const cutoff = input.nowMs - RECAP_WINDOW_MS;
  const posted = new Set((input.existingTexts ?? []).map((text) => text.replace(/\s+/g, " ").trim().toLowerCase()));
  const csvFiles = input.csvFiles ?? [];
  const tracked = [...input.files, ...csvFiles];
  for (const file of tracked) {
    next.files[file.relative] = { mtimeMs: file.mtimeMs, size: file.size };
  }
  for (const file of sourcesForPass(input.files, csvFiles)) {
    const prior = input.seen.files[file.relative];
    const unchanged = prior && prior.mtimeMs === file.mtimeMs && prior.size === file.size;
    if (unchanged) continue;
    const text = readText(file.path);
    if (looksLikeSkillDump(text, file.fileName) || looksLikeSkillDump(text, file.relative)) {
      skippedDump += 1;
      continue;
    }
    const plain = plainMailRecap(text, file.fileName);
    if (!plain) {
      skippedSilent += 1;
      continue;
    }
    if (!input.seen.primed && file.mtimeMs < cutoff) continue;
    const key = plain.replace(/\s+/g, " ").trim().toLowerCase();
    if (posted.has(key)) continue;
    const message = recapMessage(file, plain);
    if (!message.text.trim() || input.existingIds.has(message.id)) continue;
    if (messages.length >= MAX_NEW_PER_PASS) continue;
    messages.push(message);
    input.existingIds.add(message.id);
    posted.add(key);
  }
  return { messages, seen: next, skippedSilent, skippedDump };
}
