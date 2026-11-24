import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { MemorySnapshot } from "../shared/types";
import { assertInside, atomicWrite } from "./atomic";
import { assertWritableProfile } from "./protected";

const FILES = [
  { relative: "memories/MEMORY.md", label: "Memory" },
  { relative: "memories/USER.md", label: "User" },
  { relative: "MEMORY.md", label: "Memory" },
  { relative: "USER.md", label: "User" },
] as const;

function entryPattern(): RegExp {
  return /(?:^|\n)([ \t]{0,3}[-*][ \t]+[^\n]*(?:\n[ \t]{2,}[^\n]*)*)/g;
}

type Span = { start: number; end: number; text: string };

function cleanText(value: string): string {
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text || text.length > 2000 || /[\0]/.test(text)) throw new Error("Write a short memory, up to 2000 characters.");
  return text;
}

function bullet(text: string): string {
  const lines = text.split("\n");
  return `- ${lines[0]}${lines.slice(1).map((line) => `\n  ${line}`).join("")}\n`;
}

function spans(content: string): Span[] {
  const found: Span[] = [];
  for (const match of content.matchAll(entryPattern())) {
    const block = match[1] ?? "";
    const start = match.index ?? 0;
    const offset = match[0].startsWith("\n") ? 1 : 0;
    const body = block.replace(/^[ \t]{0,3}[-*][ \t]+/, "").replace(/\n[ \t]{2,}/g, "\n").trim();
    if (!body) continue;
    found.push({ start: start + offset, end: start + match[0].length, text: body });
  }
  return found;
}

function known(relative: string): (typeof FILES)[number] | undefined {
  return FILES.find((file) => file.relative === relative);
}

function readKnown(profileDir: string, relative: string): { full: string; text: string } | null {
  const spec = known(relative);
  if (!spec) return null;
  const full = assertInside(profileDir, path.join(profileDir, spec.relative));
  if (!existsSync(full)) return null;
  const info = statSync(full);
  if (!info.isFile() || info.size > 1_000_000) return null;
  return { full, text: readFileSync(full, "utf8") };
}

function backupBeside(full: string): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  copyFileSync(full, `${full}.${stamp}.bak`);
}

function rewrite(full: string, after: string): void {
  const body = after.length === 0 ? "\n" : after;
  backupBeside(full);
  atomicWrite(full, body.endsWith("\n") ? body : `${body}\n`);
}

export function listMemories(profileDir: string): Omit<MemorySnapshot, "protected"> {
  const entries: MemorySnapshot["entries"] = [];
  const untouched: string[] = [];
  for (const spec of FILES) {
    const loaded = readKnown(profileDir, spec.relative);
    if (!loaded) {
      const full = path.join(profileDir, spec.relative);
      if (existsSync(full)) {
        try {
          if (statSync(full).isFile() && statSync(full).size > 1_000_000) untouched.push(spec.relative);
        } catch {
          untouched.push(spec.relative);
        }
      }
      continue;
    }
    const parsed = spans(loaded.text);
    if (!parsed.length && loaded.text.trim()) untouched.push(spec.relative);
    parsed.forEach((span, index) => {
      entries.push({ id: `${spec.relative}#${index}`, file: spec.relative, label: spec.label, text: span.text });
    });
  }
  return { entries, untouched };
}

function targetFile(profileDir: string, kind: "memory" | "user"): string {
  if (kind === "memory") {
    if (!existsSync(path.join(profileDir, "memories", "MEMORY.md")) && existsSync(path.join(profileDir, "MEMORY.md"))) return "MEMORY.md";
    return "memories/MEMORY.md";
  }
  if (existsSync(path.join(profileDir, "memories", "USER.md"))) return "memories/USER.md";
  if (existsSync(path.join(profileDir, "USER.md"))) return "USER.md";
  return "memories/USER.md";
}

export function addMemory(profileDir: string, slug: string, kind: "memory" | "user", value: string): void {
  assertWritableProfile(slug);
  const text = cleanText(value);
  const relative = targetFile(profileDir, kind);
  const full = assertInside(profileDir, path.join(profileDir, relative));
  const line = bullet(text);
  if (!existsSync(full)) {
    mkdirSync(path.dirname(full), { recursive: true });
    const title = kind === "user" ? "User" : "Memory";
    atomicWrite(full, `# ${title}\n\n${line}`);
    return;
  }
  const original = readFileSync(full, "utf8");
  const next = original.endsWith("\n") || original.length === 0 ? `${original}${line}` : `${original}\n${line}`;
  if (!next.startsWith(original) || next.length <= original.length) throw new Error("The memory file was left unchanged.");
  rewrite(full, next);
}

export function changeMemory(profileDir: string, slug: string, id: string, value: string | null): void {
  assertWritableProfile(slug);
  const match = /^(memories\/MEMORY\.md|memories\/USER\.md|MEMORY\.md|USER\.md)#(\d+)$/.exec(id);
  if (!match) throw new Error("That memory is not in this profile.");
  const relative = match[1];
  const index = Number(match[2]);
  const loaded = readKnown(profileDir, relative);
  if (!loaded) throw new Error("That memory file is not on this profile.");
  const parsed = spans(loaded.text);
  const span = parsed[index];
  if (!span) throw new Error("That memory is no longer in the file.");
  const nextText = value === null ? null : cleanText(value);
  const replacement = nextText === null ? "" : bullet(nextText);
  const next = `${loaded.text.slice(0, span.start)}${replacement}${loaded.text.slice(span.end)}`;
  const expected = parsed.map((item, itemIndex) => (itemIndex === index ? nextText : item.text)).filter((item): item is string => item !== null);
  const got = spans(next).map((item) => item.text);
  if (got.length !== expected.length || got.some((item, itemIndex) => item !== expected[itemIndex])) {
    throw new Error("The memory file was left unchanged.");
  }
  rewrite(loaded.full, next);
}
