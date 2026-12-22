import { useEffect, useState } from "react";
import type { SharedFact } from "../../shared/types";

export function SharedMemory() {
  const [facts, setFacts] = useState<SharedFact[]>([]);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [notice, setNotice] = useState("");

  function reload() {
    void window.hermesDesk.sharedMemories().then(setFacts).catch((error: Error) => setNotice(error.message));
  }

  useEffect(() => { reload(); }, []);

  return (
    <section className="set-group" aria-label="Shared memory">
      <h2><span>Shared with every bot</span></h2>
      <div className="set-card">
        <p className="meta">These facts are stored on this computer and sent with every Hermes bot and with Elevate OS. They are not a cloud account.</p>
        {!facts.length && <p className="meta">No shared facts yet.</p>}
        {facts.map((fact) => (
          <article key={fact.id} className="memory-item">
            {editing === fact.id ? (
              <>
                <textarea className="editor" aria-label="Edit shared fact" value={editText} onChange={(event) => setEditText(event.target.value)} />
                <div className="row-actions">
                  <button className="text-btn primary" type="button" onClick={() => {
                    void window.hermesDesk.editSharedMemory(fact.id, editText).then(() => { setEditing(null); setNotice("Saved the shared fact."); reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Save</button>
                  <button className="text-btn" type="button" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <p>{fact.text}</p>
                <div className="row-actions">
                  <button className="text-btn" type="button" onClick={() => { setEditing(fact.id); setEditText(fact.text); }}>Edit</button>
                  <button className="text-btn danger" type="button" onClick={() => {
                    void window.hermesDesk.removeSharedMemory(fact.id).then(() => { setNotice("Removed that shared fact."); reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Remove</button>
                </div>
              </>
            )}
          </article>
        ))}
        <textarea className="editor" aria-label="New shared fact" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="One fact every bot should know" />
        <button className="text-btn primary" type="button" disabled={!draft.trim()} onClick={() => {
          void window.hermesDesk.addSharedMemory(draft).then(() => { setDraft(""); setNotice("Added a shared fact."); reload(); }).catch((error: Error) => setNotice(error.message));
        }}>Add shared fact</button>
        {notice && <p role="status">{notice}</p>}
      </div>
    </section>
  );
}
