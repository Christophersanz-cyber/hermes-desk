import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { botColor } from "../../shared/bot-color";
import { HALO_LABEL, haloState, type HaloState } from "../../shared/halo-state";
import { BotFace } from "./BotFace";
import { Halo } from "./Halo";
import type { AccountProfile } from "../../shared/profile";
import { imagineCard, type ImaginationStatus } from "../../shared/imagination";
import { isParameterError } from "../../shared/hermes-request";
import type { BotSummary, ChatEvent, DeskGroup, DeskMessage, DeskPage, DeskSettings, GatewaySnapshot, LibraryEntry } from "../../shared/types";
import { repliesSpoken } from "../../shared/voice";
import { formatClock } from "../../shared/time";
import { AVATAR_CHOICES } from "../../shared/types";
import { plainText } from "../../shared/plain-text";
import { chatRouteLabel, cleanModelChoice, DEFAULT_MODEL_CHOICE } from "../../shared/models";
import { layoutNarrow, NARROW_LAYOUT_PX, sidebarCompact } from "../../shared/layout";
import { isDashboardTool, onSideRail, type ToolSpec } from "../../shared/tools";
import { desktopAppForTile, tileOpensDesktop } from "../../shared/desktop-app";
import { toolOverlayHidden } from "../../shared/tool-overlay";
import { clampToolBounds } from "../../shared/tool-bounds";
import { conversationText } from "../../shared/share";
import { ModelPicker } from "./ModelPicker";
import { BackIcon, CloseIcon, ExternalIcon, ForwardIcon, GearIcon, HomeIcon, MicIcon, PanelIcon, PlusIcon, ReloadIcon, SearchIcon, SendIcon, StopIcon, WaveIcon } from "../icons";
import { AvatarFace } from "./AvatarFace";
import { ChatHeader } from "./ChatHeader";
import { InfoPane } from "./InfoPane";
import { OllamaPane } from "./OllamaPane";
import { CursorPane } from "./CursorPane";
import type { CursorWatch } from "../../shared/cursor";
import { MarkdownView } from "./MarkdownView";
import { GroupThread } from "./GroupThread";
import { JumpToLatest, useChatFollow } from "./JumpToLatest";
import { PageCard, PageWorkspace } from "./PageView";
import { QuestionCard } from "./QuestionCard";
import { ToolFace, ToolForm, ToolInfoPane, ToolMenu } from "./ToolBits";
import { UsageMeter } from "./UsageMeter";
import { PhoneToolsChip } from "./PhoneToolsChip";
import { TextsPanel, usePhoneTexts } from "./TextsPanel";
import { LiveStatus, WorkedStamp } from "./LiveStatus";
import { SignInNotice } from "./SignInNotice";
import { signInProvider } from "../../shared/fallback";
import { useVoice } from "../use-voice";
import { ElevationWorkspace } from "./ElevationWorkspace";
import { DeskNavButtons } from "./DeskNavButtons";
import { BackToTop } from "./BackToTop";
import { defaultElevationNav, elevationNavEqual, type ElevationNavSnapshot } from "../elevation-nav";
import {
  canGoBack,
  canGoForward,
  createHistory,
  currentHistory,
  goBackHistory,
  goForwardHistory,
  isHistoryShortcut,
  mouseHistoryButton,
  pushHistory,
  replaceHistory,
  type HistoryState,
} from "../../shared/nav-history";
import { cleanElevationWorkspaceConfig } from "../../shared/elevation";
import { SplitPaneDivider } from "./SplitPaneDivider";
import { LeftRailFooter } from "./LeftRailFooter";
import { MyBotRightRail, useRightRailOrder } from "./MyBotRightRail";
import {
  applyLeftRailDrag,
  clampLeftRailWidth,
  clampRightRailWidth,
  clampRailsForViewport,
  cleanRightRailOrder,
  collapseLeftRail,
  expandLeftRail,
  LEFT_RAIL_DEFAULT_PX,
  RIGHT_RAIL_DEFAULT_PX,
  visibleLeftRailWidth,
  type LeftRailState,
  type RightRailSectionId,
} from "../../shared/rail-layout";
import { LEFT_RAIL_PREFS_KEY, readRailPrefs, writeRailPrefs } from "../rail-prefs";

function rightRailOrderEqual(a: string[] | undefined, b: string[]): boolean {
  const left = cleanRightRailOrder(a);
  const right = cleanRightRailOrder(b);
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function windowChromeNeedsPersist(
  stored: DeskSettings["window"],
  next: {
    rightOpen: boolean;
    compact: boolean;
    leftRailWidth: number;
    rightRailWidth: number;
    rightRailOrder: RightRailSectionId[];
  },
): boolean {
  const compactStored = sidebarCompact(stored);
  return (
    stored.rightOpen !== next.rightOpen
    || compactStored !== next.compact
    || clampLeftRailWidth(stored.leftRailWidth) !== next.leftRailWidth
    || clampRightRailWidth(stored.rightRailWidth) !== next.rightRailWidth
    || !rightRailOrderEqual(stored.rightRailOrder, next.rightRailOrder)
  );
}

const REACTIONS = ["👍", "👎", "♥", "✔", "?"];
/** Starter chips on an empty chat. A tap only fills the message box; nothing is sent. */
const STARTERS = ["What is on my calendar today?", "Draft a text for me", "Summarize my new mail"];

function greeting(hour: number): string {
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first === "Account" ? "" : first;
}

function timeLabel(iso: string | null, timezone = "system"): string {
  return formatClock(iso, timezone);
}

function DraftCard({ slug, message, onDone }: { slug: string; message: DeskMessage; onDone: () => void }) {
  const draft = message.draft;
  const [recipients, setRecipients] = useState(draft?.recipients ?? "");
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  const [from, setFrom] = useState(draft?.from ?? "");
  const [note, setNote] = useState("");
  if (!draft) return null;
  if (draft.state !== "pending") return <p className="meta">{draft.state === "sent" ? "Sent" : "Discarded"}</p>;
  const showFrom = draft.channel === "resend" || Boolean(from);
  return (
    <form className="draft-card" aria-label="Outgoing draft" onSubmit={(event) => {
      event.preventDefault();
      void window.hermesDesk.sendOutgoing(slug, message.id, { recipients, subject, body, from }).then((result) => {
        setNote(result.message);
        onDone();
      }).catch((error: unknown) => setNote(error instanceof Error ? error.message : "The draft was not sent."));
    }}>
      <strong>Draft</strong>
      {showFrom && <label className="field"><span>From</span><input aria-label="Draft from" value={from} onChange={(event) => setFrom(event.target.value)} /></label>}
      <label className="field"><span>To</span><input aria-label="Draft recipients" value={recipients} onChange={(event) => setRecipients(event.target.value)} /></label>
      <label className="field"><span>Subject</span><input aria-label="Draft subject" value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
      <label className="field"><span>Message</span><textarea aria-label="Draft message" rows={4} value={body} onChange={(event) => setBody(event.target.value)} /></label>
      <div className="row-actions">
        <button className="text-btn primary" type="submit">Send</button>
        <button className="text-btn" type="button" onClick={() => {
          void window.hermesDesk.discardOutgoing(slug, message.id).then(onDone);
        }}>Discard</button>
      </div>
      {note && <p role="status">{note}</p>}
    </form>
  );
}

function SecretCard({ slug, message, onDone }: { slug: string; message: DeskMessage; onDone: () => void }) {
  const form = message.secretForm;
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  if (!form || form.state !== "open") return null;
  return (
    <form className="draft-card" aria-label="Vault entry" onSubmit={(event) => {
      event.preventDefault();
      const secret = value;
      setValue("");
      void window.hermesDesk.submitVault(slug, message.id, secret).then(() => {
        setNote("Saved in the vault. The value is stored and never filled into chat.");
        onDone();
      }).catch((error: unknown) => setNote(error instanceof Error ? error.message : "The vault entry was not saved."));
    }}>
      <strong>Vault</strong>
      <p>Value for {form.name}. It is stored on this computer and never filled into chat.</p>
      <label className="field">
        <span>Value</span>
        <input aria-label="Vault value" type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button className="text-btn primary" type="submit">Save in the vault</button>
      {note && <p role="status">{note}</p>}
    </form>
  );
}

/** Finished tool cards keep a short outcome. The chat reply holds the full result. */
function timelineCardResult(step: { result: string; state: "running" | "done" | "denied" }): string {
  if (step.state !== "done") return step.result;
  const text = step.result.trim();
  if (!text || text.includes("\n") || text.length > 96) return "Finished.";
  return text;
}

function castLabel(cast: string): string {
  const names = cast.split(",").map((name) => name.trim()).filter(Boolean);
  if (names.length < 2) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function ImagineProgress({ result, preview }: { result: string; preview: boolean }) {
  const card = imagineCard(result);
  const file = card?.file ?? "";
  const picture = Boolean(preview && file && !file.includes(",") && !file.includes("\\") && !file.includes("/"));
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!picture || !file) {
      setSrc("");
      return;
    }
    let live = true;
    void window.hermesDesk.imaginationPreview(file).then((next) => {
      if (live) setSrc(next.startsWith("data:image/") ? next : "");
    }).catch(() => {
      if (live) setSrc("");
    });
    return () => { live = false; };
  }, [picture, file]);
  if (!card) return null;
  const people = castLabel(card.cast);
  return (
    <div className="imagine-card">
      <strong>Your Imagination</strong>
      <p>{card.status}{card.promptId ? ` · ${card.promptId}` : ""}{people ? ` · ${people}` : ""}</p>
      <div className="imagine-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={card.pct} aria-label="Job progress">
        <div className="imagine-fill" style={{ width: `${card.pct}%` }} />
      </div>
      {card.error && <p>{card.error}</p>}
      {card.note && <p>{card.note}</p>}
      {src && <img className="imagine-preview" alt="" src={src} />}
    </div>
  );
}

