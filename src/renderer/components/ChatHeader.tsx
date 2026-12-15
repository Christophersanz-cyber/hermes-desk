import { plainText } from "../../shared/plain-text";
import { useEffect, useState, type ReactNode } from "react";
import type { BotSummary, DeskMessage, HeaderIconChoice } from "../../shared/types";
import type { HaloState } from "../../shared/halo-state";
import { HeaderButtonIcon, HomeIcon, PageIcon, PanelIcon, SearchIcon } from "../icons";
import { Halo } from "./Halo";

export function ChatHeader({
  title,
  bots,
  messages,
  alertsOn,
  icon,
  sidebarOpen,
  onMarkAllRead,
  onHome,
  onToggleSidebar,
  onOpenBot,
  onOpenMessage,
  onOpenSettings,
  onShare,
  onOpenPages,
  pagesOpen,
  haloColor,
  haloState = "idle",
  subtitle,
  actions,
}: {
  title: string;
  bots: BotSummary[];
  messages: DeskMessage[];
  alertsOn: boolean;
  icon: HeaderIconChoice;
  sidebarOpen: boolean;
  onMarkAllRead: () => void;
  onHome: () => void;
  onToggleSidebar: () => void;
  onOpenBot: (slug: string) => void;
  onOpenMessage: (id: string) => void;
  onOpenSettings: () => void;
  onShare: () => void;
  onOpenPages?: () => void;
  pagesOpen?: boolean;
  /** The bot's colour. With it, the header shows the bot's halo beside the name. */
  haloColor?: string;
  haloState?: HaloState;
  /** "<role> · <brain>", e.g. "Chief of staff · Claude, your subscription". */
  subtitle?: string;
  /** The Texts ready pill and the model picker, moved here from the composer in 0.14. */
  actions?: ReactNode;
}) {
  const [panel, setPanel] = useState<null | "notifications" | "search" | "more">(null);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<BotSummary[]>([]);
  const [acked, setAcked] = useState<number | null>(null);
  const notices = bots.filter((bot) => bot.unread > 0);
  const listed = notices.length ? notices : opened;
  const needle = query.trim().toLowerCase();
  const messageHits = needle
    ? messages.filter((message) => message.role !== "tool" && message.role !== "approval" && message.text.toLowerCase().includes(needle)).slice(0, 8)
    : [];
  const botHits = needle
    ? bots.filter((bot) => `${bot.displayName} ${bot.slug}`.toLowerCase().includes(needle)).slice(0, 6)
    : [];

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        setPanel(null);
        return;
      }
      if (target.closest(".header-panel, .header-menu")) return;
      setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [panel]);

  useEffect(() => {
    if (acked !== null && notices.length === 0) setAcked(null);
  }, [acked, notices.length]);

  function acknowledge() {
    setAcked(notices.length);
    setOpened([]);
    onMarkAllRead();
  }

  function toggle(next: "notifications" | "search") {
    if (next === "search") setQuery("");
    if (next === "notifications" && panel !== "notifications") {
      setOpened(notices);
      setAcked(notices.length);
      onMarkAllRead();
    }
    setPanel((current) => current === next ? null : next);
  }

  const showBadge = notices.length > 0 && (acked === null || notices.length > acked);

  return (
    <div className="chat-top space-bar identity-bar">
      <div className="chat-identity-head">
        {haloColor && <Halo size={44} color={haloColor} state={haloState} className="header-halo" />}
        <div className="title-stack">
          <h1 className="space-title"><span className="space-name">{title}</span></h1>
          {subtitle && <p className="space-sub">{subtitle}</p>}
        </div>
      </div>
      <div className="space-side right header-menu">
        {actions && <div className="header-pills">{actions}</div>}
        <button className="icon-btn wide-only" type="button" aria-label="Home" onClick={() => { setPanel(null); onHome(); }}><HomeIcon /></button>
        {onOpenPages && <button className="icon-btn wide-only" type="button" aria-label="Pages" aria-pressed={pagesOpen === true} onClick={() => { setPanel(null); onOpenPages(); }}><PageIcon /></button>}
        {/* Narrow windows fold Home, Pages and Share into this menu so the name and pills keep their room. */}
        <button className="icon-btn narrow-only" type="button" aria-label="More actions" aria-expanded={panel === "more"} onClick={() => setPanel((current) => current === "more" ? null : "more")}>⋯</button>
        <button className="share-pill wide-only" type="button" aria-label="Share" onClick={onShare}>Share</button>
        <button className="icon-btn" type="button" aria-label="Notifications" aria-expanded={panel === "notifications"} onClick={() => toggle("notifications")}>
          <HeaderButtonIcon choice={icon} />
          {showBadge && <span className="badge" aria-label={`${notices.length} unread`} />}
        </button>
        <button className="icon-btn" type="button" aria-label="Search" aria-expanded={panel === "search"} onClick={() => toggle("search")}><SearchIcon /></button>
        <button className="icon-btn" type="button" aria-label="Toggle details pane" aria-pressed={sidebarOpen} onClick={onToggleSidebar}><PanelIcon /></button>
      </div>
      {panel && (
        <button
          type="button"
          className="header-dismiss"
          aria-label="Close header panel"
          onMouseDown={(event) => {
            event.preventDefault();
            setPanel(null);
          }}
        />
      )}
      {panel === "more" && (
        <div className="header-panel header-more" role="menu" aria-label="More actions">
          <button className="header-hit" type="button" role="menuitem" onClick={() => { setPanel(null); onHome(); }}><span>Home</span></button>
          {onOpenPages && <button className="header-hit" type="button" role="menuitem" onClick={() => { setPanel(null); onOpenPages(); }}><span>Pages</span></button>}
          <button className="header-hit" type="button" role="menuitem" onClick={() => { setPanel(null); onShare(); }}><span>Share this chat</span></button>
        </div>
      )}
      {panel === "notifications" && (
        <div className="header-panel" role="region" aria-label="Notifications">
          <div className="panel-head">
            <strong>Notifications</strong>
            <button className="text-btn mark-read" type="button" onClick={acknowledge}>Mark all read</button>
          </div>
          {!alertsOn && <p className="meta">Desktop alerts are off. <button className="text-btn" type="button" onClick={onOpenSettings}>Notification settings</button></p>}
          {listed.map((bot) => (
            <button key={bot.slug} className="header-hit" type="button" onClick={() => { setPanel(null); onOpenBot(bot.slug); }}>
              <span>{bot.displayName}</span>
              <span className="meta">{plainText(bot.preview) || "New reply"} · {bot.unread} unread</span>
            </button>
          ))}
          {!listed.length && <p className="meta">No notifications.</p>}
        </div>
      )}
      {panel === "search" && (
        <div className="header-panel" role="region" aria-label="Search">
          <input autoFocus aria-label="Search chats" placeholder="Search this chat and your bots" value={query} onChange={(event) => setQuery(event.target.value)} />
          {!needle && <p className="meta">Type to search this chat and your bots.</p>}
          {messageHits.map((message) => (
            <button key={message.id} className="header-hit" type="button" onClick={() => { setPanel(null); onOpenMessage(message.id); }}>
              <span>{message.text.slice(0, 80)}</span>
              <span className="meta">This chat</span>
            </button>
          ))}
          {botHits.map((bot) => (
            <button key={bot.slug} className="header-hit" type="button" onClick={() => { setPanel(null); onOpenBot(bot.slug); }}>
              <span>{bot.displayName}</span>
              <span className="meta">{bot.slug}</span>
            </button>
          ))}
          {needle && !messageHits.length && !botHits.length && <p className="meta">No matches.</p>}
        </div>
      )}
    </div>
  );
}
