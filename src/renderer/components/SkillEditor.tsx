import { useEffect, useState } from "react";
import type { BackupEntry, SkillSummary } from "../../shared/types";
import { MarkdownView } from "./MarkdownView";

function previewBody(text: string): string {
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return (match ? text.slice(match[0].length) : text).trim();
}

export function SkillEditor({ slug, locked, structureLocked = locked }: { slug: string; locked: boolean; structureLocked?: boolean }) {
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [configError, setConfigError] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [file, setFile] = useState("SKILL.md");
  const [text, setText] = useState("");
  const [binary, setBinary] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [notice, setNotice] = useState("");
  const [draftFolder, setDraftFolder] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [helperPath, setHelperPath] = useState("references/notes.md");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [query, setQuery] = useState("");

  const selected = skills.find((skill) => skill.folder === folder) ?? null;
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? skills.filter((skill) => `${skill.name} ${skill.description} ${skill.category} ${skill.folder}`.toLowerCase().includes(needle))
    : skills;
  const relative = file === "SKILL.md" ? "SKILL.md" : file;
  const backupKey = selected ? `skills/${selected.folder}/${relative}` : "";

  async function reload(nextFolder = folder) {
    const payload = await window.hermesDesk.skills(slug);
    setSkills(payload.skills);
    setConfigError(payload.configError);
    const pick = payload.skills.find((skill) => skill.folder === nextFolder) ?? payload.skills[0] ?? null;
    setFolder(pick?.folder ?? null);
    return pick;
  }

  async function openFile(skill: SkillSummary, relativePath: string) {
    setFile(relativePath);
    const loaded = await window.hermesDesk.readSkill(slug, skill.folder, relativePath);
    setBinary(loaded.binary);
    setText(loaded.binary ? "" : loaded.text);
    const listed = await window.hermesDesk.backups(slug, `skills/${skill.folder}/${relativePath}`);
    setBackups(listed);
    setErrors(relativePath === "SKILL.md" ? skill.frontmatterErrors : []);
  }

  useEffect(() => {
    let cancel = false;
    void (async () => {
      const payload = await window.hermesDesk.skills(slug);
      if (cancel) return;
      setSkills(payload.skills);
      setConfigError(payload.configError);
      const pick = payload.skills[0] ?? null;
      setFolder(pick?.folder ?? null);
      if (pick) {
        const loaded = await window.hermesDesk.readSkill(slug, pick.folder, "SKILL.md");
        if (cancel) return;
        setFile("SKILL.md");
        setBinary(loaded.binary);
        setText(loaded.text);
        setBackups(await window.hermesDesk.backups(slug, `skills/${pick.folder}/SKILL.md`));
        setErrors(pick.frontmatterErrors);
      } else {
        setText("");
        setBackups([]);
      }
    })();
    return () => { cancel = true; };
  }, [slug]);

  async function save() {
    if (!selected || locked) return;
    const result = file === "SKILL.md"
      ? await window.hermesDesk.saveSkill(slug, selected.folder, text)
      : await window.hermesDesk.saveHelper(slug, selected.folder, file, text);
    setErrors(result.errors);
    setBackups(result.backups);
    setNotice(result.ok ? "Saved, with a backup of the previous version." : "");
    if (result.ok) await reload(selected.folder);
  }

  async function restore(id: string) {
    if (!selected || locked || !backupKey) return;
    const result = await window.hermesDesk.restoreFile(slug, backupKey, id);
    setErrors(result.errors);
    setBackups(result.backups);
    if (result.ok) {
      const loaded = await window.hermesDesk.readSkill(slug, selected.folder, file);
      setText(loaded.text);
      setNotice("Restored the backup. The version you replaced was saved as a newer backup.");
    }
  }

  return (
    <div className="skill-editor">
      {locked && <div className="lock">The mail profile is read-only. You can read its skills. Elevate OS will not edit, rename, disable, or remove them.</div>}
      {!locked && structureLocked && <div className="lock">Mail's schedule, persona, and model stay locked. Skill files can be edited. Disable, rename, and remove stay off so filing is not taken out from under its job.</div>}
      {configError && <div className="banner">{configError}</div>}
      <label className="field"><span>Search</span><input aria-label="Search skills" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, description, or category" /></label>
      {!skills.length && <div className="empty">No skills yet</div>}
      {!!skills.length && !visible.length && <div className="empty">No skills match that search.</div>}
      <div className="skill-list">
        {visible.map((skill) => (
          <button
            key={skill.folder}
            className={skill.folder === folder ? "on" : ""}
            onClick={() => void openFile(skill, "SKILL.md").then(() => setFolder(skill.folder))}
          >
            <strong>{skill.name}</strong>
            <div className="meta">{skill.category || "Uncategorized"} · {skill.enabled ? "Enabled" : "Disabled"} · {skill.description || "No description yet"}</div>
          </button>
        ))}
      </div>
      {selected && (
        <>
          <label className="field">
            <span>File</span>
            <select value={file} onChange={(event) => void openFile(selected, event.target.value)}>
              <option value="SKILL.md">SKILL.md</option>
              {selected.files.map((item) => (
                <option key={item.relativePath} value={item.relativePath}>{item.relativePath}</option>
              ))}
            </select>
          </label>
          {binary ? (
            <div className="banner">This file is not text. Elevate OS will not open it in the editor.</div>
          ) : (
            <>
              <textarea className="editor" value={text} readOnly={locked} onChange={(event) => setText(event.target.value)} spellCheck={false} aria-label="Skill file editor" />
              <div className="preview">
                <div className="label">Preview</div>
                <MarkdownView text={previewBody(text) || "_Nothing below the frontmatter yet._"} />
              </div>
            </>
          )}
          {!!errors.length && <div className="error-list">{errors.join(" ")}</div>}
          {notice && <div className="banner">{notice}</div>}
          <div className="row-actions">
            <button className="text-btn primary" disabled={locked || binary} onClick={() => void save()}>Save</button>
            <button className="text-btn" disabled={locked || structureLocked || selected.essential} onClick={() => void window.hermesDesk.setSkillEnabled(slug, selected.name, !selected.enabled).then(() => reload(selected.folder))}>
              {selected.enabled ? "Disable" : "Enable"}
            </button>
            <button className="text-btn danger" disabled={locked || structureLocked} onClick={() => setConfirmRemove(true)}>Remove</button>
          </div>
          {selected.essential && <p className="meta">Hermes keeps the hermes-agent skill enabled.</p>}
          <div className="label">Previous versions</div>
          {!backups.length && <p className="meta">No backups yet. The next save keeps the current file.</p>}
          {backups.slice(0, 6).map((backup) => (
            <div key={backup.id} className="job">
              <div>{new Date(backup.at).toLocaleString()}</div>
              <button className="text-btn" disabled={locked} onClick={() => void restore(backup.id)}>Restore</button>
            </div>
          ))}
          <label className="field">
            <span>Rename folder</span>
            <input value={renameTo} disabled={locked || structureLocked} onChange={(event) => setRenameTo(event.target.value)} placeholder="new-folder" />
          </label>
          <button className="text-btn" disabled={locked || structureLocked || !renameTo.trim()} onClick={() => void window.hermesDesk.renameSkill(slug, selected.folder, renameTo.trim()).then(async () => { setRenameTo(""); const pick = await reload(renameTo.trim()); if (pick) await openFile(pick, "SKILL.md"); })}>Rename</button>
          <label className="field">
            <span>New helper file</span>
            <input value={helperPath} disabled={locked} onChange={(event) => setHelperPath(event.target.value)} />
          </label>
          <div className="row-actions">
            <button className="text-btn" disabled={locked} onClick={() => void window.hermesDesk.createHelper(slug, selected.folder, helperPath, "# Notes\n").then(() => reload(selected.folder))}>Create helper</button>
            {file !== "SKILL.md" && <button className="text-btn danger" disabled={locked} onClick={() => void window.hermesDesk.removeHelper(slug, selected.folder, file).then(async () => { await reload(selected.folder); await openFile(selected, "SKILL.md"); })}>Move helper to trash</button>}
          </div>
        </>
      )}
      <h3>New skill</h3>
      <label className="field"><span>Folder</span><input disabled={locked} value={draftFolder} onChange={(event) => setDraftFolder(event.target.value)} placeholder="filing-notes" /></label>
      <label className="field"><span>Description</span><input disabled={locked} value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} placeholder="What this skill is for" /></label>
      <button className="text-btn primary" disabled={locked} onClick={() => void window.hermesDesk.createSkill(slug, draftFolder.trim(), draftDescription.trim()).then(async () => { setDraftFolder(""); setDraftDescription(""); const pick = await reload(draftFolder.trim()); if (pick) await openFile(pick, "SKILL.md"); })}>Create skill</button>
      {confirmRemove && selected && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Remove skill">
          <div className="modal">
            <h2>Move {selected.name} to trash?</h2>
            <p>The skill folder moves into .trash in the Hermes home. Elevate OS keeps it there.</p>
            <div className="row-actions">
              <button className="text-btn danger" onClick={() => void window.hermesDesk.removeSkill(slug, selected.folder).then(async () => { setConfirmRemove(false); setNotice("Moved to the profile trash."); await reload(null); })}>Move to trash</button>
              <button className="text-btn" onClick={() => setConfirmRemove(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
