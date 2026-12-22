export type DrivesSettings = {
  elevationDriveFolder: string;
};

export const DEFAULT_DRIVES: DrivesSettings = {
  elevationDriveFolder: "",
};

export type LaptopDrive = {
  letter: string;
  root: string;
  label: string;
  blocked?: boolean;
};

export type DriveFolderStatus = {
  path: string;
  exists: boolean;
  readable: boolean;
  connected: boolean;
  reason: string;
};

export type DrivesStatus = {
  elevationDrive: DriveFolderStatus;
  localWorking: DriveFolderStatus;
};

/** True when the path is Christopher's personal J:\ drive. */
export function isPersonalDrivePath(raw: string): boolean {
  const normalized = raw.trim().replace(/\//g, "\\");
  return /^j:/i.test(normalized);
}

/**
 * Trim a laptop Drive folder path. Empty input and anything on J:\ become "".
 * J:\ must never be stored or used as the Elevation Google Drive folder.
 */
export function cleanDrivePath(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return "";
  if (isPersonalDrivePath(value)) return "";
  return value.slice(0, 400);
}

export function cleanDrivesSettings(value: unknown): DrivesSettings {
  const row = value && typeof value === "object" ? value as Partial<DrivesSettings> : {};
  return { elevationDriveFolder: cleanDrivePath(row.elevationDriveFolder) };
}

export function emptyFolderStatus(path: string, reason: string): DriveFolderStatus {
  return { path, exists: false, readable: false, connected: false, reason };
}

/** Elevation Google Drive OAuth is only valid for @elevationhfc.com or an account labeled Elevation. */
export function isElevationDriveAccount(account: { identity?: string; label?: string }): boolean {
  const identity = (account.identity ?? "").trim().toLowerCase();
  const label = (account.label ?? "").trim().toLowerCase();
  return identity.endsWith("@elevationhfc.com") || label === "elevation";
}
