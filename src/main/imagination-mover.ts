import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";

export type MoveReport = {
  moved: string[];
  waiting: string[];
  kept: string[];
};

type MoveIo = {
  copy?: (from: string, to: string) => void;
};

function digest(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function sameFile(left: string, right: string): boolean {
  try {
    const a = statSync(left);
    const b = statSync(right);
    if (!a.isFile() || !b.isFile() || a.size !== b.size) return false;
    return digest(left) === digest(right);
  } catch {
    return false;
  }
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function walkFiles(dir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile() && !entry.name.endsWith(".mybot-partial")) out.push(full);
  }
}

function removeStaged(staging: string, file: string): boolean {
  const resolved = path.resolve(file);
  if (!isInside(staging, resolved)) return false;
  try {
    const info = lstatSync(resolved);
    if (info.isSymbolicLink() || !info.isFile()) return false;
    unlinkSync(resolved);
    return true;
  } catch {
    return false;
  }
}

export function moveStagedFiles(staging: string, hub: string, hubReady: boolean, io: MoveIo = {}): MoveReport {
  const moved: string[] = [];
  const waiting: string[] = [];
  const kept: string[] = [];
  const copy = io.copy ?? copyFileSync;
  const files: string[] = [];
  const outputRoot = path.resolve(staging, "output");
  walkFiles(outputRoot, files);
  for (const file of files) {
    const rel = path.relative(path.resolve(staging), path.resolve(file));
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      kept.push(file);
      continue;
    }
    if (!hubReady) {
      waiting.push(rel);
      continue;
    }
    const dest = path.resolve(hub, rel);
    if (!isInside(hub, dest)) {
      kept.push(rel);
      continue;
    }
    if (existsSync(dest) && sameFile(file, dest)) {
      if (removeStaged(staging, file)) moved.push(rel);
      else kept.push(rel);
      continue;
    }
    const partial = path.join(path.dirname(dest), `${path.basename(dest)}.mybot-partial`);
    if (!isInside(hub, partial)) {
      kept.push(rel);
      continue;
    }
    try {
      mkdirSync(path.dirname(dest), { recursive: true });
      copy(file, partial);
    } catch {
      try { if (existsSync(partial)) unlinkSync(partial); } catch { /* The partial is inside the hub. */ }
      kept.push(rel);
      continue;
    }
    if (!sameFile(file, partial)) {
      try { unlinkSync(partial); } catch { /* Leave the staged file. The hub copy did not match. */ }
      kept.push(rel);
      continue;
    }
    try {
      if (existsSync(dest)) unlinkSync(dest);
      copyFileSync(partial, dest);
      unlinkSync(partial);
    } catch {
      kept.push(rel);
      continue;
    }
    if (!sameFile(file, dest)) {
      kept.push(rel);
      continue;
    }
    if (removeStaged(staging, file)) moved.push(rel);
    else kept.push(rel);
  }
  return { moved, waiting, kept };
}

export function stageHubInputs(staging: string, hub: string, names: readonly string[], hubReady: boolean): { staged: string[]; missing: string[] } {
  const staged: string[] = [];
  const missing: string[] = [];
  if (!hubReady) return { staged, missing: names.map(String) };
  const inputRoot = path.join(hub, "input");
  const stageRoot = path.join(staging, "input");
  for (const name of names) {
    const parts = name.replace(/\\/g, "/").split("/").filter(Boolean);
    if (!parts.length || parts.some((part) => part === "." || part === "..")) {
      missing.push(name);
      continue;
    }
    const rel = parts.join(path.sep);
    const source = path.resolve(inputRoot, rel);
    const dest = path.resolve(stageRoot, rel);
    if (!isInside(inputRoot, source) || !isInside(stageRoot, dest) || !existsSync(source)) {
      missing.push(name);
      continue;
    }
    try {
      if (!statSync(source).isFile()) {
        missing.push(name);
        continue;
      }
      if (!(existsSync(dest) && sameFile(source, dest))) {
        mkdirSync(path.dirname(dest), { recursive: true });
        copyFileSync(source, dest);
      }
    } catch {
      missing.push(name);
      continue;
    }
    if (sameFile(source, dest) && existsSync(source)) staged.push(rel);
    else missing.push(name);
  }
  return { staged, missing };
}
