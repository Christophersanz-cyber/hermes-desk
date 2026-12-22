import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AttachmentRef } from "../shared/types";
import { extensionOf } from "./attachments";
import { isMadeSpeech } from "./voice-rule";

/**
 * Files a bot made during a turn (an image from image_generate, a PDF it wrote) live on the
 * computer that ran the bot, under its Hermes folder. The reply text only carries the path,
 * which is useless on the phone. This finds those files, copies them next to the chat's other
 * attachments, and returns them so the reply can carry them as attachments.
 *
 * Only files inside the allowed roots (the Hermes home and the temp folder) are taken, after
 * resolving symlinks, and only known media and document kinds. A folder named in the reply
 * contributes only images written during this turn.
 */
export const REPLY_FILE_MAX_BYTES = 20_000_000;
export const REPLY_FILE_MAX_COUNT = 4;

export const REPLY_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const REPLY_FILE_EXTENSIONS = new Set([
  ...REPLY_IMAGE_EXTENSIONS,
  "pdf",
  "mp3",
  "wav",
  "ogg",
  "m4a",
  "mp4",
  "webm",
  "mov",
  "csv",
  "docx",
  "xlsx",
  "pptx",
]);

/** The subfolder under attachments/<slug>/ that holds copies of reply files. */
export const REPLY_FILE_FOLDER = "replies";

export function isReplyImage(name: string): boolean {
  return REPLY_IMAGE_EXTENSIONS.has(extensionOf(name));
}

const TRAILING = /[.,;:!?)\]}>'"`*]+$/;

function cleanCandidate(raw: string): string {
  let value = raw.trim().replace(/^<|>$/g, "");
  value = value.replace(TRAILING, "");
  return value;
}

/**
 * Path-like strings in a reply, in order and without repeats: Hermes `MEDIA:` tags, markdown
 * link and image targets, backtick spans, file:// URLs, and bare absolute paths (POSIX, `~/`
 * and Windows drive paths).
 */
