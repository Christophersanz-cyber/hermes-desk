import { useEffect, useState, type ReactNode } from "react";
import type { BootInfo, UpdateCheck } from "../../shared/api";
import type { DeskSettings, GatewaySnapshot, UsageReport } from "../../shared/types";
import { ACCENT_PRESETS } from "../../shared/types";
import { ChartIcon, CloseIcon, GearIcon, LinkIcon, MonitorIcon, ShieldIcon, UpdateIcon, VaultIcon } from "../icons";

const PAGES = ["General", "Computer", "Permissions", "Vault", "Usage", "Updates"] as const;
type Page = (typeof PAGES)[number];

const ICONS = {
  General: GearIcon,
  Computer: MonitorIcon,
  Permissions: ShieldIcon,
  Vault: VaultIcon,
  Usage: ChartIcon,
  Updates: UpdateIcon,
} as const;

export function SettingsScreen({ settings, onClose }: { settings: DeskSettings; onClose?: () => void }) {
  const [page, setPage] = useState<Page>("General");
  const [boot, setBoot] = useState<BootInfo | null>(null);
  const [gateway, setGateway] = useState<GatewaySnapshot | null>(null);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [notice, setNotice] = useState("");
  const [mics, setMics] = useState<string[]>([]);
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [usageSplit, setUsageSplit] = useState<"source" | "bot">("source");
  const [ruleDraft, setRuleDraft] = useState("");
  const [deviceMenu, setDeviceMenu] = useState(false);

  useEffect(() => { void window.hermesDesk.boot().then(setBoot); }, []);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    void media.enumerateDevices().then((devices) => {
      setMics(devices.filter((device) => device.kind === "audioinput").map((device) => device.label || device.deviceId).filter(Boolean));
    }).catch(() => setMics([]));
  }, []);
  useEffect(() => {
    if (page === "Computer") void window.hermesDesk.gateway().then(setGateway);
    if (page === "Usage") void window.hermesDesk.usage().then(setUsage);
  }, [page, settings.hermesBin, settings.hermesHome]);

  async function save(patch: Partial<DeskSettings>) {
    try {
      await window.hermesDesk.updateSettings(patch);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save.");
    }
  }

  const rules = settings.autoReview.split("\n").map((line) => line.trim()).filter(Boolean);
  const version = boot?.version ?? "0.2.0";
  const upToDate = !update?.available || !update.latest || update.latest === version || update.latest === `v${version}`;

  return (
    <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
      {onClose && <button className="settings-x" aria-label="Close settings" onClick={onClose}><CloseIcon /></button>}
      <nav aria-label="Settings">
        {PAGES.map((item) => {
          const Icon = ICONS[item];
          return (
            <button key={item} className={page === item ? "on" : ""} onClick={() => setPage(item)}>
              <Icon />
              <span>{item === "Usage" ? "Usage & Billing" : item}</span>
            </button>
          );
        })}
      </nav>
      <div className="settings-body">
        <div className="pane" key={page}>
          <h1>{page === "Usage" ? "Usage & Billing" : page}</h1>
          {notice && <div className="banner">{notice}</div>}
          {page === "General" && (
            <>
              <Group label="Account">
                <div className="set-card">
                  <div className="set-row">
                    <span className="avatar" aria-hidden="true">{(boot?.accountName || "M").slice(0, 1).toUpperCase()}</span>
                    <div className="grow">
                      <strong>{boot?.accountName || "This computer"}</strong>
                      <p>Local account on this computer. My Bot does not sign in to xAI.</p>
                    </div>
                  </div>
                </div>
              </Group>
              <Group label="Appearance">
                <div className="set-card">
                  <Row title="Theme">
                    <select aria-label="Theme" value={settings.theme} onChange={(event) => void save({ theme: event.target.value as DeskSettings["theme"] })}>
                      <option value="system">Follow system</option>
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </Row>
                  <Row title="Accent">
                    <select aria-label="Accent" value={settings.accent} onChange={(event) => void save({ accent: event.target.value })}>
                      {ACCENT_PRESETS.map((accent) => <option key={accent.id} value={accent.value}>{accent.label}</option>)}
                    </select>
                  </Row>
                  <Row title="Language">
                    <span className="set-value">English</span>
                  </Row>
                  <Row title="Check Spelling While Typing">
                    <Toggle on={settings.spellCheck} label="Check spelling while typing" onClick={() => void save({ spellCheck: !settings.spellCheck })} />
                  </Row>
                  <Row title="Send with Ctrl+Enter" sub="Press Ctrl+Enter to send your message. Enter starts a new line.">
                    <Toggle on={settings.sendWithCtrlEnter} label="Send with Ctrl+Enter" onClick={() => void save({ sendWithCtrlEnter: !settings.sendWithCtrlEnter })} />
                  </Row>
                </div>
              </Group>
              <Group label="System">
                <div className="set-card">
                  <Row title="Microphone">
                    <select aria-label="Microphone" value={settings.microphone} onChange={(event) => void save({ microphone: event.target.value })}>
                      <option value="system">System default</option>
                      {mics.map((mic) => <option key={mic} value={mic}>{mic}</option>)}
                    </select>
                  </Row>
                  <Row title="Use hardware acceleration" sub={boot && boot.hardwareAcceleration !== settings.hardwareAcceleration ? "Restart My Bot to apply this." : undefined}>
                    <Toggle on={settings.hardwareAcceleration} label="Use hardware acceleration" onClick={() => void save({ hardwareAcceleration: !settings.hardwareAcceleration })} />
                  </Row>
                  <Row title="Notify when a bot replies" sub="Only when this window is in the background.">
                    <Toggle on={settings.notifications} label="Notifications" onClick={() => void save({ notifications: !settings.notifications })} />
                  </Row>
                  <Row title="Play a sound with that reply">
                    <Toggle on={settings.sounds} label="Sounds" onClick={() => void save({ sounds: !settings.sounds })} />
                  </Row>
                </div>
              </Group>
              <Group label="Bot" icon={<LinkIcon />}>
                <div className="set-card">
                  <Row title="Timezone" sub="Routines keep the schedule text you enter.">
                    <input aria-label="Timezone" value={settings.timezone} onChange={(event) => void save({ timezone: event.target.value })} placeholder="system" />
                  </Row>
                </div>
              </Group>
            </>
          )}
          {page === "Computer" && (
            <>
              <Group label="Your computer">
                <div className="set-card">
                  <Row title="Execution on this computer" sub="My Bot opens files and runs tasks through Hermes on this computer. Approvals still wait for Once or Deny.">
                    <select aria-label="Execution on this computer" value="ask" onChange={() => undefined}>
                      <option value="ask">Ask every time</option>
                    </select>
                  </Row>
                  <Row title="Route traffic through this computer" sub="My Bot does not route other apps' traffic. It talks only to the Hermes gateway already running here.">
                    <Toggle on={false} disabled label="Route traffic through this computer" onClick={() => undefined} />
                  </Row>
                </div>
              </Group>
              <Group label="Manage devices">
                <div className="set-card">
                  {!gateway && <p className="meta">Checking this computer…</p>}
                  {gateway && (
                    <div className="set-row device-row">
                      <MonitorIcon />
                      <div className="grow">
                        <strong>{boot?.hostname || "This computer"}</strong>
                        <p>{gateway.reachable ? "Computer · Gateway running" : "Computer · Gateway not running"}</p>
                      </div>
                      <select aria-label="Device approval" value="ask" onChange={() => undefined}>
                        <option value="ask">Ask every time</option>
                      </select>
                      <button className="icon-btn" aria-label="Device menu" onClick={() => setDeviceMenu((open) => !open)}>···</button>
                    </div>
                  )}
                  {deviceMenu && <p className="meta">My Bot is attached only to the Hermes gateway on this computer. It will not start a second gateway.</p>}
                </div>
              </Group>
              <Group label="Bot's computer">
                <div className="set-card">
                  <Row title="My Bot's computer" sub={gateway?.detail || "Checking the Hermes gateway…"}>
                    <span className={gateway?.reachable ? "status-pill on" : "status-pill"}>{gateway?.reachable ? "Awake" : "Asleep"}</span>
                  </Row>
                  {gateway && (
                    <p className="meta">
                      {gateway.binaryFound ? "hermes found" : "hermes not found"}
                      {gateway.hermesVersion ? ` · ${gateway.hermesVersion}` : ""}
                      {gateway.provider ? ` · ${gateway.provider}` : ""}
                      {gateway.model ? ` · ${gateway.model}` : ""}
                    </p>
                  )}
                  <label className="field"><span>hermes.exe</span><input value={settings.hermesBin} onChange={(event) => void save({ hermesBin: event.target.value })} /></label>
                  <label className="field"><span>Hermes home</span><input value={settings.hermesHome} onChange={(event) => void save({ hermesHome: event.target.value })} /></label>
                </div>
              </Group>
            </>
          )}
          {page === "Permissions" && (
            <>
              <Group label="Approvals">
                <div className="set-card">
                  <Row title="Approvals" sub="My Bot shows these rules on each Hermes approval. It still waits for Once or Deny.">
                    <select aria-label="Auto-review" value="ask" onChange={() => undefined}>
                      <option value="ask">Auto-review: Ask</option>
                    </select>
                  </Row>
                </div>
              </Group>
              <Group label="Always Ask">
                <div className="set-card">
                  <p className="meta">Stop and ask when an action matches these rules.</p>
                  {rules.map((rule) => (
                    <div key={rule} className="set-row">
                      <div className="grow"><strong>{rule}</strong></div>
                      <button className="text-btn" onClick={() => void save({ autoReview: rules.filter((item) => item !== rule).join("\n") })}>Remove</button>
                    </div>
                  ))}
                  {!rules.length && <p className="meta">No always-ask rules yet. Hermes approvals still wait for you.</p>}
                  <div className="set-row">
                    <input aria-label="New approval rule" value={ruleDraft} placeholder="Add a rule" onChange={(event) => setRuleDraft(event.target.value)} />
                    <button className="text-btn" onClick={() => {
                      const next = ruleDraft.trim();
                      if (!next || rules.includes(next)) return;
                      setRuleDraft("");
                      void save({ autoReview: [...rules, next].join("\n") });
                    }}>Add rule</button>
                  </div>
                </div>
              </Group>
              <Group label="Allow without Asking">
                <div className="set-card">
                  <p className="meta">My Bot does not allow an action without asking. There is nothing in this list.</p>
                  <button className="text-btn" disabled title="My Bot waits for Once or Deny">Add rule</button>
                </div>
              </Group>
            </>
          )}
          {page === "Vault" && (
            <Group label="Vault">
              <div className="set-card">
                <p>My Bot does not store passwords. Logins stay in Hermes on this computer, and each tool bot keeps its own browser session.</p>
              </div>
            </Group>
          )}
          {page === "Usage" && (
            <>
              {!usage && <p>Asking Hermes for usage…</p>}
              {usage && !usage.available && (
                <Group label="Usage limits">
                  <div className="set-card">
                    <p>Hermes did not report token usage, so My Bot is not showing a limit, a percent, or a chart.</p>
                    {usage.error && <p className="meta">{usage.error}</p>}
                  </div>
                </Group>
              )}
              {usage && usage.available && (
                <>
                  <Group label="Usage limits">
                    <div className="set-card">
                      <Row title="Tokens Hermes reported" sub={[usage.provider, usage.model].filter(Boolean).join(" · ") || "No weekly limit was reported, so this is a count and not a percent."}>
                        <span className="set-value">{formatCount(usage.totalTokens)}</span>
                      </Row>
                      <p className="meta">Input {formatCount(usage.inputTokens)} · Output {formatCount(usage.outputTokens)} · API calls {formatCount(usage.apiCalls)}</p>
                    </div>
                  </Group>
                  <Group label="Additional usage">
                    <div className="set-card">
                      <p className="meta">Hermes did not report an on-demand dollar limit. My Bot will not invent one.</p>
                    </div>
                  </Group>
                  <div className="set-card">
                    <div className="set-row">
                      <strong>Hermes usage</strong>
                      <div className="segmented" role="group" aria-label="Usage breakdown">
                        <button className={usageSplit === "source" ? "on" : ""} onClick={() => setUsageSplit("source")}>By source</button>
                        <button className={usageSplit === "bot" ? "on" : ""} onClick={() => setUsageSplit("bot")}>By bot</button>
                      </div>
                    </div>
                    <p className="meta">
                      {usageSplit === "source"
                        ? "Hermes did not split these tokens by source."
                        : "Hermes did not split these tokens by bot."}
                      {" "}The only figure it reported is {formatCount(usage.totalTokens)} total tokens.
                    </p>
                  </div>
                </>
              )}
            </>
          )}
          {page === "Updates" && (
            <Group label="My Bot updates">
              <div className="set-card">
                <Row title="Automatic updates" sub="My Bot does not install updates by itself. Check GitHub, then replace the app.">
                  <Toggle on={false} disabled label="Automatic updates" onClick={() => undefined} />
                </Row>
                <Row title={`Version ${version}`} sub={update ? (upToDate ? "You're up to date" : `Latest ${update.latest}`) : "Check GitHub for a published release."}>
                  <button className="text-btn" onClick={() => void window.hermesDesk.checkUpdates().then(setUpdate)}>Check for Updates</button>
                </Row>
                {update?.detail && <p className="meta">{update.detail}</p>}
              </div>
            </Group>
          )}
        </div>
      </div>
    </div>
  );
}

function formatCount(value: number | null): string {
  return value == null ? "not reported" : value.toLocaleString("en-US");
}

function Group({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2>{icon}{label}</h2>
      {children}
    </section>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="set-row">
      <div className="grow">
        <strong>{title}</strong>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={on ? "toggle on" : "toggle"} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}><i /></button>
  );
}
