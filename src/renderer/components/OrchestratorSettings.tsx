import { useEffect, useState } from "react";
import type { OrchestratorStatus } from "../../shared/api";
import type { DeskSettings } from "../../shared/types";
import { TOOL_KINDS, type Risk, type ToolKind } from "../../shared/registry";

export function OrchestratorSettings({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => void }) {
  const [status, setStatus] = useState<OrchestratorStatus | null>(null);
  const [key, setKey] = useState("");
  const [cursorKey, setCursorKey] = useState("");
  const [cursorSaved, setCursorSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ToolKind>("task");
  const [invoke, setInvoke] = useState<"cli" | "http" | "mcp">("cli");
  const [target, setTarget] = useState("");
  const [risks, setRisks] = useState<Risk[]>([]);
  const [modelDraft, setModelDraft] = useState(settings.claudeModel || "claude-opus-5-5");

  function reload() {
    void window.hermesDesk.orchestratorStatus().then(setStatus).catch((error: Error) => setNotice(error.message));
    void window.hermesDesk.cursorStatus().then((next) => setCursorSaved(next.keySaved)).catch(() => setCursorSaved(false));
  }

  useEffect(() => { reload(); }, []);

  const brain = settings.brain || "claude";
  const active = status
    ? status.substituted
      ? `${status.label} (${status.model}). ${status.preferred} is not available on this account.`
      : `${status.label} (${status.model})`
    : "Claude Opus 5.5 (claude-opus-5-5)";

  return (
    <>
      <section className="set-group">
        <h2>Orchestrator</h2>
        <div className="set-card">
          <label className="field">
            <span>Brain</span>
            <select aria-label="Brain" value={brain} onChange={(event) => {
              const next = event.target.value;
              if (next === "claude" || next === "nous" || next === "chatgpt" || next === "ollama") save({ brain: next });
            }}>
              <option value="claude">Claude Opus</option>
              <option value="nous">Nous</option>
              <option value="chatgpt">ChatGPT</option>
              <option value="ollama">Ollama</option>
            </select>
          </label>
          <p className="meta">Starts with the brain you pick, then continues through Claude, Nous, ChatGPT, and Ollama. My Bot does not use an xAI key.</p>
          <label className="field">
            <span>Claude model</span>
            <input aria-label="Claude model" value={modelDraft} onChange={(event) => setModelDraft(event.target.value)} onBlur={() => {
              const next = modelDraft.trim();
              if (/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(next)) save({ claudeModel: next });
            }} />
          </label>
          <p>Active model: {active}</p>
          <label className="field">
            <span>Anthropic key</span>
            <input aria-label="Anthropic key" type="password" value={key} autoComplete="off" onChange={(event) => setKey(event.target.value)} />
          </label>
          <p className="meta">{status?.keySaved ? "A key is saved in Windows Credential Manager." : "No key saved. Claude Code’s login is used when the key is empty."}</p>
          <div className="row-actions">
            <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.saveAnthropicKey(key).then(() => { setKey(""); setNotice("Saved the Anthropic key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Save key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.clearAnthropicKey().then(() => { setNotice("Removed the Anthropic key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Remove key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.connectClaudeDesktop().then((result) => {
                setNotice(result.backup ? "Added My Bot to Claude Desktop. Other entries were left in place. A backup is next to the config file. Restart Claude Desktop to load it." : "Added My Bot to Claude Desktop. Restart Claude Desktop to load it.");
              }).catch((error: Error) => setNotice(error.message));
            }}>Connect to Claude Desktop</button>
          </div>
          <p className="meta">Claude Desktop can call My Bot’s tools. The button merges one entry and leaves every other entry in place.</p>
          <label className="field">
            <span>Cursor key</span>
            <input aria-label="Cursor key" type="password" value={cursorKey} autoComplete="off" onChange={(event) => setCursorKey(event.target.value)} />
          </label>
          <p className="meta">{cursorSaved ? "A Cursor key is saved in Windows Credential Manager." : "No Cursor key saved. Cloud agents stay off until a key is saved. A local cursor-agent install still runs."}</p>
          <div className="row-actions">
            <button className="text-btn primary" onClick={() => {
              void window.hermesDesk.saveCursorKey(cursorKey).then(() => { setCursorKey(""); setNotice("Saved the Cursor key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Save Cursor key</button>
            <button className="text-btn" onClick={() => {
              void window.hermesDesk.clearCursorKey().then(() => { setNotice("Removed the Cursor key."); reload(); }).catch((error: Error) => setNotice(error.message));
            }}>Remove Cursor key</button>
          </div>
        </div>
      </section>
      <section className="set-group">
        <h2>Tools the orchestrator can use</h2>
        <div className="set-card">
          {(status?.tools ?? []).map((tool) => {
            const enabled = !(settings.disabledTools ?? []).includes(tool.id);
            const connection = tool.connection === "connected" ? "Connected" : tool.connection === "opens-in-view" ? "Opens in its view" : "Not connected";
            return (
              <div key={tool.id} className="set-row">
                <div className="grow">
                  <strong>{tool.name}</strong>
                  <p>{tool.kind} · {connection}{tool.risks.length ? ` · asks before ${tool.risks.join(", ")}` : ""}</p>
                </div>
                <button className={enabled ? "toggle on" : "toggle"} aria-label={`${enabled ? "Disable" : "Enable"} ${tool.name}`} onClick={() => {
                  const current = new Set(settings.disabledTools ?? []);
                  if (enabled) current.add(tool.id);
                  else current.delete(tool.id);
                  save({ disabledTools: [...current] });
                }}><i /></button>
                {tool.custom && <button className="text-btn danger" onClick={() => void window.hermesDesk.removeCapability(tool.id).then(() => reload())}>Remove</button>}
              </div>
            );
          })}
        </div>
      </section>
      <section className="set-group">
        <h2>Add a tool</h2>
        <div className="set-card">
          <label className="field">
            <span>Name</span>
            <input aria-label="Tool name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            <span>Kind</span>
            <select aria-label="Tool kind" value={kind} onChange={(event) => setKind(event.target.value as ToolKind)}>
              {TOOL_KINDS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>How it runs</span>
            <select aria-label="How it runs" value={invoke} onChange={(event) => setInvoke(event.target.value as "cli" | "http" | "mcp")}>
              <option value="cli">CLI command</option>
              <option value="http">HTTP endpoint</option>
              <option value="mcp">MCP URL</option>
            </select>
          </label>
          <label className="field">
            <span>{invoke === "cli" ? "Command" : "Address"}</span>
            <input aria-label="Tool target" value={target} onChange={(event) => setTarget(event.target.value)} />
          </label>
          <div className="row-actions">
            {(["spend", "send", "delete", "deploy", "push"] as Risk[]).map((risk) => (
              <button key={risk} className={risks.includes(risk) ? "pill on" : "pill"} onClick={() => setRisks((current) => current.includes(risk) ? current.filter((item) => item !== risk) : [...current, risk])}>{risk}</button>
            ))}
          </div>
          <button className="text-btn primary" onClick={() => {
            void window.hermesDesk.addCapability({ name, kind, invoke, target, risks }).then(() => {
              setName("");
              setTarget("");
              setRisks([]);
              setNotice("Added that tool.");
              reload();
            }).catch((error: Error) => setNotice(error.message));
          }}>Add tool</button>
        </div>
      </section>
      {notice && <div className="banner">{notice}</div>}
    </>
  );
}
