import { useEffect, useRef, useState } from "react";
import type { ConnectorView } from "../../shared/connectors";
import type { BotSummary, DeskSettings } from "../../shared/types";
import { AVATAR_CHOICES } from "../../shared/types";
import { PERSONA_READ_MS, PERSONA_TIMEOUT, withTimeout } from "../../shared/deadline";
import { assistantAvatar } from "../../shared/brand";
import { AvatarFace, ColorChoices, avatarForEditor, resizedAvatar } from "./AvatarFace";
import { CloseIcon } from "../icons";
import { BOT_COLOR_SWATCHES, botColor, cleanBotColor, defaultBotColor } from "../../shared/bot-color";
import { Halo } from "./Halo";

export function BotEditDialog({
  bot,
  settings,
  onClose,
  onChanged,
}: {
  bot: BotSummary;
  settings: DeskSettings;
  onClose: () => void;
  onChanged: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [persona, setPersona] = useState("");
  const [personaErrors, setPersonaErrors] = useState<string[]>([]);
  const [description, setDescription] = useState(bot.description);
  const [title, setTitle] = useState(bot.title);
  const [name, setName] = useState(bot.displayName);
  const [notice, setNotice] = useState("");
  const [provider, setProvider] = useState<"nous" | "openai-codex" | "ollama">(bot.provider === "openai-codex" || bot.provider === "ollama" ? bot.provider : "nous");
  const [model, setModel] = useState(bot.model ?? "");
  const notesOn = settings.bots[bot.slug]?.notifications !== false;
  const avatar = avatarForEditor(bot.slug === "my-bot" ? assistantAvatar(bot.avatar) : bot.avatar);
  const [accounts, setAccounts] = useState<ConnectorView[]>([]);
  useEffect(() => {
    void window.hermesDesk.connectors().then((list) => setAccounts(list.filter((item) => item.status === "connected"))).catch(() => setAccounts([]));
  }, []);
  const savedAccounts = settings.bots[bot.slug]?.connectorAccounts;
  const selected = Array.isArray(savedAccounts)
    ? savedAccounts
    : bot.slug === "my-bot"
      ? accounts.map((item) => item.id)
      : [];

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let cancel = false;
    void withTimeout(window.hermesDesk.persona(bot.slug), PERSONA_READ_MS, PERSONA_TIMEOUT).then(
      (text) => { if (!cancel) setPersona(text); },
      (error: unknown) => { if (!cancel) setNotice(error instanceof Error ? error.message : PERSONA_TIMEOUT); },
    );
    return () => { cancel = true; };
  }, [bot.slug]);

  return (
    <div
      className="modal-back"
      role="dialog"
      aria-modal="true"
      aria-label="Edit bot"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="modal editor-modal">
        <div className="modal-head">
          <h2>Edit bot</h2>
          <button ref={closeRef} type="button" className="text-btn" aria-label="Close" onClick={onClose}><CloseIcon /> Close</button>
        </div>
        <section className="section-card">
          <h3>This bot</h3>
          <AvatarFace value={avatar} name={bot.displayName} />
          <div className="avatar-pick">
            {AVATAR_CHOICES.map((item) => (
              <button key={item} type="button" className={item === bot.avatar ? "on" : ""} onClick={() => void window.hermesDesk.setAppearance(bot.slug, { avatar: item }).then(onChanged)}>{item}</button>
            ))}
          </div>
          <ColorChoices value={bot.avatar} onPick={(color) => void window.hermesDesk.setAppearance(bot.slug, { avatar: color }).then(onChanged)} />
          <label className="text-btn">
            Upload image
            <input className="file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
              const input = event.target;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              void resizedAvatar(file)
                .then((picture) => window.hermesDesk.saveAvatar(bot.slug, picture))
                .then((relative) => window.hermesDesk.setAppearance(bot.slug, { avatar: relative }))
                .then(onChanged)
                .catch((error: Error) => setNotice(error.message || "That picture could not be saved."));
            }} />
          </label>
          <label className="field"><span>Name</span><input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span>Title</span><input aria-label="Title" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <button className="text-btn" type="button" onClick={() => void window.hermesDesk.setAppearance(bot.slug, { displayName: name, title }).then(onChanged)}>Save name</button>
          <label className="field"><span>Description</span><textarea aria-label="Description" value={description} readOnly={bot.protected} onChange={(event) => setDescription(event.target.value)} /></label>
          <button className="text-btn" type="button" disabled={bot.protected} onClick={() => void window.hermesDesk.setDescription(bot.slug, description).then(() => { setNotice("Hermes saved the description."); onChanged(); }).catch((error: Error) => setNotice(error.message))}>Save description</button>
          <BotColorPicker
            slug={bot.slug}
            name={bot.displayName}
            saved={settings.bots[bot.slug]?.color ?? null}
            onSave={(color) => window.hermesDesk.setAppearance(bot.slug, { color }).then(onChanged)}
          />
          <label className="choice"><input type="checkbox" checked={notesOn} onChange={(event) => void window.hermesDesk.setAppearance(bot.slug, { notifications: event.target.checked }).then(onChanged)} /> Notifications for this bot</label>
        </section>
        {bot.protected && <div className="lock">Mail is read-only here. The desk name stays on this computer and does not change the Hermes profile.</div>}
        <label className="field">
          <span>Provider</span>
          <select aria-label="Provider" disabled={bot.protected} value={provider} onChange={(event) => setProvider(event.target.value as "nous" | "openai-codex" | "ollama")}>
            <option value="nous">Nous</option>
            <option value="openai-codex">ChatGPT (openai-codex)</option>
            <option value="ollama">Ollama on this computer</option>
          </select>
        </label>
        <label className="field"><span>Model</span><input aria-label="Model" disabled={bot.protected} value={model} onChange={(event) => setModel(event.target.value)} placeholder={bot.model || "Leave blank to keep Hermes’s model"} /></label>
        <p className="meta">Currently {bot.provider || "no provider reported"}{bot.model ? ` · ${bot.model}` : ""}. Saving is the only way a provider changes. Nous stays the usual choice, with ChatGPT as the fallback. Elevate OS does not store an xAI key.</p>
        {provider === "ollama" && <p className="meta">Ollama stays on this computer at 127.0.0.1 port 11434. Local models are slower and less capable. Mail cannot be switched.</p>}
        <button className="text-btn primary" type="button" disabled={bot.protected} onClick={() => void window.hermesDesk.setModel(bot.slug, provider, model || null).then(() => { setNotice("Hermes saved the model."); onChanged(); }).catch((error: Error) => setNotice(error.message))}>Save model</button>
        <h3>Persona</h3>
        <textarea className="editor" aria-label="Persona editor" readOnly={bot.protected} value={persona} onChange={(event) => setPersona(event.target.value)} />
        {!!personaErrors.length && <div className="error-list">{personaErrors.join(" ")}</div>}
        <div className="row-actions">
          <button className="text-btn primary" type="button" disabled={bot.protected} onClick={() => void window.hermesDesk.savePersona(bot.slug, persona).then((result) => setPersonaErrors(result.errors))}>Save persona</button>
        </div>
        {notice && <div className="banner" role="alert">{notice}</div>}
        <h3>Connected accounts</h3>
        <p>This bot starts with no accounts. Check the ones it may use.</p>
        {accounts.length === 0 && <p>No accounts are connected yet.</p>}
        {accounts.map((account) => (
          <label className="check-row" key={account.id}>
            <input
              type="checkbox"
              aria-label={`${account.name} ${account.label || account.identity || account.id}`}
              checked={selected.includes(account.id)}
              onChange={(event) => {
                const next = event.target.checked
                  ? [...new Set([...selected, account.id])]
                  : selected.filter((id) => id !== account.id);
                void window.hermesDesk.setAppearance(bot.slug, { connectorAccounts: next }).then(onChanged);
              }}
            />
            {account.name} · {account.label || account.identity || account.id}
          </label>
        ))}
        <label className="field">
          <span>Folder</span>
          <select
            aria-label="Folder"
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
      </div>
    </div>
  );
}

