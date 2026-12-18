import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { DeskGroup } from "../shared/types";
import { atomicWrite } from "./atomic";
import { recordDeletedGroup } from "./backup-sync";

export type { DeskGroup };

type GroupFile = { groups: DeskGroup[] };

function fileFor(dataDir: string): string {
  return path.join(dataDir, "groups.json");
}

function cleanName(value: string): string {
  const name = value.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new Error("Give the group a name.");
  return name;
}

function cleanMembers(members: string[]): string[] {
  const unique = [...new Set(members.map((slug) => slug.trim()).filter((slug) => /^[a-z][a-z0-9_-]{0,31}$/.test(slug)))];
  if (!unique.length || unique.length > 8) throw new Error("Choose between one and eight bots.");
  return unique;
}

function readGroups(dataDir: string): DeskGroup[] {
  const file = fileFor(dataDir);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as GroupFile;
    if (!Array.isArray(parsed.groups)) return [];
    return parsed.groups.flatMap((group) => {
      if (!group || !/^[a-z0-9]{8}$/.test(group.id) || typeof group.name !== "string") return [];
      const members = Array.isArray(group.members) ? group.members.filter((slug) => typeof slug === "string") : [];
      if (!members.length) return [];
      return [{ id: group.id, name: group.name.slice(0, 60), members: members.slice(0, 8) }];
    }).slice(0, 40);
  } catch {
    return [];
  }
}

function writeGroups(dataDir: string, groups: DeskGroup[]): void {
  mkdirSync(dataDir, { recursive: true });
  atomicWrite(fileFor(dataDir), `${JSON.stringify({ groups }, null, 2)}\n`);
}

export function listGroups(dataDir: string): DeskGroup[] {
  return readGroups(dataDir);
}

export function createGroup(dataDir: string, name: string, members: string[]): DeskGroup {
  const group: DeskGroup = { id: randomBytes(4).toString("hex"), name: cleanName(name), members: cleanMembers(members) };
  writeGroups(dataDir, [group, ...readGroups(dataDir)].slice(0, 40));
  return group;
}

export function removeGroup(dataDir: string, id: string): void {
  const groups = readGroups(dataDir);
  const next = groups.filter((group) => group.id !== id);
  if (next.length === groups.length) throw new Error("That group is not on this computer.");
  writeGroups(dataDir, next);
  recordDeletedGroup(dataDir, id);
}

export function groupSlug(id: string): string {
  if (!/^[a-z0-9]{8}$/.test(id)) throw new Error("That group is not on this computer.");
  return `group-${id}`;
}

export function groupIdFromSlug(slug: string): string | null {
  const match = slug.match(/^group-([a-z0-9]{8})$/);
  return match ? match[1] : null;
}
