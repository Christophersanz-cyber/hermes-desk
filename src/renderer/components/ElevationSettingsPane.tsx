import { useEffect, useState, type ReactNode } from "react";
import {
  ELEVATION_CLIENT_PORTAL_URL,
  ELEVATION_SUPABASE_URL_DEFAULT,
  cleanElevationWorkspaceConfig,
  type ElevationAuthStatus,
  type ElevationHaloEngine,
} from "../../shared/elevation";
import type { ConnectorView } from "../../shared/connectors";
import type { DeskSettings } from "../../shared/types";

function StatusPill({ on, label }: { on: boolean; label: string }) {
  return <span className={on ? "elevation-status-pill on" : "elevation-status-pill"}><i aria-hidden="true" />{label}</span>;
}

export function ElevationSettingsPane({
  settings,
  save,
  connectors,
  onOpenConnectors,
}: {
  settings: DeskSettings;
  save: (patch: Partial<DeskSettings>) => Promise<void>;
  connectors: ConnectorView[] | null;
  onOpenConnectors: () => void;
}) {
  const cfg = cleanElevationWorkspaceConfig(settings.elevation);
  const [auth, setAuth] = useState<ElevationAuthStatus | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [haloEngine, setHaloEngine] = useState<ElevationHaloEngine>(cfg.haloEngine);
  const [supabaseUrl, setSupabaseUrl] = useState(cfg.supabaseUrl);
  const [anonKey, setAnonKey] = useState(cfg.supabaseAnonKey);
  const [folder, setFolder] = useState(cfg.localWorkingFolder);

  useEffect(() => {
    const next = cleanElevationWorkspaceConfig(settings.elevation);
    setHaloEngine(next.haloEngine);
    setSupabaseUrl(next.supabaseUrl);
    setAnonKey(next.supabaseAnonKey);
    setFolder(next.localWorkingFolder);
  }, [settings.elevation, settings.elevationWorkspaceEnabled]);

  useEffect(() => {
    void window.hermesDesk.elevation?.authStatus().then(setAuth).catch(() => setAuth(null));
  }, [settings.elevationWorkspaceEnabled, settings.elevation?.supabaseAnonKey, settings.elevation?.supabaseUrl]);

  const gdrive = connectors?.find((row) => row.connectorId === "gdrive" && row.status === "connected");

  async function refreshAuth() {
    const next = await window.hermesDesk.elevation?.authStatus();
    if (next) setAuth(next);
  }

  async function persistConfig(patch: Partial<DeskSettings["elevation"]>) {
    try {
      await save({ elevation: { ...cfg, ...patch } });
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save.");
    }
  }

  return (
    <>
      <p className="meta">Optional workspace inside My Bot. Your existing bots, chats, tools, connectors and routines are not changed.</p>
      <div className="set-card elevation-settings-card">
        <div className="set-row">
          <div className="grow">
            <strong>Enable Elevation HFC Workspace</strong>
            <p>Turn off anytime to return to standard My Bot. Nothing is deleted when it is off.</p>
          </div>
          <button
            className={settings.elevationWorkspaceEnabled ? "toggle on" : "toggle"}
            type="button"
            aria-pressed={settings.elevationWorkspaceEnabled === true}
            aria-label="Enable Elevation HFC Workspace"
            onClick={() => void save({ elevationWorkspaceEnabled: !settings.elevationWorkspaceEnabled })}
          >
            <i />
          </button>
        </div>
        {settings.elevationWorkspaceEnabled && (
          <div className="set-row">
            <div className="grow">
              <strong>Show in left rail</strong>
              <p>Elevation HFC appears under Workspaces, above Bots. Service connectors stay here in Settings.</p>
            </div>
            <StatusPill on label="Visible" />
          </div>
        )}
      </div>

      <Group label="Connections &amp; files">
        <div className="set-card elevation-settings-card">
          <div className="set-row stack">
            <div className="grow">
              <strong>Advisor Supabase sign-in</strong>
              <p className="meta">Project {auth?.projectRef || cfg.supabaseUrl.replace("https://", "").split(".")[0]} · session stored encrypted on this laptop</p>
              <label className="field"><span>Supabase URL</span><input aria-label="Supabase URL" value={supabaseUrl} onChange={(event) => setSupabaseUrl(event.target.value)} placeholder={ELEVATION_SUPABASE_URL_DEFAULT} /></label>
              <label className="field"><span>Public anon key</span><input aria-label="Supabase anon key" value={anonKey} onChange={(event) => setAnonKey(event.target.value)} autoComplete="off" /></label>
              <button className="text-btn" type="button" onClick={() => void persistConfig({ supabaseUrl, supabaseAnonKey: anonKey })}>Save Supabase connection</button>
            </div>
            <StatusPill on={Boolean(auth?.signedIn)} label={auth?.signedIn ? "Connected as Advisor · Row-Level Security Active" : auth?.detail || "Signed out"} />
          </div>
          {!auth?.signedIn && (
            <form className="elevation-signin-form" onSubmit={(event) => {
              event.preventDefault();
              void window.hermesDesk.elevation?.signIn(email, password).then((result) => {
                if (!result.ok) { setNotice(result.message); return; }
                if (result.mfaRequired) { setFactorId(result.factorId); setNotice("Enter your authenticator code."); return; }
                setPassword("");
                setNotice("Signed in.");
                void refreshAuth();
              });
            }}>
              <label className="field"><span>Email</span><input aria-label="Advisor email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
              <label className="field"><span>Password</span><input aria-label="Advisor password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              {factorId && <label className="field"><span>Authenticator code</span><input aria-label="MFA code" value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} inputMode="numeric" /></label>}
              <div className="row-actions">
                <button className="text-btn primary" type="submit">Sign in</button>
                {factorId && (
                  <button className="text-btn" type="button" onClick={() => {
                    void window.hermesDesk.elevation?.signInMfa(mfaCode, factorId).then((result) => {
                      if (!result.ok) { setNotice(result.message); return; }
                      setMfaCode("");
                      setFactorId(null);
                      setNotice("Signed in.");
                      void refreshAuth();
                    });
                  }}>Verify MFA</button>
                )}
                {auth?.signedIn && (
                  <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.signOut().then(() => refreshAuth())}>Sign out</button>
                )}
              </div>
            </form>
          )}
          {auth?.signedIn && (
            <div className="row-actions">
              <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.signOut().then(() => refreshAuth())}>Sign out</button>
            </div>
          )}

          <div className="set-row stack">
            <div className="grow">
              <strong>Local working folder</strong>
              <p className="meta">{folder}</p>
            </div>
            <div className="row-actions">
              <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.openFolder(folder)}>Open folder</button>
              <button className="text-btn" type="button" onClick={() => {
                void window.hermesDesk.pickFolder().then((picked) => {
                  if (!picked) return;
                  setFolder(picked);
                  return persistConfig({ localWorkingFolder: picked });
                });
              }}>Change…</button>
            </div>
          </div>

          <div className="set-row stack">
            <div className="grow">
              <strong>Cloud drive</strong>
              <p>Deal files and exports sync with your Elevation Google Drive account.</p>
            </div>
            <StatusPill on={Boolean(gdrive)} label={gdrive ? "Elevation Google Drive — Connected" : "Not connected"} />
            <button className="text-btn" type="button" onClick={onOpenConnectors}>Manage</button>
          </div>

          <div className="set-row stack">
            <div className="grow">
              <strong>Hosted client portal</strong>
              <p>Clients keep signing in on the web. Edits in My Bot sync to them live.</p>
              <p className="meta">{ELEVATION_CLIENT_PORTAL_URL}</p>
            </div>
            <StatusPill on={Boolean(auth?.signedIn)} label={auth?.signedIn ? "elevate-os-rose.vercel.app — Synced Live" : "Sign in to sync"} />
            <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.openPortal()}>Open</button>
          </div>

          <div className="set-row stack">
            <div className="grow">
              <strong>Halo default local engine</strong>
              <p>Runs on your own subscriptions on this laptop. No paid API usage.</p>
            </div>
            <select aria-label="Halo default local engine" value={haloEngine} onChange={(event) => {
              const value = event.target.value as ElevationHaloEngine;
              setHaloEngine(value);
              void persistConfig({ haloEngine: value });
            }}>
              <option value="claude-code">Claude Code (Subscription)</option>
              <option value="codex">Codex</option>
              <option value="ollama">Ollama</option>
            </select>
          </div>
        </div>
      </Group>
      {notice && <p className="meta" role="status">{notice}</p>}
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2>{label}</h2>
      {children}
    </section>
  );
}