import { useState } from "react";
import { canInstall, NO_TOKEN_DETAIL, UNPACKAGED_DETAIL, type UpdateView } from "../../shared/updates";

export function UpdatePanel({
  view,
  onCheck,
  onInstall,
  onSaveToken,
}: {
  view: UpdateView;
  onCheck: () => void;
  onInstall: () => void;
  onSaveToken: (secret: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const restart = canInstall(view);
  return (
    <section className="set-group">
      <h2><span>Elevate OS updates</span></h2>
      <div className="set-card">
        <div className="set-row">
          <div className="grow">
            <strong>Version {view.current}</strong>
            <p>{view.detail || (view.tokenSaved ? "Check now looks for a GitHub Release. Actions artifacts are not used." : NO_TOKEN_DETAIL)}</p>
          </div>
          <button className="text-btn" type="button" disabled={view.phase === "checking"} aria-busy={view.phase === "checking"} onClick={onCheck}>
            {view.phase === "checking" ? "Checking…" : "Check now"}
          </button>
        </div>
        {!view.packaged && <p className="meta">{view.detail || UNPACKAGED_DETAIL}</p>}
        {view.phase === "available" && view.latest && <p className="meta">Version {view.latest} is ready to download.</p>}
        {view.phase === "downloading" && <p className="meta">Downloading {view.percent ?? 0}%.</p>}
        {view.notes && <p className="meta">What’s new: {view.notes}</p>}
        {view.portable && view.phase === "ready" && <p className="meta">The portable app does not replace itself. Install Elevate OS from the setup file to restart into an update.</p>}
        {restart && <button className="text-btn primary" type="button" onClick={onInstall}>Restart to update</button>}
        <label className="field">
          <span>Connect GitHub for updates</span>
          <input
            type="password"
            aria-label="Connect GitHub for updates"
            autoComplete="off"
            value={draft}
            placeholder={view.tokenSaved ? "A token is already saved" : "Read-only token"}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button
          className="text-btn"
          type="button"
          onClick={() => {
            if (!draft.trim()) return;
            onSaveToken(draft.trim());
            setDraft("");
          }}
        >Save token</button>
        {view.tokenSaved && <p className="meta">A token is saved on this computer.</p>}
      </div>
    </section>
  );
}
