import { useEffect, useState } from "react";
import type { BotSummary, CronSnapshot, DeskMessage, DeskSettings, GatewaySnapshot, SkillSummary } from "../../shared/types";
import { AVATAR_CHOICES } from "../../shared/types";
import { AvatarFace, ColorChoices, cropCircle } from "./AvatarFace";
import { CloseIcon, GearIcon } from "../icons";
import { MarkdownView } from "./MarkdownView";
import { MemoryPane } from "./MemoryPane";
import { SkillEditor } from "./SkillEditor";

type Tab = "activity" | "library" | "skills" | "memory";

export function InfoPane({
  bot,
  settings,
  messages,
  tab,
  onTab,
  onChanged,
  onClose,
  className = "",
}: {
  bot: BotSummary;
  settings: DeskSettings;
  messages: DeskMessage[];
  tab: Tab;
  onTab: (tab: Tab) => void;
  onChanged: () => void;
  onClose: () => void;
  className?: string;
}) {
  const [persona, setPersona] = useState("");
  const [personaErrors, setPersonaErrors] = useState<string[]>([]);
  const [description, setDescription] = useState(bot.description);
  const [title, setTitle] = useState(bot.title);
  const [name, setName] = useState(bot.displayName);
  const [cron, setCron] = useState<CronSnapshot | null>(null);
  const [notice, setNotice] = useState("");
  const [provider, setProvider] = useState<"nous" | "openai-codex" | "ollama">(bot.provider === "openai-codex" || bot.provider === "ollama" ? bot.provider : "nous");
  const [model, setModel] = useState(bot.model ?? "");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [suggestHidden, setSuggestHidden] = useState(false);
  const [editing, setEditing] = useState(false);
  const [gateway, setGateway] = useState<GatewaySnapshot | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "pages" | "media" | "files">("all");
  const [showMore, setShowMore] = useState(false);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const notesOn = settings.bots[bot.slug]?.notifications !== false;

  useEffect(() => {
    setDescription(bot.description);
    setTitle(bot.title);
    setName(bot.displayName);
    setProvider(bot.provider === "openai-codex" || bot.provider === "ollama" ? bot.provider : "nous");
    setModel(bot.model ?? "");
    void window.hermesDesk.persona(bot.slug).then(setPersona);
  }, [bot.slug, bot.description, bot.title, bot.displayName, bot.provider, bot.model]);

  useEffect(() => {
    if (tab === "activity") {
      void window.hermesDesk.cron(bot.slug).then(setCron);
      void window.hermesDesk.gateway().then(setGateway);
    }
    if (tab === "library") {
      void window.hermesDesk.skills(bot.slug).then((result) => setSkills(result.skills)).catch(() => setSkills([]));
    }
  }, [tab, bot.slug]);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const message of messages) {
        for (const file of message.attachments) {
          const preview = await window.hermesDesk.previewFile(file.path);
          if (preview) next[file.path] = preview;
        }
      }
      if (!cancel) setPreviews(next);
    })();
    return () => { cancel = true; };
  }, [messages]);

  const files = messages.flatMap((message) => message.attachments.map((file) => ({ ...file, at: message.createdAt })));

  return (
    <aside className={className ? `info ${className}` : "info"} aria-label="Bot details" aria-hidden={className.includes("closed")}>
      <div className="info-top">
        <button className="icon-btn" aria-label="Close details" onClick={onClose}><CloseIcon /></button>
        <button className="icon-btn" aria-label="Bot settings" onClick={() => setEditing((open) => !open)}><GearIcon /></button>
      </div>
      <div className="info-identity">
        <AvatarFace value={bot.avatar} name={bot.displayName} large />
        <h2>{bot.displayName}</h2>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "activity"} className={tab === "activity" ? "on" : ""} onClick={() => onTab("activity")}>Activity</button>
        <button role="tab" aria-selected={tab === "library"} className={tab === "library" ? "on" : ""} onClick={() => onTab("library")}>Library</button>
        <button role="tab" aria-selected={tab === "memory"} className={tab === "memory" ? "on" : ""} onClick={() => onTab("memory")}>Memory</button>
        <button role="tab" aria-selected={tab === "skills"} className={tab === "skills" ? "on" : ""} onClick={() => onTab("skills")}>Skills</button>
      </div>
      <div className="info-scroll">
        {!editing && tab === "activity" && (
          <>
            <h3 className="pane-label">Coding</h3>
            <section className="card">
              {messages.some((message) => message.role === "tool") ? messages.filter((message) => message.role === "tool").slice(-6).map((message) => (
                <div key={message.id} className="card-row">
                  <span className="grow"><strong>{message.text}</strong><span>Tool</span></span>
                </div>
              )) : <p className="meta">No coding sessions from Hermes.</p>}
            </section>
            <h3 className="pane-label">Upcoming</h3>
            <section className="card">
              {bot.protected && <div className="lock">Jobs on the mail profile are shown as Hermes reports them. My Bot will not create, pause, or resume them.</div>}
              {!cron && <div className="empty">Reading jobs from Hermes…</div>}
              {cron && !cron.ok && <div className="error-list">{cron.error}</div>}
              {cron && cron.ok && cron.jobs.length === 0 && <div className="empty">No upcoming routines.</div>}
              {cron?.jobs.map((item) => (
                <div key={item.id} className="card-row">
                  <span className="grow">
                    <strong>{item.name}</strong>
                    <span>{item.schedule || "No schedule text"}</span>
                  </span>
                  <button
                    className={item.paused ? "toggle" : "toggle on"}
                    aria-label={item.paused ? "Resume routine" : "Pause routine"}
                    disabled={bot.protected || !item.id}
                    onClick={() => void window.hermesDesk.setCronPaused(bot.slug, item.id, !item.paused).then(() => window.hermesDesk.cron(bot.slug).then(setCron)).catch((error: Error) => setNotice(error.message))}
                  ><i /></button>
                </div>
              ))}
            </section>
            {!suggestHidden && (
              <>
                <div className="card-head">
                  <h3 className="pane-label">Suggested</h3>
                  <button className="text-btn" onClick={() => setSuggestHidden(true)}>Hide</button>
                </div>
                <section className="card">
                  <p className="meta">Nothing to suggest. My Bot does not add meetings.</p>
                </section>
              </>
            )}
            <h3 className="pane-label">Computer</h3>
            <section className="card">
              <div className="computer-thumb" aria-hidden="true" />
              <div className="card-row">
                <span className="grow">
                  <strong>My Bot's computer</strong>
                  <span>{gateway ? (gateway.reachable ? "Awake" : "Asleep") : "Checking the gateway…"}</span>
                </span>
              </div>
              {gateway?.detail && <p className="meta">{gateway.detail}</p>}
            </section>
            <h3 className="pane-label">Voice chat</h3>
            <section className="card">
              <label className="field">
                <span>Voice</span>
                <select aria-label="Voice" value={settings.microphone} onChange={(event) => void window.hermesDesk.updateSettings({ microphone: event.target.value })}>
                  <option value="system">System default</option>
                  {settings.microphone !== "system" && <option value={settings.microphone}>{settings.microphone}</option>}
                </select>
              </label>
              <label className="field">
                <span>Language</span>
                <select aria-label="Language" value="en" onChange={() => undefined}>
                  <option value="en">English</option>
                </select>
              </label>
              <p className="meta">Voice here is dictation into the composer. It is not a live call.</p>
            </section>
          </>
        )}
        {(editing || tab === "library") && (
          <>
            {editing && (
              <section className="section-card">
                <h3>This bot</h3>
                <div className="avatar-pick">
                  {AVATAR_CHOICES.map((item) => (
                    <button key={item} type="button" className={item === bot.avatar ? "on" : ""} onClick={() => void window.hermesDesk.setAppearance(bot.slug, { avatar: item }).then(onChanged)}>{item}</button>
                  ))}
                </div>
                <ColorChoices value={bot.avatar} onPick={(color) => void window.hermesDesk.setAppearance(bot.slug, { avatar: color }).then(onChanged)} />
                <label className="text-btn">
                  Upload image
                  <input className="file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void cropCircle(file).then((avatar) => window.hermesDesk.setAppearance(bot.slug, { avatar })).then(onChanged).catch((error: Error) => setNotice(error.message));
                  }} />
                </label>
                <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
                <label className="field"><span>Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
                <button className="text-btn" onClick={() => void window.hermesDesk.setAppearance(bot.slug, { displayName: name, title }).then(onChanged)}>Save name</button>
                <label className="field"><span>Description</span><textarea value={description} readOnly={bot.protected} onChange={(event) => setDescription(event.target.value)} /></label>
                <button className="text-btn" disabled={bot.protected} onClick={() => void window.hermesDesk.setDescription(bot.slug, description).then(() => { setNotice("Hermes saved the description."); onChanged(); }).catch((error: Error) => setNotice(error.message))}>Save description</button>
                <label className="choice"><input type="checkbox" checked={notesOn} onChange={(event) => void window.hermesDesk.setAppearance(bot.slug, { notifications: event.target.checked }).then(onChanged)} /> Notifications for this bot</label>
              </section>
            )}
            {editing && (<>
            {bot.protected && <div className="lock">Mail is read-only here. The desk name stays on this computer and does not change the Hermes profile.</div>}
            <label className="field">
              <span>Provider</span>
              <select disabled={bot.protected} value={provider} onChange={(event) => setProvider(event.target.value as "nous" | "openai-codex" | "ollama")}>
                <option value="nous">Nous</option>
                <option value="openai-codex">ChatGPT (openai-codex)</option>
                <option value="ollama">Ollama on this computer</option>
              </select>
            </label>
            <label className="field"><span>Model</span><input disabled={bot.protected} value={model} onChange={(event) => setModel(event.target.value)} placeholder={bot.model || "Leave blank to keep Hermes’s model"} /></label>
            <p className="meta">Currently {bot.provider || "no provider reported"}{bot.model ? ` · ${bot.model}` : ""}. Saving is the only way a provider changes. Nous stays the usual choice, with ChatGPT as the fallback. My Bot does not store an xAI key.</p>
            {provider === "ollama" && <p className="meta">Ollama stays on this computer at 127.0.0.1 port 11434. Local models are slower and less capable. Mail cannot be switched.</p>}
            <button className="text-btn primary" disabled={bot.protected} onClick={() => void window.hermesDesk.setModel(bot.slug, provider, model || null).then(() => { setNotice("Hermes saved the model."); onChanged(); }).catch((error: Error) => setNotice(error.message))}>Save model</button>
            <h3>Persona</h3>
            <textarea className="editor" aria-label="Persona editor" readOnly={bot.protected} value={persona} onChange={(event) => setPersona(event.target.value)} />
            <div className="preview"><MarkdownView text={persona || "_No SOUL.md yet._"} /></div>
            {!!personaErrors.length && <div className="error-list">{personaErrors.join(" ")}</div>}
            <div className="row-actions">
              <button className="text-btn primary" disabled={bot.protected} onClick={() => void window.hermesDesk.savePersona(bot.slug, persona).then((result) => setPersonaErrors(result.errors))}>Save persona</button>
            </div>
            {notice && <div className="banner">{notice}</div>}
            <label className="field">
              <span>Folder</span>
              <select
                value={settings.sections.find((section) => section.profiles.includes(bot.slug))?.id ?? ""}
                onChange={(event) => {
                  const id = event.target.value;
                  const sections = settings.sections.map((section) => ({
                    ...section,
                    profiles: section.profiles.filter((profile) => profile !== bot.slug),
                  }));
                  if (id) {
                    const target = sections.find((section) => section.id === id);
                    if (target) target.profiles.push(bot.slug);
                  }
                  void window.hermesDesk.updateSettings({ sections }).then(onChanged);
                }}
              >
                <option value="">No folder</option>
                {settings.sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
              </select>
            </label>
            <FolderCreate onCreated={onChanged} settings={settings} />
            {notice && <div className="banner">{notice}</div>}
            <button className="pill" onClick={() => onTab("skills")}>Open skills</button>
            </>)}
            {!editing && <div className="filter-pills" role="tablist" aria-label="Library">
              {(["all", "pages", "media", "files"] as const).map((item) => (
                <button key={item} className={libraryFilter === item ? "on" : ""} onClick={() => { setLibraryFilter(item); setShowMore(false); }}>
                  {item === "all" ? "All" : item === "pages" ? "Pages" : item === "media" ? "Media" : "Files"}
                </button>
              ))}
            </div>}
            {!editing && <LibraryList
              filter={libraryFilter}
              showMore={showMore}
              onShowMore={() => setShowMore(true)}
              items={libraryItems(files, skills)}
              previews={previews}
              onOpenSkills={() => onTab("skills")}
            />}
          </>
        )}
        {tab === "memory" && <MemoryPane slug={bot.slug} locked={bot.protected} />}
        {tab === "skills" && <SkillEditor slug={bot.slug} locked={bot.protected} />}
      </div>
    </aside>
  );
}

