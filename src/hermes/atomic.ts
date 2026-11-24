import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import path from "node:path";

export function assertInside(root: string, target: string): string {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  const rel = path.relative(base, resolved);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return resolved;
  throw new Error("That path is outside this profile.");
}

export function atomicWrite(dest: string, content: string | Buffer): void {
  const dir = path.dirname(dest);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(dest)}.${process.pid}.${Date.now()}.tmp`);
  const fd = openSync(tmp, "w", 0o600);
  try {
    const buf = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    writeSync(fd, buf);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    renameSync(tmp, dest);
  } catch {
    const holding = `${dest}.replacing-${process.pid}`;
    try {
      if (existsSync(dest)) renameSync(dest, holding);
      renameSync(tmp, dest);
      if (existsSync(holding)) unlinkSync(holding);
    } catch (error) {
      if (existsSync(tmp)) unlinkSync(tmp);
      if (existsSync(holding) && !existsSync(dest)) renameSync(holding, dest);
      throw error;
    }
  }
}

export function backupFile(profileDir: string, relativePath: string, source: string): string | null {
  if (!existsSync(source)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safe = relativePath.split(path.sep).join("__");
  const dest = path.join(profileDir, ".hermes-desk-backups", safe, `${stamp}.bak`);
  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(source, dest);
  return dest;
}

export function readBackup(profileDir: string, backupPath: string): string {
  const root = path.join(profileDir, ".hermes-desk-backups");
  const resolved = assertInside(root, backupPath);
  return readFileSync(resolved, "utf8");
}
