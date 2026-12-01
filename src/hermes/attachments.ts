import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync, inflateSync } from "node:zlib";
import type { AttachmentRef } from "../shared/types";

/**
 * One attachment pipeline for the desktop picker and the phone relay.
 * Files land on this computer, the chat stores { name, path, bytes }, and the
 * prompt includes the extracted text so the bot can read the document.
 * 4 MB is the same cap the desktop uses when it reads a file for preview.
 */
export const ATTACHMENT_MAX_BYTES = 4_000_000;
export const ATTACHMENT_MAX_COUNT = 8;
export const ATTACHMENT_TEXT_MAX = 60_000;

export const ATTACHMENT_EXTENSIONS = new Set(["pdf", "docx", "txt", "csv", "xlsx", "png", "jpg", "jpeg", "gif", "webp", "heic", "heif"]);

export const ATTACHMENT_LIMIT_TEXT = "My Bot reads attachments up to 4 MB.";
export const ATTACHMENT_TYPE = "My Bot can attach a PDF, Word document, Excel sheet, text file, CSV, or photo.";
export const ATTACHMENT_TOO_MANY = "My Bot can attach up to 8 files at a time.";
export const ATTACHMENT_EMPTY = "That file is empty.";
export const ATTACHMENT_UNREADABLE = "That file could not be read.";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "heic", "heif"]);

/** Desktop picker and the phone upload share this decision. `.env` is skipped, never attached. */
export function localFileDecision(name: string, size: number): "ok" | "skip" | "large" | "empty" {
  if (!name || name === ".env" || name.endsWith(".env")) return "skip";
  if (size > ATTACHMENT_MAX_BYTES) return "large";
  if (size <= 0) return "empty";
  return "ok";
}