type LibraryItem = {
  id: string;
  name: string;
  detail: string;
  at: string;
  kind: "page" | "media" | "file";
  path?: string;
  skill?: boolean;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_NAME = /\.(png|jpe?g|gif|webp|mp4|webm|mov)$/i;

function libraryItems(files: { name: string; path: string; at: string }[], skills: SkillSummary[]): LibraryItem[] {
  const attached = files.map((file) => ({
    id: `${file.path}-${file.at}`,
    name: file.name,
    detail: file.name,
    at: file.at,
    kind: MEDIA_NAME.test(file.name) ? "media" as const : "file" as const,
    path: file.path,
  }));
  const skillRows = skills.map((skill) => ({
    id: `skill-${skill.folder}`,
    name: skill.name || skill.folder,
    detail: "Skill",
    at: "",
    kind: "file" as const,
    skill: true,
  }));
  return [...attached, ...skillRows];
}

function LibraryList({
  items,
  filter,
  showMore,
  onShowMore,
  previews,
  onOpenSkills,
}: {
  items: LibraryItem[];
  filter: "all" | "pages" | "media" | "files";
  showMore: boolean;
  onShowMore: () => void;
  previews: Record<string, string>;
  onOpenSkills: () => void;
}) {
  const visible = items.filter((item) => filter === "all" || (filter === "pages" ? item.kind === "page" : filter === "media" ? item.kind === "media" : item.kind === "file"));
  const now = Date.now();
  const recent = visible.filter((item) => item.at && now - Date.parse(item.at) < WEEK_MS);
  const older = visible.filter((item) => !recent.includes(item));
  const limited = showMore ? visible : visible.slice(0, 6);
  const groups = [
    { label: "This week", rows: limited.filter((item) => recent.includes(item)) },
    { label: "Older", rows: limited.filter((item) => older.includes(item)) },
  ].filter((group) => group.rows.length);
  if (!visible.length) return <div className="empty">{filter === "pages" ? "This bot has no pages." : filter === "media" ? "No media has been uploaded to this bot." : "Nothing created by or uploaded to this bot yet."}</div>;
  return (
    <>
      {groups.map((group) => (
        <section key={group.label}>
          <h3 className="library-label">{group.label}</h3>
          {group.rows.map((item) => (
            <button key={item.id} className="library-row" onClick={() => { if (item.skill) onOpenSkills(); }}>
              <span className="file-glyph" aria-hidden="true">{item.kind === "media" ? "▣" : item.skill ? "✦" : "▤"}</span>
              <span className="grow">
                <strong>{item.name}</strong>
                <span>{item.detail}</span>
              </span>
              {item.path && previews[item.path] && <img className="attach" alt="" src={previews[item.path]} />}
            </button>
          ))}
        </section>
      ))}
      {!showMore && visible.length > 6 && <button className="text-btn" onClick={onShowMore}>Show more</button>}
    </>
  );
}

function FolderCreate({ settings, onCreated }: { settings: DeskSettings; onCreated: () => void }) {
  const [name, setName] = useState("");
  return (
    <div className="row-actions">
      <input value={name} placeholder="New folder" onChange={(event) => setName(event.target.value)} aria-label="New folder name" />
      <button className="text-btn" disabled={!name.trim()} onClick={() => void window.hermesDesk.updateSettings({
        sections: [...settings.sections, { id: crypto.randomUUID(), name: name.trim(), profiles: [] }],
      }).then(() => { setName(""); onCreated(); })}>Add folder</button>
    </div>
  );
}
