import path from "node:path";
import { cleanLocalFolder, elevationOpenFolderPath } from "../shared/elevation";

export function rejectJDrive(filePath: string): void {
  const normalized = filePath.trim().replace(/\//g, "\\");
  if (/^j:/i.test(normalized)) {
    throw new Error("J:\\ is not used for Elevation HFC. Pick a folder on C:\\ or use Elevation Google Drive.");
  }
}

export function elevationLocalFilePath(filePath: string): string {
  const trimmed = filePath.trim();
  rejectJDrive(trimmed);
  return trimmed;
}

export function engagementDealFolder(baseFolder: string, engagementLabel: string): string {
  const base = elevationOpenFolderPath(cleanLocalFolder(baseFolder)) ?? cleanLocalFolder(baseFolder);
  const slug = engagementLabel.trim().replace(/[<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").slice(0, 80).trim() || "Engagement";
  return path.win32.join(base, slug);
}