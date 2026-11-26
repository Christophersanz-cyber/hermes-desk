import { useEffect, useState, type ReactNode } from "react";
import type { AccountProfile } from "../../shared/profile";
import type { BootInfo, ConnectionReport, MobileStatus } from "../../shared/api";
import { NO_TOKEN_DETAIL, type UpdateView } from "../../shared/updates";
import { UpdatePanel } from "./UpdatePanel";
import { cleanImagination, type ImaginationSettings } from "../../shared/imagination";
import { APP_VERSION, type BotSummary, type DeskSettings, type GatewaySnapshot, type HeaderIconChoice, type UsageReport, type UsageRow, type VaultStatus } from "../../shared/types";
import { ACCENT_PRESETS } from "../../shared/types";
import { EDGE_VOICES } from "../../shared/voice";
import { AvatarFace, ColorChoices, resizedAvatar } from "./AvatarFace";
import { ConnectorsPage } from "./ConnectorPane";
import { OrchestratorSettings } from "./OrchestratorSettings";
import { ChartIcon, CloseIcon, GearIcon, HeaderButtonIcon, LinkIcon, MemoryIcon, MonitorIcon, PhoneIcon, ShieldIcon, SkillIcon, ToolsIcon, UpdateIcon, VaultIcon } from "../icons";
import { ComputerPane } from "./ComputerPane";
import { MemoryPane } from "./MemoryPane";
import { SharedMemory } from "./SharedMemory";
import { SkillEditor } from "./SkillEditor";
import { ToolFace, ToolForm, ToolMenu } from "./ToolBits";
import type { ToolSpec } from "../../shared/tools";
import { reviewLines } from "../../shared/review";
import type { CloudBridge, CloudWorkerStatus } from "../../shared/cloud";

const PAGES = ["General", "Computer", "Permissions", "Vault", "Tools", "Imagination", "Connectors", "Memory", "Skills", "Mobile", "Usage", "Updates"] as const;
type Page = (typeof PAGES)[number];

const ICONS = {
  General: GearIcon,
  Computer: MonitorIcon,
  Permissions: ShieldIcon,
  Vault: VaultIcon,
  Tools: ToolsIcon,
  Imagination: MonitorIcon,
  Connectors: LinkIcon,
  Memory: MemoryIcon,
  Skills: SkillIcon,
  Mobile: PhoneIcon,
  Usage: ChartIcon,
  Updates: UpdateIcon,
} as const;

function authLabel(state: ConnectionReport["nousAuth"]): string {
  if (state === "signed-in") return "Signed in";
  if (state === "not-found") return "Not found";
  return "Not reported";
}

function providerLabel(provider: string | null): string {
  if (provider === "Claude, your subscription" || provider === "Claude, API key" || provider === "ChatGPT, your subscription" || provider === "ChatGPT, API key") return provider;
  if (provider === "nous" || provider === "Nous") return "Nous";
  if (provider === "openai-codex" || provider === "chatgpt" || provider === "ChatGPT") return "ChatGPT";
  if (provider === "ollama" || provider === "Ollama") return "Ollama";
  if (provider === "claude" || provider === "Claude") return "Claude";
  return "Provider not reported";
}

function WslMemoryNotice() {
  const [detail, setDetail] = useState("");
  const [low, setLow] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    void window.hermesDesk.wslMemory().then((report) => { setLow(report.low); setDetail(report.detail); }).catch(() => undefined);
  }, []);
  if (!low) return null;
  return (
    <div className="connector-card">
      <p>{detail}</p>
      <button className="text-btn" type="button" onClick={() => void window.hermesDesk.fixWslMemory().then((result) => setNote(result.detail)).catch(() => setNote("The WSL file could not be saved."))}>Fix</button>
      {note && <p>{note}</p>}
    </div>
  );
}

