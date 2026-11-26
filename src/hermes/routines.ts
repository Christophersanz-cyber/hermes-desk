import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import type { DeskRoutine } from "../shared/types";

type File = { routines?: DeskRoutine[] };

function filePath(dataDir: string): string {
  return path.join(dataDir, "routines.json");
}

function readAll(dataDir: string): DeskRoutine[] {
  try {
    const parsed = JSON.parse(readFileSync(filePath(dataDir), "utf8")) as File;
    return Array.isArray(parsed.routines) ? parsed.routines.filter(valid) : [];
  } catch {
    return [];
  }
}

function valid(item: DeskRoutine): boolean {
  return Boolean(item && typeof item.id === "string" && typeof item.slug === "string" && typeof item.name === "string" && typeof item.match === "string" && typeof item.prompt === "string");
}

function saveAll(dataDir: string, routines: DeskRoutine[]) {
  atomicWrite(filePath(dataDir), JSON.stringify({ routines }, null, 2));
}

export function listRoutines(dataDir: string, slug: string): DeskRoutine[] {
  return readAll(dataDir).filter((item) => item.slug === slug);
}

export function matchingRoutines(routines: DeskRoutine[], text: string): DeskRoutine[] {
  const hay = text.toLowerCase();
  return routines.filter((item) => item.enabled && item.match.trim() && hay.includes(item.match.trim().toLowerCase()));
}

export function routineNote(matches: DeskRoutine[]): string {
  if (!matches.length) return "";
  return matches.map((item) => `Routine ${item.name}: ${item.prompt}`).join("\n");
}

function clean(input: { name: string; match: string; prompt: string }) {
  const name = input.name.trim().slice(0, 80);
  const match = input.match.trim().slice(0, 120);
  const prompt = input.prompt.trim().slice(0, 2000);
  if (!name || !match || !prompt || /[\r\n]/.test(match)) {
    throw new Error("A routine needs a name, a match, and an instruction.");
  }
  return { name, match, prompt };
}

export function saveRoutine(
  dataDir: string,
  slug: string,
  input: { id?: string; name: string; match: string; prompt: string; enabled?: boolean },
): DeskRoutine {
  const fields = clean(input);
  const all = readAll(dataDir);
  const id = input.id && /^[a-f0-9]{8}$/.test(input.id) ? input.id : randomBytes(4).toString("hex");
  const next: DeskRoutine = {
    id,
    slug,
    name: fields.name,
    match: fields.match,
    prompt: fields.prompt,
    enabled: input.enabled !== false,
  };
  const index = all.findIndex((item) => item.id === id && item.slug === slug);
  if (input.id && index < 0) throw new Error("That routine is not on this computer.");
  if (index >= 0) all[index] = next;
  else all.push(next);
  saveAll(dataDir, all);
  return next;
}

export function deleteRoutine(dataDir: string, slug: string, id: string): void {
  if (!/^[a-f0-9]{8}$/.test(id)) throw new Error("That routine is not on this computer.");
  const all = readAll(dataDir);
  const next = all.filter((item) => !(item.id === id && item.slug === slug));
  if (next.length === all.length) throw new Error("That routine is not on this computer.");
  saveAll(dataDir, next);
}
