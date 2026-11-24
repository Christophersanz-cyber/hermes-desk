import { useEffect, useState } from "react";
import type { ToolDraft, ToolSpec } from "../../shared/tools";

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

  async function submit() {
    const draft: ToolDraft = { id: initial?.id, name, url, icon, iconData, openAllHttps, pinned };
    setBusy(true);
    try {
      const tool = await window.hermesDesk.saveTool(draft);
      onSaved(tool);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That tool could not be saved.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={initial ? "Edit tool" : "Add tool"}>
      <form className="modal tool-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2>{initial ? "Edit tool" : "Add tool"}</h2>
        <p className="meta">The address has to be https. The tool keeps its own login on this computer.</p>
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

export function ToolMenu({
  tool,
  x,
  y,
  onClose,
  onEdit,
}: {
  tool: ToolSpec;
  x: number;
  y: number;
  onClose: () => void;
  onEdit: () => void;
}) {
  const [confirm, setConfirm] = useState<"reset" | "remove" | null>(null);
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
      <button onClick={() => void window.hermesDesk.moveTool(tool.id, "up").then(() => onClose())}>Move up</button>
      <button onClick={() => void window.hermesDesk.moveTool(tool.id, "down").then(() => onClose())}>Move down</button>
      <button onClick={() => setConfirm("reset")}>Reset session</button>
      {tool.builtin && tool.hidden
        ? <button onClick={() => void window.hermesDesk.restoreTool(tool.id).then(() => onClose())}>Restore</button>
        : <button onClick={() => setConfirm("remove")}>{tool.builtin ? "Hide" : "Remove"}</button>}
    </div>
  );
}
