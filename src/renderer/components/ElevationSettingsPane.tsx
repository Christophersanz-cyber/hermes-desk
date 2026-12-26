import { useEffect, useState, type ReactNode } from "react";
import {
  ELEVATION_CLIENT_PORTAL_URL,
  ELEVATION_SUPABASE_URL_DEFAULT,
  cleanElevationWorkspaceConfig,
  type ElevationAuthStatus,
  type ElevationHaloEngine,
  type ElevationHaloSkillRow,
  type ElevationHaloSkillView,
} from "../../shared/elevation";
import { ELEVATION_ROUTINE_TEMPLATES } from "../../shared/elevation-routines";
import type { ConnectorView } from "../../shared/connectors";
import type { ElevationGdriveStatus } from "../../shared/elevation";
import type { DeskRoutine, DeskSettings } from "../../shared/types";
import { ORCHESTRATOR_ID } from "../../shared/registry";
import { ElevationWorkspaceSettings } from "./ElevationWorkspaceSettings";

function StatusPill({ on, label }: { on: boolean; label: string }) {
  return <span className={on ? "elevation-status-pill on" : "elevation-status-pill"}><i aria-hidden="true" />{label}</span>;
}

export function ElevationSettingsPane({
  settings,
  save,
  onOpenConnectors,
  onOpenElevation,
}: {
  settings: DeskSettings;
  save: (patch: Partial<DeskSettings>) => Promise<void>;
  connectors: ConnectorView[] | null;
  onOpenConnectors: () => void;
  onOpenElevation?: () => void;
}) {
  const cfg = cleanElevationWorkspaceConfig(settings.elevation);
  const [auth, setAuth] = useState<ElevationAuthStatus | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [signInError, setSignInError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [verifyingMfa, setVerifyingMfa] = useState(false);
  const [haloEngine, setHaloEngine] = useState<ElevationHaloEngine>(cfg.haloEngine);
  const [supabaseUrl, setSupabaseUrl] = useState(cfg.supabaseUrl);
  const [anonKey, setAnonKey] = useState(cfg.supabaseAnonKey);
  const [folder, setFolder] = useState(cfg.localWorkingFolder);
  const [haloSkills, setHaloSkills] = useState<ElevationHaloSkillView[]>([]);
  const [routines, setRoutines] = useState<DeskRoutine[]>([]);
  const [gdrive, setGdrive] = useState<ElevationGdriveStatus | null>(null);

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

  useEffect(() => {
    return window.hermesDesk.elevation?.onAuthChanged?.((status) => setAuth(status));
  }, []);

  useEffect(() => {
    if (!settings.elevationWorkspaceEnabled) return;
    void window.hermesDesk.elevation?.haloSkills().then((snapshot) => {
      if (snapshot.ok) setHaloSkills(snapshot.data.skills);
    });
    void window.hermesDesk.routines(ORCHESTRATOR_ID).then(setRoutines).catch(() => setRoutines([]));
  }, [settings.elevationWorkspaceEnabled]);

  useEffect(() => {
    void window.hermesDesk.elevation?.gdriveStatus().then(setGdrive).catch(() => setGdrive(null));
  }, [settings.drives?.elevationDriveFolder, settings.elevationWorkspaceEnabled]);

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

  async function persistHaloSkill(row: ElevationHaloSkillView, patch: Partial<ElevationHaloSkillRow>) {
    const rows: ElevationHaloSkillRow[] = haloSkills.map((skill) => ({
      id: skill.id,
      enabled: skill.id === row.id && patch.enabled !== undefined ? patch.enabled : skill.enabled,
      systemPrompt: skill.id === row.id && patch.systemPrompt !== undefined ? patch.systemPrompt : skill.systemPrompt,
      userPromptTemplate: skill.id === row.id && patch.userPromptTemplate !== undefined ? patch.userPromptTemplate : skill.userPromptTemplate,
    }));
    const saved = await window.hermesDesk.elevation?.haloSaveSkills(rows);
    if (saved?.ok) {
      setHaloSkills(saved.data.skills);
      setNotice("Halo skills saved.");
    } else if (saved && !saved.ok) {
      setNotice(saved.message);
    }
  }

  function routineForTemplate(templateId: string): DeskRoutine | undefined {
    const template = ELEVATION_ROUTINE_TEMPLATES.find((row) => row.id === templateId);
    if (!template) return undefined;
    return routines.find((row) => row.match === template.match && row.slug === ORCHESTRATOR_ID);
  }

  async function registerRoutine(templateId: string) {
    const template = ELEVATION_ROUTINE_TEMPLATES.find((row) => row.id === templateId);
    if (!template) return;
    const existing = routineForTemplate(templateId);
    const saved = await window.hermesDesk.saveRoutine(ORCHESTRATOR_ID, {
      id: existing?.id,
      name: template.name,
      match: template.match,
      prompt: template.prompt,
      enabled: existing?.enabled ?? false,
    });
    setRoutines((rows) => {
      const next = rows.filter((row) => row.id !== saved.id);
      return [...next, saved];
    });
    setNotice(`Routine "${saved.name}" saved (off until you enable it).`);
  }

  async function toggleRoutine(templateId: string) {
    const existing = routineForTemplate(templateId);
    if (!existing) {
      await registerRoutine(templateId);
      return;
    }
    const saved = await window.hermesDesk.saveRoutine(ORCHESTRATOR_ID, {
      id: existing.id,
      name: existing.name,
      match: existing.match,
      prompt: existing.prompt,
      enabled: !existing.enabled,
    });
    setRoutines((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
    setNotice(saved.enabled ? `Routine "${saved.name}" enabled.` : `Routine "${saved.name}" turned off.`);
  }

  return (
    <>
      <p className="meta">Optional workspace inside Elevate OS. Your existing bots, chats, tools, connectors and routines are not changed.</p>
      <div className="set-card elevation-settings-card">
        <div className="set-row">
          <div className="grow">
            <strong>Enable Elevation HFC Workspace</strong>
            <p>Turn off anytime to return to standard Elevate OS. Nothing is deleted when it is off.</p>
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
              <label className="field">
                <span>Public anon key</span>
                <input aria-label="Supabase anon key" value={anonKey} onChange={(event) => setAnonKey(event.target.value)} autoComplete="off" placeholder="eyJ…" />
                {!anonKey.trim() && <span className="meta elevation-key-hint">Paste the Supabase public anon key here before signing in.</span>}
              </label>
              <button className="text-btn" type="button" onClick={() => void persistConfig({ supabaseUrl, supabaseAnonKey: anonKey })}>Save Supabase connection</button>
            </div>
            <StatusPill on={Boolean(auth?.signedIn)} label={auth?.signedIn ? `Connected as ${auth.email ?? "Advisor"}` : auth?.detail || "Signed out"} />
          </div>
          {!auth?.signedIn && (
            <form className="elevation-signin-form" onSubmit={(event) => {
              event.preventDefault();
              if (factorId) return;
              setSignInError("");
              if (!anonKey.trim()) {
                setSignInError("Enter your Supabase public anon key first.");
                return;
              }
              setSigningIn(true);
              void persistConfig({ supabaseUrl, supabaseAnonKey: anonKey }).then(() => {
                return window.hermesDesk.elevation?.signIn(email, password);
              }).then((result) => {
                if (!result) {
                  setSignInError("Elevation is unavailable in this build.");
                  return;
                }
                if (!result.ok) {
                  setSignInError(result.message);
                  return;
                }
                if (result.mfaRequired) {
                  setFactorId(result.factorId);
                  setNotice("");
                  setSignInError("");
                  return;
                }
                setPassword("");
                setNotice("Signed in.");
                void refreshAuth();
              }).catch((error: unknown) => {
                setSignInError(error instanceof Error ? error.message : "Sign-in failed.");
              }).finally(() => setSigningIn(false));
            }}>
              <label className="field"><span>Email</span><input aria-label="Advisor email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && factorId) event.preventDefault(); }} /></label>
              <label className="field"><span>Password</span><input aria-label="Advisor password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={Boolean(factorId)} onKeyDown={(event) => {
                if (event.key === "Enter" && !factorId && !signingIn) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }} /></label>
              {factorId && (
                <div className="elevation-mfa-panel">
                  <p className="meta">Two-factor authentication is required for {email || "your advisor account"}.</p>
                  <label className="field"><span>6-digit authenticator code</span>
                    <input aria-label="MFA code" value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} inputMode="numeric" maxLength={6} autoComplete="one-time-code" onKeyDown={(event) => {
                      if (event.key === "Enter" && mfaCode.trim().length === 6 && !verifyingMfa) {
                        event.preventDefault();
                        event.currentTarget.form?.querySelector<HTMLButtonElement>('[data-mfa-verify]')?.click();
                      }
                    }} />
                  </label>
                  <div className="row-actions">
                    <button className="text-btn primary" type="button" data-mfa-verify disabled={verifyingMfa || mfaCode.trim().length < 6} onClick={() => {
                      setSignInError("");
                      setVerifyingMfa(true);
                      void window.hermesDesk.elevation?.signInMfa(mfaCode, factorId).then((result) => {
                        if (!result.ok) {
                          setSignInError(result.message);
                          return;
                        }
                        setMfaCode("");
                        setFactorId(null);
                        setPassword("");
                        setNotice(`Connected as ${auth?.email || email || "Advisor"}.`);
                        void refreshAuth();
                      }).finally(() => setVerifyingMfa(false));
                    }}>{verifyingMfa ? "Verifying…" : "Verify 2FA code"}</button>
                    <button className="text-btn" type="button" onClick={() => {
                      void window.hermesDesk.elevation?.signOut();
                      setFactorId(null);
                      setMfaCode("");
                      setSignInError("");
                    }}>Cancel</button>
                  </div>
                </div>
              )}
              {!factorId && (
                <div className="row-actions">
                  <button className="text-btn primary" type="submit" disabled={signingIn}>{signingIn ? "Signing in…" : "Sign in"}</button>
                </div>
              )}
              {(signInError || notice) && (
                <p className={signInError ? "elevation-signin-banner error" : "elevation-signin-banner"} role="alert">{signInError || notice}</p>
              )}
            </form>
          )}
          {auth?.signedIn && (
            <div className="elevation-signed-in-panel">
              <p className="meta">Connected as <strong>{auth.email ?? "Advisor"}</strong> · Row-Level Security active</p>
              <div className="row-actions">
                {onOpenElevation ? (
                  <button className="text-btn primary" type="button" onClick={onOpenElevation}>Open Elevation HFC</button>
                ) : null}
                <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.signOut().then(() => refreshAuth())}>Sign out</button>
              </div>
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
            <StatusPill
              on={gdrive?.connected === true}
              label={gdrive?.connected
                ? `Connected${gdrive.driveFolder?.connected && gdrive.driveFolder.path ? ` — ${gdrive.driveFolder.path}` : gdrive.account ? ` — ${gdrive.account}` : ""}`
                : (gdrive?.reason || gdrive?.detail || "Not connected")}
            />
            <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openSettings("drives")}>Settings → Drives</button>
            <button className="text-btn" type="button" onClick={onOpenConnectors}>Manage</button>
          </div>

          <div className="set-row stack">
            <div className="grow">
              <strong>Elevate Web OS</strong>
              <p>Clients keep signing in on the web. Edits in Elevate OS sync to them live.</p>
              <p className="meta">{ELEVATION_CLIENT_PORTAL_URL}</p>
            </div>
            <StatusPill on={Boolean(auth?.signedIn)} label={auth?.signedIn ? "elevate-os-rose.vercel.app — Synced Live" : "Sign in to sync"} />
            <button className="text-btn" type="button" onClick={() => void window.hermesDesk.elevation?.openPortal()}>Open</button>
          </div>

          <div className="set-row stack">
            <div className="grow">
              <strong>Halo local engine</strong>
              <p>Runs on your own subscriptions on this laptop. No paid xAI or cloud API keys.</p>
            </div>
            <select aria-label="Halo local engine" value={haloEngine} onChange={(event) => {
              const value = event.target.value as ElevationHaloEngine;
              setHaloEngine(value);
              void persistConfig({ haloEngine: value });
            }}>
              <option value="default">Follow Elevate OS default</option>
              <option value="claude-code">Claude Code</option>
              <option value="codex">Codex</option>
              <option value="ollama">Ollama</option>
            </select>
          </div>
        </div>
      </Group>

      {settings.elevationWorkspaceEnabled && (
        <Group label="Halo skills">
          <div className="set-card elevation-settings-card">
            <p className="meta">Toggle advisor skills and edit prompts. Syncs with analysis_active_skills when signed in; falls back to %APPDATA%\\My Bot\\elevation\\halo-skills.json.</p>
            {haloSkills.map((skill) => (
              <div key={skill.id} className="elevation-halo-skill-row">
                <button
                  className={skill.enabled ? "toggle on" : "toggle"}
                  type="button"
                  aria-pressed={skill.enabled}
                  aria-label={`${skill.enabled ? "Disable" : "Enable"} ${skill.name}`}
                  onClick={() => void persistHaloSkill(skill, { enabled: !skill.enabled })}
                >
                  <i />
                </button>
                <div>
                  <strong>{skill.name}</strong>
                  <p className="meta">{skill.description}{skill.draftOnlyEmail ? " · Draft-only email" : ""}</p>
                  <label className="field"><span>System prompt</span>
                    <textarea rows={3} value={skill.systemPrompt} onChange={(event) => {
                      setHaloSkills((rows) => rows.map((row) => (row.id === skill.id ? { ...row, systemPrompt: event.target.value } : row)));
                    }} onBlur={() => void persistHaloSkill(skill, { systemPrompt: skill.systemPrompt })} />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </Group>
      )}

      {settings.elevationWorkspaceEnabled && (
        <Group label="Elevation routines">
          <div className="set-card elevation-settings-card">
            <p className="meta">Optional Elevate OS routines for deal digests. Nothing is created until you click Register.</p>
            {ELEVATION_ROUTINE_TEMPLATES.map((template) => {
              const saved = routineForTemplate(template.id);
              return (
                <div key={template.id} className="set-row stack">
                  <div className="grow">
                    <strong>{template.name}</strong>
                    <p>{template.description}</p>
                    <p className="meta">Trigger phrase · {template.match}</p>
                  </div>
                  <div className="row-actions">
                    {!saved && (
                      <button className="text-btn" type="button" onClick={() => void registerRoutine(template.id)}>Register routine</button>
                    )}
                    {saved && (
                      <button className="text-btn" type="button" onClick={() => void toggleRoutine(template.id)}>
                        {saved.enabled ? "Disable" : "Enable"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Group>
      )}
      {notice && auth?.signedIn && <p className="meta" role="status">{notice}</p>}
      {auth?.signedIn ? <ElevationWorkspaceSettings /> : null}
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