function ImaginationSettings({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => Promise<void> }) {
  const [draft, setDraft] = useState<ImaginationSettings>(cleanImagination(settings.imagination));
  useEffect(() => setDraft(cleanImagination(settings.imagination)), [settings]);
  const set = (patch: Partial<ImaginationSettings>) => setDraft((current) => ({ ...current, ...patch }));
  return (
    <Group label="Your Imagination">
      <div className="set-card imagine-settings">
        <label className="field">
          <span>Run Your Imagination in</span>
          <select aria-label="Run Your Imagination in" value={draft.runtime} onChange={(event) => set({ runtime: event.target.value === "windows" ? "windows" : "docker" })}>
            <option value="docker">Docker computer</option>
            <option value="windows">Windows</option>
          </select>
        </label>
        <label className="field"><span>App folder</span><input aria-label="App folder" value={draft.appPath} onChange={(event) => set({ appPath: event.target.value })} /></label>
        <label className="field"><span>ComfyUI folder</span><input aria-label="ComfyUI folder" value={draft.comfyPath} onChange={(event) => set({ comfyPath: event.target.value })} /></label>
        <label className="field"><span>App port</span><input aria-label="App port" value={String(draft.appPort)} onChange={(event) => set({ appPort: Number(event.target.value) })} /></label>
        <label className="field"><span>ComfyUI port</span><input aria-label="ComfyUI port" value={String(draft.comfyPort)} onChange={(event) => set({ comfyPort: Number(event.target.value) })} /></label>
        <label className="field"><span>Media hub</span><input aria-label="Media hub" value={draft.mediaHub} onChange={(event) => set({ mediaHub: event.target.value })} /></label>
        <label className="field"><span>Staging folder</span><input aria-label="Staging folder" value={draft.stagingPath} onChange={(event) => set({ stagingPath: event.target.value })} /></label>
        <label className="field"><span>Cast folder</span><input aria-label="Cast folder" value={draft.castPath} onChange={(event) => set({ castPath: event.target.value })} /></label>
        <div className="set-row">
          <div className="grow"><strong>Show finished pictures in this chat</strong></div>
          <button className={draft.shareMedia ? "toggle on" : "toggle"} type="button" aria-label="Show finished pictures in this chat" aria-pressed={draft.shareMedia} onClick={() => set({ shareMedia: !draft.shareMedia })}><i /></button>
        </div>
        <label className="field"><span>Docker memory limit</span><input aria-label="Docker memory limit" value={draft.memoryLimit} placeholder="No limit" onChange={(event) => set({ memoryLimit: event.target.value })} /></label>
        <WslMemoryNotice />
        <p className="meta">Docker computer keeps ComfyUI and the app off the desktop. Leave the memory limit empty. Finished files move to the media hub after the size and hash match.</p>
        <button className="text-btn primary" type="button" onClick={() => void save({ imagination: cleanImagination(draft) })}>Save</button>
      </div>
    </Group>
  );
}

