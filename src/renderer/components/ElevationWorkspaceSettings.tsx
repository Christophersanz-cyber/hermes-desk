import { useCallback, useEffect, useState } from "react";
import type { DeskWorkspaceSettings } from "../../shared/workspace-settings";

export function ElevationWorkspaceSettings() {
  const [settings, setSettings] = useState<DeskWorkspaceSettings | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [device, setDevice] = useState("");
  const [memory, setMemory] = useState("");
  const [layoutName, setLayoutName] = useState("");
  const [layoutLines, setLayoutLines] = useState("Revenue, Net income, Depreciation, Interest");
  const [factors, setFactors] = useState<{ id: string; name: string; status: string }[]>([]);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const reload = useCallback(() => {
    void window.hermesDesk.elevation?.workspaceSettings?.().then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Workspace settings could not be loaded."); return; }
      setError("");
      setSettings(result.data);
    });
    void window.hermesDesk.elevation?.listMfaFactors?.().then((result) => {
      if (result?.ok) setFactors(result.data);
    });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const save = (body: Record<string, unknown>, done: string) => {
    void window.hermesDesk.elevation?.saveWorkspaceSettings?.(body).then((result) => {
      if (!result?.ok) { setNotice(result?.message ?? "Settings could not be saved."); return; }
      setSettings(result.data);
      setNotice(done);
    });
  };
  return (
    <section className="set-group">
      <h2>Workspace admin</h2>
      <p>Credit policy, deal types, master checklist, spread layouts, model routing, modules, usage, memory, and workflows use the same Elevate Web OS records.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      <h3>Security</h3>
      <ul>{factors.map((factor) => <li key={factor.id}>{factor.name} · {factor.status}{factor.status === "verified" ? <button type="button" className="text-btn" onClick={() => {
        void window.hermesDesk.elevation?.removeMfaFactor?.(factor.id).then((result) => {
          setNotice(result?.ok ? "Authenticator removed." : result?.message ?? "The authenticator could not be removed.");
          reload();
        });
      }}>Remove</button> : null}</li>)}</ul>
      <button type="button" className="text-btn" onClick={() => {
        void window.hermesDesk.elevation?.startMfaEnrollment?.().then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "Authenticator setup could not be started."); return; }
          setFactorId(result.data.factorId);
          setSecret(result.data.secret);
          setNotice("Enter the 6-digit code from the new authenticator.");
        });
      }}>Add authenticator</button>
      {secret ? <p>Authenticator secret: {secret}</p> : null}
      {factorId ? <label>Authenticator code<input value={code} maxLength={6} onChange={(event) => setCode(event.target.value)} /></label> : null}
      {factorId ? <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.verifyMfaEnrollment?.(factorId, code).then((result) => {
          setNotice(result?.ok ? "Authenticator enabled." : result?.message ?? "The authenticator code did not match.");
          setSecret("");
          setFactorId("");
          reload();
        });
      }}>Verify authenticator</button> : null}
      <h3>Trusted devices</h3>
      <ul>{(settings?.devices ?? []).map((row) => <li key={row.id}>{row.name}</li>)}</ul>
      <label>Device name<input value={device} maxLength={80} onChange={(event) => setDevice(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => { save({ action: "device", name: device }, "Trusted device saved."); setDevice(""); }}>Save device</button>
      <button type="button" className="text-btn" onClick={() => save({ action: "device-revoke" }, "Trusted browsers were revoked.")}>Revoke trusted browsers</button>
      <h3>Password</h3>
      <label>Current password<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
      <label>New password<input type="password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => {
        void window.hermesDesk.elevation?.changeAdvisorPassword?.(currentPassword, nextPassword, code).then((result) => {
          setNotice(result?.ok ? "Password updated." : result?.message ?? "The password could not be updated.");
          setCurrentPassword("");
          setNextPassword("");
        });
      }}>Change password</button>
      <label>Reset email<input type="email" value={resetEmail} onChange={(event) => setResetEmail(event.target.value)} /></label>
      <button type="button" className="text-btn" onClick={() => {
        void window.hermesDesk.elevation?.requestPasswordReset?.(resetEmail).then((result) => {
          setNotice(result?.ok ? result.data : result?.message ?? "The reset request could not be sent.");
        });
      }}>Send password reset</button>
      <h3>Credit policy</h3>
      <ul>{(settings?.credit ?? []).map((rule) => (
        <li key={rule.id}>
          <label><input type="checkbox" checked={rule.enabled} onChange={(event) => {
            const enabled = (settings?.credit ?? []).filter((row) => row.id === rule.id ? event.target.checked : row.enabled).map((row) => row.id);
            save({ action: "credit", enabled }, "Credit policy saved.");
          }} /> {rule.name}</label>
        </li>
      ))}</ul>
      <h3>Deal types</h3>
      <ul>{(settings?.catalog.types ?? []).map((row) => <li key={row.id}>{row.label} · {row.kind === "product" ? "Loan product" : "Transaction"} · {row.enabled ? "On" : "Off"}</li>)}</ul>
      <h3>Master checklist</h3>
      <ul>{(settings?.catalog.items ?? []).slice(0, 12).map((row) => <li key={row.id}>{row.title} · {row.everyDeal ? "Every deal" : "Selected deal types"}</li>)}</ul>
      <button type="button" className="text-btn" onClick={() => settings && save({ action: "catalog", catalog: settings.catalog }, "Deal types and checklist saved.")}>Save deal types and checklist</button>
      <h3>Spread layouts</h3>
      <ul>{(settings?.layouts ?? []).map((row) => <li key={row.id}>{row.name} · version {row.version} · {row.lines.join(", ")}</li>)}</ul>
      <label>Layout name<input value={layoutName} maxLength={80} onChange={(event) => setLayoutName(event.target.value)} /></label>
      <label>Lines<input value={layoutLines} maxLength={400} onChange={(event) => setLayoutLines(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => save({ action: "layout", name: layoutName, base: "sde_bridge", lines: layoutLines }, "Spread layout saved.")}>Save a new version</button>
      <h3>Workspace modules</h3>
      <ul>{(settings?.modules ?? []).map((row) => (
        <li key={row.key}><label><input type="checkbox" checked={row.enabled} onChange={(event) => save({ action: "module", moduleKey: row.key, enabled: event.target.checked }, "Workspace modules updated.")} /> {row.label}</label></li>
      ))}</ul>
      <h3>Model routing</h3>
      {(settings?.routing ?? []).map((row) => (
        <label key={row.task}>{row.label}
          <select value={row.model} onChange={(event) => save({ action: "routing", taskType: row.task, model: event.target.value }, "Model routing updated.")}>
            {(settings?.models ?? []).map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
          </select>
        </label>
      ))}
      <h3>Usage</h3>
      <ul>{(settings?.usage ?? []).length === 0 ? <li>No model usage recorded yet.</li> : (settings?.usage ?? []).map((row) => <li key={row.id}>{row.task} · {row.model} · {row.promptTokens + row.completionTokens} tokens</li>)}</ul>
      <h3>Memory</h3>
      <ul>{(settings?.memories ?? []).map((row) => <li key={row.id}>{row.body} · {row.scope} <button type="button" className="text-btn" onClick={() => save({ action: "memory-remove", memoryId: row.id }, "Memory removed.")}>Remove</button></li>)}</ul>
      <label>New memory<input value={memory} maxLength={400} onChange={(event) => setMemory(event.target.value)} /></label>
      <button type="button" className="text-btn primary" onClick={() => { save({ action: "memory", scope: "workspace", body: memory }, "Memory saved."); setMemory(""); }}>Save memory</button>
      <h3>Workflows</h3>
      <ul>{(settings?.workflows ?? []).length === 0 ? <li>No workflows on this workspace.</li> : (settings?.workflows ?? []).map((row) => (
        <li key={row.id}>{row.name} · {row.status} <button type="button" className="text-btn" onClick={() => save({ action: "workflow", workflowId: row.id, enabled: row.status !== "active" }, "Workflow updated.")}>{row.status === "active" ? "Disable" : "Enable"}</button></li>
      ))}</ul>
    </section>
  );
}
