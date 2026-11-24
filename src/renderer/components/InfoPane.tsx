import { useEffect, useState } from "react";
import type { BotSummary, CronSnapshot, DeskMessage, DeskSettings, GatewaySnapshot } from "../../shared/types";
import { ACCENT_PRESETS, AVATAR_CHOICES } from "../../shared/types";
import { CloseIcon, GearIcon } from "../icons";
import { MarkdownView } from "./MarkdownView";
import { SkillEditor } from "./SkillEditor";

type Tab = "overview" | "files" | "skills";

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
  const [gateway, setGateway] = useState<GatewaySnapshot | null>(null);
  const [notice, setNotice] = useState("");
  const [job, setJob] = useState({ name: "", schedule: "", prompt: "" });
  const [provider, setProvider] = useState<"nous" | "openai-codex">(bot.provider === "openai-codex" ? "openai-codex" : "nous");
  const [model, setModel] = useState(bot.model ?? "");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [botSettings, setBotSettings] = useState(false);
  const notesOn = settings.bots[bot.slug]?.notifications !== false;

  useEffect(() => {
    setDescription(bot.description);
    setTitle(bot.title);
    setName(bot.displayName);
    setProvider(bot.provider === "openai-codex" ? "openai-codex" : "nous");
    setModel(bot.model ?? "");
    void window.hermesDesk.persona(bot.slug).then(setPersona);
  }, [bot.slug, bot.description, bot.title, bot.displayName, bot.provider, bot.model]);

  useEffect(() => {
    if (tab === "overview") {
      void window.hermesDesk.cron(bot.slug).then(setCron);
      void window.hermesDesk.gateway().then(setGateway);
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
      <div className="info-head">
        <span className="avatar lg" aria-hidden="true">{bot.avatar}</span>
        <div className="who">
          <strong>{bot.displayName}</strong>
          <span className="meta">{bot.title || "Hermes profile"}</span>
        </div>
        <button className="icon-btn" aria-label="Bot settings" onClick={() => setBotSettings((open) => !open)}><GearIcon /></button>
        <button className="icon-btn" aria-label="Close details" onClick={onClose}><CloseIcon /></button>
      </div>
      <div className="tabs" role="tablist">
        {(["overview", "files", "skills"] as Tab[]).map((item) => (
          <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "on" : ""} onClick={() => onTab(item)}>
            {item === "overview" ? "Details" : item === "files" ? "Files" : "Skills"}
          </button>
        ))}
      </div>
      <div className="info-scroll">
        {tab === "overview" && (
          <>
            {botSettings && (
              <section className="section-card">
                <h3>This bot</h3>
                <div className="avatar-pick">
                  {AVATAR_CHOICES.map((item) => (
                    <button key={item} type="button" className={item === bot.avatar ? "on" : ""} onClick={() => void window.hermesDesk.setAppearance(bot.slug, { avatar: item }).then(onChanged)}>{item}</button>
                  ))}
                </div>
                <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
                <label className="field"><span>Title</span><input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
                <button className="text-btn" onClick={() => void window.hermesDesk.setAppearance(bot.slug, { displayName: name, title }).then(onChanged)}>Save name</button>
                <label className="field"><span>Description</span><textarea value={description} readOnly={bot.protected} onChange={(event) => setDescription(event.target.value)} /></label>
                <button className="text-btn" disabled={bot.protected} onClick={() => void window.hermesDesk.setDescription(bot.slug, description).then(() => { setNotice("Hermes saved the description."); onChanged(); }).catch((error: Error) => setNotice(error.message))}>Save description</button>
                <label className="choice"><input type="checkbox" checked={notesOn} onChange={(event) => void window.hermesDesk.setAppearance(bot.slug, { notifications: event.target.checked }).then(onChanged)} /> Notifications for this bot</label>
              </section>
            )}
            <h3>Computer</h3>
            {!gateway && <div className="empty">Checking this computer…</div>}
            {gateway && (
              <>
                <p>{gateway.detail}</p>
                <p className="meta">Hermes: {gateway.binaryFound ? gateway.binaryPath : `${gateway.binaryPath} (not found)`}</p>
                <p className="meta">Version: {gateway.hermesVersion || "Hermes did not report a version."}</p>
                <p className="meta">Gateway: {gateway.reachable ? "reachable on this computer" : "not reachable"}</p>
              </>
            )}
            {bot.protected && <div className="lock">Mail is read-only here. The desk name stays on this computer and does not change the Hermes profile.</div>}
            <label className="field">
              <span>Provider</span>
              <select disabled={bot.protected} value={provider} onChange={(event) => setProvider(event.target.value as "nous" | "openai-codex")}>
                <option value="nous">Nous</option>
                <option value="openai-codex">ChatGPT (openai-codex)</option>
              </select>
            </label>
            <label className="field"><span>Model</span><input disabled={bot.protected} value={model} onChange={(event) => setModel(event.target.value)} placeholder={bot.model || "Leave blank to keep Hermes’s model"} /></label>
            <p className="meta">Currently {bot.provider || "no provider reported"}{bot.model ? ` · ${bot.model}` : ""}. Hermes Desk does not store an xAI key.</p>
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
            <p className="meta">Accent choices live in Settings. Presets: {ACCENT_PRESETS.map((item) => item.label).join(", ")}.</p>
            <h3>Routines</h3>
            {bot.protected && <div className="lock">Jobs on the mail profile are shown as Hermes reports them. Hermes Desk will not create, pause, or resume them.</div>}
            {!cron && <div className="empty">Reading jobs from Hermes…</div>}
            {cron && !cron.ok && <div className="error-list">{cron.error}</div>}
            {cron && cron.ok && cron.jobs.length === 0 && <div className="empty">Hermes reported no scheduled jobs for this profile.</div>}
            {cron?.jobs.map((item) => (
              <article key={item.id} className="job">
                <strong>{item.name}</strong>
                <div className="meta">{item.schedule || "No schedule text"} · {item.paused === null ? "state not reported" : item.paused ? "Paused" : "Active"}</div>
                {item.nextRun && <div className="meta">Next {item.nextRun}</div>}
                <div className="meta">{item.detail}</div>
                <div className="row-actions">
                  <button className="text-btn" disabled={bot.protected || !item.id} onClick={() => void window.hermesDesk.setCronPaused(bot.slug, item.id, !item.paused).then(() => window.hermesDesk.cron(bot.slug).then(setCron)).catch((error: Error) => setNotice(error.message))}>
                    {item.paused ? "Resume" : "Pause"}
                  </button>
                </div>
              </article>
            ))}
            <h3>Run history</h3>
            {cron && cron.runs.length === 0 && <div className="empty">Hermes did not return run history.</div>}
            {cron?.runs.map((run) => (
              <article key={run.id} className="run">
                <strong>{run.status || "Run"}</strong>
                <div className="meta">{run.at || ""} {run.jobId ? `· ${run.jobId}` : ""}</div>
                <div>{run.detail}</div>
              </article>
            ))}
            {!bot.protected && (
              <>
                <h3>New job</h3>
                <label className="field"><span>Name</span><input value={job.name} onChange={(event) => setJob({ ...job, name: event.target.value })} /></label>
                <label className="field"><span>Schedule</span><input value={job.schedule} onChange={(event) => setJob({ ...job, schedule: event.target.value })} placeholder="0 8 * * 1-5" /></label>
                <label className="field"><span>Prompt</span><textarea value={job.prompt} onChange={(event) => setJob({ ...job, prompt: event.target.value })} /></label>
                <button className="text-btn primary" onClick={() => void window.hermesDesk.createCron(bot.slug, job).then(() => { setJob({ name: "", schedule: "", prompt: "" }); return window.hermesDesk.cron(bot.slug).then(setCron); }).catch((error: Error) => setNotice(error.message))}>Create job</button>
              </>
            )}
            {notice && <div className="banner">{notice}</div>}
            <h3>Channels</h3>
            <p className="meta">No channels are connected. Hermes Desk does not add Slack, email, or other connectors.</p>
            <h3>Members</h3>
            <p className="meta">This chat is only you and this bot.</p>
          </>
        )}
        {tab === "files" && (
          <>
            {!files.length && <div className="empty">No files have been attached in this desk.</div>}
            {files.map((file) => (
              <article key={`${file.path}-${file.at}`} className="job">
                <strong>{file.name}</strong>
                <div className="meta">{file.path}</div>
                {previews[file.path] && <img className="attach" alt={file.name} src={previews[file.path]} />}
              </article>
            ))}
          </>
        )}
        {tab === "skills" && <SkillEditor slug={bot.slug} locked={bot.protected} />}
      </div>
    </aside>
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
