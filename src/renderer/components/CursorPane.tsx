import { useEffect, useState } from "react";
import type { CursorList, CursorStatus } from "../../shared/api";
import type { CursorWatch } from "../../shared/cursor";

export function CursorPane() {
  const [status, setStatus] = useState<CursorStatus | null>(null);
  const [listed, setListed] = useState<CursorList | null>(null);
  const [watch, setWatch] = useState<CursorWatch | null>(null);
  const [repo, setRepo] = useState("");
  const [prompt, setPrompt] = useState("");
  const [follow, setFollow] = useState("");
  const [localPrompt, setLocalPrompt] = useState("");
  const [localReply, setLocalReply] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  function refresh() {
    void window.hermesDesk.cursorStatus().then(setStatus).catch((error: Error) => setNote(error.message));
    void window.hermesDesk.cursorList().then(setListed).catch((error: Error) => setNote(error.message));
  }

  useEffect(() => {
    refresh();
    return window.hermesDesk.onCursor(setWatch);
  }, []);

  return (
    <div className="cursor-page">
      <h2>Cursor</h2>
      <p>Cloud agents use the Cursor key in Settings. Progress from a watched agent also appears in the Elevate OS chat, where a follow-up can be sent. Merging a pull request waits for Approve.</p>
      <p>{status?.connected ? "Connected" : "Not connected"}{status?.account ? ` · ${status.account}` : ""}</p>
      {!status?.connected && <p>Add the Cursor API key in Settings, Connectors. The Cursor app on this computer does not use that key.</p>}
      {note && <div className="banner">{note}</div>}
      <h3>Agents</h3>
      <button className="text-btn" onClick={refresh}>Refresh</button>
      {listed?.note && <p className="meta">{listed.note}</p>}
      <ul className="cursor-agents">
        {(listed?.agents ?? []).map((agent) => (
          <li key={agent.id}>
            <button className={watch?.agent.id === agent.id ? "cursor-agent on" : "cursor-agent"} onClick={() => {
              setBusy(true);
              void window.hermesDesk.cursorWatch(agent.id).then(setWatch).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
            }}>
              <strong>{agent.name}</strong>
              <span>{agent.status}</span>
              {agent.repoUrl && <span>{agent.repoUrl}</span>}
              {agent.branch && <span>{agent.branch}</span>}
              {agent.prUrl && <span>{agent.prUrl}</span>}
            </button>
          </li>
        ))}
      </ul>
      <h3>Launch</h3>
      <label className="field">
        <span>Repository</span>
        <input aria-label="Repository" value={repo} placeholder="https://github.com/org/repo" onChange={(event) => setRepo(event.target.value)} />
      </label>
      <label className="field">
        <span>Prompt</span>
        <textarea aria-label="Cursor prompt" value={prompt} rows={3} onChange={(event) => setPrompt(event.target.value)} />
      </label>
      <button className="text-btn primary" disabled={busy || !status?.keySaved || !repo.trim() || !prompt.trim()} onClick={() => {
        setBusy(true);
        void window.hermesDesk.cursorLaunch(repo.trim(), prompt.trim()).then((result) => {
          setNote(result.message);
          setPrompt("");
          refresh();
        }).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
      }}>Launch agent</button>
      {watch && (
        <div className="card">
          <strong>{watch.agent.name}</strong>
          <p>{watch.agent.status}{watch.finished ? " · finished" : ""}</p>
          {watch.agent.repoUrl && <p className="meta">{watch.agent.repoUrl}</p>}
          {watch.agent.branch && <p className="meta">{watch.agent.branch}</p>}
          <div className="row-actions">
            <button className="text-btn" onClick={() => void window.hermesDesk.openExternal(watch.agent.url)}>Open in Cursor</button>
            {!watch.finished && <button className="text-btn" onClick={() => {
              void window.hermesDesk.cursorStop(watch.agent.id).then((result) => { setNote(result.message); refresh(); }).catch((error: Error) => setNote(error.message));
            }}>Stop</button>}
            {watch.prUrl && <button className="text-btn" onClick={() => void window.hermesDesk.openExternal(watch.prUrl)}>Pull request</button>}
            {watch.prUrl && <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.cursorMerge(watch.prUrl).then((result) => setNote(result.message)).catch((error: Error) => setNote(error.message));
            }}>Merge</button>}
          </div>
          {watch.prUrl && <p className="meta">{watch.prUrl}</p>}
          <div className="cursor-log">
            {watch.turns.length === 0 && <p className="meta">Waiting for the first update.</p>}
            {watch.turns.map((turn) => (
              <article key={turn.id}>
                <p className="meta">{turn.status}</p>
                {turn.text && <pre>{turn.text}</pre>}
              </article>
            ))}
          </div>
          <label className="field">
            <span>Follow-up</span>
            <textarea aria-label="Cursor follow-up" value={follow} rows={2} onChange={(event) => setFollow(event.target.value)} />
          </label>
          <button className="text-btn" disabled={busy || !follow.trim()} onClick={() => {
            const text = follow.trim();
            setBusy(true);
            void window.hermesDesk.cursorFollow(watch.agent.id, text).then((result) => {
              setNote(result.message);
              setFollow("");
            }).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
          }}>Send follow-up</button>
        </div>
      )}
      <h3>On this computer</h3>
      {status && !status.localCli && <p className="meta">cursor-agent is not installed. Cloud agents still work with a key.</p>}
      {status?.localCli && (
        <>
          <p className="meta">cursor-agent is installed. This runs on this computer and does not use the cloud key.</p>
          <label className="field">
            <span>Local prompt</span>
            <textarea aria-label="Local cursor prompt" value={localPrompt} rows={3} onChange={(event) => setLocalPrompt(event.target.value)} />
          </label>
          <button className="text-btn" disabled={busy || !localPrompt.trim()} onClick={() => {
            setBusy(true);
            void window.hermesDesk.cursorLocal(localPrompt.trim()).then((text) => {
              setLocalReply(text);
              setLocalPrompt("");
            }).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
          }}>Run cursor-agent</button>
          {localReply && <pre className="ollama-reply">{localReply}</pre>}
        </>
      )}
    </div>
  );
}
