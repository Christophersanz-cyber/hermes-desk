import { useCallback, useEffect, useState } from "react";
import { cleanDrivePath, isPersonalDrivePath, type DriveFolderStatus, type DrivesStatus, type LaptopDrive } from "../../shared/drives";
import { cleanElevationWorkspaceConfig } from "../../shared/elevation";
import type { DeskSettings } from "../../shared/types";

const REFRESH_MS = 60_000;
const J_DRIVE_ERROR = "J:\\ is Christopher's personal drive and cannot be used for Elevation.";

function StatusPill({ status }: { status: DriveFolderStatus | null }) {
  const connected = status?.connected === true;
  const reason = status?.reason || "Not set";
  const label = connected ? "Connected" : `Not connected — ${reason}`;
  return (
    <span className={connected ? "drives-status-pill on" : "drives-status-pill"} role="status">
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

export function DrivesSettings({
  settings,
  save,
}: {
  settings: DeskSettings;
  save: (patch: Partial<DeskSettings>) => Promise<void>;
}) {
  const elevation = cleanElevationWorkspaceConfig(settings.elevation);
  const driveFolder = cleanDrivePath(settings.drives?.elevationDriveFolder);
  const [status, setStatus] = useState<DrivesStatus | null>(null);
  const [drives, setDrives] = useState<LaptopDrive[]>([]);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    void window.hermesDesk.drivesStatus?.().then(setStatus).catch(() => setStatus(null));
    void window.hermesDesk.drivesList?.().then(setDrives).catch(() => setDrives([]));
  }, []);

  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [refresh, settings.drives?.elevationDriveFolder, settings.elevation?.localWorkingFolder]);

  async function saveDriveFolder(next: string) {
    if (isPersonalDrivePath(next)) {
      setError(J_DRIVE_ERROR);
      return;
    }
    setError("");
    await save({ drives: { elevationDriveFolder: cleanDrivePath(next) } });
    refresh();
  }

  async function saveLocalFolder(next: string) {
    if (isPersonalDrivePath(next)) {
      setError(J_DRIVE_ERROR);
      return;
    }
    setError("");
    await save({ elevation: { ...elevation, localWorkingFolder: next } });
    refresh();
  }

  async function chooseDriveFolder() {
    const picked = await window.hermesDesk.pickFolder();
    if (!picked) return;
    await saveDriveFolder(picked);
  }

  async function chooseLocalFolder() {
    const picked = await window.hermesDesk.pickFolder();
    if (!picked) return;
    await saveLocalFolder(picked);
  }

  async function openPath(target: string) {
    try {
      await window.hermesDesk.drivesOpen?.(target);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open that folder.");
    }
  }

  const chips = drives.filter((drive) => !drive.blocked && drive.letter.toUpperCase() !== "J");

  return (
    <div className="drives-settings">
      <p className="drives-lead">
        Point Elevate OS at the Elevation Google Drive folder on this laptop, and keep the local working folder in the same place.
        Christopher&apos;s personal drive J:\ is never used.
      </p>
      {error ? <p className="drives-error" role="alert">{error}</p> : null}

      <section className="set-card drives-card">
        <div className="drives-card-head">
          <div>
            <strong>Elevation Google Drive (laptop drive/folder)</strong>
            <p className="drives-path">
              {driveFolder || "Not set — choose your Elevation Google Drive folder (for example G:\\My Drive)"}
            </p>
          </div>
          <StatusPill status={status?.elevationDrive ?? { path: driveFolder, exists: false, readable: false, connected: false, reason: driveFolder ? "Folder not found" : "Not set" }} />
        </div>
        <div className="row-actions">
          <button className="text-btn primary" type="button" onClick={() => void chooseDriveFolder()}>Choose folder…</button>
          <button className="text-btn" type="button" disabled={!driveFolder} onClick={() => void openPath(driveFolder)}>Open</button>
          <button className="text-btn" type="button" disabled={!driveFolder} onClick={() => void saveDriveFolder("")}>Clear</button>
        </div>
        {chips.length > 0 && (
          <div className="drives-chips" aria-label="Detected laptop drives">
            {chips.map((drive) => (
              <button
                key={drive.letter}
                className="drives-chip"
                type="button"
                onClick={() => void saveDriveFolder(drive.root)}
              >
                {drive.letter}:\ — {drive.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="set-card drives-card">
        <div className="drives-card-head">
          <div>
            <strong>Elevation local working folder</strong>
            <p className="drives-path">{elevation.localWorkingFolder}</p>
          </div>
          <StatusPill status={status?.localWorking ?? { path: elevation.localWorkingFolder, exists: false, readable: false, connected: false, reason: "Folder not found" }} />
        </div>
        <div className="row-actions">
          <button className="text-btn primary" type="button" onClick={() => void chooseLocalFolder()}>Choose folder…</button>
          <button className="text-btn" type="button" onClick={() => void openPath(elevation.localWorkingFolder)}>Open</button>
        </div>
      </section>
    </div>
  );
}
