import { accessSync, constants, existsSync, statSync } from "node:fs";
import { cleanDrivePath, emptyFolderStatus, isPersonalDrivePath, type DriveFolderStatus } from "../shared/drives";

/** Live folder check used by Elevation Google Drive status. */
export function inspectElevationDriveFolder(rawPath: string): DriveFolderStatus {
  const cleaned = cleanDrivePath(rawPath);
  const path = cleaned || (typeof rawPath === "string" ? rawPath.trim() : "");
  if (!path) return emptyFolderStatus("", "Not set");
  if (isPersonalDrivePath(path) || isPersonalDrivePath(rawPath)) {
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
