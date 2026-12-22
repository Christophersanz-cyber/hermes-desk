import type { ElevationGdriveStatus } from "../shared/elevation";

export const CHOOSE_DRIVE_FOLDER = "Choose your Elevation Google Drive folder in Settings → Drives";

export type ElevationDriveAction =
  | { kind: "folder"; path: string; status: ElevationGdriveStatus }
  | { kind: "oauth"; status: ElevationGdriveStatus }
  | { kind: "setup"; message: string; status: ElevationGdriveStatus };

/** Decide how Elevation should use Google Drive after a live status check. */
export function elevationDriveAction(status: ElevationGdriveStatus): ElevationDriveAction {
  if (status.driveFolder?.connected && status.driveFolder.path) {
    return { kind: "folder", path: status.driveFolder.path, status };
  }
  if (status.oauthConnected === true || (status.connected && status.account)) {
    return { kind: "oauth", status };
  }
  return {
    kind: "setup",
    message: status.reason || status.detail || CHOOSE_DRIVE_FOLDER,
    status,
  };
}

export async function openElevationDrivesSettings(): Promise<void> {
  await window.hermesDesk.openSettings("drives");
}
