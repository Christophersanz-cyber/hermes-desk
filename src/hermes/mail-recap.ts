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

function englishList(items: string[]): string {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function uniqueLabels(items: FiledItem[], limit = 5): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const label = item.sender || item.subject;
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
    if (labels.length >= limit) break;
  }
  return labels;
}

function itemLabel(item: FiledItem): string {
  if (item.sender && item.subject) return `${item.subject} from ${item.sender}`;
  if (item.sender) return `an email from ${item.sender}`;
  if (item.subject) return item.subject;
  return "an email";
}

export function formatFiledRecap(items: FiledItem[]): string | null {
  const moved = items.filter((item) => item.folder);
  if (!moved.length) return null;
  const byFolder = new Map<string, FiledItem[]>();
  for (const item of moved) {
    const folder = item.folder;
    const list = byFolder.get(folder) ?? [];
    list.push(item);
    byFolder.set(folder, list);
  }
  if (moved.length === 1) {
    const item = moved[0];
    return `Moved ${itemLabel(item)} to ${item.folder}.`;
  }
  const parts: string[] = [];
  for (const [folder, group] of byFolder) {
    const noun = group.length === 1 ? "email" : "emails";
    const names = uniqueLabels(group);
    const from = names.length ? ` from ${englishList(names)}` : "";
    parts.push(`${group.length} ${noun} to ${folder}${from}`);
  }
  if (parts.length === 1) return `Moved ${parts[0]}.`;
  return `Moved ${parts.join("; ")}.`;
}

function rowsToItems(rows: Record<string, string>[]): FiledItem[] {
  const items: FiledItem[] = [];
  for (const row of rows) {
    const status = pickCell(row, ["status", "result", "action", "state"]);
    if (!isMovedStatus(status)) continue;
    const folder = displayFolder(pickCell(row, ["tofolder", "destination", "dest", "folder", "movedto"]));
    if (!folder) continue;
    items.push({
      sender: displayName(pickCell(row, ["sender", "from", "fromname", "fromaddress"])),
      subject: pickCell(row, ["subject", "title"]),
      folder,
    });
  }
  return items;
}

export function summarizeFilingCsv(text: string): string | null {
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
  return formatFiledRecap(rowsToItems(rows));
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
  if (ext === ".csv") return summarizeFilingCsv(text);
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
