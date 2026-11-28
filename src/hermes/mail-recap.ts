import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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

export function isSilentRecap(text: string, fileName = ""): boolean {
  if (/\.silent\./i.test(fileName)) return true;
  const body = recapBody(text);
  if (!body) return true;
  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return true;
  if (lines.length === 1 && SILENT_LINE.test(lines[0])) return true;
  if (SILENT_LINE.test(lines[0]) || SILENT_LINE.test(lines[lines.length - 1])) return true;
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
    text: redactLog(recapBody(text)),
    createdAt: new Date(file.mtimeMs).toISOString(),
    parentId: null,
    attachments: [],
    reactions: [],
    model: "Mail recap",
  };
}

export function collectMailRecaps(input: {
  files: RecapFile[];
  existingIds: Set<string>;
  seen: RecapSeen;
  nowMs: number;
  readText?: (filePath: string) => string;
}): { messages: DeskMessage[]; seen: RecapSeen; skippedSilent: number } {
  const readText = input.readText ?? readRecapText;
  const next: RecapSeen = {
    primed: true,
    files: { ...input.seen.files },
  };
  const messages: DeskMessage[] = [];
  let skippedSilent = 0;
  const cutoff = input.nowMs - RECAP_WINDOW_MS;
  for (const file of input.files) {
    const prior = next.files[file.relative];
    const unchanged = prior && prior.mtimeMs === file.mtimeMs && prior.size === file.size;
    if (unchanged) continue;
    const text = readText(file.path);
    const silent = isSilentRecap(text, file.fileName);
    next.files[file.relative] = { mtimeMs: file.mtimeMs, size: file.size };
    if (silent) {
      skippedSilent += 1;
      continue;
    }
    if (!input.seen.primed && file.mtimeMs < cutoff) continue;
    const message = recapMessage(file, text);
    if (!message.text.trim() || input.existingIds.has(message.id)) continue;
    if (messages.length >= MAX_NEW_PER_PASS) continue;
    messages.push(message);
    input.existingIds.add(message.id);
  }
  return { messages, seen: next, skippedSilent };
}
