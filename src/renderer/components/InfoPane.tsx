import { useEffect, useState } from "react";
import type { BotSummary, CronSnapshot, DeskMessage, DeskPage, DeskRoutine, DeskSettings, LibraryEntry, SkillSummary } from "../../shared/types";
import { AvatarFace } from "./AvatarFace";
import { CloseIcon, GearIcon } from "../icons";
import { BotEditDialog } from "./BotEditDialog";
import { ComputerPane } from "./ComputerPane";
import { TasksPane } from "./TasksPane";
import { MemoryPane } from "./MemoryPane";
import { SkillEditor } from "./SkillEditor";
import { timezoneLabel } from "../../shared/time";
import { botActivity } from "../../shared/bot-activity";

type Tab = "activity" | "library" | "skills" | "memory";

export function InfoPane({
  bot,
  settings,
  messages,
  tab,
  onTab,
  onChanged,
  onClose,
  onOpenPage,
  otherBots = [],
  className = "",
}: {
  bot: BotSummary;
  settings: DeskSettings;
  messages: DeskMessage[];
  tab: Tab;
  onTab: (tab: Tab) => void;
  onChanged: () => void;
  onClose: () => void;
  onOpenPage: (page: DeskPage) => void;
  /** Names and slugs of the other bots, so their steps stay out of this bot's Activity. */
  otherBots?: string[];
  className?: string;
}) {
  const [cron, setCron] = useState<CronSnapshot | null>(null);
  const [routines, setRoutines] = useState<DeskRoutine[]>([]);
  const [routineId, setRoutineId] = useState("");
  const [routineName, setRoutineName] = useState("");
  const [routineMatch, setRoutineMatch] = useState("");
  const [routinePrompt, setRoutinePrompt] = useState("");
  const [notice, setNotice] = useState("");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [suggestHidden, setSuggestHidden] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "pages" | "media" | "files">("all");
  const [showMore, setShowMore] = useState(false);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [created, setCreated] = useState<LibraryEntry[]>([]);
  const [jobName, setJobName] = useState("");
  const [jobSchedule, setJobSchedule] = useState("");
  const [jobPrompt, setJobPrompt] = useState("");

  useEffect(() => {
    let stale = false;
    if (tab === "activity") {
      // Show "Reading jobs" for the new bot instead of the last bot's list, and drop a
      // slower answer that arrives after the user has moved on (cron list takes seconds).
      setCron(null);
      void window.hermesDesk.cron(bot.slug).then((next) => { if (!stale) setCron(next); });
      if (typeof window.hermesDesk.routines === "function") {
        void window.hermesDesk.routines(bot.slug).then(setRoutines).catch(() => setRoutines([]));
      }
    }
    if (tab === "library") {
      void window.hermesDesk.skills(bot.slug).then((result) => setSkills(result.skills)).catch(() => setSkills([]));
      void window.hermesDesk.library(bot.slug).then(setCreated).catch(() => setCreated([]));
    }
    return () => { stale = true; };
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

  const activityRows = botActivity(messages, { slug: bot.slug, displayName: bot.displayName }, otherBots);
  const files = messages.flatMap((message) => message.attachments.map((file) => ({ ...file, at: message.createdAt })));

  return (
    <aside className={className ? `info ${className}` : "info"} aria-label="Bot details" aria-hidden={className.includes("closed")}>
      <div className="info-top">
        <button className="icon-btn" aria-label="Close details" onClick={onClose}><CloseIcon /></button>
        {bot.slug !== "my-bot" && <button className="icon-btn" aria-label="Bot settings" aria-haspopup="dialog" aria-expanded={editorOpen} onClick={() => setEditorOpen(true)}><GearIcon /></button>}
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
        {tab === "activity" && (
          <>
            {bot.slug !== "my-bot" && (
              <section className="card">
                <div className="card-row">
                  <span className="grow">
                    <strong>Private</strong>
                    <span>{settings.bots[bot.slug]?.privateChats ? "On. My Bot cannot read this chat." : "Off. My Bot can read this chat."}</span>
                  </span>
                  <button
                    className={settings.bots[bot.slug]?.privateChats ? "toggle on" : "toggle"}
                    aria-label="Private"
                    aria-pressed={settings.bots[bot.slug]?.privateChats === true}
                    onClick={() => void window.hermesDesk.updateSettings({
                      bots: { [bot.slug]: { privateChats: settings.bots[bot.slug]?.privateChats !== true } },
                    })}
                  ><i /></button>
                </div>
              </section>
            )}
            <h3 className="pane-label">Coding</h3>
            <section className="card">
              {activityRows.length ? activityRows.map((row) => (
                <div key={row.id} className="card-row">
                  <span className="grow"><strong>{row.text}</strong><span>Tool</span></span>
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
              {!bot.protected && bot.slug !== "my-bot" && (
                <form className="routine-form" aria-label="Create routine" onSubmit={(event) => {
                  event.preventDefault();
                  void window.hermesDesk.createCron(bot.slug, { name: jobName, schedule: jobSchedule, prompt: jobPrompt }).then(() => {
                    setJobName("");
                    setJobSchedule("");
                    setJobPrompt("");
                    return window.hermesDesk.cron(bot.slug);
                  }).then(setCron).catch((error: Error) => setNotice(error.message));
                }}>
                  <label className="field"><span>Name</span><input aria-label="Job name" value={jobName} onChange={(event) => setJobName(event.target.value)} /></label>
                  <label className="field"><span>Schedule</span><input aria-label="Job schedule" value={jobSchedule} placeholder="0 9 * * 1-5" onChange={(event) => setJobSchedule(event.target.value)} /></label>
                  <label className="field"><span>Prompt</span><textarea aria-label="Job prompt" rows={2} value={jobPrompt} onChange={(event) => setJobPrompt(event.target.value)} /></label>
                  <p className="meta">Hermes keeps this schedule in {timezoneLabel(settings.timezone)}.</p>
                  <button className="text-btn primary" type="submit">Create routine</button>
                </form>
              )}
            </section>
            <h3 className="pane-label">When a message matches</h3>
            <section className="card" aria-label="Event routines">
              <p className="meta">This runs when a message in this chat contains the text. It does not run while My Bot is closed.</p>
              {routines.map((item) => (
                <div key={item.id} className="card-row">
                  <span className="grow">
                    <strong>{item.name}</strong>
                    <span>When a message contains {item.match}</span>
                  </span>
                  <button className="text-btn" type="button" onClick={() => {
                    setRoutineId(item.id);
                    setRoutineName(item.name);
                    setRoutineMatch(item.match);
                    setRoutinePrompt(item.prompt);
                  }}>Edit</button>
                  <button className="text-btn danger" type="button" onClick={() => {
                    void window.hermesDesk.deleteRoutine(bot.slug, item.id).then(() => window.hermesDesk.routines(bot.slug).then(setRoutines)).catch((error: Error) => setNotice(error.message));
                  }}>Delete</button>
                </div>
              ))}
              {!routines.length && <div className="empty">No event routines.</div>}
              <div className="routine-form">
              <label className="field"><span>Name</span><input aria-label="Routine name" value={routineName} onChange={(event) => setRoutineName(event.target.value)} /></label>
              <label className="field"><span>When a message contains</span><input aria-label="Routine match" value={routineMatch} onChange={(event) => setRoutineMatch(event.target.value)} /></label>
              <label className="field"><span>Instruction</span><textarea aria-label="Routine instruction" rows={3} value={routinePrompt} onChange={(event) => setRoutinePrompt(event.target.value)} /></label>
              <button className="text-btn primary" type="button" onClick={() => {
                void window.hermesDesk.saveRoutine(bot.slug, {
                  id: routineId || undefined,
                  name: routineName,
                  match: routineMatch,
                  prompt: routinePrompt,
                }).then(() => {
                  setRoutineId("");
                  setRoutineName("");
                  setRoutineMatch("");
                  setRoutinePrompt("");
                  return window.hermesDesk.routines(bot.slug);
                }).then(setRoutines).catch((error: Error) => setNotice(error.message));
              }}>{routineId ? "Save routine" : "Add routine"}</button>
              </div>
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
            <div className="info-section">
              {bot.slug === "my-bot" ? <TasksPane /> : <ComputerPane slug={bot.slug} locked={bot.protected} />}
            </div>
            <div className="info-section">
            <h3 className="pane-label">Voice chat</h3>
            <section className="card">
              <label className="field">
                <span>Speak replies</span>
                <select
                  aria-label="Speak replies"
                  value={settings.bots[bot.slug]?.speakReplies === true ? "on" : settings.bots[bot.slug]?.speakReplies === false ? "off" : "global"}
                  onChange={(event) => {
                    const choice = event.target.value;
                    const speakReplies = choice === "global" ? null : choice === "on";
                    void window.hermesDesk.updateSettings({
                      bots: { [bot.slug]: { ...settings.bots[bot.slug], speakReplies } },
                    });
                  }}
                >
                  <option value="global">Use the global setting</option>
                  <option value="on">On for this bot</option>
                  <option value="off">Off for this bot</option>
                </select>
              </label>
              <p className="meta">Language is English.</p>
              <p className="meta">Tap the microphone to dictate, then tap it again to stop. The wave button keeps a voice conversation going. Speech stays on this computer and is not sent to xAI.</p>
            </section>
            </div>
            {notice && <div className="banner">{notice}</div>}
          </>
        )}
        {tab === "library" && (
          <>
            <div className="filter-pills" role="tablist" aria-label="Library">
              {(["all", "pages", "media", "files"] as const).map((item) => (
                <button key={item} className={libraryFilter === item ? "on" : ""} onClick={() => { setLibraryFilter(item); setShowMore(false); }}>
                  {item === "all" ? "All" : item === "pages" ? "Pages" : item === "media" ? "Media" : "Files"}
                </button>
              ))}
            </div>
            <LibraryList
              filter={libraryFilter}
              showMore={showMore}
              onShowMore={() => setShowMore(true)}
              items={libraryItems(files, skills, created)}
              previews={previews}
              onOpenSkills={() => onTab("skills")}
              onOpenPage={(id) => { void window.hermesDesk.page(id).then(onOpenPage).catch((error: Error) => setNotice(error.message)); }}
              onOpenFile={(target) => { void window.hermesDesk.openFile(bot.slug, target).catch((error: Error) => setNotice(error.message)); }}
            />
          </>
        )}
        {tab === "memory" && <MemoryPane slug={bot.slug} locked={false} />}
        {tab === "skills" && bot.slug === "my-bot" && <p className="meta">Skills stay on each Hermes bot.</p>}
        {tab === "skills" && bot.slug !== "my-bot" && <SkillEditor slug={bot.slug} locked={false} structureLocked={bot.protected} />}
      </div>
      {editorOpen && (
        <BotEditDialog
          key={bot.slug}
          bot={bot}
          settings={settings}
          onClose={() => setEditorOpen(false)}
          onChanged={onChanged}
        />
      )}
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
  pageId?: string;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_NAME = /\.(png|jpe?g|gif|webp|mp4|webm|mov)$/i;

function libraryItems(files: { name: string; path: string; at: string }[], skills: SkillSummary[], created: LibraryEntry[]): LibraryItem[] {
  const made = created.map((entry) => ({
    id: entry.id,
    name: entry.name,
    detail: entry.kind === "page" ? "Page" : "Created by this bot",
    at: entry.createdAt,
    kind: entry.kind,
    path: entry.relativePath,
    pageId: entry.pageId,
  }));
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
  return [...made, ...attached, ...skillRows];
}

function LibraryList({
  items,
  filter,
  showMore,
  onShowMore,
  previews,
  onOpenSkills,
  onOpenPage,
  onOpenFile,
}: {
  items: LibraryItem[];
  filter: "all" | "pages" | "media" | "files";
  showMore: boolean;
  onShowMore: () => void;
  previews: Record<string, string>;
  onOpenSkills: () => void;
  onOpenPage: (id: string) => void;
  onOpenFile: (target: string) => void;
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
          {group.rows.map((item) => {
            const open = item.pageId
              ? () => onOpenPage(item.pageId!)
              : item.skill
                ? () => onOpenSkills()
                : item.path
                  ? () => onOpenFile(item.path!)
                  : null;
            const body = (
              <>
                <span className="file-glyph" aria-hidden="true">{item.kind === "page" ? "▤" : item.kind === "media" ? "▣" : item.skill ? "✦" : "▤"}</span>
                <span className="grow">
                  <strong>{item.name}</strong>
                  <span>{item.detail}</span>
                </span>
                {item.path && previews[item.path] && <img className="attach" alt="" src={previews[item.path]} />}
              </>
            );
            return open
              ? <button key={item.id} className="library-row" type="button" aria-label={item.kind === "page" ? `Open page ${item.name}` : `Open ${item.name}`} onClick={open}>{body}</button>
              : <div key={item.id} className="library-row">{body}</div>;
          })}
        </section>
      ))}
      {!showMore && visible.length > 6 && <button className="text-btn" onClick={onShowMore}>Show more</button>}
    </>
  );
}

