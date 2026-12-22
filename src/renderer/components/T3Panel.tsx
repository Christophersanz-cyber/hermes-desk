import { useEffect, useState } from "react";
import type { DeskSettings } from "../../shared/types";
import { cleanT3Settings, T3_HANDS_FREE_NOTE, type T3Status } from "../../shared/t3";
import { plainError } from "../../shared/errors";

const EMPTY: T3Status = {
  state: "not-connected",
  reason: "error",
  detail: "Checking T3 Code.",
  origin: "",
  serverVersion: "",
  appRunning: false,
  cliFound: false,
  tokenSaved: false,
  projects: [],
  models: [],
};

export function T3Panel({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => Promise<void> }) {
  const t3 = cleanT3Settings(settings.t3);
  const [status, setStatus] = useState<T3Status>(EMPTY);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.hermesDesk.t3Status().then((next) => {
        if (alive) setStatus(next);
      }).catch((error: unknown) => {
        if (alive) setNotice(plainError(error, "T3 Code could not be checked."));
      });
    };
    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  async function connect() {
    setNotice("");
    try {
      setStatus(await window.hermesDesk.t3Connect());
    } catch (error: unknown) {
      setNotice(plainError(error, "Elevate OS could not connect to T3 Code."));
    }
  }

  async function disconnect() {
    setNotice("");
    try {
      setStatus(await window.hermesDesk.t3Disconnect());
    } catch (error: unknown) {
      setNotice(plainError(error, "Elevate OS could not disconnect T3 Code."));
    }
  }

  async function open() {
    setNotice("");
    try {
      const result = await window.hermesDesk.t3Open();
      setNotice(result.detail);
    } catch (error: unknown) {
      setNotice(plainError(error, "T3 Code could not be opened."));
    }
  }

  const connected = status.state === "connected";
  return (
    <section className="set-card" aria-label="T3 Code">
      <div className="set-row">
        <div className="grow">
          <strong>T3 Code</strong>
          <p>{status.detail}</p>
        </div>
        <span className={connected ? "status-pill on" : "status-pill"}>{connected ? "Connected" : "Not connected"}</span>
      </div>
      <div className="row-actions">
        <button className="text-btn primary" type="button" onClick={() => void connect()}>{connected || status.tokenSaved ? "Reconnect" : "Connect"}</button>
        <button className="text-btn" type="button" onClick={() => void disconnect()}>Disconnect</button>
        <button className="text-btn" type="button" onClick={() => void open()}>Open T3 Code</button>
      </div>
      <div className="set-row">
        <div className="grow"><strong>Hand coding jobs to T3 automatically</strong></div>
        <button className={t3.autoHandoff ? "toggle on" : "toggle"} type="button" aria-label="Hand coding jobs to T3 automatically" aria-pressed={t3.autoHandoff} onClick={() => void save({ t3: { ...t3, autoHandoff: !t3.autoHandoff } })}><i /></button>
      </div>
      <div className="set-row">
        <label className="grow" htmlFor="t3-run-mode"><strong>Run mode</strong></label>
        <select id="t3-run-mode" value={t3.runMode} onChange={(event) => void save({ t3: { ...t3, runMode: event.target.value === "supervised" ? "supervised" : "full-access" } })}>
          <option value="full-access">Full access</option>
          <option value="supervised">Approve in T3</option>
        </select>
      </div>
      <p className="meta">{T3_HANDS_FREE_NOTE}</p>
      {connected && (
        <div className="set-row">
          <label className="grow" htmlFor="t3-project"><strong>Default project</strong></label>
          <select id="t3-project" value={t3.defaultProject} onChange={(event) => void save({ t3: { ...t3, defaultProject: event.target.value } })}>
            <option value="">Ask in the message</option>
            {status.projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
          </select>
        </div>
      )}
      {connected && (
        <div className="set-row">
          <label className="grow" htmlFor="t3-model"><strong>Model</strong></label>
          <select id="t3-model" value={t3.model ? `${t3.provider}:${t3.model}` : ""} onChange={(event) => {
            const [provider, model] = event.target.value.split(":");
            void save({ t3: { ...t3, provider: provider ?? "", model: model ?? "" } });
          }}>
            <option value="">Automatic</option>
            {status.models.map((model) => <option key={`${model.instanceId}:${model.id}`} value={`${model.instanceId}:${model.id}`}>{model.label}</option>)}
          </select>
        </div>
      )}
      {notice && <p className="meta">{notice}</p>}
    </section>
  );
}
