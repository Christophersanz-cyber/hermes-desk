import { useEffect, useState } from "react";

/**
 * Chat-bar chip: can the phone's text tools reach this chat's brain right now?
 * The laptop decides (phone polled in the last 45 seconds, Texts on, brain supports MCP);
 * this only shows it, and the tooltip says why when they are not available.
 */
export function PhoneToolsChip({ slug, brainKey = "", waiting = 0, onOpen }: { slug: string; brainKey?: string; waiting?: number; onOpen?: () => void }) {
  const [state, setState] = useState<{ available: boolean; reason: string } | null>(null);

  useEffect(() => {
    let live = true;
    const api = window.hermesDesk;
    if (typeof api.phoneTools !== "function") return;
    const read = () => {
      void api.phoneTools(slug).then((next) => { if (live && next) setState(next); }).catch(() => undefined);
    };
    read();
    const timer = setInterval(read, 15_000);
    return () => { live = false; clearInterval(timer); };
  }, [slug, brainKey]);

  if (!state) return null;
  const label = state.available ? "Texts ready" : "Texts off";
  const title = state.available ? "The phone's text tools are available to this chat's brain." : state.reason;
  const base = `${label}. ${title}`;
  const extra = waiting > 0 ? ` · ${waiting} waiting` : "";
  const aria = waiting > 0 ? `${label}. ${waiting} ${waiting === 1 ? "text is" : "texts are"} waiting for your OK. Open Texts.` : onOpen ? `${base} Open Texts.` : base;
  const className = `phone-tools-chip ${state.available ? "ready" : "off"}${waiting > 0 ? " waiting" : ""}`;
  if (!onOpen) {
    return <span className={className} title={title} aria-label={base} role="status">{label}{extra}</span>;
  }
  return (
    <button type="button" className={className} title={title} aria-label={aria} data-testid="texts-pill" onClick={onOpen}>
      {label}{extra}
    </button>
  );
}
