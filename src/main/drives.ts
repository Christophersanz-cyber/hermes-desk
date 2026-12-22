import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import {
  cleanDrivePath,
  emptyFolderStatus,
  isPersonalDrivePath,
  type DriveFolderStatus,
  type DrivesStatus,
  type LaptopDrive,
} from "../shared/drives";

export type { DriveFolderStatus, DrivesStatus, LaptopDrive };

function letterOf(value: string): string {
  const match = value.trim().match(/^([a-zA-Z])/);
  return match ? match[1]!.toUpperCase() : "";
}

function rootOf(letter: string, root?: string): string {
  const trimmed = (root ?? "").trim();
  if (trimmed) return trimmed.endsWith("\\") || trimmed.endsWith("/") ? trimmed : `${trimmed}\\`;
  return `${letter}:\\`;
}

function parseDriveRows(raw: string): LaptopDrive[] {
  const parsed = JSON.parse(raw) as unknown;
  const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [];
  const drives: LaptopDrive[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as { Name?: unknown; Root?: unknown; Description?: unknown; DisplayRoot?: unknown };
    const letter = letterOf(String(item.Name ?? item.Root ?? ""));
    if (!letter) continue;
    const root = rootOf(letter, typeof item.Root === "string" ? item.Root : "");
    const description = typeof item.Description === "string" ? item.Description.trim() : "";
    const display = typeof item.DisplayRoot === "string" ? item.DisplayRoot.trim() : "";
    const blocked = letter === "J";
    const label = blocked
      ? "Personal — blocked"
      : description || display || `${letter}:`;
    drives.push({ letter, root, label, ...(blocked ? { blocked: true } : {}) });
  }
  return drives;
}

function fallbackDriveLetters(): LaptopDrive[] {
  const drives: LaptopDrive[] = [];
  for (let code = 67; code <= 90; code += 1) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    if (!existsSync(root)) continue;
    const blocked = letter === "J";
    drives.push({
      letter,
      root,
      label: blocked ? "Personal — blocked" : `${letter}:`,
      ...(blocked ? { blocked: true } : {}),
    });
  }
  return drives;
}

/** Lists mounted Windows filesystem drives. Non-Windows returns []. J: is flagged personal/blocked. */
export function listLaptopDrives(platform: NodeJS.Platform = process.platform): LaptopDrive[] {
  if (platform !== "win32") return [];
  try {
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-Command", "Get-PSDrive -PSProvider FileSystem | Select-Object Name,Root,Description,DisplayRoot | ConvertTo-Json"],
      { encoding: "utf8", timeout: 8000, windowsHide: true },
    );
    const stdout = (result.stdout || "").trim();
    if (result.status === 0 && stdout) {
      const parsed = parseDriveRows(stdout);
      if (parsed.length) return parsed;
    }
  } catch {
    // Fall through to drive-letter probing.
  }
  return fallbackDriveLetters();
}

export function inspectDriveFolder(rawPath: string): DriveFolderStatus {
  const path = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!path) return emptyFolderStatus("", "Not set");
  if (isPersonalDrivePath(path)) {
    return { path, exists: false, readable: false, connected: false, reason: "Personal drive J: is blocked" };
  }
  try {
    if (!existsSync(path)) return { path, exists: false, readable: false, connected: false, reason: "Folder not found" };
    const stat = statSync(path);
    if (!stat.isDirectory()) return { path, exists: true, readable: false, connected: false, reason: "Not a folder" };
    try {
      accessSync(path, constants.R_OK);
    } catch {
      return { path, exists: true, readable: false, connected: false, reason: "Folder is not readable" };
    }
    return { path, exists: true, readable: true, connected: true, reason: "Connected" };
  } catch {
    return { path, exists: false, readable: false, connected: false, reason: "Folder not found" };
  }
}

export function drivesStatus(elevationDriveFolder: string, localWorkingFolder: string): DrivesStatus {
  return {
    elevationDrive: inspectDriveFolder(cleanDrivePath(elevationDriveFolder) || elevationDriveFolder.trim()),
    localWorking: inspectDriveFolder(localWorkingFolder),
  };
}

export function assertOpenableDrivePath(targetPath: string): string {
  const path = typeof targetPath === "string" ? targetPath.trim() : "";
  if (!path) throw new Error("Choose a folder first.");
  if (isPersonalDrivePath(path)) throw new Error("J:\\ is Christopher's personal drive and cannot be opened for Elevation.");
  const status = inspectDriveFolder(path);
  if (!status.connected) throw new Error(status.reason === "Not set" ? "Choose a folder first." : status.reason);
  return path;
}