export function SettingsScreen({ settings, onClose }: { settings: DeskSettings; onClose?: () => void }) {
  const [page, setPage] = useState<Page>("General");
  const [boot, setBoot] = useState<BootInfo | null>(null);
  const [gateway, setGateway] = useState<GatewaySnapshot | null>(null);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [notice, setNotice] = useState("");
  const [mics, setMics] = useState<string[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [update, setUpdate] = useState<UpdateView | null>(null);
  const [profileError, setProfileError] = useState("");
  const [usageSplit, setUsageSplit] = useState<"source" | "bot">("source");
  const [ruleDraft, setRuleDraft] = useState("");
  const [allowDraft, setAllowDraft] = useState("");
  const [deviceMenu, setDeviceMenu] = useState(false);
  const [toolEditor, setToolEditor] = useState<ToolSpec | "new" | null>(null);
  const [toolMenu, setToolMenu] = useState<{ tool: ToolSpec; x: number; y: number } | null>(null);
  const [dragTool, setDragTool] = useState<string | null>(null);
  const [restoreTools, setRestoreTools] = useState(false);
  const [mobile, setMobile] = useState<MobileStatus | null>(null);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [connections, setConnections] = useState<ConnectionReport | null>(null);
  const [profiles, setProfiles] = useState<BotSummary[]>([]);
  const [profileSlug, setProfileSlug] = useState<string | null>(null);

  useEffect(() => { void window.hermesDesk.boot().then(setBoot); }, []);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth?.getVoices) return undefined;
    const load = () => setVoices(synth.getVoices().map((voice) => voice.name).filter(Boolean));
    load();
    synth.addEventListener?.("voiceschanged", load);
    return () => synth.removeEventListener?.("voiceschanged", load);
  }, []);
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
    if (page === "Computer" || page === "Memory" || page === "Skills") {
      void window.hermesDesk.listBots().then((bots) => {
        const visible = bots.filter((bot) => !bot.hidden);
        setProfiles(visible);
        setProfileSlug((current) => current && visible.some((bot) => bot.slug === current) ? current : visible[0]?.slug ?? null);
      }).catch(() => setProfiles([]));
    }
    if (page === "Updates") {
      void window.hermesDesk.updateState().then(setUpdate);
      return window.hermesDesk.onUpdate(setUpdate);
    }
    if (page === "General") {
      void window.hermesDesk.getAccount().then((next) => { setAccount(next); setProfileName(next.displayName); setProfileAvatar(next.avatar); });
      void window.hermesDesk.connections().then(setConnections);
    }
    if (page !== "Mobile") return undefined;
    let stop = false;
    const pull = () => { void window.hermesDesk.mobileStatus().then((status) => { if (!stop) setMobile(status); }); };
    pull();
    const timer = window.setInterval(pull, 3000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [page, settings.hermesBin, settings.hermesHome]);

  async function save(patch: Partial<DeskSettings>) {
    try {
      await window.hermesDesk.updateSettings(patch);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save.");
    }
  }

  const rules = reviewLines(settings.autoReview);
  const version = boot?.version ?? update?.current ?? APP_VERSION;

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
                    <AvatarFace value={account?.avatar || ""} name={account?.displayName || boot?.accountName || "Account"} />
                    <div className="grow">
                      <strong>{account?.displayName || boot?.accountName || "This computer"}</strong>
                      <p>Local account. There is no sign-in to My Bot itself.</p>
                    </div>
                    <button className="pill" onClick={() => setProfileOpen(true)}>Edit profile</button>
                  </div>
                  <p>Bots run on Hermes on this laptop. The model comes from each Hermes profile. The usual setup is Nous first, with ChatGPT as the fallback. My Bot does not change that unless you save a different provider on that bot.</p>
                  <p>Tool bots keep their own website logins. My Bot does not sign in to xAI.</p>
                </div>
              </Group>
              <Group label="Notifications button">
                <div className="set-card">
                  <div className="set-row">
                    <div className="grow">
                      <strong>Icon next to Share</strong>
                      <p>This is the round notifications button. Opening it clears the blue dot. My Bot is the same logo as the window and the taskbar.</p>
                    </div>
                  </div>
                  <div className="icon-choices" role="radiogroup" aria-label="Notifications button icon">
                    {([
                      ["logo", "My Bot"],
                      ["bell", "Bell"],
                      ["mic", "Mic"],
                    ] as const).map(([choice, label]) => {
                      const selected = (settings.headerIcon ?? "logo") === choice;
                      return (
                        <button key={choice} type="button" role="radio" aria-checked={selected} className={selected ? "icon-choice on" : "icon-choice"} onClick={() => void save({ headerIcon: choice satisfies HeaderIconChoice })}>
                          <HeaderButtonIcon choice={choice} />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Group>
              <Group label="Connections">
                <div className="set-card">
                  {!connections && <p className="meta">Checking Hermes…</p>}
                  {connections && (
                    <>
                      <Row title="Hermes" sub={connections.reachable ? "The gateway on this laptop is running." : "The gateway on this laptop is not running."}>
                        <span className={connections.reachable ? "status-pill on" : "status-pill"}>{connections.hermesVersion || (connections.reachable ? "Running" : "Not running")}</span>
                      </Row>
                      <Row title="Nous" sub="From hermes status and the auth file names. Tokens stay on disk.">
                        <span className="set-value">{authLabel(connections.nousAuth)}</span>
                      </Row>
                      <Row title="ChatGPT" sub="openai-codex. Tokens are not shown.">
                        <span className="set-value">{authLabel(connections.chatgptAuth)}</span>
                      </Row>
                      {connections.bots.map((bot) => (
                        <Row key={bot.slug} title={bot.displayName} sub={bot.model ? `${providerLabel(bot.provider)} · ${bot.model}` : providerLabel(bot.provider)} />
                      ))}
                      {connections.bots.length === 0 && <p className="meta">No Hermes profiles were found on this laptop.</p>}
                    </>
                  )}
                </div>
              </Group>
              {profileOpen && (
                <div className="profile-modal" role="dialog" aria-label="Edit profile">
                  <div className="profile-card">
                    <h2>Edit profile</h2>
                    <AvatarFace value={profileAvatar} name={profileName || "You"} large />
                    <label className="field"><span>Display name</span><input value={profileName} onChange={(event) => setProfileName(event.target.value)} aria-label="Display name" /></label>
                    <ColorChoices value={profileAvatar} onPick={setProfileAvatar} />
                    <label className="text-btn">
                      Upload image
                      <input className="file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
                        const input = event.target;
                        const file = input.files?.[0];
                        input.value = "";
                        if (!file) return;
                        void resizedAvatar(file)
                          .then((picture) => window.hermesDesk.saveAvatar("account", picture))
                          .then((relative) => window.hermesDesk.saveAccount({ displayName: account?.displayName || profileName, avatar: relative }))
                          .then((saved) => { setAccount(saved); setProfileAvatar(saved.avatar); setProfileError(""); })
                          .catch((error: Error) => setProfileError(error.message || "That picture could not be saved."));
                      }} />
                    </label>
                    {profileError && <div className="banner" role="alert">{profileError}</div>}
                    <div className="row-actions">
                      <button className="text-btn" onClick={() => { setProfileOpen(false); setProfileError(""); }}>Cancel</button>
                      <button className="text-btn primary" onClick={() => {
                        void window.hermesDesk.saveAccount({ displayName: profileName, avatar: profileAvatar }).then((saved) => {
                          setAccount(saved);
                          setProfileAvatar(saved.avatar);
                          setProfileOpen(false);
                          setProfileError("");
                          setNotice("");
                        }).catch((error: Error) => setProfileError(error.message || "That picture could not be saved."));
                      }}>Save</button>
                    </div>
                  </div>
                </div>
              )}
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
                </div>
              </Group>
              <Group label="Voice">
                <div className="set-card">
                  <Row title="Speak replies" sub="Read each reply aloud as it arrives. Code and links are skipped.">
                    <Toggle on={settings.speakReplies} label="Speak replies" onClick={() => void save({ speakReplies: !settings.speakReplies })} />
                  </Row>
                  <Row title="Speaking voice" sub="Windows voices work offline. Piper and Edge download or fetch a voice the first time.">
                    <select aria-label="Speaking engine" value={settings.speechEngine} onChange={(event) => void save({ speechEngine: event.target.value as DeskSettings["speechEngine"] })}>
                      <option value="windows">Windows voice</option>
                      <option value="piper">Piper, offline</option>
                      <option value="edge">Edge voice</option>
                    </select>
                  </Row>
                  <Row title="Voice">
                    <select aria-label="Speaking voice" value={settings.speechVoice} onChange={(event) => void save({ speechVoice: event.target.value })}>
                      <option value="">Default</option>
                      {settings.speechEngine === "edge"
                        ? EDGE_VOICES.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)
                        : voices.map((voice) => <option key={voice} value={voice}>{voice}</option>)}
                    </select>
                  </Row>
                  <Row title="Speed" sub={`${settings.speechRate.toFixed(1)} times`}>
                    <input aria-label="Speaking speed" type="range" min={0.6} max={1.6} step={0.1} value={settings.speechRate} onChange={(event) => void save({ speechRate: Number(event.target.value) })} />
                  </Row>
                  <Row title="Speech recognition" sub="A small English model downloads the first time you talk. CPU is the default. GPU is a larger NVIDIA download.">
                    <select aria-label="Speech recognition" value={settings.whisperDevice} onChange={(event) => void save({ whisperDevice: event.target.value as DeskSettings["whisperDevice"] })}>
                      <option value="cpu">CPU</option>
                      <option value="gpu">GPU</option>
                    </select>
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
              <Group label="Import">
                <div className="set-card">
                  <Row title="Import memory" sub="My Bot does not import another assistant's memory.">
                    <button className="pill" disabled>Start import</button>
                  </Row>
                </div>
              </Group>
              <Group label="Notifications">
                <div className="set-card">
                  <Row title="Notify when a bot replies" sub="Only when this window is in the background.">
                    <Toggle on={settings.notifications} label="Notifications" onClick={() => void save({ notifications: !settings.notifications })} />
                  </Row>
                  <Row title="Play a sound with that reply">
                    <Toggle on={settings.sounds} label="Sounds" onClick={() => void save({ sounds: !settings.sounds })} />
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
                        <p>{gateway.reachable ? <><i className="device-dot" />Computer · Online now</> : "Computer · Gateway not running"}</p>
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
                  <label className="field">
                    <span>Bot</span>
                    <select aria-label="Bot computer" value={profileSlug ?? ""} onChange={(event) => setProfileSlug(event.target.value)}>
                      {profiles.map((bot) => <option key={bot.slug} value={bot.slug}>{bot.displayName}</option>)}
                    </select>
                  </label>
                  {!profiles.length && <div className="empty">No Hermes profiles were found on this computer.</div>}
                  {profileSlug && <ComputerPane slug={profileSlug} locked={profiles.find((bot) => bot.slug === profileSlug)?.protected === true} />}
                  <Row title="Hermes on this laptop" sub={gateway?.detail || "Checking the Hermes gateway…"}>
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
                  <Row title="Approvals" sub="Allow rules skip the prompt when the action text matches. Ask rules always stop. Anything else risky still waits for Once or Deny.">
                    <span className="status-pill on">Auto-review</span>
                  </Row>
                </div>
              </Group>
              <Group label="Always Ask" action={<button className="pill" onClick={() => document.getElementById("new-rule")?.focus()}>Add Rule</button>}>
                <div className="set-card">
                  <p className="meta">Stop and ask when an action matches these rules.</p>
                  {rules.ask.map((rule) => (
                    <div key={rule} className="set-row">
                      <div className="grow"><strong>{rule}</strong></div>
                      <button className="text-btn" onClick={() => void save({ autoReview: [...rules.ask.filter((item) => item !== rule).map((item) => `ask ${item}`), ...rules.allow.map((item) => `allow ${item}`)].join("\n") })}>Remove</button>
                    </div>
                  ))}
                  {!rules.ask.length && <p className="meta">No always-ask rules yet. Risky actions still wait for you.</p>}
                  <div className="set-row">
                    <input id="new-rule" aria-label="New approval rule" value={ruleDraft} placeholder="Add a rule" onChange={(event) => setRuleDraft(event.target.value)} />
                    <button className="text-btn" onClick={() => {
                      const next = ruleDraft.trim();
                      if (!next || rules.ask.includes(next)) return;
                      setRuleDraft("");
                      void save({ autoReview: [...rules.ask.map((item) => `ask ${item}`), `ask ${next}`, ...rules.allow.map((item) => `allow ${item}`)].join("\n") });
                    }}>Add rule</button>
                  </div>
                </div>
              </Group>
              <Group label="Allow without Asking" action={<button className="pill" onClick={() => document.getElementById("new-allow")?.focus()}>Add Rule</button>}>
                <div className="set-card">
                  <p className="meta">Skip the prompt when an action matches these rules. An ask rule still wins if both match.</p>
                  {rules.allow.map((rule) => (
                    <div key={rule} className="set-row">
                      <div className="grow"><strong>{rule}</strong></div>
                      <button className="text-btn" onClick={() => void save({ autoReview: [...rules.ask.map((item) => `ask ${item}`), ...rules.allow.filter((item) => item !== rule).map((item) => `allow ${item}`)].join("\n") })}>Remove</button>
                    </div>
                  ))}
                  {!rules.allow.length && <p className="meta">No allow rules yet.</p>}
                  <div className="set-row">
                    <input id="new-allow" aria-label="New allow rule" value={allowDraft} placeholder="Add an allow rule" onChange={(event) => setAllowDraft(event.target.value)} />
                    <button className="text-btn" onClick={() => {
                      const next = allowDraft.trim();
                      if (!next || rules.allow.includes(next)) return;
                      setAllowDraft("");
                      void save({ autoReview: [...rules.ask.map((item) => `ask ${item}`), ...rules.allow.map((item) => `allow ${item}`), `allow ${next}`].join("\n") });
                    }}>Add rule</button>
                  </div>
                </div>
              </Group>
              <div className="set-card">
                <Row title="App permissions" sub="Tool sites keep their own permissions. My Bot does not grant them.">
                  <button className="pill" disabled>Open apps</button>
                </Row>
              </div>
            </>
          )}
          {page === "Vault" && <VaultPage />}
          {page === "Connectors" && <ConnectorsPage settings={settings} save={save} />}
          {page === "Imagination" && <ImaginationSettings settings={settings} save={save} />}
          {page === "Tools" && (
            <>
              <OrchestratorSettings settings={settings} save={save} />
              <Group label="Tool bots" action={<button className="pill" onClick={() => setToolEditor("new")}>Add tool</button>}>
                <div className="set-card">
                  {settings.tools.map((tool) => (
                    <div
                      key={tool.id}
                      className="set-row tool-set-row"
                      draggable
                      onDragStart={() => setDragTool(tool.id)}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={() => {
                        if (!dragTool || dragTool === tool.id) return;
                        const ids = settings.tools.map((item) => item.id);
                        const from = ids.indexOf(dragTool);
                        const to = ids.indexOf(tool.id);
                        if (from < 0 || to < 0) return;
                        ids.splice(from, 1);
                        ids.splice(to, 0, dragTool);
                        setDragTool(null);
                        void window.hermesDesk.reorderTools(ids);
                      }}
                    >
                      <ToolFace tool={tool} />
                      <div className="grow">
                        <strong>{tool.name}{tool.hidden ? " · Hidden" : ""}</strong>
                        <p>{tool.url}</p>
                      </div>
                      {tool.id === "cursor" && <button className="pill" onClick={() => { window.dispatchEvent(new CustomEvent("mybot-open", { detail: "cursor-cloud" })); window.location.hash = ""; }}>Cloud agents</button>}
                      {tool.id === "ollama" && <button className="pill" onClick={() => { window.dispatchEvent(new CustomEvent("mybot-open", { detail: "ollama" })); window.location.hash = ""; }}>Open</button>}
                      <button className="pill" onClick={(event) => setToolMenu({ tool, x: event.clientX, y: event.clientY })}>Edit</button>
                    </div>
                  ))}
                </div>
              </Group>
              <div className="set-card">
                <Row title="Restore defaults" sub="Shows the built-in tools again and puts their original names and addresses back. Tools you added stay.">
                  <button className="pill" onClick={() => setRestoreTools(true)}>Restore defaults</button>
                </Row>
              </div>
              {toolEditor && (
                <ToolForm initial={toolEditor === "new" ? null : toolEditor} onClose={() => setToolEditor(null)} onSaved={() => undefined} />
              )}
              {toolMenu && (
                <ToolMenu tool={toolMenu.tool} x={toolMenu.x} y={toolMenu.y} onClose={() => setToolMenu(null)} onEdit={() => setToolEditor(toolMenu.tool)} onOpenApp={() => { void window.hermesDesk.openDesktopApp("cursor"); }} onCloud={() => { window.dispatchEvent(new CustomEvent("mybot-open", { detail: "cursor-cloud" })); window.location.hash = ""; }} />
              )}
              {restoreTools && (
                <div className="modal-back" role="dialog" aria-modal="true" aria-label="Restore default tools">
                  <div className="modal">
                    <h2>Restore defaults</h2>
                    <p>Built-in tools go back to their original names, addresses, and icons, and hidden ones are shown again. Tools you added stay in the list.</p>
                    <div className="row-actions">
                      <button className="text-btn primary" onClick={() => { void window.hermesDesk.restoreDefaultTools().then(() => setRestoreTools(false)); }}>Restore</button>
                      <button className="text-btn" onClick={() => setRestoreTools(false)}>Cancel</button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
          {page === "Mobile" && (
            <>
              <CloudSettings />
              <Group label="Mobile">
                <div className="set-card">
                  <Row title="Phone companion" sub="Off until you turn it on. The phone reaches this computer through Tailscale. My Bot does not open it to the public internet.">
                    <Toggle on={Boolean(mobile?.enabled)} label="Phone companion" onClick={() => void window.hermesDesk.setMobileEnabled(!mobile?.enabled).then(setMobile)} />
                  </Row>
                  {mobile?.listening && <p className="meta">Listening on this computer only{mobile.port ? ` (${mobile.port})` : ""}.</p>}
                  {mobile?.tailscaleUrl && <p className="meta">{mobile.tailscaleUrl}</p>}
                  {mobile?.note && <p>{mobile.note}</p>}
                </div>
              </Group>
              {mobile?.enabled && (
                <Group label="Pair a phone" action={<button className="pill" onClick={() => void window.hermesDesk.refreshMobilePairing().then(setMobile)}>New code</button>}>
                  <div className="set-card">
                    {mobile.qrDataUrl
                      ? <img src={mobile.qrDataUrl} alt="Pairing code" width={220} height={220} />
                      : <p>A code appears here once My Bot has a private address on your tailnet.</p>}
                    {mobile.pairingCode && <p className="pairing-code" style={{ fontSize: 28, fontWeight: 700, letterSpacing: "0.12em", color: "#ffffff", margin: "12px 0 4px" }}>{mobile.pairingCode}</p>}
                    <p className="meta">Scan the code in the My Bot app, or type the short code there. You do not have to be next to this computer. The code works once, for about 10 minutes. The phone needs Tailscale and this computer must stay on.</p>
                  </div>
                </Group>
              )}
              <Group label="Paired phones">
                <div className="set-card">
                  {(mobile?.devices.length ?? 0) === 0 && <p>No phone is paired.</p>}
                  {mobile?.devices.map((device) => (
                    <Row key={device.id} title={device.name} sub={device.lastSeen ? `Last seen ${new Date(device.lastSeen).toLocaleString()}` : "Paired"}>
                      <button className="pill" onClick={() => void window.hermesDesk.revokeMobileDevice(device.id).then(setMobile)}>Revoke</button>
                    </Row>
                  ))}
                </div>
              </Group>
            </>
          )}
          {page === "Usage" && (
            <>
              <Group label="Usage limits">
                <div className="set-card">
                  <strong>Weekly usage</strong>
                  <p className="usage-figure">{usage?.available && usage.totalTokens != null ? <>{formatCount(usage.totalTokens)} <span>tokens</span></> : <>Not reported</>}</p>
                  <div className="usage-bar" aria-hidden="true"><i /></div>
                  <p>{!usage ? "Asking Hermes for usage…" : usage.available ? `Input ${formatCount(usage.inputTokens)} · Output ${formatCount(usage.outputTokens)} · API calls ${formatCount(usage.apiCalls)}. No weekly limit was reported.` : (usage.error || "Hermes did not report token usage.")}</p>
                </div>
              </Group>
              <Group label="Additional usage">
                <div className="set-card">
                  <Row title="On-demand monthly limit" sub="Hermes did not report a dollar limit.">
                    <span className="set-value">Not reported</span>
                  </Row>
                </div>
              </Group>
              <div className="set-card">
                <div className="set-row">
                  <strong>My Bot usage</strong>
                  <div className="segmented" role="group" aria-label="Usage breakdown">
                    <button className={usageSplit === "source" ? "on" : ""} onClick={() => setUsageSplit("source")}>By source</button>
                    <button className={usageSplit === "bot" ? "on" : ""} onClick={() => setUsageSplit("bot")}>By bot</button>
                  </div>
                </div>
                <UsageSplit rows={usageSplit === "source" ? usage?.local?.byProvider ?? [] : usage?.local?.byBot ?? []} empty={usageSplit === "source" ? "No provider has a completed turn in the local log." : "No bot has a completed turn in the local log."} />
              </div>
            </>
          )}
          {(page === "Memory" || page === "Skills") && (
            <>
              {page === "Memory" && <SharedMemory />}
              <label className="field">
                <span>Bot</span>
                <select aria-label="Bot" value={profileSlug ?? ""} onChange={(event) => setProfileSlug(event.target.value)}>
                  {profiles.map((bot) => <option key={bot.slug} value={bot.slug}>{bot.displayName}</option>)}
                </select>
              </label>
              {!profiles.length && <div className="empty">No Hermes profiles were found on this computer.</div>}
              {profileSlug && page === "Memory" && <MemoryPane slug={profileSlug} locked={profiles.find((bot) => bot.slug === profileSlug)?.protected === true} />}
              {profileSlug && page === "Skills" && <SkillEditor slug={profileSlug} locked={profiles.find((bot) => bot.slug === profileSlug)?.protected === true} />}
            </>
          )}
          {page === "Updates" && (
            <UpdatePanel
              view={update ?? { phase: "blocked", current: version, latest: null, percent: null, notes: null, detail: NO_TOKEN_DETAIL, tokenSaved: false, packaged: false, portable: false }}
              onCheck={() => void window.hermesDesk.checkUpdates().then(setUpdate).catch((error: Error) => setNotice(error.message))}
              onInstall={() => void window.hermesDesk.installUpdate()}
              onSaveToken={(secret) => void window.hermesDesk.saveUpdateToken(secret).then(setUpdate).catch((error: Error) => setNotice(error.message))}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function UsageSplit({ rows, empty }: { rows: UsageRow[]; empty: string }) {
  if (!rows.length) return <p>{empty}</p>;
  return (
    <>
      {rows.map((row) => (
        <Row key={row.label} title={row.label} sub={`${row.requests} request${row.requests === 1 ? "" : "s"}`}>
          <span className="set-value">{row.inputTokens == null && row.outputTokens == null ? "Tokens were not reported." : `In ${formatCount(row.inputTokens)} · Out ${formatCount(row.outputTokens)}`}</span>
        </Row>
      ))}
    </>
  );
}

function formatCount(value: number | null): string {
  return value == null ? "not reported" : value.toLocaleString("en-US");
}

function Group({ label, icon, action, children }: { label: string; icon?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2><span>{icon}{label}</span>{action}</h2>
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

function cloudBridge(): CloudBridge | null {
  return (window as unknown as { myBotCloud?: CloudBridge }).myBotCloud ?? null;
}

export function CloudSettings() {
  const bridge = cloudBridge();
  const [status, setStatus] = useState<CloudWorkerStatus | null>(null);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!bridge) return undefined;
    let stop = false;
    void bridge.status().then((next) => {
      if (stop) return;
      setStatus(next);
      setUrl((current) => current || next.url);
    }).catch(() => undefined);
    const off = bridge.onStatus((next) => { if (!stop) setStatus(next); });
    const timer = window.setInterval(() => { void bridge.status().then((next) => { if (!stop) setStatus(next); }).catch(() => undefined); }, 10_000);
    return () => { stop = true; off(); window.clearInterval(timer); };
  }, [bridge]);

  async function act(run: () => Promise<CloudWorkerStatus>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      setStatus(await run());
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "My Bot could not do that.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!bridge) return null;
  const connected = status?.state === "Connected";
  return (
    <Group label="Cloud">
      <div className="set-card">
        <Row title="My Bot Cloud" sub="The phone can chat with your bots when this laptop is off. When it is on, this laptop dials out to the cloud and adds Ollama, Your Imagination, Hermes profiles, and shared folders. Nothing on this laptop is opened to the internet.">
          <span className={connected ? "status-pill on" : "status-pill"} aria-label="Cloud status">{connected ? "Connected" : "Not connected"}</span>
        </Row>
        <Row title="Last heartbeat" sub={status?.lastHeartbeatAt ? new Date(status.lastHeartbeatAt).toLocaleString() : "None yet"} />
        {status?.note && <p role="status">{status.note}</p>}
        {error && <p className="banner" role="alert">{error}</p>}
        {!status?.linked && (
          <>
            <label className="field"><span>Cloud address</span><input aria-label="Cloud address" value={url} placeholder="https://" onChange={(event) => setUrl(event.target.value)} /></label>
            <label className="field"><span>Link code</span><input aria-label="Link code" value={code} placeholder="ABCD-EFGH" autoComplete="off" spellCheck={false} onChange={(event) => setCode(event.target.value)} /></label>
            <p className="meta">Get a link code from the phone app (Settings, Link my laptop) or the web app. It works once, for 10 minutes.</p>
            <div className="set-row">
              <button className="pill" disabled={busy || !url.trim() || !code.trim()} onClick={() => void act(() => bridge.link(url, code)).then((ok) => { if (ok) setCode(""); })}>Link with code</button>
            </div>
          </>
        )}
        {status?.linked && (
          <Row title={status.label || "This laptop"} sub={status.url}>
            <button className="pill" disabled={busy} onClick={() => void act(() => bridge.unlink())}>Unlink</button>
          </Row>
        )}
      </div>
      <div className="set-card">
        <Row title="Folders the cloud may read" sub="Only files inside these folders can be read from the phone. Nothing else on this laptop is shared.">
          <button className="pill" disabled={busy} onClick={() => void act(() => bridge.addFolder())}>Add folder</button>
        </Row>
        {(status?.folders.length ?? 0) === 0 && <p>No folders are shared.</p>}
        {status?.folders.map((folder) => (
          <Row key={folder} title={folder}>
            <button className="pill" disabled={busy} onClick={() => void act(() => bridge.removeFolder(folder))}>Remove</button>
          </Row>
        ))}
      </div>
    </Group>
  );
}

function VaultPage() {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [notice, setNotice] = useState("");

  function reload() {
    if (typeof window.hermesDesk.vaultStatus !== "function") return;
    void window.hermesDesk.vaultStatus().then(setStatus).catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : "The vault could not be read.");
    });
  }

  useEffect(() => { reload(); }, []);

  return (
    <Group label="Vault">
      <div className="set-card" aria-label="Vault">
        <p>{status?.protection || "Checking how this computer stores secrets…"}</p>
        {!status?.entries.length && <p className="meta">No vault entries yet. Names are listed here. Values are not.</p>}
        {status?.entries.map((entry) => (
          <div key={entry.id} className="set-row">
            <div className="grow"><strong>{entry.name}</strong><p>Saved. The value is not shown.</p></div>
            <button className="text-btn danger" type="button" onClick={() => {
              void window.hermesDesk.removeVault(entry.id).then(setStatus).catch((error: unknown) => {
                setNotice(error instanceof Error ? error.message : "That entry was not removed.");
              });
            }}>Delete</button>
          </div>
        ))}
        <label className="field"><span>Name</span><input aria-label="Vault name" value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field"><span>Value</span><input aria-label="Vault value" type="password" autoComplete="new-password" value={secret} onChange={(event) => setSecret(event.target.value)} /></label>
        <button className="text-btn primary" type="button" onClick={() => {
          const value = secret;
          setSecret("");
          void window.hermesDesk.saveVault(name, value).then((next) => {
            setName("");
            setStatus(next);
            setNotice("Saved in the vault. The value is not shown.");
          }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "The vault entry was not saved."));
        }}>Save in the vault</button>
        {notice && <p role="status">{notice}</p>}
      </div>
    </Group>
  );
}

function Toggle({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={on ? "toggle on" : "toggle"} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}><i /></button>
  );
}
