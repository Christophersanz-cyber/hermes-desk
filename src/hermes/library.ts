import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { DeskPage, LibraryEntry, PageDocument } from "../shared/types";
import { carryChecklistDone, documentFromLegacy, pageToMarkdown, parsePageDocument } from "../shared/page";
import { atomicWrite } from "./atomic";

export type { DeskPage, LibraryEntry };

type LibraryFile = { entries: LibraryEntry[] };
type PageFile = { pages: DeskPage[] };

const MEDIA = /\.(png|jpe?g|gif|webp|mp4|webm|mov)$/i;

function libraryPath(dataDir: string): string {
  return path.join(dataDir, "library.json");
}

function pagePath(dataDir: string): string {
  return path.join(dataDir, "pages.json");
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function safeLibraryName(value: string): string {
  const name = value.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name || name === "." || name === ".." || name.includes("..")) throw new Error("Use a short file name.");
  return name;
}

function cleanBody(value: string, max = 20000): string {
  const text = value.replace(/\0/g, "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("Write the page or file text first.");
  if (text.length > max) throw new Error(`That is longer than ${max} characters.`);
  return text;
}

function entries(dataDir: string): LibraryEntry[] {
  const file = readJson<LibraryFile>(libraryPath(dataDir), { entries: [] });
  if (!Array.isArray(file.entries)) return [];
  return file.entries.filter((entry) => entry && typeof entry.id === "string" && typeof entry.slug === "string").slice(0, 400);
}

function pages(dataDir: string): DeskPage[] {
  const file = readJson<PageFile>(pagePath(dataDir), { pages: [] });
  if (!Array.isArray(file.pages)) return [];
  return file.pages.filter((page) => page && typeof page.id === "string").slice(0, 200);
}

export function listLibrary(dataDir: string, slug: string): LibraryEntry[] {
  return entries(dataDir).filter((entry) => entry.slug === slug);
}

export function readPage(dataDir: string, id: string): DeskPage | null {
  const found = pages(dataDir).find((page) => page.id === id) ?? null;
  if (!found?.document) return found;
  const document = parsePageDocument(found.document) ?? found.document;
  return { ...found, document };
}

export function listPages(dataDir: string): { id: string; title: string; slug: string; updatedAt: string }[] {
  return pages(dataDir).map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    updatedAt: page.updatedAt,
  }));
}

export function writePage(dataDir: string, slug: string, title: string, body: string, document?: PageDocument): DeskPage {
  const name = safeLibraryName(title);
  const text = cleanBody(body, 80_000);
  const now = new Date().toISOString();
  const page: DeskPage = {
    id: randomUUID(),
    slug,
    title: name,
    body: text,
    createdAt: now,
    updatedAt: now,
    document: document ?? documentFromLegacy(name, text),
  };
  writeJson(pagePath(dataDir), { pages: [page, ...pages(dataDir)].slice(0, 200) });
  const entry: LibraryEntry = {
    id: randomUUID(),
    slug,
    name,
    kind: "page",
    createdAt: now,
    pageId: page.id,
    relativePath: "",
  };
  writeJson(libraryPath(dataDir), { entries: [entry, ...entries(dataDir)].slice(0, 400) });
  return page;
}

export function updatePage(dataDir: string, id: string, document: PageDocument, carry = true): DeskPage {
  const current = pages(dataDir);
  const index = current.findIndex((page) => page.id === id);
  if (index < 0) throw new Error("That page is not on this computer.");
  const parsed = parsePageDocument(document) ?? document;
  const previous = parsePageDocument(current[index].document) ?? current[index].document;
  const nextDocument = carry ? carryChecklistDone(previous, parsed) : parsed;
  const now = new Date().toISOString();
  const name = safeLibraryName(nextDocument.title);
  const next: DeskPage = {
    ...current[index],
    title: name,
    body: pageToMarkdown(nextDocument),
    document: nextDocument,
    updatedAt: now,
  };
  const listed = current.slice();
  listed[index] = next;
  writeJson(pagePath(dataDir), { pages: listed });
  const library = entries(dataDir).map((entry) => (
    entry.pageId === id ? { ...entry, name } : entry
  ));
  writeJson(libraryPath(dataDir), { entries: library });
  return next;
}

