import { useEffect, useRef, useState } from "react";
import { plainError } from "../../shared/errors";
import { IMAGINATION_TOOL_ID, type ImaginationStatus } from "../../shared/imagination";
import type { ToolDraft, ToolSpec } from "../../shared/tools";
import { CloseIcon, GearIcon } from "../icons";

export function ToolFace({ tool, large = false, small = false }: { tool: Pick<ToolSpec, "name" | "icon" | "iconData">; large?: boolean; small?: boolean }) {
  const className = large ? "avatar lg" : small ? "avatar sm" : "avatar";
  return (
    <span className={className} aria-hidden="true">
      {tool.iconData ? <img alt="" src={tool.iconData} /> : tool.icon}
    </span>
  );
}

export function ToolForm({
  initial,
  onClose,
  onSaved,
}: {
  initial?: ToolSpec | null;
  onClose: () => void;
  onSaved: (tool: ToolSpec) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [url, setUrl] = useState(initial?.url ?? "https://");
  const [icon, setIcon] = useState(initial?.icon ?? "");
  const [iconData, setIconData] = useState<string | null>(initial?.iconData ?? null);
  const [openAllHttps, setOpenAllHttps] = useState(initial?.openAllHttps ?? false);
  const [pinned, setPinned] = useState(initial?.pinned ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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

  async function submit() {
    const draft: ToolDraft = { id: initial?.id, name, url, icon, iconData, openAllHttps, pinned };
    setBusy(true);
    try {
      const tool = await window.hermesDesk.saveTool(draft);
      onSaved(tool);
      onClose();
    } catch (reason) {
      setError(plainError(reason, "That tool could not be saved."));
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-back"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? "Edit tool" : "Add tool"}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <form className="modal tool-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="modal-head">
          <h2>{initial ? "Edit tool" : "Add tool"}</h2>
          <button ref={closeRef} className="text-btn" type="button" aria-label="Close" onClick={onClose}><CloseIcon /> Close</button>
        </div>
        <p className="meta">A website uses https. A program on this computer can use http://127.0.0.1. The tool keeps its own login.</p>
        {error && <div className="banner">{error}</div>}
        <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <label className="field"><span>Start URL</span><input value={url} onChange={(event) => setUrl(event.target.value)} required /></label>
        <div className="tool-icon-row">
          <ToolFace tool={{ name: name || "Tool", icon: icon || (name.slice(0, 1).toUpperCase() || "•"), iconData }} />
          <label className="field grow"><span>Letter or emoji</span><input value={icon} onChange={(event) => setIcon(event.target.value)} placeholder="Used when there is no image" /></label>
        </div>
        <div className="row-actions">
          <button className="pill" type="button" onClick={() => void window.hermesDesk.fetchToolIcon(url).then((data) => {
            if (!data) setError("No icon was found at that address. A letter is used instead.");
            else { setError(""); setIconData(data); }
          })}>Use site icon</button>
          <button className="pill" type="button" onClick={() => void window.hermesDesk.pickToolIcon().then((data) => { if (data) { setError(""); setIconData(data); } })}>Choose image</button>
          {iconData && <button className="pill" type="button" onClick={() => setIconData(null)}>Clear image</button>}
        </div>
        <div className="set-row">
          <div className="grow">
            <strong>Open links from other domains in this view</strong>
            <p>Off keeps the tool on its own site and common sign-in pages. On still requires https.</p>
          </div>
          <button className={openAllHttps ? "toggle on" : "toggle"} type="button" aria-label="Open links from other domains" aria-pressed={openAllHttps} onClick={() => setOpenAllHttps((value) => !value)}><i /></button>
        </div>
        <div className="set-row">
          <div className="grow"><strong>Pin to sidebar</strong></div>
          <button className={pinned ? "toggle on" : "toggle"} type="button" aria-label="Pin to sidebar" aria-pressed={pinned} onClick={() => setPinned((value) => !value)}><i /></button>
        </div>
        <div className="row-actions">
          <button className="text-btn primary" type="submit" disabled={busy}>{initial ? "Save" : "Add"}</button>
          <button className="text-btn" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function ImaginationControls() {
  const [status, setStatus] = useState<ImaginationStatus | null>(null);
  const [localPhase, setLocalPhase] = useState<ImaginationStatus["phase"]>("idle");
  const [force, setForce] = useState(false);
  const preview = useRef<ImaginationStatus | null>(null);
  const refresh = () => {
    if (preview.current) return;
    void window.hermesDesk.imaginationStatus().then((next) => { if (!preview.current) setStatus(next); }).catch(() => undefined);
  };
  useEffect(() => {
    const apply = (next: ImaginationStatus | null) => {
      preview.current = next;
      if (next) setStatus(next);
      else refresh();
    };
    (window as Window & { __hermesImaginationPreview?: (next: ImaginationStatus | null) => void }).__hermesImaginationPreview = apply;
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => {
      window.clearInterval(timer);
      delete (window as Window & { __hermesImaginationPreview?: (next: ImaginationStatus | null) => void }).__hermesImaginationPreview;
    };
  }, []);
  const phase = status?.phase && status.phase !== "idle" ? status.phase : localPhase;
  const busy = status?.busy === true;
  const pending = phase === "starting" || phase === "stopping";
  const warning = status?.driveMessage ?? "";
  const detail = !status?.detail
    ? "Checking this computer."
    : warning && (status.detail === warning || status.detail.includes("is not mounted"))
      ? (status.runtime === "docker" ? "Docker computer is not running." : "Your Imagination is not running.")
      : status.detail;
  const error = status?.error && (!warning || !status.error.includes(warning)) ? status.error : "";
  const lines = (status?.logs ?? []).filter((line) => !warning || !line.includes(warning));
  return (
    <section className="card imagine-panel">
      <h3>Your Imagination</h3>
      <p className="imagine-status">{detail}</p>
      {warning && <p className="imagine-warn">{warning}</p>}
      <div className="row-actions">
        <button className="text-btn primary" type="button" disabled={pending} aria-busy={phase === "starting"} onClick={() => {
          setLocalPhase("starting");
          void window.hermesDesk.imaginationStart().then((next) => { setStatus(next); setLocalPhase("idle"); }).catch(() => setLocalPhase("idle"));
        }}>{phase === "starting" ? "Starting…" : "Start"}</button>
        <button className="text-btn" type="button" disabled={busy || pending} title={busy ? "A job is running." : "Stop"} aria-busy={phase === "stopping"} onClick={() => {
          setLocalPhase("stopping");
          void window.hermesDesk.imaginationStop().then((next) => { setStatus(next); setLocalPhase("idle"); }).catch(() => setLocalPhase("idle"));
        }}>{phase === "stopping" ? "Stopping…" : "Stop"}</button>
        {busy && <button className="text-btn" type="button" onClick={() => setForce(true)}>Force stop</button>}
        {error && <p className="imagine-error">{error}</p>}
      </div>
      {busy && <p>A job is running.</p>}
      <pre className="imagine-log">{lines.length ? lines.join("\n") : "No log lines yet."}</pre>
      {force && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Force stop">
          <div className="modal">
            <h2>Force stop</h2>
            <p>Shut down Your Imagination and ComfyUI even though a job is running?</p>
            <div className="row-actions clear-actions">
              <button className="text-btn" type="button" onClick={() => setForce(false)}>Cancel</button>
              <button className="text-btn danger fill" type="button" onClick={() => {
                setForce(false);
                setLocalPhase("stopping");
                void window.hermesDesk.imaginationStop(true).then((next) => { setStatus(next); setLocalPhase("idle"); }).catch(() => setLocalPhase("idle"));
              }}>Force stop</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function ToolInfoPane({
  tool,
  className = "",
  onClose,
  onSaved,
  onEditingChange,
}: {
  tool: ToolSpec;
  className?: string;
  onClose: () => void;
  onSaved: (tool: ToolSpec) => void;
  onEditingChange?: (open: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);
  return (
    <aside className={className ? `info ${className}` : "info"} aria-label="Tool details" aria-hidden={className.includes("closed")}>
      <div className="info-top">
        <button className="icon-btn" aria-label="Close details" onClick={onClose}><CloseIcon /></button>
        <button className="icon-btn" aria-label="Tool settings" aria-haspopup="dialog" aria-expanded={editing} onClick={() => setEditing(true)}><GearIcon /></button>
      </div>
      <div className="info-identity"><ToolFace tool={tool} large /><h2>{tool.name}</h2></div>
      <div className="tabs"><button className="on" type="button">Activity</button></div>
      <div className="info-scroll">
        {tool.id === IMAGINATION_TOOL_ID ? <ImaginationControls /> : (
          <section className="card"><h3>Upcoming</h3><p className="meta">This tool has no Hermes routines. Files and skills stay on Hermes profiles.</p></section>
        )}
        {tool.id !== IMAGINATION_TOOL_ID && <p className="meta">Use the gear to edit this tool, or the sidebar gear to move it or clear its login.</p>}
      </div>
      {editing && <ToolForm initial={tool} onClose={() => setEditing(false)} onSaved={onSaved} />}
    </aside>
  );
}

export function ToolMenu({
  tool,
  x,
  y,
  onClose,
  onEdit,
  onCloud,
  onOpenApp,
  onHide,
}: {
  tool: ToolSpec;
  x: number;
  y: number;
  onClose: () => void;
  onEdit: () => void;
  onCloud?: () => void;
  onOpenApp?: () => void;
  onHide?: () => void;
}) {
  const [confirm, setConfirm] = useState<"reset" | "remove" | null>(null);
  const [menuError, setMenuError] = useState("");
  useEffect(() => {
    const close = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".tool-menu")) return;
      onClose();
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [onClose]);

  if (confirm) {
    const hide = tool.builtin && !tool.hidden;
    const title = confirm === "reset" ? "Reset session" : hide ? "Hide tool" : "Remove tool";
    const body = confirm === "reset"
      ? `Clear the saved login for ${tool.name}? The page will load again.`
      : hide
        ? `Hide ${tool.name}? You can bring it back from Settings, under Tools.`
        : `Remove ${tool.name}? Its saved login for this tool is deleted.`;
    return (
      <div className="modal-back" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal">
          <h2>{title}</h2>
          <p>{body}</p>
          <div className="row-actions">
            <button className="text-btn danger" onClick={() => {
              const action = confirm === "reset"
                ? window.hermesDesk.resetToolSession(tool.id)
                : tool.builtin && tool.hidden
                  ? window.hermesDesk.restoreTool(tool.id)
                  : window.hermesDesk.removeTool(tool.id);
              void action.then(() => onClose());
            }}>{confirm === "reset" ? "Clear login" : hide ? "Hide" : tool.hidden ? "Restore" : "Remove"}</button>
            <button className="text-btn" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  const left = Math.max(8, Math.min(x, window.innerWidth - 236));
  const top = Math.max(8, Math.min(y, window.innerHeight - 240));
  return (
    <div className="menu tool-menu" role="menu" style={{ position: "fixed", left, top, bottom: "auto" }}>
      <button onClick={() => { onEdit(); onClose(); }}>Edit</button>
      <button onClick={() => {
        void window.hermesDesk.saveTool({ id: tool.id, pinned: !tool.pinned }).then(() => onClose()).catch((reason: unknown) => {
          setMenuError(plainError(reason, "That tool could not be saved."));
        });
      }}>{tool.pinned ? "Unpin" : "Pin"}</button>
      {tool.id === "cursor" && <button onClick={() => { onOpenApp?.(); onClose(); }}>Open Cursor app</button>}
      {tool.id === "cursor" && <button onClick={() => { onCloud?.(); onClose(); }}>Cloud agents</button>}
      {menuError && <p className="meta">{menuError}</p>}
      <button onClick={() => void window.hermesDesk.moveTool(tool.id, "up").then(() => onClose())}>Move up</button>
      <button onClick={() => void window.hermesDesk.moveTool(tool.id, "down").then(() => onClose())}>Move down</button>
      <button onClick={() => setConfirm("reset")}>Reset session</button>
      {tool.builtin && tool.hidden
        ? <button onClick={() => void window.hermesDesk.restoreTool(tool.id).then(() => onClose())}>Restore</button>
        : tool.builtin
          ? <button onClick={() => {
            if (onHide) onHide();
            else void window.hermesDesk.removeTool(tool.id);
            onClose();
          }}>Hide</button>
          : <button onClick={() => setConfirm("remove")}>Remove</button>}
    </div>
  );
}