export function attachmentTooLarge(name = ""): string {
  const clean = name.trim();
  const safe = /^[\w.\- ()]{1,80}$/.test(clean) ? clean : "";
  return safe ? `${safe} is too large. ${ATTACHMENT_LIMIT_TEXT}` : `That file is too large. ${ATTACHMENT_LIMIT_TEXT}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const n = Math.floor(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function extensionOf(name: string): string {
  const leaf = name.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  if (dot <= 0) return "";
  return leaf.slice(dot + 1).toLowerCase();
}

/** A single file name. No folders, and only the kinds the phone is allowed to send. */
export function safeAttachmentName(name: string): string {
  const leaf = String(name ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = leaf.replace(/[^\w.\- ()]+/g, "_").replace(/^\.+/, "").trim().slice(0, 80);
  const ext = extensionOf(cleaned);
  if (!ATTACHMENT_EXTENSIONS.has(ext) || cleaned.toLowerCase().endsWith(".env")) {
    throw new Error(ATTACHMENT_TYPE);
  }
  return cleaned;
}

export function prepareAttachments(files: { name: string; path: string; bytes?: number }[]): AttachmentRef[] {
  return files.map((file) => {
    const name = path.basename(String(file.name || file.path || "file")) || "file";
    let bytes = 0;
    try {
      const info = statSync(file.path);
      if (info.isFile()) bytes = info.size;
    } catch {
      bytes = 0;
    }
    return { name, path: file.path, bytes };
  });
}

/** The block appended to the user prompt. Empty when nothing was attached. */
export function attachmentNote(files: { name: string; path: string }[]): string {
  if (!files.length) return "";
  const blocks = files.map((file) => describeFile(file));
  return `Attached on this computer:\n${blocks.join("\n\n")}`;
}

function describeFile(file: { name: string; path: string }): string {
  const name = path.basename(String(file.name || file.path || "file")) || "file";
  let size: number;
  try {
    const info = statSync(file.path);
    if (!info.isFile()) return `- ${name}\n${ATTACHMENT_UNREADABLE}`;
    size = info.size;
  } catch {
    return `- ${name}\n${ATTACHMENT_UNREADABLE}`;
  }
  const where = `Saved on this computer: ${file.path}`;
  if (size > ATTACHMENT_MAX_BYTES) {
    return `- ${name} (${formatBytes(size)})\n${attachmentTooLarge()}\n${where}`;
  }
  if (size === 0) return `- ${name}\n${ATTACHMENT_EMPTY}\n${where}`;
  let text: string;
  try {
    text = extractText(name, readFileSync(file.path)).trim();
  } catch {
    text = "";
  }
  const kind = IMAGE_EXTENSIONS.has(extensionOf(name)) ? "photo" : "file";
  const body = text
    ? `Extracted text:\n${clip(text)}`
    : kind === "photo"
      ? "This is a photo. The picture is saved with this chat."
      : "No text could be read from this file.";
  return `- ${name} (${formatBytes(size)}, ${kind})\n${where}\n${body}`;
}

function clip(text: string): string {
  const clean = text.split("\u0000").join("").trim();
  if (clean.length <= ATTACHMENT_TEXT_MAX) return clean;
  return `${clean.slice(0, ATTACHMENT_TEXT_MAX)}\n[The rest of the file was left out.]`;
}

export function extractText(name: string, bytes: Buffer): string {
  const ext = extensionOf(name);
  if (ext === "txt" || ext === "csv") return decodePlain(bytes);
  if (ext === "pdf") return extractPdf(bytes);
  if (ext === "docx") return extractDocx(bytes);
  if (ext === "xlsx") return extractXlsx(bytes);
  return "";
}

function decodePlain(bytes: Buffer): string {
  if (bytes.includes(0)) return "";
  return bytes.toString("utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
}

function extractPdf(bytes: Buffer): string {
  const chunks = pdfStreams(bytes);
  const parts: string[] = [];
  for (const chunk of chunks) parts.push(...pdfLiterals(chunk.toString("latin1")));
  return parts.join(" ").replace(/[ \t]{2,}/g, " ").replace(/ *\n */g, "\n").trim();
}

function pdfStreams(bytes: Buffer): Buffer[] {
  const found: Buffer[] = [];
  const marker = Buffer.from("stream");
  const end = Buffer.from("endstream");
  let cursor = 0;
  while (cursor < bytes.length) {
    const at = indexOfToken(bytes, marker, cursor);
    if (at < 0) break;
    let dataStart = at + marker.length;
    if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) dataStart += 2;
    else if (bytes[dataStart] === 0x0a) dataStart += 1;
    const stop = bytes.indexOf(end, dataStart);
    if (stop < 0) break;
    let dataEnd = stop;
    if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0a) dataEnd -= 1;
    if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0d) dataEnd -= 1;
    const dict = bytes.subarray(Math.max(0, at - 300), at).toString("latin1");
    let raw = bytes.subarray(dataStart, dataEnd);
    if (dict.includes("FlateDecode") && raw.length) {
      try {
        raw = inflateSync(raw);
      } catch {
        try {
          raw = inflateRawSync(raw);
        } catch {
          raw = Buffer.alloc(0);
        }
      }
    }
    if (raw.length) found.push(raw);
    cursor = stop + end.length;
  }
  return found.length ? found : [bytes];
}

function indexOfToken(bytes: Buffer, token: Buffer, from: number): number {
  let cursor = from;
  while (cursor < bytes.length) {
    const at = bytes.indexOf(token, cursor);
    if (at < 0) return -1;
    const prev = at > 0 ? bytes[at - 1] : 0;
    // "endstream" contains "stream"; the byte before that match is "d".
    if (prev !== 0x64 && (at === 0 || prev === 0x0a || prev === 0x0d || prev === 0x20)) return at;
    cursor = at + token.length;
  }
  return -1;
}

function pdfLiterals(content: string): string[] {
  const found: string[] = [];
  for (let i = 0; i < content.length; i += 1) {
    if (content[i] !== "(") continue;
    let out = "";
    let depth = 1;
    let j = i + 1;
    let ok = true;
    for (; j < content.length && depth > 0; j += 1) {
      const ch = content[j];
      if (ch === "\\") {
        const next = content[j + 1];
        if (next === undefined) { ok = false; break; }
        const named: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
        if (named[next] !== undefined) { out += named[next]; j += 1; continue; }
        if (next >= "0" && next <= "7") {
          let oct = next;
          let k = j + 2;
          if (content[k] >= "0" && content[k] <= "7") { oct += content[k]; k += 1; }
          if (content[k] >= "0" && content[k] <= "7") { oct += content[k]; k += 1; }
          out += String.fromCharCode(Number.parseInt(oct, 8));
          j = k - 1;
          continue;
        }
        if (next === "\n" || next === "\r") { j += 1; continue; }
        out += next;
        j += 1;
        continue;
      }
      if (ch === "(") { depth += 1; out += ch; continue; }
      if (ch === ")") { depth -= 1; if (depth > 0) out += ch; continue; }
      if (ch === "\0") { ok = false; break; }
      out += ch;
    }
    if (ok && depth === 0 && /[A-Za-z]/.test(out)) found.push(out.trim());
    if (j > i) i = j - 1;
  }
  return found.filter((item) => item.length > 0);
}

function extractDocx(bytes: Buffer): string {
  const xml = unzipEntries(bytes).get("word/document.xml");
  if (!xml) return "";
  const marked = xml.toString("utf8")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n");
  return decodeXml(marked.replace(/<[^>]+>/g, "")).replace(/\n{3,}/g, "\n\n").trim();
}

function extractXlsx(bytes: Buffer): string {
  const entries = unzipEntries(bytes);
  const sharedXml = entries.get("xl/sharedStrings.xml");
  const shared = sharedXml ? sharedStrings(sharedXml.toString("utf8")) : [];
  const sheets = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort();
  const lines: string[] = [];
  for (const sheet of sheets) {
    const xml = entries.get(sheet)?.toString("utf8") ?? "";
    for (const row of xml.split(/<row\b[^>]*>/).slice(1)) {
      const cells: string[] = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let match = cellRe.exec(row);
      while (match) {
        const attrs = match[1];
        const body = match[2];
        const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "";
        const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
        const inline = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((item) => decodeXml(item[1])).join("");
        if (type === "s") cells.push(shared[Number(value)] ?? "");
        else if (inline) cells.push(inline);
        else cells.push(decodeXml(value));
        match = cellRe.exec(row);
      }
      if (cells.some((cell) => cell.trim())) lines.push(cells.join("\t"));
    }
  }
  return lines.join("\n").trim();
}

function sharedStrings(xml: string): string[] {
  return xml.split(/<si\b[^>]*>/).slice(1).map((item) => {
    const texts = [...item.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]));
    return texts.join("") || decodeXml(item.replace(/<[^>]+>/g, ""));
  });
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => safeChar(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeChar(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function safeChar(code: number): string {
  if (!Number.isFinite(code) || code < 9 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "";
  return String.fromCodePoint(code);
}

/** Read a zip (store or deflate). Names use forward slashes. */
export function unzipEntries(bytes: Buffer): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  const eocd = findEocd(bytes);
  if (eocd < 0) return map;
  const count = bytes.readUInt16LE(eocd + 10);
  let offset = bytes.readUInt32LE(eocd + 16);
  for (let i = 0; i < count && offset + 46 <= bytes.length; i += 1) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(offset + 10);
    const compSize = bytes.readUInt32LE(offset + 20);
    const nameLen = bytes.readUInt16LE(offset + 28);
    const extraLen = bytes.readUInt16LE(offset + 30);
    const commentLen = bytes.readUInt16LE(offset + 32);
    const localOff = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLen).toString("utf8").replaceAll("\\", "/");
    offset += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    const data = readLocal(bytes, localOff, method, compSize);
    if (data) map.set(name, data);
  }
  return map;
}

function findEocd(bytes: Buffer): number {
  const sig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const start = Math.max(0, bytes.length - (22 + 0xffff));
  const at = bytes.lastIndexOf(sig, bytes.length);
  return at >= start ? at : -1;
}

function readLocal(bytes: Buffer, localOff: number, method: number, compSize: number): Buffer | null {
  if (localOff < 0 || localOff + 30 > bytes.length || bytes.readUInt32LE(localOff) !== 0x04034b50) return null;
  const flags = bytes.readUInt16LE(localOff + 6);
  if (flags & 0x1) return null;
  const nameLen = bytes.readUInt16LE(localOff + 26);
  const extraLen = bytes.readUInt16LE(localOff + 28);
  const start = localOff + 30 + nameLen + extraLen;
  const end = start + compSize;
  if (start < 0 || end > bytes.length) return null;
  const comp = bytes.subarray(start, end);
  if (method === 0) return Buffer.from(comp);
  if (method === 8) {
    try { return inflateRawSync(comp); } catch { return null; }
  }
  return null;
}

function decodeAttachment(value: unknown): Buffer {
  let text = String(value ?? "").replace(/\s/g, "");
  const comma = text.indexOf(",");
  if (text.startsWith("data:") && comma > 0) text = text.slice(comma + 1);
  const maxChars = Math.ceil(ATTACHMENT_MAX_BYTES / 3) * 4 + 8;
  if (!text || text.length > maxChars) throw new Error(attachmentTooLarge());
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw new Error(ATTACHMENT_UNREADABLE);
  const bytes = Buffer.from(text, "base64");
  if (bytes.length === 0) throw new Error(ATTACHMENT_EMPTY);
  if (bytes.length > ATTACHMENT_MAX_BYTES) throw new Error(attachmentTooLarge());
  return bytes;
}

/** Store phone uploads under the desk data directory. The chat then points at those files. */
export function savePhoneAttachments(
  dataDir: string,
  slug: string,
  raw: unknown,
): { name: string; path: string; bytes: number }[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(ATTACHMENT_UNREADABLE);
  if (raw.length === 0) return [];
  if (raw.length > ATTACHMENT_MAX_COUNT) throw new Error(ATTACHMENT_TOO_MANY);
  const dir = path.join(dataDir, "attachments", slug);
  const root = path.resolve(dir) + path.sep;
  const prepared = raw.map((item) => {
    if (!item || typeof item !== "object") throw new Error(ATTACHMENT_UNREADABLE);
    const record = item as { name?: unknown; base64?: unknown };
    const name = safeAttachmentName(String(record.name ?? ""));
    const bytes = decodeAttachment(record.base64);
    return { name, bytes };
  });
  mkdirSync(dir, { recursive: true });
  return prepared.map((file) => {
    const dest = path.resolve(dir, `${randomUUID()}-${file.name}`);
    if (!dest.startsWith(root)) throw new Error(ATTACHMENT_UNREADABLE);
    writeFileSync(dest, file.bytes);
    return { name: file.name, path: dest, bytes: file.bytes.length };
  });
}
