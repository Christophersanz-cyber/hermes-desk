import { useEffect, useState } from "react";
import type { OllamaStatus } from "../../shared/api";

export function OllamaPane() {
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("Say hello in one sentence.");
  const [note, setNote] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const next = await window.hermesDesk.ollamaStatus();
    setStatus(next);
    setModel((current) => current || next.models[0]?.name || "");
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <div className="ollama-page">
      <h2>Ollama on this computer</h2>
      <p>This page talks only to 127.0.0.1 port 11434. It does not change a Hermes profile. Local models are slower and less capable than Nous or ChatGPT.</p>
      {!status && <p className="meta">Checking this computer…</p>}
      {status && !status.installed && (
        <div className="card">
          <strong>Ollama is not running</strong>
          <p>Install it, start it, then try again.</p>
          <button className="text-btn primary" onClick={() => void window.hermesDesk.openExternal("https://ollama.com/download")}>Open the Ollama download</button>
          <button className="text-btn" onClick={() => void refresh()}>Retry</button>
        </div>
      )}
      {status?.installed && (
        <>
          <h3>Installed models</h3>
          {status.models.length === 0 && <p className="meta">No models are installed yet.</p>}
          <ul className="ollama-models">
            {status.models.map((item) => <li key={item.name}>{item.name}</li>)}
          </ul>
          <label className="field">
            <span>Pull a model</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="llama3.2" aria-label="Model name" />
          </label>
          <button className="text-btn primary" disabled={busy} onClick={() => {
            setBusy(true);
            setNote("");
            void window.hermesDesk.ollamaPull(name.trim()).then((result) => {
              setNote(result.detail);
              return refresh();
            }).finally(() => setBusy(false));
          }}>Pull</button>
          <label className="field">
            <span>Test chat</span>
            <select aria-label="Model" value={model} onChange={(event) => setModel(event.target.value)}>
              {status.models.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <textarea className="editor" aria-label="Test prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
          <button className="text-btn" disabled={busy || !model} onClick={() => {
            setBusy(true);
            setReply("");
            void window.hermesDesk.ollamaChat(model, prompt).then((result) => setReply(result.text)).finally(() => setBusy(false));
          }}>Run test</button>
          {reply && <pre className="ollama-reply">{reply}</pre>}
        </>
      )}
      {note && <p className="meta">{note}</p>}
    </div>
  );
}
