import { USER_DATA_FOLDER_NAME } from "./brand";

/**
 * Desk data lives under %APPDATA%\My Bot. The display name is Elevate OS, but
 * libraries that key off the app name must keep resolving to this folder.
 */
export function deskUserDataDir(appData: string, override?: string): string {
  const custom = override?.trim();
  if (custom) return custom;
  const sep = appData.includes("\\") ? "\\" : "/";
  return `${appData.replace(/[\\/]+$/, "")}${sep}${USER_DATA_FOLDER_NAME}`;
}
