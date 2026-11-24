import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import path from "node:path";

function locate(target: string): string {
  const missing: string[] = [];
  let current = path.resolve(target);
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) throw new Error("That path is outside this profile.");
    missing.push(path.basename(current));
    current = parent;
  }
  let real = realpathSync(current);
  for (const part of missing.reverse()) real = path.join(real, part);
  return real;
}

export function assertInside(root: string, target: string): string {
  if (!existsSync(root)) throw new Error("That path is outside this profile.");
  const realRoot = realpathSync(path.resolve(root));
  const realTarget = locate(target);
  const rel = path.relative(realRoot, realTarget);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("That path is outside this profile.");
  return realTarget;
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
  pruneProfileHistory(profileDir);
  return dest;
}

export function readBackup(profileDir: string, backupPath: string): string {
  const root = path.join(profileDir, ".hermes-desk-backups");
  const resolved = assertInside(root, backupPath);
  return readFileSync(resolved, "utf8");
}

export function pruneProfileHistory(profileDir: string): void {
  const backups = path.join(profileDir, ".hermes-desk-backups");
  if (existsSync(backups)) {
    for (const entry of readdirSync(backups)) {
      const dir = path.join(backups, entry);
      if (!statSync(dir).isDirectory()) continue;
      const files = readdirSync(dir)
        .filter((name) => name.endsWith(".bak"))
        .map((name) => path.join(dir, name))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
      for (const stale of files.slice(20)) unlinkSync(stale);
    }
  }
  const trash = path.join(profileDir, ".hermes-desk-trash");
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      const info = statSync(full);
      if (info.isDirectory()) walk(full);
      else if (info.mtimeMs < cutoff) unlinkSync(full);
    }
  };
  walk(trash);
}
