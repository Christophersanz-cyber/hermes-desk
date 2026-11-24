import { useEffect, useState } from "react";
import type { BotSummary, DeskMessage } from "../../shared/types";
import { BellIcon, HomeIcon, PanelIcon, SearchIcon } from "../icons";

export function ChatHeader({
  title,
  bots,
  messages,
  alertsOn,
  sidebarOpen,
  onHome,
  onToggleSidebar,
  onOpenBot,
  onOpenMessage,
  onOpenSettings,
  onShare,
}: {
  title: string;
  bots: BotSummary[];
  messages: DeskMessage[];
  alertsOn: boolean;
  sidebarOpen: boolean;
  onHome: () => void;
  onToggleSidebar: () => void;
  onOpenBot: (slug: string) => void;
  onOpenMessage: (id: string) => void;
  onOpenSettings: () => void;
  onShare: () => void;
}) {
  const [panel, setPanel] = useState<null | "notifications" | "search">(null);
  const [query, setQuery] = useState("");
  const notices = bots.filter((bot) => bot.unread > 0);
  const needle = query.trim().toLowerCase();
  const messageHits = needle
    ? messages.filter((message) => message.role !== "tool" && message.role !== "approval" && message.text.toLowerCase().includes(needle)).slice(0, 8)
    : [];
  const botHits = needle
    ? bots.filter((bot) => `${bot.displayName} ${bot.slug}`.toLowerCase().includes(needle)).slice(0, 6)
    : [];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggle(next: "notifications" | "search") {
    setPanel((current) => current === next ? null : next);
    if (next === "search") setQuery("");
  }

  return (
    <div className="chat-top space-bar">
      <div className="space-side">
        <button className="icon-btn" type="button" aria-label="Home" onClick={() => { setPanel(null); onHome(); }}><HomeIcon /></button>
      </div>
      <h1 className="space-title">{title}</h1>
      <div className="space-side right">
        <button className="share-pill" type="button" aria-label="Share" onClick={onShare}>Share</button>
        <button className="icon-btn" type="button" aria-label="Notifications" aria-expanded={panel === "notifications"} onClick={() => toggle("notifications")}>
          <BellIcon />
          {notices.length > 0 && <span className="badge" aria-label={`${notices.length} unread`} />}
        </button>
        <button className="icon-btn" type="button" aria-label="Search" aria-expanded={panel === "search"} onClick={() => toggle("search")}><SearchIcon /></button>
        <button className="icon-btn" type="button" aria-label="Toggle sidebar" aria-pressed={sidebarOpen} onClick={onToggleSidebar}><PanelIcon /></button>
      </div>
      {panel === "notifications" && (
        <div className="header-panel" role="region" aria-label="Notifications">
          <strong>Notifications</strong>
          {!alertsOn && <p className="meta">Desktop alerts are off. <button className="text-btn" type="button" onClick={onOpenSettings}>Notification settings</button></p>}
          {notices.map((bot) => (
            <button key={bot.slug} className="header-hit" type="button" onClick={() => { setPanel(null); onOpenBot(bot.slug); }}>
              <span>{bot.displayName}</span>
              <span className="meta">{bot.preview || "New reply"} · {bot.unread} unread</span>
            </button>
          ))}
          {!notices.length && <p className="meta">No notifications.</p>}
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
