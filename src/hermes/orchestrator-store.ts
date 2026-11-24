import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { MemorySnapshot } from "../shared/types";
import { atomicWrite } from "./atomic";

export type TaskStatus = "running" | "done" | "failed" | "cancelled";

export type TaskRecord = {
  id: string;
  title: string;
  tool: string;
  status: TaskStatus;
  logs: string[];
  createdAt: string;
  finishedAt: string | null;
};

type MemoryFile = { entries: { id: string; label: string; text: string }[] };
type TaskFile = { tasks: TaskRecord[] };

function memoryPath(dataDir: string): string {
  return path.join(dataDir, "orchestrator-memory.json");
}

function taskPath(dataDir: string): string {
  return path.join(dataDir, "tasks.json");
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

export function readOrchestratorMemory(dataDir: string): MemorySnapshot {
  const file = readJson<MemoryFile>(memoryPath(dataDir), { entries: [] });
  const entries = Array.isArray(file.entries) ? file.entries.flatMap((entry) => {
    if (!entry || typeof entry.text !== "string" || !entry.text.trim()) return [];
    return [{
      id: typeof entry.id === "string" ? entry.id : randomUUID(),
      file: "orchestrator-memory.json",
      label: entry.label === "Preference" ? "Preference" : "Tool note",
      text: entry.text,
    }];
  }) : [];
  return { entries, untouched: [], protected: false };
}

function saveMemory(dataDir: string, entries: MemorySnapshot["entries"]): void {
  writeJson(memoryPath(dataDir), {
    entries: entries.map((entry) => ({ id: entry.id, label: entry.label, text: entry.text })),
  });
}

function clean(value: string): string {
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text || text.length > 2000 || text.includes("\0")) throw new Error("Write a short memory, up to 2000 characters.");
  return text;
}

export function addOrchestratorMemory(dataDir: string, kind: "memory" | "user", value: string): void {
  const snapshot = readOrchestratorMemory(dataDir);
  snapshot.entries.push({
    id: randomUUID(),
    file: "orchestrator-memory.json",
    label: kind === "user" ? "Preference" : "Tool note",
    text: clean(value),
  });
  saveMemory(dataDir, snapshot.entries);
}

export function changeOrchestratorMemory(dataDir: string, id: string, value: string | null): void {
  const snapshot = readOrchestratorMemory(dataDir);
  const next = snapshot.entries.flatMap((entry) => {
    if (entry.id !== id) return [entry];
    if (value === null) return [];
    return [{ ...entry, text: clean(value) }];
  });
  if (next.length === snapshot.entries.length && value !== null && !snapshot.entries.some((entry) => entry.id === id)) {
    throw new Error("That memory is not in the list.");
  }
  saveMemory(dataDir, next);
}

export function readTasks(dataDir: string): TaskRecord[] {
  const file = readJson<TaskFile>(taskPath(dataDir), { tasks: [] });
  if (!Array.isArray(file.tasks)) return [];
  return file.tasks.filter((task) => task && typeof task.id === "string").slice(0, 40);
}

export function writeTasks(dataDir: string, tasks: TaskRecord[]): void {
  writeJson(taskPath(dataDir), { tasks: tasks.slice(0, 40) });
}
