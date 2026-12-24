import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountProfile } from "../../shared/profile";
import type { BackupSyncStatus, BootInfo, ConnectionReport, MobileStatus } from "../../shared/api";
import type { ConnectorView } from "../../shared/connectors";
import { settingsHashForPage, settingsPageFromHash } from "../../shared/settings-route";
import { NO_TOKEN_DETAIL, type UpdateView } from "../../shared/updates";
import { UpdatePanel } from "./UpdatePanel";
import { cleanImagination, type ImaginationSettings } from "../../shared/imagination";
import { BRAIN_ACCESS_LEVELS, brainAccessLabel, DEFAULT_BRAIN_ACCESS } from "../../shared/brain-access";
import { APP_VERSION, ACCENT_PRESETS, type BotSummary, type DeskSettings, type GatewaySnapshot, type HeaderIconChoice, type UsageReport, type UsageRow } from "../../shared/types";
import { PALETTES, THEME_COLOR_SETS, type ThemeColorsId } from "../../shared/theme-colors";
import { BACKDROPS, type BackdropId } from "../../shared/backdrop";
import { accentAllowed } from "../../shared/accent";
import { plainError } from "../../shared/errors";
import { hermesProfileBots } from "../../shared/registry";
import { timezoneAllowed } from "../../shared/time";
import { EDGE_VOICES } from "../../shared/voice";
import { AvatarFace, ColorChoices, resizedAvatar } from "./AvatarFace";
import { ConnectorsPage } from "./ConnectorPane";
import { T3Panel } from "./T3Panel";
import { OrchestratorSettings } from "./OrchestratorSettings";
import { FallbackSettings } from "./FallbackSettings";
import { ChartIcon, CloseIcon, DriveIcon, GearIcon, HeaderButtonIcon, LinkIcon, MemoryIcon, MonitorIcon, PhoneIcon, ShieldIcon, SkillIcon, ToolsIcon, UpdateIcon } from "../icons";
import { ComputerPane } from "./ComputerPane";
import { MemoryPane } from "./MemoryPane";
import { SharedMemory } from "./SharedMemory";
import { SkillEditor } from "./SkillEditor";
import { ToolFace, ToolForm, ToolMenu } from "./ToolBits";
import type { ToolSpec } from "../../shared/tools";
import { reviewLines } from "../../shared/review";
import { ElevationSettingsPane } from "./ElevationSettingsPane";
import { DrivesSettings } from "./DrivesSettings";

const PAGES = ["General", "Computer", "Permissions", "Tools", "Imagination", "Drives", "Connectors", "Memory", "Skills", "Mobile", "Usage", "Updates", "Elevation HFC"] as const;
type Page = (typeof PAGES)[number];

const ICONS = {
  General: GearIcon,
  Computer: MonitorIcon,
  Permissions: ShieldIcon,
  Tools: ToolsIcon,
  Imagination: MonitorIcon,
  Drives: DriveIcon,
  Connectors: LinkIcon,
  Memory: MemoryIcon,
  Skills: SkillIcon,
  Mobile: PhoneIcon,
  Usage: ChartIcon,
  Updates: UpdateIcon,
  "Elevation HFC": MonitorIcon,
} as const;

function authLabel(state: ConnectionReport["nousAuth"]): string {
  if (state === "signed-in") return "Signed in";
  if (state === "not-found") return "Not found";
  return "Not reported";
}

