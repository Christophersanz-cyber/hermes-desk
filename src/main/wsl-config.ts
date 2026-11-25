import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readWslMemory, wslConfigWithMemory, type WslMemoryReport } from "../shared/wsl-memory";

export function wslConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.USERPROFILE || "";
  return home ? path.join(home, ".wslconfig") : "";
}

export function inspectWsl(file = wslConfigPath()): WslMemoryReport {
  if (!file || !existsSync(file)) return readWslMemory(null);
  try {
    return readWslMemory(readFileSync(file, "utf8"));
  } catch {
    return readWslMemory(null);
  }
}

export function fixWsl(file = wslConfigPath(), now = new Date()): { report: WslMemoryReport; backup: string; detail: string } {
  if (!file) throw new Error("The Windows profile folder was not found.");
  const hadFile = existsSync(file);
  const current = hadFile ? readFileSync(file, "utf8") : "";
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const backup = `${file}.bak-${stamp}`;
  if (hadFile) copyFileSync(file, backup);
  const next = wslConfigWithMemory(current);
  writeFileSync(file, next);
  return {
    report: readWslMemory(next),
    backup: hadFile ? path.basename(backup) : "",
    detail: "Saved .wslconfig. WSL will restart when it is idle so the new memory applies.",
  };
}
