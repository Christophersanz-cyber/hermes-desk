import { useCallback, useEffect, useState } from "react";
import type { DeskCollaboratorBoard } from "../../shared/remaining-workflow";

export function ElevationCollaborators({ dealId }: { dealId: string }) {
  const [board, setBoard] = useState<DeskCollaboratorBoard | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [firm, setFirm] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Accountant / CPA");
  const [status, setStatus] = useState("Invited");
  const [permission, setPermission] = useState("view");
  const [confirm, setConfirm] = useState<Record<string, string>>({});
  const reload = useCallback(() => {
    const load = window.hermesDesk.elevation?.dealCollaborators;
    if (!load) { setError("Collaborators could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Collaborators could not be loaded."); return; }
      setError("");
      setBoard(result.data);
      if (result.data.roles[0]) setRole((current) => result.data.roles.includes(current) ? current : result.data.roles[0]);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <section className="elevation-panel">
      <h2>Collaborators</h2>
      <p>Each collaborator has a role, a status, and view or edit permission on this deal. Saving a collaborator does not send a message or open a login.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <ul>
        {(board?.collaborators ?? []).map((row) => (
          <li key={row.id}>
            <p>{row.name} · {row.role} · {row.status} · {row.permission} · {row.firm || "No firm"} · {row.email || "No email"}</p>
            <label>Type the name to remove
              <input value={confirm[row.id] ?? ""} onChange={(event) => setConfirm((current) => ({ ...current, [row.id]: event.target.value }))} />
            </label>
            <button type="button" className="text-btn" onClick={() => {
              void window.hermesDesk.elevation?.collaboratorAction?.(dealId, { action: "remove", id: row.id, confirmName: confirm[row.id] ?? "" }).then((result) => {
                if (!result?.ok) { setError(result?.message ?? "The collaborator was not removed."); return; }
                setBoard(result.data);
              });
            }}>Remove</button>
          </li>
        ))}
      </ul>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Firm<input value={firm} onChange={(event) => setFirm(event.target.value)} /></label>
      <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Role
        <select value={role} onChange={(event) => setRole(event.target.value)}>
          {(board?.roles ?? ["Accountant / CPA"]).map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label>Status
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          {(board?.statuses ?? ["Invited", "Active", "Verified"]).map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label>Permission
        <select value={permission} onChange={(event) => setPermission(event.target.value)}>
          <option value="view">view</option>
          <option value="edit">edit</option>
        </select>
      </label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.collaboratorAction?.(dealId, { action: "save", name, firm, email, role, status, permission }).then((result) => {
          if (!result?.ok) { setError(result?.message ?? "The collaborator was not saved."); return; }
          setName("");
          setFirm("");
          setEmail("");
          setBoard(result.data);
        });
      }}>Save collaborator</button>
    </section>
  );
}
