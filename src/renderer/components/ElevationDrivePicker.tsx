import { useEffect, useState } from "react";

export type ElevationDriveFile = { id: string; name: string; mimeType?: string };

export function ElevationDrivePicker({
  files,
  loading,
  error,
  query,
  onQuery,
  onPick,
  onCancel,
}: {
  files: ElevationDriveFile[];
  loading: boolean;
  error: string | null;
  query: string;
  onQuery: (value: string) => void;
  onPick: (files: ElevationDriveFile[]) => void;
  onCancel: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  useEffect(() => {
    setSelectedIds((current) => current.filter((id) => files.some((file) => file.id === id)));
  }, [files]);
  const selected = files.filter((file) => selectedIds.includes(file.id));
  return (
    <div className="elevation-dialog elevation-drive-picker" role="dialog" aria-label="Choose Elevation Google Drive files">
      <h3>Elevation Google Drive</h3>
      <p>Choose one or more files. Nothing is imported until you confirm the selection.</p>
      <label className="elevation-field">
        Search files
        <input
          aria-label="Search Elevation Google Drive files"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Search by file name"
        />
      </label>
      {loading ? <p className="meta">Loading Drive files…</p> : null}
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <ul className="elevation-pick-list elevation-drive-file-list">
        {files.map((file) => {
          const on = selectedIds.includes(file.id);
          return (
            <li key={file.id}>
              <label className={`elevation-drive-file-row${on ? " is-selected" : ""}`}>
                <input
                  type="checkbox"
                  checked={on}
                  aria-label={`Select ${file.name}`}
                  onChange={() => setSelectedIds((current) => (
                    current.includes(file.id) ? current.filter((id) => id !== file.id) : [...current, file.id]
                  ))}
                />
                <span>{file.name}</span>
              </label>
            </li>
          );
        })}
        {!loading && files.length === 0 ? <li className="meta">No matching files on Elevation Google Drive.</li> : null}
      </ul>
      <div className="row-actions">
        <button className="text-btn primary" type="button" disabled={!selected.length} onClick={() => selected.length && onPick(selected)}>
          Use selected files
        </button>
        <button className="text-btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
