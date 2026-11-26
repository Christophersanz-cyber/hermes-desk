import { existsSync, openSync, readSync, closeSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { FileReadResult } from "../shared/cloud";

/** Largest slice of a file the worker sends back for one file_read job. */
export const FILE_READ_LIMIT = 512 * 1024;

function inside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Resolves a requested path to a real file inside one of the allow-listed folders.
 * Symlinks and junctions are resolved first, so a link cannot point outside the list.
 */
export function allowedFile(requested: string, folders: string[]): string {
  const raw = String(requested || "").trim();
  if (!raw || raw.length > 1000 || raw.includes("\0")) throw new Error("That file is not in a folder you shared with the cloud.");
  const roots = folders.flatMap((folder) => {
    try {
      return existsSync(folder) ? [realpathSync(path.resolve(folder))] : [];
    } catch {
      return [];
    }
  });
  if (roots.length === 0) throw new Error("No folders are shared with the cloud. Add one in My Bot Settings, Mobile, Cloud.");
  const candidates = path.isAbsolute(raw) ? [path.resolve(raw)] : roots.map((root) => path.resolve(root, raw));
  for (const candidate of candidates) {
    if (!roots.some((root) => inside(root, candidate))) continue;
    if (!existsSync(candidate)) continue;
    let real: string;
    try {
      real = realpathSync(candidate);
    } catch {
      continue;
    }
    if (!roots.some((root) => inside(root, real))) continue;
    if (!statSync(real).isFile()) continue;
    return real;
  }
  throw new Error("That file is not in a folder you shared with the cloud.");
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8000));
  return sample.includes(0);
}

export function readAllowedFile(requested: string, folders: string[]): FileReadResult {
  const file = allowedFile(requested, folders);
  const size = statSync(file).size;
  const length = Math.min(size, FILE_READ_LIMIT);
  const buffer = Buffer.alloc(length);
  const fd = openSync(file, "r");
  try {
    let offset = 0;
    while (offset < length) {
      const read = readSync(fd, buffer, offset, length - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
  } finally {
    closeSync(fd);
  }
  const binary = looksBinary(buffer);
  return {
    name: path.basename(file),
    size,
    encoding: binary ? "base64" : "utf8",
    content: binary ? buffer.toString("base64") : buffer.toString("utf8"),
    truncated: size > length,
  };
}
