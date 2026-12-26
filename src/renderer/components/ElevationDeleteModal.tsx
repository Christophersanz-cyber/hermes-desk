import { useState } from "react";

export function engagementDeleteReady(typed: string, engagementName: string): boolean {
  return typed.trim() === engagementName.trim() && engagementName.trim().length > 0;
}

export function ElevationDeleteModal({
  engagementName,
  busy = false,
  error = "",
  onCancel,
  onConfirm,
}: {
  engagementName: string;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (typedName: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const ready = engagementDeleteReady(typed, engagementName);
  return (
    <div className="elevation-modal-backdrop" role="presentation">
      <div className="elevation-modal elevation-delete-modal" role="dialog" aria-labelledby="delete-engagement-title" aria-modal="true">
        <h2 id="delete-engagement-title">Delete engagement</h2>
        <p>
          This permanently removes <strong>{engagementName}</strong>, including contacts, documents stored for this engagement, the workbook, CIM sections, portal access, and this engagement&apos;s audit rows. Portal links for this engagement stop working. Other engagements, forms, templates, resources, skills, settings, and original files in Google Drive or on this laptop stay.
          Archive keeps the data if you only want it out of the Active list.
        </p>
        <label className="elevation-builder-field">
          Type the exact engagement name to confirm
          <input
            aria-label="Type the exact engagement name"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
          />
        </label>
        {error ? <p className="elevation-builder-error" role="alert">{error}</p> : null}
        <div className="row-actions">
          <button className="text-btn" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button
            className="text-btn danger fill"
            type="button"
            disabled={!ready || busy}
            onClick={() => onConfirm(typed)}
          >
            Delete engagement
          </button>
        </div>
      </div>
    </div>
  );
}
