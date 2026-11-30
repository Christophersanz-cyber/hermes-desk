import { useEffect, useId, useState } from "react";
import { meterLines, meterPercent, type MeterSnapshot } from "../../shared/usage-meter";

const RADIUS = 7;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Pure ring: grey and empty when usage is unknown, a dot for local brains. */
export function UsageRing({ snapshot, size = 18 }: { snapshot: MeterSnapshot | null; size?: number }) {
  const percent = snapshot ? meterPercent(snapshot) : null;
  const state = snapshot?.state ?? "unknown";
  const filled = percent === null ? 0 : Math.min(100, Math.max(0, percent));
  return (
    <svg className={`usage-ring ${state}`} width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" data-state={state} data-percent={percent ?? ""}>
      <circle className="usage-ring-track" cx="9" cy="9" r={RADIUS} fill="none" strokeWidth="2.4" />
      {state === "local"
        ? <circle className="usage-ring-dot" cx="9" cy="9" r="3" />
        : filled > 0 && (
          <circle
            className="usage-ring-fill"
            cx="9"
            cy="9"
            r={RADIUS}
            fill="none"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={`${(filled / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            transform="rotate(-90 9 9)"
          />
        )}
    </svg>
  );
}

export function meterLabel(snapshot: MeterSnapshot | null, timezone?: string, now = Date.now()): string[] {
  if (!snapshot) return ["No usage data"];
  return meterLines(snapshot, now, timezone && timezone !== "system" ? timezone : undefined);
}

/**
 * Chat-bar usage ring with a hover/focus tooltip. The laptop does the reading; this only shows it.
 * `brainKey` is the chat's model choice: when it changes (Claude → ChatGPT → Grok Build), the ring
 * drops the old brain's numbers at once and asks for the new brain's reading.
 */
export function UsageMeter({ slug, timezone, refreshKey = 0, brainKey = "" }: { slug: string; timezone?: string; refreshKey?: number; brainKey?: string }) {
  const [view, setView] = useState<{ brain: string; snapshot: MeterSnapshot } | null>(null);
  const [open, setOpen] = useState(false);
  const tipId = useId();

  // A new chat or a new brain: never keep showing the previous brain's numbers.
  useEffect(() => { setView(null); }, [slug, brainKey]);

  useEffect(() => {
    let live = true;
    const api = window.hermesDesk;
    if (typeof api.usageMeter !== "function") return;
    void api.usageMeter(slug, refreshKey > 0).then((next) => {
      if (!live) return;
      // Only show a reading that belongs to the brain the laptop says this chat follows.
      setView(next.snapshot.brain === next.brain ? { brain: next.brain, snapshot: next.snapshot } : null);
    }).catch(() => undefined);
    const off = typeof api.onUsageMeter === "function"
      ? api.onUsageMeter((next) => { setView((current) => (current && current.brain === next.brain ? { brain: current.brain, snapshot: next } : current)); })
      : () => undefined;
    return () => { live = false; off(); };
  }, [slug, refreshKey, brainKey]);

  const snapshot = view?.snapshot ?? null;

  const lines = meterLabel(snapshot, timezone);
  return (
    <span className="usage-meter" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="icon-btn usage-meter-btn"
        aria-label={`Plan usage: ${lines.join(". ")}`}
        aria-describedby={open ? tipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((current) => !current)}
      >
        <UsageRing snapshot={snapshot} />
      </button>
      {open && (
        <span className="usage-tip" role="tooltip" id={tipId}>
          {lines.map((line, index) => <span key={index} className={index === 0 ? "usage-tip-title" : "usage-tip-line"}>{line}</span>)}
        </span>
      )}
    </span>
  );
}