export function upsertPage(dataDir: string, slug: string, document: PageDocument, pageId?: string): DeskPage {
  const listed = pages(dataDir);
  const existing = pageId
    ? listed.find((page) => page.id === pageId && page.slug === slug)
    : listed.find((page) => page.slug === slug && page.title === safeLibraryName(document.title));
  if (existing) return updatePage(dataDir, existing.id, document, true);
  return writePage(dataDir, slug, document.title, pageToMarkdown(document), document);
}

export function setChecklistItem(dataDir: string, pageId: string, itemId: string, done: boolean): DeskPage {
  const page = readPage(dataDir, pageId);
  if (!page?.document) throw new Error("That page is not on this computer.");
  const id = String(itemId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error("That item is not on this page.");
  let hit = false;
  const sections = page.document.sections.map((section) => {
    if (section.type !== "checklist") return section;
    return {
      ...section,
      items: section.items.map((item) => {
        if (item.id !== id) return item;
        hit = true;
        return { ...item, done };
      }),
    };
  });
  if (!hit) throw new Error("That item is not on this page.");
  return updatePage(dataDir, pageId, { ...page.document, sections }, false);
}

export function clearChecklist(dataDir: string, pageId: string): DeskPage {
  const page = readPage(dataDir, pageId);
  if (!page?.document) throw new Error("That page is not on this computer.");
  const sections = page.document.sections.map((section) => {
    if (section.type !== "checklist") return section;
    return { ...section, items: section.items.map((item) => ({ ...item, done: false })) };
  });
  return updatePage(dataDir, pageId, { ...page.document, sections }, false);
}

export function saveLibraryText(dataDir: string, slug: string, name: string, body: string): LibraryEntry {
  const fileName = safeLibraryName(name);
  const text = cleanBody(body);
  const id = randomUUID();
  const relativePath = path.join("library", slug, `${id}-${fileName}`);
  const full = path.join(dataDir, relativePath);
  mkdirSync(path.dirname(full), { recursive: true });
  atomicWrite(full, text.endsWith("\n") ? text : `${text}\n`);
  const entry: LibraryEntry = {
    id,
    slug,
    name: fileName,
    kind: MEDIA.test(fileName) ? "media" : "file",
    createdAt: new Date().toISOString(),
    pageId: "",
    relativePath,
  };
  writeJson(libraryPath(dataDir), { entries: [entry, ...entries(dataDir)].slice(0, 400) });
  return entry;
}

export function libraryFilePath(dataDir: string, entry: LibraryEntry): string {
  if (!entry.relativePath || entry.relativePath.includes("..")) return "";
  const full = path.resolve(dataDir, entry.relativePath);
  const root = path.resolve(dataDir, "library");
  if (!full.startsWith(`${root}${path.sep}`)) return "";
  return existsSync(full) ? full : "";
}

export function pageRequest(text: string): { title: string; body: string } | null {
  const match = text.match(/^\s*(?:write|make|create)\s+a\s+page\s+(?:called|named)\s+([^\n:]{1,80})(?:\s*[:\n]\s*([\s\S]+))?\s*$/i);
  if (!match) return null;
  return { title: match[1].trim(), body: (match[2] ?? "").trim() };
}

export function fileRequest(text: string): { name: string; body: string } | null {
  const match = text.match(/^\s*save\s+a\s+file\s+named\s+([^\n:]{1,80})(?:\s*[:\n]\s*([\s\S]+))?\s*$/i);
  if (!match) return null;
  return { name: match[1].trim(), body: (match[2] ?? "").trim() };
}