export function pathCandidates(text: string): string[] {
  const found: string[] = [];
  const add = (raw: string | undefined) => {
    if (!raw) return;
    const value = cleanCandidate(raw);
    if (!value || found.includes(value)) return;
    found.push(value);
  };
  for (const match of text.matchAll(/MEDIA:\s*(\S+)/g)) add(match[1]);
  for (const match of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) add(match[1]);
  for (const match of text.matchAll(/`([^`\n]+)`/g)) add(match[1]);
  for (const match of text.matchAll(/file:\/\/[^\s`'"<>)\]]+/g)) add(match[0]);
  for (const match of text.matchAll(/(?:^|[\s(["'=:])((?:~|\/)[^\s`'"<>()[\]]*\/[^\s`'"<>()[\]]+)/gm)) add(match[1]);
  for (const match of text.matchAll(/(?:^|[\s(["'=])([A-Za-z]:[\\/][^\s`'"<>|*?]+)/gm)) add(match[1]);
  return found;
}

function toLocalPath(candidate: string): string | null {
  let value = candidate;
  if (value.startsWith("file://")) {
    try {
      value = fileURLToPath(value);
    } catch {
      return null;
    }
  }
  if (value === "~" || value.startsWith("~/")) value = path.join(os.homedir(), value.slice(1));
  if (/^[A-Za-z]:[\\/]/.test(value) && process.platform !== "win32") return null;
  if (!path.isAbsolute(value)) return null;
  return value;
}

function realOrNull(target: string): string | null {
  try {
    return realpathSync(target);
  } catch {
    return null;
  }
}

function insideAny(target: string, roots: string[]): boolean {
  return roots.some((root) => target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
}

export type ReplyFileOptions = {
  text: string;
  /** When the turn started (ms). Folder and cache scans only take files written after this. */
  since: number;
  /** Folders a reply file may come from. Resolved through symlinks before comparing. */
  roots: string[];
  /** Searched for new images when an image tool ran and the reply named no file. */
  cacheDirs?: string[];
  imageToolRan?: boolean;
  /** Absolute paths already known to exist (files the owner named that Elevate OS found). Attached like a path in the reply. */
  extraPaths?: string[];
  /** Leave out audio Hermes's text_to_speech tool made (the owner did not ask for audio). */
  skipMadeSpeech?: boolean;
};

type Found = { source: string; name: string; bytes: number };

function fileEntry(file: string, allowed: Set<string>): Found | null {
  let info;
  try {
    info = statSync(file);
  } catch {
    return null;
  }
  if (!info.isFile() || info.size <= 0 || info.size > REPLY_FILE_MAX_BYTES) return null;
  const name = path.basename(file);
  if (!allowed.has(extensionOf(name))) return null;
  return { source: file, name, bytes: info.size };
}

/** Images written since `since` in one folder (and, with depth, its subfolders), newest first. */
function newImages(dir: string, since: number, depth: number, roots: string[]): Found[] {
  const out: { found: Found; at: number }[] = [];
  const walk = (folder: string, left: number) => {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (left > 0) walk(full, left - 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const real = realOrNull(full);
      if (!real || !insideAny(real, roots)) continue;
      let info;
      try {
        info = statSync(real);
      } catch {
        continue;
      }
      if (info.mtimeMs < since) continue;
      const found = fileEntry(real, REPLY_IMAGE_EXTENSIONS);
      if (found) out.push({ found, at: info.mtimeMs });
    }
  };
  walk(dir, depth);
  return out.sort((a, b) => b.at - a.at).map((item) => item.found);
}

/** The files a reply points at, without copying anything. */
export function findReplyFiles(options: ReplyFileOptions): { files: Found[]; used: string[] } {
  const roots = options.roots.map((root) => realOrNull(root)).filter((root): root is string => Boolean(root));
  const files: Found[] = [];
  const used: string[] = [];
  const take = (found: Found) => {
    if (files.length >= REPLY_FILE_MAX_COUNT) return;
    if (files.some((item) => item.source === found.source)) return;
    files.push(found);
  };
  if (roots.length === 0) return { files, used };
  // Allow a little clock slack: the reply's file may be stamped a moment before the turn record.
  const since = options.since - 5_000;
  for (const candidate of [...pathCandidates(options.text), ...(options.extraPaths ?? [])]) {
    if (files.length >= REPLY_FILE_MAX_COUNT) break;
    const local = toLocalPath(candidate);
    if (!local) continue;
    const real = realOrNull(local);
    if (!real || !insideAny(real, roots)) continue;
    let info;
    try {
      info = statSync(real);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      const images = newImages(real, since, 0, roots);
      if (images.length) used.push(candidate);
      images.forEach(take);
      continue;
    }
    const found = fileEntry(real, REPLY_FILE_EXTENSIONS);
    if (found) {
      used.push(candidate);
      take(found);
    }
  }
  if (files.length === 0 && options.imageToolRan) {
    for (const dir of options.cacheDirs ?? []) {
      const real = realOrNull(dir);
      if (!real || !insideAny(real, roots)) continue;
      newImages(real, since, 3, roots).forEach(take);
      if (files.length) break;
    }
  }
  return { files, used };
}

function safeCopyName(name: string): string {
  const cleaned = name.replace(/[^\w.\- ()]+/g, "_").replace(/^\.+/, "").trim();
  const ext = extensionOf(cleaned);
  if (cleaned.length <= 70) return cleaned;
  return `${cleaned.slice(0, 69 - ext.length)}.${ext}`;
}

/** Hermes `MEDIA:` tags are delivery markers, not words. Drop the ones that were delivered. */
export function stripDeliveredMedia(text: string, used: string[]): string {
  if (!used.length) return text;
  const next = text.replace(/[ \t]*MEDIA:\s*(\S+)[ \t]*/g, (whole, raw: string) => (used.includes(cleanCandidate(raw)) ? "" : whole));
  return next.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Finds the reply's files, copies them under `<dataDir>/attachments/<slug>/replies/`, and
 * returns the attachment records plus the reply text with delivered `MEDIA:` tags removed.
 * Never throws: a file that cannot be copied is skipped.
 */
export function collectReplyFiles(dataDir: string, slug: string, options: ReplyFileOptions): { attachments: AttachmentRef[]; text: string } {
  let found: { files: Found[]; used: string[] };
  try {
    found = findReplyFiles(options);
  } catch {
    return { attachments: [], text: options.text };
  }
  if (options.skipMadeSpeech) {
    const kept = found.files.filter((file) => !isMadeSpeech(file.name));
    if (kept.length !== found.files.length) found = { files: kept, used: found.used };
  }
  if (!found.files.length) return { attachments: [], text: options.skipMadeSpeech ? stripDeliveredMedia(options.text, found.used) : options.text };
  const dir = path.join(dataDir, "attachments", slug.replace(/[^a-z0-9_-]/gi, ""), REPLY_FILE_FOLDER);
  const attachments: AttachmentRef[] = [];
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return { attachments: [], text: options.text };
  }
  for (const file of found.files) {
    const dest = path.join(dir, `${randomUUID()}-${safeCopyName(file.name)}`);
    try {
      copyFileSync(file.source, dest);
      attachments.push({ name: file.name, path: dest, bytes: file.bytes });
    } catch {
      /* Skip a file that vanished or cannot be read. */
    }
  }
  return { attachments, text: attachments.length ? stripDeliveredMedia(options.text, found.used) : options.text };
}

/** True when a tool name looks like it makes pictures. */
export function isImageTool(name: string): boolean {
  return /image_gen|generate_image|image_generate|text_to_image|imagine|dall|flux|stable_diffusion/i.test(name);
}

/** The phone may only download files Elevate OS itself stored under `<dataDir>/attachments`. */
export function servableAttachment(dataDir: string, file: string): string | null {
  const root = realOrNull(path.join(dataDir, "attachments"));
  const real = realOrNull(file);
  if (!root || !real || !insideAny(real, [root])) return null;
  try {
    if (!statSync(real).isFile()) return null;
  } catch {
    return null;
  }
  return real;
}

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  csv: "text/csv; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function attachmentContentType(name: string): string {
  return CONTENT_TYPES[extensionOf(name)] ?? "application/octet-stream";
}