/** The bot's colour: a few swatches, a custom hex value, or back to the default. */
export function BotColorPicker({
  slug,
  name,
  saved,
  onSave,
}: {
  slug: string;
  name: string;
  saved: string | null;
  onSave: (color: string | null) => Promise<void>;
}) {
  const [current, setCurrent] = useState(botColor(slug, saved));
  const [custom, setCustom] = useState(cleanBotColor(saved) ?? "");
  const [error, setError] = useState("");
  const fallback = defaultBotColor(slug);
  const pick = (color: string | null) => {
    setError("");
    setCurrent(color ?? fallback);
    void onSave(color).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : "That colour was not saved."));
  };
  return (
    <div className="bot-color" role="group" aria-label={`Colour for ${name}`}>
      <div className="bot-color-head">
        <Halo size={44} color={current} />
        <span><strong>Colour</strong><span className="meta">Tints this bot's ring and its replies.</span></span>
      </div>
      <div className="bot-color-swatches" role="radiogroup" aria-label="Bot colour">
        {BOT_COLOR_SWATCHES.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={current.toUpperCase() === color}
            aria-label={`Colour ${color}`}
            className="bot-swatch"
            style={{ background: color }}
            onClick={() => pick(color)}
          />
        ))}
      </div>
      <div className="row-actions">
        <input
          aria-label="Custom colour"
          className="bot-color-hex"
          placeholder="#3DA5FF"
          maxLength={7}
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
        <button className="text-btn" type="button" onClick={() => {
          const clean = cleanBotColor(custom);
          if (!clean) {
            setError("Use six hex digits, like #3DA5FF.");
            return;
          }
          setCustom(clean);
          pick(clean);
        }}>Use colour</button>
        <button className="text-btn" type="button" disabled={!saved} onClick={() => { setCustom(""); pick(null); }}>Default</button>
      </div>
      {error && <p className="bot-color-error" role="alert">{error}</p>}
    </div>
  );
}

function FolderCreate({ settings, onCreated }: { settings: DeskSettings; onCreated: () => void }) {
  const [name, setName] = useState("");
  return (
    <div className="row-actions">
      <input value={name} placeholder="New folder" onChange={(event) => setName(event.target.value)} aria-label="New folder name" />
      <button className="text-btn" type="button" disabled={!name.trim()} onClick={() => void window.hermesDesk.updateSettings({
        sections: [...settings.sections, { id: crypto.randomUUID(), name: name.trim(), profiles: [] }],
      }).then(() => { setName(""); onCreated(); })}>Add folder</button>
    </div>
  );
}
