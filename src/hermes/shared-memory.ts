import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { SharedFact } from "../shared/types";
import { atomicWrite } from "./atomic";
import { MEMORY_CAP, trimMemoryLines } from "./memory-trim";

export type { SharedFact };

type SharedFile = { facts: SharedFact[] };

function fileFor(dataDir: string): string {
  return path.join(dataDir, "shared-memory.json");
}

function clean(value: string): string {
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text || text.length > 2000 || text.includes("\0")) throw new Error("Write a short fact, up to 2000 characters.");
  return text;
}

function readFile(dataDir: string): SharedFact[] {
  const file = fileFor(dataDir);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as SharedFile;
    if (!Array.isArray(parsed.facts)) return [];
    return parsed.facts.flatMap((fact) => {
      if (!fact || typeof fact.text !== "string" || !fact.text.trim()) return [];
      return [{
        id: typeof fact.id === "string" && fact.id ? fact.id : randomUUID(),
        text: fact.text.trim().slice(0, 2000),
        updatedAt: typeof fact.updatedAt === "string" ? fact.updatedAt : new Date().toISOString(),
      }];
    }).slice(0, 200);
  } catch {
    return [];
  }
}

function writeFile(dataDir: string, facts: SharedFact[]): void {
  mkdirSync(dataDir, { recursive: true });
  atomicWrite(fileFor(dataDir), `${JSON.stringify({ facts }, null, 2)}\n`);
}

export function listSharedMemory(dataDir: string): SharedFact[] {
  return readFile(dataDir);
}

export function addSharedFact(dataDir: string, value: string): SharedFact {
  const facts = readFile(dataDir);
  const fact: SharedFact = { id: randomUUID(), text: clean(value), updatedAt: new Date().toISOString() };
  facts.push(fact);
  writeFile(dataDir, facts);
  return fact;
}

export function editSharedFact(dataDir: string, id: string, value: string): void {
  const facts = readFile(dataDir);
  const index = facts.findIndex((fact) => fact.id === id);
  if (index < 0) throw new Error("That shared fact is not in the list.");
  facts[index] = { ...facts[index], text: clean(value), updatedAt: new Date().toISOString() };
  writeFile(dataDir, facts);
}

export function removeSharedFact(dataDir: string, id: string): void {
  const facts = readFile(dataDir);
  const next = facts.filter((fact) => fact.id !== id);
  if (next.length === facts.length) throw new Error("That shared fact is not in the list.");
  writeFile(dataDir, next);
}

export function sharedMemoryBlock(facts: SharedFact[], options: { query?: string; all?: boolean; cap?: number } = {}): string {
  if (!facts.length) return "";
  const full = `Shared memory, the same for every bot:\n${facts.map((fact) => `- ${fact.text}`).join("\n")}`;
  if (options.all || full.length <= (options.cap ?? MEMORY_CAP)) return full;
  const lines = facts.map((fact) => `- ${fact.text}`);
  const trimmed = trimMemoryLines(lines, options.query ?? "", Math.max(0, (options.cap ?? MEMORY_CAP) - "Shared memory, the same for every bot:\n".length));
  return `Shared memory, the same for every bot:\n${trimmed}`;
}