export function DeskScreen({ settings }: { settings: DeskSettings }) {
  const [bots, setBots] = useState<BotSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(settings.lastProfile);
  const [messages, setMessages] = useState<DeskMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [gateway, setGateway] = useState<GatewaySnapshot>({
    reachable: false,
    connecting: true,
    detail: "Connecting to Hermes…",
    hermesVersion: null,
    binaryPath: "",
    binaryFound: false,
    home: "",
    homeFound: false,
    provider: null,
    model: null,
    nousAuth: "not-reported",
    chatgptAuth: "not-reported",
  });
  const [filter, setFilter] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(settings.window.rightOpen);
  const [tab, setTab] = useState<"activity" | "library" | "skills" | "memory">("activity");
  const [mode, setMode] = useState<"hermes" | "tool" | "elevation">("hermes");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [meterTick, setMeterTick] = useState(0);
  const [pendingApproval, setPendingApproval] = useState<{ id: string; title: string; detail: string } | null>(null);
  const [cursorLive, setCursorLive] = useState<CursorWatch | null>(null);
  const [toolId, setToolId] = useState<string | null>(null);
  const [cursorCloud, setCursorCloud] = useState(false);
  const [launchToast, setLaunchToast] = useState("");
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState("");
  const [workStart, setWorkStart] = useState<string | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  const [toolEditor, setToolEditor] = useState<ToolSpec | "new" | null>(null);
  const [toolMenu, setToolMenu] = useState<{ tool: ToolSpec; x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [switcher, setSwitcher] = useState(false);
  const [creating, setCreating] = useState(false);
  const [openPage, setOpenPage] = useState<DeskPage | null>(null);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [textsOpen, setTextsOpen] = useState(false);
  const texts = usePhoneTexts(textsOpen, () => setTextsOpen(true));
  const [botPages, setBotPages] = useState<LibraryEntry[]>([]);
  const [pageShareBase, setPageShareBase] = useState("");
  const [groups, setGroups] = useState<DeskGroup[]>([]);
  const [groupDraft, setGroupDraft] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>(["my-bot"]);
  const [railState, setRailState] = useState<LeftRailState>(() => readRailPrefs(LEFT_RAIL_PREFS_KEY, {
    width: clampLeftRailWidth(settings.window.leftRailWidth),
    collapsed: sidebarCompact(settings.window),
  }));
  const [elevationHomeNonce, setElevationHomeNonce] = useState(0);
  const [elevationNav, setElevationNav] = useState<ElevationNavSnapshot>(defaultElevationNav);
  const [navRestore, setNavRestore] = useState<ElevationNavSnapshot | null>(null);
  const [navRestoreNonce, setNavRestoreNonce] = useState(0);
  const [historyTick, setHistoryTick] = useState(0);
  const historyRef = useRef<HistoryState<DeskNavSnapshot>>(createHistory({
    mode: "hermes",
    selected: settings.lastProfile,
    toolId: null,
    cursorCloud: false,
    settingsOpen: false,
    elevation: defaultElevationNav(),
    chatScroll: 0,
  }));
  const restoringNav = useRef(false);
  const compact = railState.collapsed;
  const leftRailWidth = railState.width;
  const setCompact = (value: boolean | ((current: boolean) => boolean)) => {
    setRailState((current) => {
      const nextCollapsed = typeof value === "function" ? value(current.collapsed) : value;
      return nextCollapsed ? collapseLeftRail(current) : expandLeftRail(current);
    });
  };
  const [rightRailWidth, setRightRailWidth] = useState(() => clampRightRailWidth(settings.window.rightRailWidth));
  const railOrder = useRightRailOrder(settings.window.rightRailOrder);
  const [railOrderLocal, setRailOrderLocal] = useState<RightRailSectionId[]>(railOrder);
  const [accountName, setAccountName] = useState("Account");
  const [account, setAccount] = useState<AccountProfile>({ schema: 1, displayName: "Account", avatar: "" });
  const [accountOpen, setAccountOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [editTool, setEditTool] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(() => window.location.hash.startsWith("#/settings"));
  const [dragTool, setDragTool] = useState<string | null>(null);
  const [botMenu, setBotMenu] = useState<{ bot: BotSummary; x: number; y: number; row: boolean } | null>(null);
  const [clearBot, setClearBot] = useState<BotSummary | null>(null);
  const [deleteSlug, setDeleteSlug] = useState<string | null>(null);
  const botsRef = useRef(bots);
  const hiddenRef = useRef(new Set(settings.hidden));
  const [streaming, setStreaming] = useState("");
  const [working, setWorking] = useState(false);
  const [parentId, setParentId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<{ name: string; path: string }[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  useEffect(() => {
    const missing = messages
      .flatMap((message) => message.attachments ?? [])
      .filter((file) => /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(file.name) && !previews[file.path]);
    if (!missing.length || typeof window.hermesDesk.previewFile !== "function") return;
    let cancelled = false;
    void Promise.all(missing.slice(0, 24).map(async (file) => {
      try {
        const data = await window.hermesDesk.previewFile(file.path);
        return data ? [file.path, data] as const : null;
      } catch {
        return null;
      }
    })).then((entries) => {
      if (cancelled) return;
      const found = entries.filter((entry): entry is readonly [string, string] => Boolean(entry));
      if (found.length) setPreviews((current) => ({ ...current, ...Object.fromEntries(found) }));
    });
    return () => { cancelled = true; };
  }, [messages, previews]);
  const [reply, setReply] = useState({ token: 0, text: "", final: false });
  const replyToken = useRef(0);
  const sendRef = useRef<(text?: string) => Promise<void>>(async () => undefined);
  const [loadError, setLoadError] = useState("");
  const chatScroll = useChatFollow(selected, messages, `${streaming}|${working ? 1 : 0}`);
  const requestRef = useRef("");
  const threadGen = useRef(0);
  const selectedRef = useRef<string | null>(selected);
  selectedRef.current = selected;

  const deskNavEqual = (a: DeskNavSnapshot, b: DeskNavSnapshot) => (
    a.mode === b.mode
    && a.selected === b.selected
    && a.toolId === b.toolId
    && a.cursorCloud === b.cursorCloud
    && a.settingsOpen === b.settingsOpen
    && elevationNavEqual(a.elevation, b.elevation)
  );
  useEffect(() => {
    if (restoringNav.current) return;
    const messages = document.querySelector<HTMLElement>(".messages");
    const next: DeskNavSnapshot = {
      mode,
      selected,
      toolId,
      cursorCloud,
      settingsOpen,
      elevation: {
        ...elevationNav,
        scrollTop: document.querySelector<HTMLElement>(".elevation-body")?.scrollTop ?? elevationNav.scrollTop,
      },
      chatScroll: messages?.scrollTop ?? 0,
    };
    const pushed = pushHistory(historyRef.current, next, deskNavEqual);
    if (pushed !== historyRef.current) {
      historyRef.current = pushed;
      setHistoryTick((value) => value + 1);
    }
  }, [mode, selected, toolId, cursorCloud, settingsOpen, elevationNav]);

  const applyDeskNav = useCallback((entry: DeskNavSnapshot) => {
    restoringNav.current = true;
    setMode(entry.mode);
    setSelected(entry.selected);
    setToolId(entry.toolId);
    setCursorCloud(entry.cursorCloud);
    if (entry.settingsOpen) window.location.hash = "#/settings";
    else if (window.location.hash.startsWith("#/settings")) window.location.hash = "";
    setElevationNav(entry.elevation);
    setNavRestore(entry.elevation);
    setNavRestoreNonce((value) => value + 1);
    window.setTimeout(() => {
      const body = document.querySelector<HTMLElement>(".elevation-body");
      if (body) body.scrollTop = entry.elevation.scrollTop;
      const messages = document.querySelector<HTMLElement>(".messages");
      if (messages) messages.scrollTop = entry.chatScroll;
      restoringNav.current = false;
    }, 80);
  }, []);

  const goDeskBack = useCallback(() => {
    if (!canGoBack(historyRef.current)) return;
    historyRef.current = goBackHistory(historyRef.current);
    setHistoryTick((value) => value + 1);
    applyDeskNav(currentHistory(historyRef.current));
  }, [applyDeskNav]);

  const goDeskForward = useCallback(() => {
    if (!canGoForward(historyRef.current)) return;
    historyRef.current = goForwardHistory(historyRef.current);
    setHistoryTick((value) => value + 1);
    applyDeskNav(currentHistory(historyRef.current));
  }, [applyDeskNav]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = isHistoryShortcut(event);
      if (!action) return;
      event.preventDefault();
      if (action === "back") goDeskBack();
      else goDeskForward();
    };
    const onMouse = (event: MouseEvent) => {
      const action = mouseHistoryButton(event.button);
      if (!action) return;
      event.preventDefault();
      if (action === "back") goDeskBack();
      else goDeskForward();
    };
    const onScroll = (event: Event) => {
      if (restoringNav.current) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const current = currentHistory(historyRef.current);
      if (target.classList.contains("elevation-body")) {
        historyRef.current = replaceHistory(historyRef.current, {
          ...current,
          elevation: { ...current.elevation, scrollTop: target.scrollTop },
        });
      } else if (target.classList.contains("messages")) {
        historyRef.current = replaceHistory(historyRef.current, { ...current, chatScroll: target.scrollTop });
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [goDeskBack, goDeskForward]);

  const refreshBots = useCallback(async () => {
    try {
      const listed = await window.hermesDesk.listBots();
      const listedGroups = typeof window.hermesDesk.groups === "function" ? await window.hermesDesk.groups() : [];
      setBots(listed);
      setGroups(listedGroups);
      setLoadError("");
      setSelected((current) => {
        if (current && listed.some((bot) => bot.slug === current)) return current;
        if (current && listedGroups.some((group) => current === `group-${group.id}`)) return current;
        return listed.find((bot) => !bot.hidden)?.slug ?? listed[0]?.slug ?? null;
      });
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "The profile list could not be read.");
    }
  }, []);

  useEffect(() => { void refreshBots(); void window.hermesDesk.gateway().then(setGateway); }, [refreshBots, settings.hermesHome, settings.hermesBin]);
  useEffect(() => { void refreshBots(); }, [refreshBots, settings.hidden]);
  useEffect(() => window.hermesDesk.onApproval(setPendingApproval), []);
  useEffect(() => window.hermesDesk.onCursor((watch) => {
    setCursorLive(watch);
    if (selectedRef.current === "my-bot") void window.hermesDesk.messages("my-bot").then(setMessages);
    void refreshBots();
  }), [refreshBots]);
  useEffect(() => window.hermesDesk.onInbox(({ slug }) => {
    const gen = threadGen.current;
    if (selectedRef.current === slug) {
      void window.hermesDesk.messages(slug).then((rows) => {
        if (threadGen.current !== gen) return;
        setMessages(rows);
      }).then(() => window.hermesDesk.markRead(slug)).then(refreshBots);
      return;
    }
    void refreshBots();
  }), [refreshBots]);
  useEffect(() => window.hermesDesk.onChatChanged?.(({ slug }) => {
    const gen = threadGen.current;
    if (selectedRef.current === slug) {
      void window.hermesDesk.messages(slug).then((rows) => {
        if (threadGen.current !== gen) return;
        setMessages(rows);
      }).then(refreshBots);
      return;
    }
    void refreshBots();
  }), [refreshBots]);
  useEffect(() => {
    if (filterOpen) document.querySelector<HTMLInputElement>(".filter-field")?.focus();
  }, [filterOpen]);
  useEffect(() => {
    void window.hermesDesk.boot().then((info) => {
      if (info.capture) document.documentElement.dataset.capture = "1";
      if (info.accountName) setAccountName(info.accountName);
    });
    void window.hermesDesk.getAccount().then(setAccount);
    void window.hermesDesk.mobileStatus?.().then((status) => {
      const base = (status.tailscaleUrl || status.pairingUrl || "").split("?")[0].replace(/\/$/, "");
      setPageShareBase(base);
    }).catch(() => undefined);
    return window.hermesDesk.onAccount(setAccount);
  }, []);

  useEffect(() => {
    if (mode !== "hermes" || !selected) return;
    const gen = ++threadGen.current;
    const slug = selected;
    void window.hermesDesk.messages(slug).then((rows) => {
      if (threadGen.current !== gen) return;
      setMessages(rows);
    });
    void window.hermesDesk.markRead(slug).then(refreshBots);
    setDraft(settings.drafts[slug] ?? "");
    setParentId(null);
    setStreaming("");
    setStatusLine("");
    setWorkStart(null);
    setPagesOpen(false);
    setOpenPage(null);
    // Drafts are loaded when the bot changes. Saving a draft must not reset the caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, mode]);

  useEffect(() => {
    if (!pagesOpen || !selected || selected.startsWith("group-")) return;
    void window.hermesDesk.library?.(selected).then((rows) => {
      setBotPages(rows.filter((entry) => entry.kind === "page"));
    }).catch(() => setBotPages([]));
  }, [pagesOpen, selected, openPage?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (meta && key === "k") { event.preventDefault(); setSwitcher((open) => !open); }
      if (meta && key === "n" && !event.shiftKey) { event.preventDefault(); setCreating(true); }
      if (meta && event.key === ",") { event.preventDefault(); window.location.hash = "#/settings"; }
      if (meta && event.shiftKey && key === "i") { event.preventDefault(); setRightOpen((open) => !open); }
      if (meta && (event.key === "\\" || (event.altKey && key === "b"))) { event.preventDefault(); setRightOpen((open) => !open); }
      if (meta && key === "b" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setCompact((value) => !value);
      }
      if (meta && key === "i" && !event.shiftKey) { event.preventDefault(); document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus(); }
      if (meta && key === "/") { event.preventDefault(); setShortcutsOpen(true); }
      if (meta && event.shiftKey && key === "f") { event.preventDefault(); setFilterOpen(true); }
      if (meta && /^[1-9]$/.test(event.key)) {
        const next = botsRef.current.filter((item) => !hiddenRef.current.has(item.slug))[Number(event.key) - 1];
        if (next) { event.preventDefault(); setSelected(next.slug); }
      }
      if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp") && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        const list = botsRef.current.filter((item) => !hiddenRef.current.has(item.slug));
        const index = list.findIndex((item) => item.slug === selectedRef.current);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = list[(index + step + list.length) % Math.max(list.length, 1)];
        if (next) setSelected(next.slug);
      }
      if (event.key === "Escape") { setLaunchToast(""); setSwitcher(false); setCreating(false); setAccountOpen(false); setAddMenu(false); setShortcutsOpen(false); setBotMenu(null); setClearBot(null); setDeleteSlug(null); if (window.location.hash.startsWith("#/settings")) window.location.hash = ""; }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const windowState = useRef(settings.window);
  windowState.current = settings.window;
  useEffect(() => {
    setRailOrderLocal(railOrder);
  }, [railOrder]);

  useEffect(() => {
    const next = {
      rightOpen,
      compact,
      leftRailWidth,
      rightRailWidth,
      rightRailOrder: railOrderLocal,
    };
    if (!windowChromeNeedsPersist(windowState.current, next)) return;
    void window.hermesDesk.updateSettings({
      window: {
        ...windowState.current,
        rightOpen,
        leftOpen: true,
        compact,
        leftRailWidth,
        rightRailWidth,
        rightRailOrder: railOrderLocal,
      },
    });
  }, [rightOpen, compact, leftRailWidth, rightRailWidth, railOrderLocal]);

  useEffect(() => {
    writeRailPrefs(LEFT_RAIL_PREFS_KEY, railState);
  }, [railState]);

  const shellWidths = useMemo(
    () => clampRailsForViewport(window.innerWidth, visibleLeftRailWidth(railState), rightRailWidth, rightOpen),
    [railState, rightRailWidth, rightOpen],
  );

  useEffect(() => {
    const capture = (phase: string) => {
      setPickerOpen(false);
      if (phase === "skills") { setMode("hermes"); setTab("skills"); }
      if (phase === "main") { setMode("hermes"); setTab("activity"); }
      if (phase === "tool") { setMode("tool"); setToolId("cursor"); setCursorCloud(false); setTab("activity"); }
      if (phase === "cursor-toast") {
        setMode("hermes");
        setCursorCloud(false);
        setLaunchToast("Opening Cursor.");
        setToolMenu(null);
      }
      if (phase === "cursor-menu") {
        setLaunchToast("");
        const cursor = toolsRef.current.find((tool) => tool.id === "cursor");
        if (cursor) setToolMenu({ tool: cursor, x: 280, y: 160 });
      }
      if (phase === "tool-icon") {
        setMode("hermes");
        setLaunchToast("");
        setToolMenu(null);
        setIconPreview("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC");
      }
      if (phase === "picker") {
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        setPickerOpen(true);
        return;
      }
      if (phase === "info") {
        setMode("hermes");
        setTab("activity");
        setRightOpen(true);
        const other = bots.find((item) => item.slug !== "my-bot") ?? bots[0];
        if (other) setSelected(other.slug);
        return;
      }
      if (phase === "closed") {
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        return;
      }
      if (phase === "calendar-rail") {
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(true);
        return;
      }
      if (phase === "imagine" || phase === "imagine-starting" || phase === "imagine-refused") {
        setMode("tool");
        setToolId("your-imagination");
        setRightOpen(true);
        window.setTimeout(() => document.querySelector(".pin-cell.active, .bot-row.active")?.scrollIntoView({ block: "nearest" }), 60);
        const preview = (window as Window & { __hermesImaginationPreview?: (next: ImaginationStatus | null) => void }).__hermesImaginationPreview;
        if (phase === "imagine-starting") {
          preview?.({
            appUp: false,
            comfyUp: false,
            busy: false,
            driveMessage: "",
            detail: "Starting Your Imagination.",
            error: "",
            phase: "starting",
            logs: ["Your Imagination is starting."],
            runtime: "docker",
            container: "Starting",
          });
        }
        if (phase === "imagine-refused") {
          const warning = "J: is not mounted. Your Imagination needs the media hub at J:\\My Drive\\Comfyui Media Hub.";
          preview?.({
            appUp: false,
            comfyUp: false,
            busy: false,
            driveMessage: warning,
            detail: "Docker computer is not running.",
            error: warning,
            phase: "idle",
            logs: [warning, "Finished files wait in staging until the media hub is mounted."],
            runtime: "docker",
            container: "Not running",
          });
        }
        return;
      }
      if (phase === "imagine-chat") {
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        return;
      }
      if (phase === "clear-menu") {
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        setClearBot(null);
        const mine = bots.find((item) => item.slug === "my-bot");
        if (mine) setBotMenu({ bot: mine, x: 36, y: 132, row: false });
        return;
      }
      if (phase === "clear-ask") {
        setBotMenu(null);
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        const mine = bots.find((item) => item.slug === "my-bot");
        if (mine) setClearBot(mine);
        return;
      }
      if (phase === "clear-done") {
        setBotMenu(null);
        setClearBot(null);
        setMode("hermes");
        setSelected("my-bot");
        setRightOpen(false);
        setMessages([]);
        setStreaming("");
        setWorking(false);
        return;
      }
      const bot = bots.find((item) => item.slug === "front-desk") ?? bots[0];
      if (bot && phase !== "tool") setSelected(bot.slug);
      setRightOpen(true);
    };
    (window as Window & { __hermesCapture?: (phase: string) => void }).__hermesCapture = capture;
  }, [bots]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id === "cursor-cloud") {
        setCursorCloud(true);
        setMode("tool");
        setToolId("cursor");
        setSelected(null);
        return;
      }
      if (id !== "ollama" && !isDashboardTool(id)) return;
      setCursorCloud(false);
      setMode("tool");
      setToolId(id);
      setSelected(null);
    };
    window.addEventListener("mybot-open", onOpen);
    return () => window.removeEventListener("mybot-open", onOpen);
  }, []);

  useEffect(() => {
    const sync = () => setSettingsOpen(window.location.hash.startsWith("#/settings"));
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    const openElevation = () => {
      setSettingsOpen(false);
      window.location.hash = "";
      setMode("elevation");
      setSelected(null);
    };
    window.addEventListener("hermes:open-elevation", openElevation);
    return () => window.removeEventListener("hermes:open-elevation", openElevation);
  }, []);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${NARROW_LAYOUT_PX - 1}px)`);
    const apply = () => {
      const width = window.innerWidth;
      if (width > 0 && layoutNarrow(width)) setRightOpen(false);
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  const hideToolOverlay = toolOverlayHidden({
    settings: settingsOpen,
    switcher,
    creating,
    groupDraft,
    toolEditor: toolEditor !== null,
    toolMenu: toolMenu !== null,
    shortcuts: shortcutsOpen,
    pendingApproval: pendingApproval !== null,
    editTool,
    clearChat: clearBot !== null,
    deleteBot: deleteSlug !== null,
    addMenu,
    accountOpen,
    botMenu: botMenu !== null,
  });

  useEffect(() => {
    if (mode !== "tool" || !toolId || toolId === "ollama" || (toolId === "cursor" && cursorCloud) || hideToolOverlay) {
      void window.hermesDesk.hideTool();
      return;
    }
    const node = stageRef.current;
    if (!node) return;
    const sendBounds = () => {
      const box = node.getBoundingClientRect();
      const rail = document.querySelector(".sidebar")?.getBoundingClientRect();
      void window.hermesDesk.showTool(toolId, clampToolBounds(box, rail ? rail.right : 0));
    };
    sendBounds();
    const observer = new ResizeObserver(sendBounds);
    observer.observe(node);
    window.addEventListener("resize", sendBounds);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sendBounds);
      void window.hermesDesk.hideTool();
    };
  }, [mode, toolId, rightOpen, compact, cursorCloud, hideToolOverlay]);

  const onEvent = useRef<(event: ChatEvent) => void>(() => undefined);
  onEvent.current = applyEvent;
  useEffect(() => {
    return window.hermesDesk.onChat(({ requestId, event }) => {
      if (requestId !== requestRef.current) return;
      onEvent.current(event);
    });
  }, []);

  function applyEvent(event: ChatEvent) {
    if (event.type === "status") setStatusLine(event.text);
    // The live line: the latest step the brain really reported. Never invented.
    if (event.type === "activity") setStatusLine(event.text);
    // The timer counts from the real start the desk reports, not from a guess here.
    if (event.type === "start") setWorkStart(event.startedAt);
    if (event.type === "delta") {
      setStreaming(event.text);
      setReply((current) => ({ ...current, text: event.text, final: false }));
    }
    if (event.type === "step") {
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "tool",
        text: event.tool,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        step: event,
      }]);
    }
    if (event.type === "tool") {
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "tool",
        text: event.name,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
      }]);
    }
    if (event.type === "approval") {
      setMessages((current) => [...current, {
        id: event.id,
        role: "approval",
        text: event.text,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        approvalState: "pending",
      }]);
    }
    if (event.type === "clarify") {
      setMessages((current) => current.some((item) => item.id === event.id) ? current : [...current, {
        id: event.id,
        role: "assistant",
        text: event.prompt,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        question: { prompt: event.prompt, options: event.questions.flatMap((item) => item.choices), picked: "" },
        clarify: { state: "pending", answer: "", questions: event.questions },
      }]);
    }
    if (event.type === "status" && event.notice === true) {
      if (event.fallback === true) setMeterTick((tick) => tick + 1);
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "status",
        text: event.text,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        notice: true,
        ...(event.fallback === true ? { fallback: true } : {}),
      }]);
    }
    if (event.type === "done") setMeterTick((tick) => tick + 1);
    if (event.type === "done") setReply((current) => ({ ...current, text: event.text || current.text, final: true }));
    if (event.type === "done" || event.type === "error") {
      setWorking(false);
      setStreaming("");
      const slug = selectedRef.current;
      const gen = threadGen.current;
      if (event.type === "error") {
        setMessages((current) => current.some((item) => item.role === "error" && item.text === event.text)
          ? current
          : [...current, {
            id: crypto.randomUUID(),
            role: "error",
            text: event.text,
            createdAt: new Date().toISOString(),
            parentId: null,
            attachments: [],
            reactions: [],
          }]);
      }
      if (slug) {
        void window.hermesDesk.markRead(slug)
          .then(() => window.hermesDesk.messages(slug))
          .then((rows) => {
            if (threadGen.current !== gen) return;
            setMessages(rows);
          })
          .then(refreshBots);
      }
      if (event.type === "done" && event.page?.id) {
        void window.hermesDesk.page(event.page.id).then((page) => {
          setOpenPage(page);
          setPagesOpen(true);
          setRightOpen(false);
        }).catch(() => undefined);
      }
      if (event.type === "done" && settings.sounds && !document.hasFocus()) void beep();
    }
  }

  botsRef.current = bots;
  const hiddenIds = useMemo(() => new Set(settings.hidden), [settings.hidden]);
  hiddenRef.current = hiddenIds;
  const botOnRail = (item: BotSummary) => !hiddenIds.has(item.slug);
  const bot = bots.find((item) => item.slug === selected) ?? null;
  const chosen = (bot && cleanModelChoice(settings.chatModels?.[bot.slug])) ?? cleanModelChoice(settings.modelDefault) ?? DEFAULT_MODEL_CHOICE;
  const tools = useMemo(() => settings.tools.filter((tool) => !tool.hidden || isDashboardTool(tool.id)).map((tool) => (
    tool.id === "your-imagination" && iconPreview ? { ...tool, iconData: iconPreview, pinned: true } : tool
  )), [settings.tools, iconPreview]);
  const toolsRef = useRef(tools);
  toolsRef.current = tools;
  const activeTool = tools.find((tool) => tool.id === toolId) ?? null;
  useEffect(() => {
    if (mode === "tool" && toolId && !tools.some((tool) => tool.id === toolId)) {
      setMode("hermes");
      setToolId(null);
    }
  }, [mode, toolId, tools, cursorCloud]);
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return bots.filter((item) => !query || `${item.displayName} ${item.title} ${item.preview}`.toLowerCase().includes(query));
  }, [bots, filter]);
  const rail = visible.filter((item) => item.slug !== "my-bot" && botOnRail(item));
  const orchestrator = bots.find((item) => item.slug === "my-bot") ?? null;
  const pinned = rail.filter((item) => item.pinned);
  const pinnedSlugs = new Set(pinned.map((item) => item.slug));
  const filed = new Set<string>();
  const folders = settings.sections.map((section) => {
    const members = rail.filter((item) => item.sectionId === section.id);
    for (const item of members) filed.add(item.slug);
    return { section, members };
  });
  const loose = rail.filter((item) => !pinnedSlugs.has(item.slug) && !filed.has(item.slug));
  const toolQuery = filter.trim().toLowerCase();
  const toolMatches = (tool: ToolSpec) => !toolQuery || tool.name.toLowerCase().includes(toolQuery);
  const railTools = tools.filter((tool) => !tool.hidden && onSideRail(tool));
  const pinnedToolItems = railTools.filter((tool) => tool.pinned && toolMatches(tool));
  const looseTools = railTools.filter((tool) => !tool.pinned && toolMatches(tool));
  function openToolMenu(tool: ToolSpec, x: number, y: number) {
    setToolMenu({ tool, x, y });
  }

  function openToolTile(tool: ToolSpec) {
    if (tileOpensDesktop(tool.id)) {
      const app = desktopAppForTile(tool.id);
      void window.hermesDesk.openDesktopApp(app).then((result) => {
        noticeToast(result.detail);
      }).catch(() => {
        noticeToast(`${tool.name} could not be opened.`);
      });
      return;
    }
    setCursorCloud(false);
    setMode("tool");
    setToolId(tool.id);
  }

  function noticeToast(message: string, ms = 4000) {
    const text = message.trim();
    if (!text || /cancell?ed\.?$/i.test(text)) return;
    setLaunchToast(text);
    window.setTimeout(() => setLaunchToast((current) => current === text ? "" : current), ms);
  }

  function openCursorApp() {
    void window.hermesDesk.openDesktopApp("cursor").then((result) => {
      noticeToast(result.detail);
    }).catch(() => {
      noticeToast("Cursor could not be opened.");
    });
  }

  async function send(textOverride?: string) {
    if (!bot) return;
    const text = (textOverride ?? draft).trim();
    const files = textOverride ? [] : attachments;
    if (!text && files.length === 0) return;
    if (working) {
      if (!textOverride) return;
      await window.hermesDesk.stopChat(bot.slug);
    }
    const parent = parentId;
    setDraft("");
    setAttachments([]);
    setParentId(null);
    replyToken.current += 1;
    setReply({ token: replyToken.current, text: "", final: false });
    void window.hermesDesk.setDraft(bot.slug, "");
    setWorking(true);
    setStreaming("");
    setStatusLine("");
    setWorkStart(null);
    chatScroll.pin();
    const requestId = crypto.randomUUID();
    requestRef.current = requestId;
    setMessages((current) => [...current, {
      id: requestId,
      role: "user",
      text: text || "(attachment)",
      createdAt: new Date().toISOString(),
      parentId: parent,
      attachments: files,
      reactions: [],
    }]);
    try {
      await window.hermesDesk.startChat({ requestId, slug: bot.slug, text, parentId: parent, attachments: files });
    } catch (error) {
      setWorking(false);
      setLoadError(error instanceof Error ? error.message : "The message was not sent.");
    }
  }

  sendRef.current = send;
  const voice = useVoice({
    microphone: settings.microphone,
    engine: settings.speechEngine,
    voice: settings.speechVoice,
    rate: settings.speechRate,
    onText: (text, mode) => {
      if (mode === "conversation") {
        void sendRef.current(text);
        return;
      }
      setDraft((current) => {
        const next = `${current} ${text}`.trim();
        const slug = selectedRef.current;
        if (slug) void window.hermesDesk.setDraft(slug, next);
        return next;
      });
    },
  });
  const halo = haloState({ listening: voice.phase === "listening", speaking: voice.speaking, working, streaming });
  const feedReply = voice.feedReply;
  const voiceConversation = voice.conversation;
  useEffect(() => {
    feedReply(reply.text, reply.final, repliesSpoken(settings, selected ?? "", voiceConversation), reply.token);
  }, [reply, settings, selected, voiceConversation, feedReply]);

  function togglePin(item: BotSummary) {
    void window.hermesDesk.updateSettings({
      pinned: item.pinned ? settings.pinned.filter((slug) => slug !== item.slug) : [...settings.pinned, item.slug],
    }).then(refreshBots);
  }
  function hideRailBot(item: BotSummary) {
    if (item.slug === "my-bot") return;
    const hidden = settings.hidden.includes(item.slug) ? settings.hidden : [...settings.hidden, item.slug];
    hiddenRef.current = new Set(hidden);
    void window.hermesDesk.updateSettings({ hidden }).then(() => {
      if (selectedRef.current === item.slug) {
        const leftover = botsRef.current.filter((bot) => !hiddenRef.current.has(bot.slug) && bot.slug !== item.slug);
        const home = leftover.find((bot) => bot.slug === "my-bot") ?? leftover[0];
        if (home) setSelected(home.slug);
      }
      return refreshBots();
    });
  }
  function hideRailTool(tool: ToolSpec) {
    if (toolId === tool.id) {
      setMode("hermes");
      setToolId(null);
    }
    if (isDashboardTool(tool.id)) {
      void window.hermesDesk.saveTool({ id: tool.id, pinned: false });
      return;
    }
    void window.hermesDesk.removeTool(tool.id);
  }
  function dropTool(targetId: string) {
    if (!dragTool || dragTool === targetId) return;
    const ids = settings.tools.map((tool) => tool.id);
    const from = ids.indexOf(dragTool);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, dragTool);
    setDragTool(null);
    void window.hermesDesk.reorderTools(ids);
  }
  async function confirmClear(target: BotSummary) {
    setClearBot(null);
    setBotMenu(null);
    const gen = ++threadGen.current;
    if (selectedRef.current === target.slug) {
      requestRef.current = "";
      setWorking(false);
      setStreaming("");
      setParentId(null);
      setStatusLine("");
      setWorkStart(null);
      setMessages([]);
    }
    setPendingApproval((current) => current && current.id.startsWith(`${target.slug}:`) ? null : current);
    const rows = await window.hermesDesk.clearChat(target.slug);
    if (threadGen.current !== gen) return;
    if (selectedRef.current === target.slug) setMessages(rows);
    await refreshBots();
  }
  function shareLatest() {
    const text = conversationText(messages);
    if (!text) {
      noticeToast("There is nothing to copy.", 3200);
      return;
    }
    const share = window.hermesDesk.shareChat;
    if (typeof share !== "function") {
      noticeToast("The conversation could not be copied.");
      return;
    }
    void share(text).then((result) => {
      noticeToast(result.message);
    }).catch((error: Error) => {
      noticeToast(error.message || "The conversation could not be copied.");
    });
  }
  return (
    <div
      className={compact ? "shell compact" : "shell"}
      style={{
        "--sidebar-width": `${shellWidths.left}px`,
        "--info-width": `${shellWidths.right}px`,
      } as CSSProperties}
    >
      <aside className="sidebar" aria-label="Bots">
        <div className="sidebar-top">
          <DeskNavButtons
            canBack={historyTick >= 0 && canGoBack(historyRef.current)}
            canForward={historyTick >= 0 && canGoForward(historyRef.current)}
            onBack={goDeskBack}
            onForward={goDeskForward}
          />
          <button
            className="rail-collapse"
            type="button"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            title={compact ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCompact((value) => !value)}
          ><PanelIcon /></button>
          <button className="search-launch" aria-label="Search" aria-expanded={switcher} onClick={() => setSwitcher((open) => !open)}><SearchIcon /></button>
          <button className="new-bot" aria-label="Add" aria-expanded={addMenu} onClick={() => setAddMenu((open) => !open)}><PlusIcon /></button>
          {addMenu && (
            <>
            <button type="button" className="menu-dismiss" aria-label="Close add menu" onMouseDown={(event) => { event.preventDefault(); setAddMenu(false); }} />
            <div className="menu" style={{ top: 52, bottom: "auto" }} role="menu">
              <button onClick={() => { setAddMenu(false); setCreating(true); }}>New Hermes bot</button>
              <button onClick={() => { setAddMenu(false); setGroupDraft(true); }}>New group</button>
              <button onClick={() => { setAddMenu(false); setToolEditor("new"); }}>Add tool</button>
              <button onClick={() => {
                setAddMenu(false);
                void window.hermesDesk.importTemplate().then((result) => {
                  noticeToast(result.message);
                  void refreshBots();
                }).catch((error: Error) => noticeToast(error.message));
              }}>Import bot</button>
            </div>
            </>
          )}
        </div>
        {(filterOpen || filter) && (
          <div className="filter-wrap">
            <input className="filter-field" placeholder="Filter bots" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter bots" onBlur={() => { if (!filter) setFilterOpen(false); }} />
          </div>
        )}
        <div className="sidebar-scroll">
          {loadError && <div className="error-list">{loadError}</div>}
          {settings.elevationWorkspaceEnabled && (
            <section className="rail-section workspace-section" aria-label="Workspaces">
              <h2 className="section-label rail-label">Workspaces</h2>
              <button
                type="button"
                className={mode === "elevation" ? "workspace-row on" : "workspace-row"}
                title="Elevation HFC"
                onClick={() => {
                  setMode("elevation");
                  setElevationHomeNonce((value) => value + 1);
                }}
              >
                <span className="workspace-mark" aria-hidden="true">E</span>
                <span className="workspace-copy">
                  <strong>Elevation HFC</strong>
                  <span>Advisor workspace · Synced</span>
                </span>
                <span className="workspace-badge">New</span>
              </button>
            </section>
          )}
          {orchestrator && (
            <button className={mode === "hermes" && selected === "my-bot" ? "orch-row on" : "orch-row"} title={orchestrator.displayName} onClick={() => { setMode("hermes"); setSelected("my-bot"); }} onContextMenu={(event) => { event.preventDefault(); setBotMenu({ bot: orchestrator, x: event.clientX, y: event.clientY, row: false }); }}>
              <BotFace bot={orchestrator} size={46} state={halo} />
              <span className="orch-copy">
                <strong>{orchestrator.displayName}</strong>
                <span className="rail-status" role="status" aria-live="polite" data-state={halo}>{HALO_LABEL[halo]}</span>
              </span>
            </button>
          )}
          <section className="rail-section" aria-label="Bots">
            <h2 className="section-label rail-label">Bots</h2>
            {!rail.length && !loadError && (
              <div className="empty">No Hermes profiles were found in {settings.hermesHome}. Elevate OS did not invent any bots.</div>
            )}
            {[...pinned, ...loose].map((item) => (
              <BotRow key={item.slug} bot={item} timezone={settings.timezone} state={mode === "hermes" && item.slug === selected ? halo : "idle"} active={mode === "hermes" && item.slug === selected} onSelect={(slug) => { setMode("hermes"); setSelected(slug); }} onContext={(x, y) => setBotMenu({ bot: item, x, y, row: true })} />
            ))}
            {folders.map(({ section, members }) => (
              <div key={section.id} className="rail-folder">
                <h3 className="section-label rail-folder-label">{section.name}</h3>
                {members.map((item) => (
                  <BotRow key={item.slug} bot={item} timezone={settings.timezone} state={mode === "hermes" && item.slug === selected ? halo : "idle"} active={mode === "hermes" && item.slug === selected} onSelect={(slug) => { setMode("hermes"); setSelected(slug); }} onContext={(x, y) => setBotMenu({ bot: item, x, y, row: true })} />
                ))}
              </div>
            ))}
          </section>
          {groups.length > 0 && (
            <section className="rail-section" aria-label="Groups">
              <h2 className="section-label rail-label">Groups</h2>
              {groups.map((group) => (
                <div key={group.id} className={mode === "hermes" && selected === `group-${group.id}` ? "bot-row group-row active" : "bot-row group-row"}>
                  <button className="bot-open" title={group.name} onClick={() => { setMode("hermes"); setSelected(`group-${group.id}`); }}>
                    {/* .bot-open is a two-column grid (avatar, text). Without the avatar the name was squeezed into the 32px column. */}
                    <AvatarFace value="" name={group.name} />
                    <span className="bot-copy">
                      <span className="bot-name">{group.name}</span>
                      <span className="bot-preview">{group.members.length === 1 ? "1 bot" : `${group.members.length} bots`}</span>
                    </span>
                  </button>
                  <button className="text-btn danger" type="button" aria-label={`Delete group ${group.name}`} onClick={() => {
                    void window.hermesDesk.deleteGroup(group.id).then(() => refreshBots());
                  }}>Delete</button>
                </div>
              ))}
            </section>
          )}
          <section className="rail-section" aria-label="Tools">
            <h2 className="section-label rail-label">Tools</h2>
            {/* Same handlers as the old tile grid: openToolTile, openToolMenu, drag to reorder. Pinned tools come first. */}
            {[...pinnedToolItems, ...looseTools].map((tool) => (
              <div
                key={tool.id}
                className={mode === "tool" && tool.id === toolId ? "tool-row active" : "tool-row"}
                draggable
                onDragStart={() => setDragTool(tool.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => dropTool(tool.id)}
                onContextMenu={(event) => { event.preventDefault(); openToolMenu(tool, event.clientX, event.clientY); }}
              >
                <button className="tool-open" title={tool.name} onClick={() => openToolTile(tool)}>
                  <ToolFace tool={tool} small />
                  <span className="tool-name">{tool.name}</span>
                </button>
                <button className="row-gear" aria-label={`Tool actions for ${tool.name}`} onClick={(event) => { event.stopPropagation(); openToolMenu(tool, event.clientX, event.clientY); }}><GearIcon size={14} /></button>
              </div>
            ))}
            {!toolQuery && (
              <div className="tool-row add-tool">
                <button className="tool-open" title="Add tool" onClick={() => setToolEditor("new")}>
                  <span className="avatar sm" aria-hidden="true">+</span>
                  <span className="tool-name">Add tool</span>
                </button>
              </div>
            )}
          </section>
        </div>
        <LeftRailFooter
          account={account}
          accountName={accountName}
          accountOpen={accountOpen}
          onToggleAccount={() => setAccountOpen((open) => !open)}
          onCloseAccount={() => setAccountOpen(false)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
      </aside>
      <SplitPaneDivider
        side="left"
        onResize={(delta) => setRailState((current) => applyLeftRailDrag(current, delta))}
        onReset={() => setRailState({ width: LEFT_RAIL_DEFAULT_PX, collapsed: false })}
      />
      <main className="chat">
        <BackToTop />
        {launchToast && (
          <button type="button" className="launch-toast" role="status" aria-label="Dismiss notice" onClick={() => setLaunchToast("")}>{launchToast}</button>
        )}
        {pendingApproval && (
          <div className="error-card approve-banner" role="alert">
            <strong>Approve {pendingApproval.title}</strong>
            <p>{pendingApproval.detail}</p>
            <div className="row-actions">
              <button className="text-btn primary" onClick={() => void window.hermesDesk.answerApproval(pendingApproval.id, "once").then(() => setPendingApproval(null))}>Approve</button>
              <button className="text-btn danger" onClick={() => void window.hermesDesk.answerApproval(pendingApproval.id, "deny").then(() => setPendingApproval(null))}>Deny</button>
            </div>
          </div>
        )}
        {mode === "elevation" ? (
          <ElevationWorkspace
            active
            settingsOpen={settingsOpen}
            homeNonce={elevationHomeNonce}
            config={cleanElevationWorkspaceConfig(settings.elevation)}
            onOpenSettings={() => { window.location.hash = "#/settings"; }}
            navRestore={navRestore}
            navRestoreNonce={navRestoreNonce}
            onNavChange={setElevationNav}
          />
        ) : mode === "tool" && activeTool?.id === "ollama" ? (
          <OllamaPane />
        ) : mode === "tool" && activeTool?.id === "cursor" && cursorCloud ? (
          <CursorPane />
        ) : mode === "tool" && activeTool ? (
          <>
            <div className="chat-top">
              <span />
              <div className="float-pill">
                <button className="icon-btn" aria-label="Back" onClick={() => void window.hermesDesk.commandTool(activeTool.id, "back")}><BackIcon /></button>
                <button className="icon-btn" aria-label="Forward" onClick={() => void window.hermesDesk.commandTool(activeTool.id, "forward")}><ForwardIcon /></button>
                <button className="icon-btn" aria-label="Reload" onClick={() => void window.hermesDesk.commandTool(activeTool.id, "reload")}><ReloadIcon /></button>
                <button className="icon-btn" aria-label="Home" onClick={() => void window.hermesDesk.commandTool(activeTool.id, "home")}><HomeIcon /></button>
                <ToolFace tool={activeTool} small />
                <strong>{activeTool.name}</strong>
                <button className="icon-btn" aria-label="Open in browser" onClick={() => void window.hermesDesk.commandTool(activeTool.id, "external")}><ExternalIcon /></button>
              </div>
            </div>
            <div className="tool-stage" ref={stageRef} />
          </>
        ) : groups.find((group) => selected === `group-${group.id}`) ? (
          <GroupThread group={groups.find((group) => selected === `group-${group.id}`)!} bots={bots} onDeleted={() => { void refreshBots(); }} />
        ) : bot ? (
          <>
            <ChatHeader
              title={bot.displayName}
              bots={bots}
              messages={messages}
              alertsOn={settings.notifications}
              icon={settings.headerIcon === "bell" || settings.headerIcon === "mic" ? settings.headerIcon : "logo"}
              onMarkAllRead={() => { void window.hermesDesk.markAllRead().then(refreshBots); }}
              sidebarOpen={rightOpen}
              onHome={() => {
                setMode("hermes");
                setPagesOpen(false);
                setOpenPage(null);
                setParentId(null);
                const visible = bots.filter((item) => botOnRail(item));
                const home = visible.find((item) => item.slug === settings.lastProfile) ?? visible.find((item) => item.pinned) ?? visible[0];
                if (home) setSelected(home.slug);
                if (window.location.hash) window.location.hash = "";
              }}
              onToggleSidebar={() => setRightOpen((open) => !open)}
              onOpenBot={(slug) => { setMode("hermes"); setSelected(slug); }}
              onOpenMessage={(id) => document.getElementById(`message-${id}`)?.scrollIntoView({ block: "center" })}
              onOpenSettings={() => { window.location.hash = "#/settings"; }}
              onShare={shareLatest}
              onOpenPages={() => { setPagesOpen(true); setRightOpen(false); }}
              pagesOpen={pagesOpen}
              haloColor={botColor(bot.slug, bot.color)}
              haloState={halo}
              subtitle={[bot.title, bot.slug === "mail" ? "" : chatRouteLabel(chosen, settings, bot)].filter(Boolean).join(" · ")}
              actions={bot.slug !== "mail" ? (
                <>
                  <PhoneToolsChip slug={bot.slug} brainKey={`${chosen.mode}:${chosen.provider}`} waiting={(texts.list?.pending.length ?? 0) + (texts.list?.legacyDrafts.length ?? 0)} onOpen={texts.available ? () => setTextsOpen(true) : undefined} />
                  <ModelPicker
                    choice={chosen}
                    open={pickerOpen}
                    onOpenChange={setPickerOpen}
                    onChange={(next) => { void window.hermesDesk.updateSettings({ chatModels: { [bot.slug]: next } }); }}
                  />
                </>
              ) : undefined}
            />
            {bot.slug !== "my-bot" && !gateway.reachable && (
              <div className="banner">{gateway.detail || (gateway.connecting ? "Connecting to Hermes…" : "The Hermes gateway is not running.")}</div>
            )}
            <div className={pagesOpen ? "page-split" : "chat-flow"}>
            {pagesOpen && (
              <PageWorkspace
                page={openPage && openPage.slug === bot.slug ? openPage : null}
                pages={botPages}
                author={bot.displayName}
                shareUrl={openPage && pageShareBase ? `${pageShareBase}/p/${openPage.id}` : undefined}
                onOpen={(id) => {
                  if (!id) { setOpenPage(null); return; }
                  void window.hermesDesk.page(id).then(setOpenPage);
                }}
                onPage={setOpenPage}
                onClose={() => { setOpenPage(null); setPagesOpen(false); }}
              />
            )}
            <div className={pagesOpen ? "page-chat" : "chat-flow"}>
            <div className="messages-wrap">
            <div className="messages" ref={chatScroll.ref} style={{ "--bot": botColor(bot.slug, bot.color) } as CSSProperties}>
              {!messages.length && !streaming && (
                <div className="chat-hero">
                  <Halo size={200} color={botColor(bot.slug, bot.color)} state={halo} />
                  <h2>{greeting(new Date().getHours())}{firstName(account.displayName || accountName) ? `, ${firstName(account.displayName || accountName)}` : ""}</h2>
                  <p>{bot.slug === "my-bot" ? "Ask Elevate OS to search, code, or check a tool. Risky steps wait for Approve." : `${bot.displayName} is ready. Ask anything, or pick a start.`}</p>
                  <div className="hero-starts" role="group" aria-label="Starters">
                    {STARTERS.map((text) => (
                      <button key={text} type="button" className="hero-chip" onClick={() => {
                        setDraft(text);
                        void window.hermesDesk.setDraft(bot.slug, text);
                        document.querySelector<HTMLTextAreaElement>('.composer textarea[aria-label="Message"]')?.focus();
                      }}>{text}</button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((message, index) => (
                <article id={`message-${message.id}`} key={message.id} className={`msg ${message.role}${message.notice ? " notice" : ""}${message.fallback ? " fallback" : ""}${index > 0 && messages[index - 1].role === message.role ? " tight" : ""}`}>
                  {message.role === "tool" && message.step && imagineCard(message.step.result) && (
                    <ImagineProgress result={message.step.result} preview={settings.imagination?.shareMedia === true} />
                  )}
                  {message.role === "tool" && message.step && !imagineCard(message.step.result) && (
                    <div className="timeline-card">
                      <strong>{message.step.tool}</strong>
                      <p>{message.step.input}</p>
                      <p>{timelineCardResult(message.step)}</p>
                    </div>
                  )}
                  {message.role === "tool" && !message.step && <div className="banner">Tool · {message.text}</div>}
                  {message.role === "approval" && (
                    <div className="banner">
                      <strong>Approval</strong>
                      <p>{message.text}</p>
                      {settings.autoReview && <p className="meta">Auto-review: {settings.autoReview}</p>}
                      {message.approvalState === "pending" ? (
                        <div className="row-actions">
                          <button className="text-btn primary" onClick={() => void window.hermesDesk.answerApproval(message.id, "once").then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, approvalState: "once" } : item)))}>Once</button>
                          <button className="text-btn danger" onClick={() => void window.hermesDesk.answerApproval(message.id, "deny").then(() => setMessages((current) => current.map((item) => item.id === message.id ? { ...item, approvalState: "deny" } : item)))}>Deny</button>
                        </div>
                      ) : (
                        <p className="meta">{message.approvalState === "once" ? "Allowed once" : "Denied"}</p>
                      )}
                    </div>
                  )}
                  {message.role === "error" && signInProvider(message.text) ? (
                    <SignInNotice text={message.text} />
                  ) : (message.role === "error" || ((message.role === "assistant" || message.role === "status") && isParameterError(message.text) && !message.text.includes(" "))) && (
                    <div className="error-card" role="alert">
                      <strong>Hermes could not answer</strong>
                      <p>{isParameterError(message.text) && !message.text.includes(" ") ? "The model rejected a parameter in the request." : message.text}</p>
                      <button type="button" className="text-btn primary" onClick={() => {
                        const prior = messages.find((item) => item.id === message.parentId);
                        if (prior?.text && prior.text !== "(attachment)") void send(prior.text);
                        else if (working) void window.hermesDesk.stopChat(bot.slug);
                      }}>Retry</button>
                    </div>
                  )}
                  {message.role !== "tool" && message.role !== "approval" && message.role !== "error" && !message.clarify && !(message.role !== "user" && isParameterError(message.text) && !message.text.includes(" ")) && (
                    <div className={message.role === "user" ? "you-row" : undefined}>
                    <div className="bubble">
                      {message.role === "assistant" ? <MarkdownView text={message.text} /> : <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{message.text}</p>}
                      {message.attachments.map((file) => (
                        <div key={file.path} className="file-card">
                          <div className="meta">{file.name}</div>
                          {previews[file.path] && <img className="attach" alt="" src={previews[file.path]} />}
                          <button className="text-btn" type="button" onClick={() => { void window.hermesDesk.openFile(bot.slug, file.path); }}>Open</button>
                        </div>
                      ))}
                    </div>
                    {message.role === "user" && <AvatarFace value={account.avatar} name={account.displayName || accountName} small />}
                    </div>
                  )}
                  {message.page && (
                    <PageCard
                      title={message.page.title}
                      onOpen={() => {
                        void window.hermesDesk.page(message.page!.id).then((page) => {
                          setOpenPage(page);
                          setPagesOpen(true);
                          setRightOpen(false);
                        });
                      }}
                    />
                  )}
                  {message.bot && (
                    <div className="page-card bot-card" role="group" aria-label={`New bot ${message.bot.displayName}`}>
                      <span className="page-kicker">New bot</span>
                      <strong>{message.bot.displayName}</strong>
                      <button
                        className="text-btn primary"
                        type="button"
                        onClick={() => {
                          const target = message.bot!.slug;
                          void refreshBots().then(() => { setMode("hermes"); setSelected(target); });
                        }}
                      >Open bot</button>
                    </div>
                  )}
                  {message.draft && <DraftCard slug={bot.slug} message={message} onDone={() => { void window.hermesDesk.messages(bot.slug).then(setMessages); }} />}
                  {message.secretForm?.state === "open" && <SecretCard slug={bot.slug} message={message} onDone={() => { void window.hermesDesk.messages(bot.slug).then(setMessages); }} />}
                  {(message.question || message.clarify) && <QuestionCard slug={bot.slug} message={message} onPick={(option) => { void send(option); }} />}
                  {message.role === "assistant" && <WorkedStamp worked={message.worked} />}
                  {message.role === "assistant" && (message.model || message.modelReason) && (
                    <p className="model-stamp">{[message.model, message.modelReason].filter(Boolean).join(" · ")}</p>
                  )}
                  {message.role !== "tool" && message.role !== "approval" && message.role !== "error" && (
                    <div className="stamp">{timeLabel(message.createdAt, settings.timezone)} <button className="text-btn" onClick={() => setParentId(message.id)}>Reply</button></div>
                  )}
                  {(message.role === "user" || message.role === "assistant") && (
                    <div className="reactions">
                      {REACTIONS.map((emoji) => (
                        <button key={emoji} className={message.reactions.includes(emoji) ? "on" : ""} onClick={() => void window.hermesDesk.setReaction(bot.slug, message.id, emoji).then(setMessages)}>{emoji}</button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
              {streaming && <article className="msg assistant"><div className="bubble"><MarkdownView text={streaming} /></div></article>}
              {working && <LiveStatus text={statusLine} startedAt={workStart} color={botColor(bot.slug, bot.color)} />}
            </div>
            <JumpToLatest visible={chatScroll.away} fresh={chatScroll.fresh} onJump={chatScroll.jump} />
            </div>
            <div className="composer-wrap">
              {parentId && <div className="thread-chip">Replying in thread <button className="text-btn" onClick={() => setParentId(null)}>Clear</button></div>}
              {bot.slug === "my-bot" && cursorLive && (
                <div className="thread-chip">
                  Cursor · {cursorLive.agent.name} · {cursorLive.agent.status}
                  {cursorLive.prUrl && <button className="text-btn" onClick={() => void window.hermesDesk.openExternal(cursorLive.prUrl)}>Pull request</button>}
                  <button className="text-btn" disabled={!draft.trim()} onClick={() => {
                    const text = draft.trim();
                    if (!text) return;
                    setDraft("");
                    void window.hermesDesk.setDraft(bot.slug, "");
                    void window.hermesDesk.cursorFollow(cursorLive.agent.id, text).catch((error: Error) => setLoadError(error.message));
                  }}>Send to Cursor</button>
                </div>
              )}
              {attachments.map((file) => <span key={file.path} className="file-chip">{file.name}</span>)}
              {voice.note && <div className="voice-alert" role="alert">{voice.note}</div>}
              {voice.progress && <div className="voice-live" role="status">{voice.progress}</div>}
              {(voice.phase === "listening" || voice.phase === "transcribing") && (
                <div className="voice-live" role="status" aria-label="Live voice">
                  <span>{voice.conversation ? "Live voice · on this computer · " : ""}{voice.phase === "listening" ? "Listening" : "Transcribing"}</span>
                  <span className="meter" aria-label="Microphone level"><i style={{ width: `${Math.round(voice.level * 100)}%` }} /></span>
                  <button type="button" onClick={voice.toggleMic}>Stop</button>
                </div>
              )}
              {voice.speaking && voice.phase === "idle" && (
                <div className="voice-live" role="status" aria-label="Live voice">
                  <span>{voice.conversation ? "Live voice · on this computer · Speaking" : "Speaking"}</span>
                  <button type="button" onClick={voice.stopSpeaking}>Stop speaking</button>
                </div>
              )}
              {voice.conversation && voice.phase === "idle" && !voice.speaking && (
                <div className="voice-live" role="status" aria-label="Live voice">
                  <span>Live voice · on this computer</span>
                  <button type="button" onClick={voice.toggleConversation}>Stop</button>
                </div>
              )}
              <div className="composer">
                <button className="icon-btn" aria-label="Attach a file" disabled={bot.protected} onClick={() => void window.hermesDesk.pickFiles().then(async (picked) => {
                  if (picked.error) setLoadError(picked.error);
                  const files = picked.files ?? [];
                  setAttachments((current) => [...current, ...files.map(({ name, path }) => ({ name, path }))]);
                  const next = { ...previews };
                  for (const file of files) {
                    const preview = await window.hermesDesk.previewFile(file.path);
                    if (preview) next[file.path] = preview;
                  }
                  setPreviews(next);
                }).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "That file could not be attached."))}><PlusIcon /></button>
                <textarea
                  aria-label="Message"
                  disabled={bot.protected}
                  placeholder={bot.protected ? "This mail profile is read-only." : (pagesOpen && openPage ? `Message about ${openPage.title}` : `Message ${bot.displayName}`)}
                  value={draft}
                  rows={1}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    void window.hermesDesk.setDraft(bot.slug, event.target.value);
                  }}
                  onKeyDown={(event) => {
                    const command = event.ctrlKey || event.metaKey;
                    if (event.key === "Enter" && (settings.sendWithCtrlEnter ? command : !event.shiftKey && !command)) {
                      event.preventDefault();
                      void send();
                    }
                    if (command && event.key.toLowerCase() === "d") { event.preventDefault(); voice.toggleMic(); }
                  }}
                />
                {bot.slug !== "mail" && (
                  <UsageMeter slug={bot.slug} timezone={settings.timezone} refreshKey={meterTick} brainKey={`${chosen.mode}:${chosen.provider}`} />
                )}
                <button className="icon-btn" aria-label="Microphone" disabled={bot.protected} aria-pressed={voice.phase === "listening"} title="Tap to talk, tap again to stop" onClick={voice.toggleMic}><MicIcon /></button>
                <button className="icon-btn" aria-label="Voice conversation" disabled={bot.protected} aria-pressed={voice.conversation} title="Listen, send, and speak the reply" onClick={voice.toggleConversation}><WaveIcon /></button>
                {working
                  ? <button className="send-btn" aria-label="Stop" onClick={() => void window.hermesDesk.stopChat(bot.slug)}><StopIcon /></button>
                  : <button className="send-btn" aria-label="Send" disabled={bot.protected || (!draft.trim() && attachments.length === 0)} onClick={() => void send()}><SendIcon /></button>}
              </div>
            </div>
            </div>
            </div>
          </>
        ) : (
          <div className="empty">Choose a Hermes profile, or create one when Hermes is available.</div>
        )}
      </main>
      {textsOpen && texts.available && (
        <TextsPanel list={texts.list} available={texts.available} botName={bot?.displayName ?? "Your bot"} onClose={() => setTextsOpen(false)} onRefresh={() => void texts.refresh()} />
      )}
      {mode === "hermes" && bot && !pagesOpen && !textsOpen && rightOpen && !compact && (
        <SplitPaneDivider
          side="right"
          onResize={(delta) => setRightRailWidth((current) => clampRightRailWidth(current + delta))}
          onReset={() => setRightRailWidth(RIGHT_RAIL_DEFAULT_PX)}
        />
      )}
      {mode === "hermes" && bot && !pagesOpen && !textsOpen && bot.slug === "my-bot" && (
        <MyBotRightRail
          order={railOrderLocal}
          onOrder={setRailOrderLocal}
          rightOpen={rightOpen}
          onClose={() => setRightOpen(false)}
          onPersistOrder={(next) => void window.hermesDesk.updateSettings({ window: { ...settings.window, rightRailOrder: next } })}
          onOpenBot={(slug) => { setMode("hermes"); setSelected(slug); }}
        />
      )}
      {mode === "hermes" && bot && !pagesOpen && !textsOpen && bot.slug !== "my-bot" && (
        <InfoPane
          className={rightOpen ? "" : "closed"}
          bot={bot}
          settings={settings}
          messages={messages}
          otherBots={bots.filter((item) => item.slug !== bot.slug).flatMap((item) => [item.slug, item.displayName])}
          tab={tab}
          onTab={setTab}
          onClose={() => setRightOpen(false)}
          onChanged={() => void refreshBots()}
          onOpenPage={(page) => { setOpenPage(page); setPagesOpen(true); setRightOpen(false); }}
        />
      )}
      {mode === "tool" && activeTool && (
        <ToolInfoPane
          className={rightOpen ? "" : "closed"}
          tool={activeTool}
          onClose={() => setRightOpen(false)}
          onSaved={(tool) => { setMode("tool"); setToolId(tool.id); }}
          onEditingChange={setEditTool}
        />
      )}
      {switcher && (
        <Switcher
          bots={bots.filter((item) => botOnRail(item))}
          tools={tools.filter((tool) => !tool.hidden && onSideRail(tool))}
          offset={compact ? "var(--sidebar-compact)" : "var(--sidebar-width)"}
          onClose={() => setSwitcher(false)}
          onPickBot={(slug) => { setMode("hermes"); setSelected(slug); setSwitcher(false); }}
          onPickTool={(id) => { setCursorCloud(false); setMode("tool"); setToolId(id); setSwitcher(false); }}
        />
      )}
      {creating && <NewBot onClose={() => setCreating(false)} onCreated={async (slug) => { setCreating(false); await refreshBots(); setMode("hermes"); setSelected(slug); }} />}
      {groupDraft && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="New group">
          <div className="modal">
            <h2>New group</h2>
            <p>Each bot in the group answers in this chat. A failure stays as that bot’s error.</p>
            <label className="field"><span>Name</span><input aria-label="Group name" value={groupName} onChange={(event) => setGroupName(event.target.value)} /></label>
            <div className="set-card">
              {bots.filter((item) => botOnRail(item)).map((item) => (
                <label key={item.slug} className="check-row">
                  <input type="checkbox" checked={groupMembers.includes(item.slug)} onChange={(event) => {
                    setGroupMembers((current) => event.target.checked ? [...current, item.slug] : current.filter((slug) => slug !== item.slug));
                  }} />
                  <span>{item.displayName}</span>
                </label>
              ))}
            </div>
            <div className="row-actions">
              <button className="text-btn primary" type="button" onClick={() => {
                void window.hermesDesk.addGroup(groupName, groupMembers).then(async (group) => {
                  setGroupDraft(false);
                  setGroupName("");
                  await refreshBots();
                  setMode("hermes");
                  setSelected(`group-${group.id}`);
                }).catch((error: Error) => noticeToast(error.message));
              }}>Create group</button>
              <button className="text-btn" type="button" onClick={() => setGroupDraft(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {toolEditor && (
        <ToolForm
          initial={toolEditor === "new" ? null : toolEditor}
          onClose={() => setToolEditor(null)}
          onSaved={(tool) => { setMode("tool"); setToolId(tool.id); }}
        />
      )}
      {toolMenu && (
        <ToolMenu
          tool={toolMenu.tool}
          x={toolMenu.x}
          y={toolMenu.y}
          onClose={() => setToolMenu(null)}
          onEdit={() => setToolEditor(toolMenu.tool)}
          onCloud={() => { setCursorCloud(true); setMode("tool"); setToolId("cursor"); }}
          onOpenApp={openCursorApp}
          onHide={() => hideRailTool(toolMenu.tool)}
        />
      )}
      {shortcutsOpen && <Shortcuts sendWithCtrlEnter={settings.sendWithCtrlEnter} onClose={() => setShortcutsOpen(false)} />}
      {botMenu && (
        <BotMenu
          bot={botMenu.bot}
          x={botMenu.x}
          y={botMenu.y}
          row={botMenu.row}
          onClose={() => setBotMenu(null)}
          onExport={() => {
            const slug = botMenu.bot.slug;
            setBotMenu(null);
            void window.hermesDesk.exportTemplate(slug).then((result) => noticeToast(result.message)).catch((error: Error) => noticeToast(error.message));
          }}
          onClear={() => { setClearBot(botMenu.bot); setBotMenu(null); }}
          onPin={() => { togglePin(botMenu.bot); setBotMenu(null); }}
          onHide={() => { hideRailBot(botMenu.bot); setBotMenu(null); }}
          onDelete={() => { setDeleteSlug(botMenu.bot.slug); setBotMenu(null); }}
        />
      )}
      {clearBot && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Clear chat">
          <div className="modal">
            <h2>Clear chat</h2>
            <p>Clear all messages with {clearBot.displayName}? This can't be undone.</p>
            <div className="row-actions clear-actions">
              <button className="text-btn" onClick={() => setClearBot(null)}>Cancel</button>
              <button className="text-btn danger fill" onClick={() => void confirmClear(clearBot)}>Clear</button>
            </div>
          </div>
        </div>
      )}
      {deleteSlug && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="About Hermes profile">
          <div className="modal">
            <h2>Profile stays in Hermes</h2>
            <p>{deleteSlug} is a Hermes profile with its own skills and cron jobs. You can hide it from the rail, or remove its folder directly in Hermes.</p>
            <button className="text-btn" onClick={() => setDeleteSlug(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

function BotRow({
  bot,
  timezone,
  active,
  state = "idle",
  onSelect,
  onContext,
}: {
  bot: BotSummary;
  timezone: string;
  active: boolean;
  state?: HaloState;
  onSelect: (slug: string) => void;
  onContext: (x: number, y: number) => void;
}) {
  return (
    <div style={{ position: "relative" }}>
      <button
        className={active ? `bot-row active${bot.unread ? " unread" : ""}` : `bot-row${bot.unread ? " unread" : ""}`}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(bot.slug)}
        onContextMenu={(event) => { event.preventDefault(); onContext(event.clientX, event.clientY); }}
      >
        <BotFace bot={bot} size={38} state={state}>{bot.unread > 0 && <span className="unread" aria-label={`${bot.unread} unread`} />}</BotFace>
        <span className="bot-copy">
          <span className="bot-line">
            <span className="bot-name">{bot.displayName}</span>
            {bot.previewAt && <span className="bot-time">{timeLabel(bot.previewAt, timezone)}</span>}
          </span>
          <span className="bot-preview">{plainText(bot.preview) || "No messages yet"}</span>
        </span>
      </button>
    </div>
  );
}

function BotMenu({
  bot,
  x,
  y,
  row,
  onClose,
  onClear,
  onPin,
  onHide,
  onDelete,
  onExport,
}: {
  bot: BotSummary;
  x: number;
  y: number;
  row: boolean;
  onClose: () => void;
  onClear: () => void;
  onPin: () => void;
  onHide: () => void;
  onDelete: () => void;
  onExport: () => void;
}) {
  useEffect(() => {
    const close = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".bot-menu")) return;
      onClose();
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [onClose]);
  const left = Math.max(8, Math.min(x, window.innerWidth - 236));
  const top = Math.max(8, Math.min(y, window.innerHeight - 220));
  return (
    <div className="menu bot-menu" role="menu" aria-label={`${bot.displayName} actions`} style={{ position: "fixed", left, top, bottom: "auto", zIndex: 50 }}>
      <button onClick={onClear}>Clear chat</button>
      {bot.slug !== "my-bot" && <button onClick={onExport}>Export setup</button>}
      {bot.slug !== "my-bot" && <button onClick={onPin}>{bot.pinned ? "Unpin" : "Pin"}</button>}
      {bot.slug !== "my-bot" && <button onClick={onHide}>Hide</button>}
      {row && <button onClick={onDelete}>About profile</button>}
    </div>
  );
}

function Shortcuts({ sendWithCtrlEnter, onClose }: { sendWithCtrlEnter: boolean; onClose: () => void }) {
  const rows = [
    ["Ctrl K", "Search bots and tools"],
    ["Ctrl Shift F", "Filter bots"],
    ["Ctrl N", "New bot"],
    ["Ctrl B", "Compact sidebar"],
    ["Ctrl I", "Focus the composer"],
    ["Ctrl Shift I", "Conversation details"],
    ["Ctrl Alt B", "Conversation details"],
    ["Ctrl ,", "Settings"],
    ["Ctrl /", "Keyboard shortcuts"],
    ["Ctrl 1–9", "Open a sidebar bot"],
    ["Alt Up / Down", "Previous or next bot"],
    [sendWithCtrlEnter ? "Ctrl Enter" : "Enter", "Send"],
    [sendWithCtrlEnter ? "Enter" : "Shift Enter", "New line"],
    ["Ctrl D", "Dictate into the composer"],
  ];
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <div className="modal">
        <h2>Keyboard shortcuts</h2>
        {rows.map(([keys, label]) => (
          <div key={keys} className="choice"><span className="kbd">{keys}</span> {label}</div>
        ))}
        <button className="text-btn" onClick={onClose}><CloseIcon /> Close</button>
      </div>
    </div>
  );
}

function Switcher({
  bots,
  tools,
  offset,
  onClose,
  onPickBot,
  onPickTool,
}: {
  bots: BotSummary[];
  tools: ToolSpec[];
  offset: string;
  onClose: () => void;
  onPickBot: (slug: string) => void;
  onPickTool: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const needle = query.trim().toLowerCase();
  const toolHits = tools.filter((tool) => `${tool.name} ${tool.url}`.toLowerCase().includes(needle));
  const botHits = bots.filter((bot) => `${bot.displayName} ${bot.slug}`.toLowerCase().includes(needle));
  const rows = [
    ...toolHits.map((tool) => ({ kind: "tool" as const, id: tool.id, label: tool.name, meta: tool.url.replace(/^https:\/\//, "") })),
    ...botHits.map((bot) => ({ kind: "bot" as const, id: bot.slug, label: bot.displayName, meta: bot.slug })),
  ];
  return (
    <div
      className="rail-flyout"
      role="dialog"
      aria-modal="true"
      aria-label="Switch bot or tool"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="rail-flyout-panel" style={{ left: offset }}>
        <input autoFocus placeholder="Switch bot or tool" aria-label="Switch bot or tool" value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); }} onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setIndex((value) => Math.min(value + 1, rows.length - 1)); }
          if (event.key === "ArrowUp") { event.preventDefault(); setIndex((value) => Math.max(value - 1, 0)); }
          if (event.key === "Enter" && rows[index]) {
            const row = rows[index];
            if (row.kind === "tool") onPickTool(row.id);
            else onPickBot(row.id);
          }
          if (event.key === "Escape") onClose();
        }} />
        <div className="skill-list" style={{ marginTop: 10 }}>
          {rows.map((row, itemIndex) => (
            <button key={`${row.kind}-${row.id}`} className={itemIndex === index ? "on" : ""} onClick={() => row.kind === "tool" ? onPickTool(row.id) : onPickBot(row.id)}>
              {row.label} <span className="meta">{row.meta}</span>
            </button>
          ))}
          {!rows.length && <div className="empty">No matching bot or tool.</div>}
        </div>
        <button className="text-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function NewBot({ onClose, onCreated }: { onClose: () => void; onCreated: (slug: string) => void }) {
  const [displayName, setDisplayName] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [avatar, setAvatar] = useState(AVATAR_CHOICES[0]);
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const auto = displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="New bot">
      <div className="modal">
        <h2>New bot</h2>
        <p>This creates a Hermes profile. It does not start a gateway, and it will not touch the mail profile.</p>
        <label className="field"><span>Name</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
        <label className="field"><span>Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="field"><span>Description</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="field"><span>Profile id</span><input value={slug} placeholder={auto || "front-desk"} onChange={(event) => setSlug(event.target.value)} /></label>
        <div className="avatar-pick">
          {AVATAR_CHOICES.map((item) => <button key={item} className={item === avatar ? "on" : ""} onClick={() => setAvatar(item)} type="button">{item}</button>)}
        </div>
        {error && <div className="error-list">{error}</div>}
        <div className="row-actions">
          <button className="text-btn primary" onClick={() => void window.hermesDesk.createBot({
            displayName: displayName.trim() || "New bot",
            title: title.trim(),
            description: description.trim(),
            avatar,
            slug: (slug || auto).trim(),
          }).then(onCreated).catch((reason: Error) => setError(reason.message))}>Create</button>
          <button className="text-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

type DeskNavSnapshot = {
  mode: "hermes" | "tool" | "elevation";
  selected: string | null;
  toolId: string | null;
  cursorCloud: boolean;
  settingsOpen: boolean;
  elevation: ElevationNavSnapshot;
  chatScroll: number;
};

function beep() {
  const audio = new AudioContext();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 880;
  gain.gain.value = 0.04;
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.12);
}
