import { useEffect, useState } from "react";
import { selectionLabel, type ModelChoice, type ModelGroupView, type ModelProvider } from "../../shared/models";

export function ModelPicker({
  choice,
  open,
  onOpenChange,
  onChange,
}: {
  choice: ModelChoice;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (choice: ModelChoice) => void;
}) {
  const [groups, setGroups] = useState<ModelGroupView[] | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancel = false;
    void window.hermesDesk.modelCatalog().then((next) => {
      if (!cancel) setGroups(next);
    }).catch(() => {
      if (!cancel) setGroups([]);
    });
    return () => { cancel = true; };
  }, [open]);

  function connect(target: ModelGroupView["connect"]) {
    onOpenChange(false);
    if (target === "settings") {
      window.location.hash = "#/settings";
      return;
    }
    window.location.hash = "";
    window.dispatchEvent(new CustomEvent("mybot-open", { detail: target }));
  }

  function pick(provider: ModelProvider, model: string) {
    onChange({ mode: "manual", provider, model });
    onOpenChange(false);
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-btn" aria-label="Model" aria-expanded={open} onClick={() => onOpenChange(!open)}>
        <span className="brain-spark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path className="star-lg" d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
            <path className="star-sm" d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
          </svg>
        </span>
        <span className="model-label">{selectionLabel(choice)}</span>
        <span className="brain-caret">▾</span>
      </button>
      {open && (
        <div className="model-menu" role="menu">
          <button type="button" className={choice.mode === "auto" ? "on" : ""} onClick={() => { onChange({ ...choice, mode: "auto" }); onOpenChange(false); }}>Auto</button>
          {(groups ?? []).map((group) => (
            <div key={group.id} className="model-group">
              <div className="model-group-head">
                <strong>{group.label}</strong>
                {!group.connected && <span>Not connected</span>}
                {!group.connected && <button type="button" className="text-btn" onClick={() => connect(group.connect)}>Connect</button>}
              </div>
              {group.connected && group.models.map((model) => (
                <button
                  type="button"
                  key={model.id}
                  className={choice.mode === "manual" && choice.provider === group.id && choice.model === model.id ? "on" : ""}
                  onClick={() => pick(group.id, model.id)}
                >{model.label}</button>
              ))}
            </div>
          ))}
          {groups === null && <p className="meta">Reading connected models…</p>}
        </div>
      )}
    </div>
  );
}
