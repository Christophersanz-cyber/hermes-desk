import { useEffect, useState } from "react";
import type { MemorySnapshot } from "../../shared/types";

export function MemoryPane({ slug, locked }: { slug: string; locked: boolean }) {
  const [snapshot, setSnapshot] = useState<MemorySnapshot | null>(null);
  const [draft, setDraft] = useState("");
  const [kind, setKind] = useState<"memory" | "user">("memory");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    setSnapshot(await window.hermesDesk.memories(slug));
  }

  useEffect(() => {
    let cancel = false;
    void window.hermesDesk.memories(slug).then((next) => { if (!cancel) setSnapshot(next); });
    return () => { cancel = true; };
  }, [slug]);

  return (
    <div>
      <h3>Memory</h3>
      {locked && <div className="lock">The mail profile is read-only. You can read its memory. Elevate OS will not add, edit, or remove it.</div>}
      {!snapshot && <p className="meta">Reading this profile’s memory…</p>}
      {snapshot && snapshot.entries.length === 0 && <div className="empty">No memories yet</div>}
      {snapshot?.untouched.map((file) => (
        <p key={file} className="meta">{file} has notes that are not list entries. Elevate OS left that text in place.</p>
      ))}
      <div className="memory-list">
        {snapshot?.entries.map((entry) => (
          <article key={entry.id} className="memory-item">
            <div className="meta">{entry.label}</div>
            {editing === entry.id ? (
              <>
                <textarea className="editor" aria-label="Edit memory" value={editText} onChange={(event) => setEditText(event.target.value)} />
                <div className="row-actions">
                  <button className="text-btn primary" disabled={locked} onClick={() => {
                    void window.hermesDesk.editMemory(slug, entry.id, editText).then(() => { setEditing(null); setNotice("Saved, with a backup beside the file."); return reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Save</button>
                  <button className="text-btn" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <p>{entry.text}</p>
                <div className="row-actions">
                  <button className="text-btn" disabled={locked} onClick={() => { setEditing(entry.id); setEditText(entry.text); }}>Edit</button>
                  <button className="text-btn danger" disabled={locked} onClick={() => {
                    void window.hermesDesk.removeMemory(slug, entry.id).then(() => { setNotice("Removed that entry. The rest of the file stays, and a backup sits beside it."); return reload(); }).catch((error: Error) => setNotice(error.message));
                  }}>Remove</button>
                </div>
              </>
            )}
          </article>
        ))}
      </div>
      <h3>Add an entry</h3>
      <label className="field">
        <span>File</span>
        <select aria-label="Memory file" disabled={locked} value={kind} onChange={(event) => setKind(event.target.value === "user" ? "user" : "memory")}>
          <option value="memory">{slug === "my-bot" ? "Tool note" : "Memory"}</option>
          <option value="user">{slug === "my-bot" ? "Preference" : "User"}</option>
        </select>
      </label>
      <textarea className="editor" aria-label="New memory" disabled={locked} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="One thing this bot should remember" />
      <button className="text-btn primary" disabled={locked || !draft.trim()} onClick={() => {
        void window.hermesDesk.addMemory(slug, kind, draft).then(() => { setDraft(""); setNotice("Added. The earlier text is still in the file."); return reload(); }).catch((error: Error) => setNotice(error.message));
      }}>Add</button>
      {notice && <div className="banner">{notice}</div>}
    </div>
  );
}
