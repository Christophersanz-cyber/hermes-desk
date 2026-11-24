import { useEffect, useState } from "react";
import type { BootInfo } from "../../shared/api";
import type { DeskSettings, UsageReport } from "../../shared/types";
import { ACCENT_PRESETS } from "../../shared/types";
import type { GatewaySnapshot } from "../../shared/types";

const PAGES = ["General", "Computer", "Vault", "Usage", "Updates"] as const;

export function SettingsScreen({ settings }: { settings: DeskSettings }) {
  const [page, setPage] = useState<(typeof PAGES)[number]>("General");
  const [boot, setBoot] = useState<BootInfo | null>(null);
  const [gateway, setGateway] = useState<GatewaySnapshot | null>(null);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => { void window.hermesDesk.boot().then(setBoot); }, []);
  useEffect(() => {
    if (page === "Computer") void window.hermesDesk.gateway().then(setGateway);
    if (page === "Usage") void window.hermesDesk.usage().then(setUsage);
  }, [page, settings.hermesBin, settings.hermesHome]);

  async function save(patch: Partial<DeskSettings>) {
    try {
      await window.hermesDesk.updateSettings(patch);
      setNotice("Saved.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save.");
    }
  }

  return (
    <div className="settings">
      <nav aria-label="Settings">
        <div className="brand" style={{ padding: "4px 12px 12px" }}>Settings</div>
        {PAGES.map((item) => (
          <button key={item} className={page === item ? "on" : ""} onClick={() => setPage(item)}>{item}</button>
        ))}
      </nav>
      <div className="settings-body">
        <div className="pane" key={page}>
        <h1>{page}</h1>
        {notice && <div className="banner">{notice}</div>}
        {page === "General" && (
          <>
            <section className="section-card">
              <h2>Account</h2>
              <p>Hermes Desk runs on this computer for Christopher. It does not sign in to xAI, and it does not ask for an API key.</p>
              <p className="meta">The model sign-in stays inside Hermes. This desk only shows the provider Hermes already has.</p>
            </section>
            <section className="section-card">
              <h2>Appearance</h2>
              <div className="label">Theme</div>
              {(["system", "light", "dark"] as const).map((theme) => (
                <label key={theme} className="choice"><input type="radio" name="theme" checked={settings.theme === theme} onChange={() => void save({ theme })} /> {theme === "system" ? "Follow system" : theme === "dark" ? "Dark" : "Light"}</label>
              ))}
              <div className="label">Accent</div>
              {ACCENT_PRESETS.map((accent) => (
                <label key={accent.id} className="choice">
                  <input type="radio" name="accent" checked={settings.accent === accent.value} onChange={() => void save({ accent: accent.value })} />
                  <span className="swatch" style={{ background: accent.value }} /> {accent.label}
                </label>
              ))}
              <p className="meta">Accent colors your messages. Each preset stays bright enough to read.</p>
            </section>
            <section className="section-card">
              <h2>Language</h2>
              <p>English. Follow system and the longer language list are not in this version.</p>
            </section>
            <section className="section-card">
              <h2>Notifications</h2>
              <label className="choice"><input type="checkbox" checked={settings.notifications} onChange={(event) => void save({ notifications: event.target.checked })} /> Notify when a bot replies and this window is in the background</label>
              <label className="choice"><input type="checkbox" checked={settings.sounds} onChange={(event) => void save({ sounds: event.target.checked })} /> Play a short sound with that reply</label>
            </section>
            <section className="section-card">
              <h2>System</h2>
              <label className="choice"><input type="checkbox" checked={settings.hardwareAcceleration} onChange={(event) => void save({ hardwareAcceleration: event.target.checked })} /> Use hardware acceleration</label>
              <p className="meta">{boot && boot.hardwareAcceleration !== settings.hardwareAcceleration ? "Restart Hermes Desk to apply hardware acceleration." : "Hardware acceleration matches this session."}</p>
              <label className="choice"><input type="checkbox" checked={settings.openAtLogin} onChange={(event) => void save({ openAtLogin: event.target.checked })} /> Open Hermes Desk when Windows starts</label>
              <p className="meta">{boot?.platform === "win32" ? "This is stored with the Windows login items." : "The choice is saved. Windows applies it on that computer."}</p>
            </section>
          </>
        )}
        {page === "Computer" && (
          <>
            <section className="section-card">
              <h2>This computer</h2>
              <label className="field"><span>hermes.exe</span><input value={settings.hermesBin} onChange={(event) => void save({ hermesBin: event.target.value })} /></label>
              <label className="field"><span>Hermes home</span><input value={settings.hermesHome} onChange={(event) => void save({ hermesHome: event.target.value })} /></label>
              {!gateway && <p>Checking the gateway…</p>}
              {gateway && (
                <>
                  <p>{gateway.detail}</p>
                  <p className="meta">Binary: {gateway.binaryFound ? "found" : "not found"} · {gateway.binaryPath}</p>
                  <p className="meta">Home: {gateway.homeFound ? "found" : "not found"} · {gateway.home}</p>
                  <p className="meta">Version: {gateway.hermesVersion || "not reported"}</p>
                  <p className="meta">Provider: {gateway.provider || "not reported"} · Model: {gateway.model || "not reported"}</p>
                </>
              )}
              <p>Hermes Desk attaches to the gateway that is already running. It will not start a second one, and it will not run hermes update.</p>
              <p className="meta">Health check: http://127.0.0.1:{boot?.healthPort ?? 8807}/healthz</p>
            </section>
          </>
        )}
        {page === "Vault" && (
          <section className="section-card">
            <h2>Vault</h2>
            <p>Hermes Desk does not keep a password vault. Logins stay with Hermes on this computer.</p>
          </section>
        )}
        {page === "Usage" && (
          <section className="section-card">
            <h2>Hermes usage</h2>
            {!usage && <p>Asking Hermes for usage…</p>}
            {usage && !usage.available && <p>{usage.error || "Hermes did not report usage."}</p>}
            {usage && usage.available && (
              <>
                <p>Input tokens: {usage.inputTokens ?? "not reported"}</p>
                <p>Output tokens: {usage.outputTokens ?? "not reported"}</p>
                <p>Total tokens: {usage.totalTokens ?? "not reported"}</p>
                <p>API calls: {usage.apiCalls ?? "not reported"}</p>
                <p className="meta">{[usage.provider, usage.model].filter(Boolean).join(" · ")}</p>
              </>
            )}
          </section>
        )}
        {page === "Updates" && (
          <section className="section-card">
            <h2>Hermes Desk</h2>
            <p>Installed version {boot?.version ?? "0.1.0"}</p>
            <p>Update channel: {settings.updateChannel}</p>
            <p>This build does not check for updates. The version shown here is the version of this app.</p>
          </section>
        )}
        </div>
      </div>
    </div>
  );
}