function providerLabel(provider: string | null): string {
  if (provider === "Claude, your subscription" || provider === "Claude, API key" || provider === "ChatGPT, your subscription" || provider === "ChatGPT, API key" || provider === "Grok, your subscription") return provider;
  if (provider === "nous" || provider === "Nous") return "Nous";
  if (provider === "openai-codex" || provider === "chatgpt" || provider === "ChatGPT") return "ChatGPT";
  if (provider === "ollama" || provider === "Ollama") return "Ollama";
  if (provider === "claude" || provider === "Claude") return "Claude";
  if (provider === "grok" || provider === "Grok" || provider === "Grok Build") return "Grok Build";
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

function initialSettingsPage(): Page {
  const fromHash = settingsPageFromHash(window.location.hash);
  return (fromHash && PAGES.includes(fromHash as Page) ? fromHash : "General") as Page;
}

export function SettingsScreen({ settings, onClose }: { settings: DeskSettings; onClose?: () => void }) {
  const [page, setPage] = useState<Page>(initialSettingsPage);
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
  const [backup, setBackup] = useState<BackupSyncStatus | null>(null);
  const [backupUrl, setBackupUrl] = useState("");
  const [backupCode, setBackupCode] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [connections, setConnections] = useState<ConnectionReport | null>(null);
  const [profiles, setProfiles] = useState<BotSummary[]>([]);
  const [profileSlug, setProfileSlug] = useState<string | null>(null);
  const [elevationConnectors, setElevationConnectors] = useState<ConnectorView[] | null>(null);

  useEffect(() => { void window.hermesDesk.boot().then(setBoot); }, []);
  useEffect(() => {
    const sync = () => {
      const fromHash = settingsPageFromHash(window.location.hash);
      if (fromHash && PAGES.includes(fromHash as Page)) setPage(fromHash as Page);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function goPage(next: Page) {
    setPage(next);
    const nextHash = settingsHashForPage(next);
    if (window.location.hash !== nextHash) window.location.hash = nextHash;
  }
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
    if (page === "Computer" || page === "Memory" || page === "Skills" || page === "Tools") {
      void window.hermesDesk.listBots().then((bots) => {
        if (page === "Tools") {
          setProfiles(bots);
          return;
        }
        const hermesOnly = page === "Computer" || page === "Skills";
        const visible = (hermesOnly ? hermesProfileBots(bots) : bots).filter((bot) => !bot.hidden);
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
    if (page === "Elevation HFC") {
      void window.hermesDesk.connectors().then(setElevationConnectors).catch(() => setElevationConnectors([]));
    }
    if (page !== "Mobile") return undefined;
    let stop = false;
    const pull = () => {
      void window.hermesDesk.mobileStatus().then((status) => { if (!stop) setMobile(status); });
      void window.hermesDesk.backupSyncStatus?.().then((status) => { if (!stop) setBackup(status); }).catch(() => undefined);
    };
    pull();
    const timer = window.setInterval(pull, 3000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [page, settings.hermesBin, settings.hermesHome]);

  async function apply(patch: Partial<DeskSettings>): Promise<string> {
    try {
      await window.hermesDesk.updateSettings(patch);
      setNotice("");
      return "";
    } catch (error) {
      const message = plainError(error, "Could not save.");
      setNotice(message);
      return message;
    }
  }

  function save(patch: Partial<DeskSettings>): Promise<void> {
    return apply(patch).then(() => undefined);
  }

  const rules = reviewLines(settings.autoReview);
  const version = boot?.version ?? APP_VERSION;

  return (
    <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
      {onClose && <button className="settings-x" aria-label="Close settings" onClick={onClose}><CloseIcon /></button>}
      <nav aria-label="Settings">
        {PAGES.map((item) => {
          const Icon = ICONS[item];
          return (
            <button key={item} className={page === item ? "on" : ""} onClick={() => goPage(item)}>
              <Icon />
              <span>{item === "Usage" ? "Usage & Billing" : item}</span>
            </button>
          );
        })}
      </nav>
      <div className="settings-body">
        <div className="pane" key={page}>
          {/* The Connectors page has its own header with the halo and the connected count. */}
          {page !== "Connectors" && page !== "Elevation HFC" && <h1>{page === "Usage" ? "Usage & Billing" : page}</h1>}
          {page === "Elevation HFC" && <h1>Elevation HFC</h1>}
          {notice && <div className="banner">{notice}</div>}
          {page === "General" && (
            <>
              <Group label="Account">
                <div className="set-card">
                  <div className="set-row">
                    <AvatarFace value={account?.avatar || ""} name={account?.displayName || boot?.accountName || "Account"} />
                    <div className="grow">
                      <strong>{account?.displayName || boot?.accountName || "This computer"}</strong>
                      <p>Elevate OS {version}. Local account. There is no sign-in to Elevate OS itself.</p>
                      {boot?.execPath && <p className="meta">{boot.execPath}{boot.packaged === false ? " · local build" : ""}</p>}
                    </div>
                    <button className="pill" onClick={() => setProfileOpen(true)}>Edit profile</button>
                  </div>
                  <p>Bots run on Hermes on this laptop. The model comes from each Hermes profile. The usual setup is Nous first, with ChatGPT as the fallback. Elevate OS does not change that unless you save a different provider on that bot.</p>
                  <p>Tool bots keep their own website logins. The Grok site tile stays grok.com. Grok in the model picker uses the grok CLI (Grok Build) when it is installed.</p>
                </div>
              </Group>
              <Group label="Notifications button">
                <div className="set-card">
                  <div className="set-row">
                    <div className="grow">
                      <strong>Icon next to Share</strong>
                      <p>This is the round notifications button. Opening it clears the blue dot. The default icon is the Elevate OS Halo mark. The tray uses that same mark. The window and taskbar keep their own icon.</p>
                    </div>
                  </div>
                  <div className="icon-choices" role="radiogroup" aria-label="Notifications button icon">
                    {([
                      ["logo", "Elevate OS"],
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
                  <div className="theme-options" role="radiogroup" aria-label="Theme colors">
                    {THEME_COLOR_SETS.map((option) => {
                      const selected = (settings.themeColors ?? "cortana") === option.id;
                      const preview = PALETTES[option.id][(settings.theme === "light" ? "light" : "dark")];
                      const label = option.default ? `${option.label} (default)` : option.label;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className="theme-option"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`Theme colors ${label}`}
                          onClick={() => void save({ themeColors: option.id as ThemeColorsId })}
                        >
                          <span className="swatch" style={{ background: preview.chat }}>
                            <i style={{ background: preview.bubbleUser }} />
                            <i style={{ background: preview.accent }} />
                          </span>
                          <span className="grow">
                            <strong>{label}</strong>
                            <span className="hint">{option.hint}</span>
                          </span>
                          <span className="tick" aria-hidden="true">✓</span>
                        </button>
                      );
                    })}
                  </div>
                  <Row title="Theme">
                    <select aria-label="Theme" value={settings.theme} onChange={(event) => void save({ theme: event.target.value as DeskSettings["theme"] })}>
                      <option value="system">Follow system</option>
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </Row>
                  {settings.themeColors === "desktop" ? (
                  <Row title="Accent">
                    <select aria-label="Accent" value={settings.accent} onChange={(event) => void save({ accent: event.target.value })}>
                      {ACCENT_PRESETS.filter((accent) => accentAllowed(accent.value, settings.theme) || accent.value.toLowerCase() === settings.accent.toLowerCase()).map((accent) => <option key={accent.id} value={accent.value}>{accent.label}</option>)}
                    </select>
                  </Row>
                  ) : (
                  <Row title="Accent" sub={`The accent comes with the ${settings.themeColors === "cortana" ? "Cortana" : settings.themeColors === "editorial" ? "Apple Editorial" : "Elevate OS"} colour set.`}>
                    <span className="set-value">{settings.themeColors === "cortana" ? "Halo blue" : settings.themeColors === "editorial" ? "Warm bronze" : "Periwinkle"}</span>
                  </Row>
                  )}
                  <Row title="Background" sub="Clean Solid is the default. Other scenes sit behind frosted panels so text stays easy to read.">
                    <span className="set-value">{BACKDROPS.find((item) => item.id === (settings.backdrop ?? "solid"))?.label ?? "Clean Solid"}</span>
                  </Row>
                  <div className="theme-options" role="radiogroup" aria-label="Background">
                    {BACKDROPS.map((option) => {
                      const selected = (settings.backdrop ?? "solid") === option.id;
                      const label = option.default ? `${option.label} (default)` : option.label;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className="theme-option"
                          role="radio"
                          aria-checked={selected}
                          aria-label={`Background ${label}`}
                          onClick={() => void save({ backdrop: option.id as BackdropId })}
                        >
                          <span className="grow">
                            <strong>{label}</strong>
                            <span className="hint">{option.hint}</span>
                          </span>
                          <span className="tick" aria-hidden="true">✓</span>
                        </button>
                      );
                    })}
                  </div>
                  {settings.backdrop === "custom" && (
                    <Row title="Custom Photo" sub="The photo sits behind frosted panels so text stays easy to read.">
                      <div className="backdrop-actions">
                        <button className="text-btn" type="button" onClick={() => {
                          void (async () => {
                            if (window.hermesDesk.pickBackdrop) {
                              await window.hermesDesk.pickBackdrop();
                              return;
                            }
                            const input = document.createElement("input");
                            input.type = "file";
                            input.accept = "image/png,image/jpeg,image/webp";
                            input.onchange = () => {
                              const file = input.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                if (typeof reader.result === "string") void window.hermesDesk.saveBackdrop(reader.result);
                              };
                              reader.readAsDataURL(file);
                            };
                            input.click();
                          })();
                        }}>Choose photo</button>
                        <button className="text-btn" type="button" onClick={() => void window.hermesDesk.clearBackdrop()}>Clear</button>
                      </div>
                    </Row>
                  )}
                  <Row title="Language" sub="English is the only language in this build.">
                    <span className="set-value">English</span>
                  </Row>
                  <Row title="Check Spelling While Typing" sub="Applies as soon as you switch it.">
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
                  <Row title="Open at login" sub="Windows opens Elevate OS when you sign in.">
                    <Toggle on={settings.openAtLogin} label="Open at login" onClick={() => void save({ openAtLogin: !settings.openAtLogin })} />
                  </Row>
                  <Row title="Use hardware acceleration" sub={boot && boot.hardwareAcceleration !== settings.hardwareAcceleration ? "Restart Elevate OS to apply this." : undefined}>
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
                  {settings.speechEngine === "piper" ? (
                    <Row title="Voice" sub="Piper uses the Lessac voice on this computer. Speed below is sent to Piper.">
                      <span className="set-value">Lessac</span>
                    </Row>
                  ) : (
                    <Row title="Voice">
                      <select aria-label="Speaking voice" value={settings.speechVoice} onChange={(event) => void save({ speechVoice: event.target.value })}>
                        <option value="">Default</option>
                        {settings.speechEngine === "edge"
                          ? EDGE_VOICES.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)
                          : voices.map((voice) => <option key={voice} value={voice}>{voice}</option>)}
                      </select>
                    </Row>
                  )}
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
                  <CommitField
                    label="Timezone"
                    aria="Timezone"
                    value={settings.timezone}
                    placeholder="system"
                    hint="Shown on message times. Routines keep the schedule text you enter. Checked when you leave the field."
                    validate={timezoneAllowed}
                    invalid="Use a timezone such as America/New_York, or system."
                    onCommit={(timezone) => apply({ timezone })}
                  />
                </div>
              </Group>
              <Group label="Import">
                <div className="set-card">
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
                  <Row title="Execution on this computer" sub="Elevate OS opens files and runs tasks through Hermes on this computer. Approvals still wait for Once or Deny." />
                  <Row title="Route traffic through this computer" sub="Elevate OS does not route other apps' traffic. It talks only to the Hermes gateway already running here." />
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
                        <p>{gateway.reachable ? <><i className="device-dot" />Computer · Online now</> : gateway.connecting ? "Computer · Connecting" : "Computer · Gateway not running"}</p>
                      </div>
                      <button className="icon-btn" type="button" aria-expanded={deviceMenu} aria-label="About this computer" onClick={() => setDeviceMenu((open) => !open)}>···</button>
                    </div>
                  )}
                  {deviceMenu && <p className="meta">Elevate OS is attached only to the Hermes gateway on this computer. It will not start a second gateway. There is no device list to manage.</p>}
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
                    <span className={gateway?.reachable ? "status-pill on" : "status-pill"}>{gateway?.reachable ? "Awake" : gateway?.connecting ? "Connecting" : "Asleep"}</span>
                  </Row>
                  {gateway && (
                    <p className="meta">
                      {gateway.binaryFound ? "hermes found" : "hermes not found"}
                      {gateway.hermesVersion ? ` · ${gateway.hermesVersion}` : ""}
                      {gateway.provider ? ` · ${gateway.provider}` : ""}
                      {gateway.model ? ` · ${gateway.model}` : ""}
                    </p>
                  )}
                  <CommitField
                    label="hermes.exe"
                    aria="hermes.exe"
                    value={settings.hermesBin}
                    onCommit={(hermesBin) => apply({ hermesBin })}
                    browse={() => window.hermesDesk.pickFile()}
                  />
                  <CommitField
                    label="Hermes home"
                    aria="Hermes home"
                    value={settings.hermesHome}
                    onCommit={(hermesHome) => apply({ hermesHome })}
                    browse={() => window.hermesDesk.pickFolder()}
                  />
                </div>
              </Group>
            </>
          )}
          {page === "Permissions" && (
            <>
              <Group label="Brain access">
                <div className="set-card">
                  <p className="meta">Claude Code keeps its destructive-command blocklist. Codex and Grok do not have a command blocklist in Full access. Sending, deploying, and deleting through Elevate OS tools still need your OK.</p>
                  {(() => {
                    const current = settings.brainAccess ?? DEFAULT_BRAIN_ACCESS;
                    const full = current === "full";
                    return (
                      <div className="set-row">
                        <div className="grow">
                          <strong>Full access (no prompts)</strong>
                          <p>Claude and Codex work on this computer without permission prompts. Claude keeps its destructive-command blocklist; Codex and Grok run without a command blocklist. Sending, deploying, and deleting through Elevate OS tools still need your OK.</p>
                        </div>
                        <button
                          className={full ? "toggle on" : "toggle"}
                          type="button"
                          aria-label="Full access (no prompts)"
                          aria-pressed={full}
                          onClick={() => void save({ brainAccess: full ? "standard" : "full" })}
                        ><i /></button>
                      </div>
                    );
                  })()}
                  {BRAIN_ACCESS_LEVELS.map((level) => {
                    const current = settings.brainAccess ?? DEFAULT_BRAIN_ACCESS;
                    const detail = level === "readonly"
                      ? "Read and search any file. No commands."
                      : level === "full"
                        ? "No permission prompts. Claude keeps its destructive-command blocklist; Codex and Grok have no command blocklist. Sending, deploying, and deleting through Elevate OS tools still need your OK."
                        : "Read anywhere, plus safe commands (npx, node, npm, git without force-push, python, dir/ls) without a prompt.";
                    return (
                      <div key={level} className="set-row">
                        <div className="grow">
                          <strong>{brainAccessLabel(level)}</strong>
                          <p>{detail}</p>
                        </div>
                        <button
                          className={current === level ? "toggle on" : "toggle"}
                          type="button"
                          aria-label={`Brain access ${brainAccessLabel(level)}`}
                          aria-pressed={current === level}
                          onClick={() => void save({ brainAccess: level })}
                        ><i /></button>
                      </div>
                    );
                  })}
                </div>
              </Group>
              <Group label="Approvals">
                <div className="set-card">
                  <Row title="Approvals" sub="Allow rules skip the prompt only when the whole command matches. Ask rules always stop. Anything else risky still waits for Once or Deny. This is not a switch — add ask or allow rules below.">
                    <span className="set-value">Auto-review on</span>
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
                  <p className="meta">Skip the prompt when the whole command matches. An ask rule still wins if both match.</p>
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
              </div>
            </>
          )}
          {page === "Connectors" && <ConnectorsPage settings={settings} save={save} />}
          {page === "Connectors" && <T3Panel settings={settings} save={save} />}
          {page === "Imagination" && <ImaginationSettings settings={settings} save={save} />}
          {page === "Drives" && <DrivesSettings settings={settings} save={save} />}
          {page === "Tools" && (
            <>
              <OrchestratorSettings settings={settings} save={save} />
              <FallbackSettings settings={settings} save={save} />
              {(() => {
                const hiddenTools = settings.tools.filter((tool) => tool.hidden);
                const hiddenBots = profiles.filter((bot) => settings.hidden.includes(bot.slug) && bot.slug !== "my-bot");
                if (!hiddenTools.length && !hiddenBots.length) return null;
                return (
                  <Group label="Hidden from the side rail">
                    <div className="set-card">
                      {hiddenTools.map((tool) => (
                        <div key={`tool-${tool.id}`} className="set-row">
                          <ToolFace tool={tool} />
                          <div className="grow">
                            <strong>{tool.name}</strong>
                            <p>Hidden tool. It stays in Settings until you show it on the rail.</p>
                          </div>
                          <button className="pill" type="button" onClick={() => void window.hermesDesk.restoreTool(tool.id)}>Unhide</button>
                        </div>
                      ))}
                      {hiddenBots.map((bot) => (
                        <div key={`bot-${bot.slug}`} className="set-row">
                          <AvatarFace value={bot.avatar} name={bot.displayName} />
                          <div className="grow">
                            <strong>{bot.displayName}</strong>
                            <p>Hidden bot. It stays in Settings until you show it on the rail.</p>
                          </div>
                          <button className="pill" type="button" onClick={() => void save({ hidden: settings.hidden.filter((id) => id !== bot.slug) })}>Unhide</button>
                        </div>
                      ))}
                    </div>
                  </Group>
                );
              })()}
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
                      {tool.hidden && <button className="pill" type="button" onClick={() => void window.hermesDesk.restoreTool(tool.id)}>Unhide</button>}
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
              <Group label="Mobile">
                <div className="set-card">
                  <Row title="Phone companion" sub="Off until you turn it on. The phone reaches this computer through Tailscale. Elevate OS does not open it to the public internet.">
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
                      : <p>A code appears here once Elevate OS has a private address on your tailnet.</p>}
                    {mobile.pairingCode && <p className="pairing-code" style={{ fontSize: 28, fontWeight: 700, letterSpacing: "0.12em", color: "#ffffff", margin: "12px 0 4px" }}>{mobile.pairingCode}</p>}
                    <p className="meta">Scan the code in the Elevate OS app, or type the short code there. You do not have to be next to this computer. The code works once, for about 10 minutes. The phone needs Tailscale and this computer must stay on.</p>
                  </div>
                </Group>
              )}
              <Group label="Backup computer sync">
                <div className="set-card">
                  <Row title="Keep the backup computer up to date" sub="Copies your chats, groups and bots to the backup computer, and brings back any chat that only it has. Nothing is ever deleted.">
                    <Toggle on={Boolean(backup?.enabled)} label="Backup computer sync" disabled={!backup?.configured} onClick={() => void window.hermesDesk.backupSyncEnable(!backup?.enabled).then(setBackup)} />
                  </Row>
                  <p className="backup-status" style={{ color: backup?.lastError ? "#ffb4a8" : "#ffffff", margin: "8px 0" }}>
                    {backup?.syncing ? "Syncing…" : backup?.lastError ? backup.lastError : backup?.lastSyncAt ? `Last synced ${new Date(backup.lastSyncAt).toLocaleString()}` : "Not set up"}
                  </p>
                  {backup?.configured && <p className="meta">Backup computer: {backup.url}</p>}
                  <label className="field"><span>Backup address</span><input aria-label="Backup address" placeholder="http://100.64.0.2:18791" value={backupUrl} onChange={(event) => setBackupUrl(event.target.value)} /></label>
                  <label className="field"><span>Pairing code</span><input aria-label="Pairing code for the backup computer" placeholder="ABCD-EFGH" value={backupCode} onChange={(event) => setBackupCode(event.target.value)} /></label>
                  {backupMessage && <p style={{ color: "#ffb4a8" }}>{backupMessage}</p>}
                  <div className="row-actions">
                    <button className="pill" disabled={!backupUrl.trim() || !backupCode.trim()} onClick={() => {
                      setBackupMessage("");
                      void window.hermesDesk.backupSyncPair(backupUrl, backupCode)
                        .then((status) => { setBackup(status); setBackupCode(""); void window.hermesDesk.backupSyncNow().then(setBackup); })
                        .catch((error: unknown) => setBackupMessage(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, "") : "Set up did not finish."));
                    }}>Set up</button>
                    <button className="pill" disabled={!backup?.configured || backup.syncing} onClick={() => void window.hermesDesk.backupSyncNow().then(setBackup)}>Sync now</button>
                  </div>
                  <p className="meta">On the backup computer, open Elevate OS Mobile settings (or run the pairing command) to get a code. It works once, for about 10 minutes.</p>
                </div>
              </Group>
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
                  <strong>Elevate OS usage</strong>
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
              {profileSlug && page === "Memory" && <MemoryPane slug={profileSlug} locked={false} />}
              {profileSlug && page === "Skills" && <SkillEditor slug={profileSlug} locked={false} structureLocked={profiles.find((bot) => bot.slug === profileSlug)?.protected === true} />}
            </>
          )}
          {page === "Elevation HFC" && (
            <ElevationSettingsPane
              settings={settings}
              save={save}
              connectors={elevationConnectors}
              onOpenConnectors={() => goPage("Connectors")}
              onOpenElevation={() => window.dispatchEvent(new Event("hermes:open-elevation"))}
            />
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

function CommitField({
  label,
  aria,
  value,
  placeholder,
  hint,
  validate,
  invalid,
  onCommit,
  browse,
}: {
  label: string;
  aria: string;
  value: string;
  placeholder?: string;
  hint?: string;
  validate?: (value: string) => boolean;
  invalid?: string;
  onCommit: (value: string) => Promise<string | void>;
  browse?: () => Promise<string | null>;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value); }, [value]);
  async function commit(next: string) {
    const clean = next.trim();
    if (clean === value) {
      setError("");
      return;
    }
    if (validate && !validate(clean)) {
      setError(invalid || "That value was not saved.");
      return;
    }
    const message = await onCommit(clean);
    setError(message ? plainError(message, "Could not save.") : "");
  }
  return (
    <div className="commit-field">
      <label className="field">
        <span>{label}</span>
        <span className="commit-field-line">
          <input
            aria-label={aria}
            value={draft}
            placeholder={placeholder}
            onFocus={() => { focused.current = true; }}
            onChange={(event) => { setDraft(event.target.value); setError(""); }}
            onBlur={() => { focused.current = false; void commit(draft); }}
          />
          {browse && <button className="text-btn" type="button" onClick={() => { void browse().then((picked) => { if (picked) { setDraft(picked); void commit(picked); } }); }}>Browse</button>}
        </span>
      </label>
      {hint && <p className="meta">{hint}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Toggle({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={on ? "toggle on" : "toggle"} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}><i /></button>
  );
}
