import { useEffect, useState } from "react";
import type { FallbackStatus } from "../../shared/api";
import type { BrainId } from "../../shared/brain";
import { brainName, cleanFallback, DEFAULT_FALLBACK_ORDER, formatClock } from "../../shared/fallback";
import type { DeskSettings } from "../../shared/types";

const BRAIN_HINT: Record<BrainId, string> = {
  claude: "Claude subscription (Claude Code)",
  chatgpt: "ChatGPT subscription (Codex)",
  grok: "SuperGrok subscription (Grok Build)",
  nous: "Nous Portal",
  ollama: "Ollama on this computer, free",
};

export function moveBrain(order: BrainId[], index: number, step: -1 | 1): BrainId[] {
  const target = index + step;
  if (target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Settings card for the brain fallback order. Only subscriptions and free brains; never a paid API key. */
export function FallbackSettings({ settings, save }: { settings: DeskSettings; save: (patch: Partial<DeskSettings>) => void }) {
  const fallback = cleanFallback(settings.fallback);
  const [status, setStatus] = useState<FallbackStatus | null>(null);
  const timezone = settings.timezone && settings.timezone !== "system" ? settings.timezone : undefined;

  useEffect(() => {
    if (typeof window.hermesDesk.fallbackStatus !== "function") return;
    void window.hermesDesk.fallbackStatus().then(setStatus).catch(() => setStatus(null));
  }, [settings.fallback]);

  const set = (patch: Partial<typeof fallback>) => save({ fallback: { ...fallback, ...patch } });
  const now = Date.now();
  return (
    <section className="set-group" aria-label="Brain fallback">
      <h2>Brain fallback</h2>
      <div className="set-card">
        <div className="set-row">
          <div className="grow">
            <strong>Switch brains when one runs out</strong>
            <p>When a brain hits its plan limit, is not installed, or is offline, the next one in this list answers. A signed-out Claude, ChatGPT, or Grok shows Sign in and stays on that brain. Only your subscriptions and free local brains are used. Paid API keys are never used as a fallback.</p>
          </div>
          <button type="button" className={fallback.enabled ? "toggle on" : "toggle"} aria-label="Switch brains when one runs out" aria-pressed={fallback.enabled} onClick={() => set({ enabled: !fallback.enabled })}><i /></button>
        </div>
        <ol className="fallback-order" aria-label="Fallback order">
          {fallback.order.map((brain, index) => {
            const until = status?.cooldowns[brain];
            return (
              <li key={brain}>
                <span className="fallback-rank">{index + 1}</span>
                <span className="fallback-name"><strong>{brainName(brain)}</strong><br /><span className="meta">{BRAIN_HINT[brain]}</span></span>
                {until && until > now && <span className="fallback-cool">Resting until {formatClock(until, now, timezone)}</span>}
                <button type="button" className="text-btn" aria-label={`Move ${brainName(brain)} up`} disabled={index === 0} onClick={() => set({ order: moveBrain(fallback.order, index, -1) })}>↑</button>
                <button type="button" className="text-btn" aria-label={`Move ${brainName(brain)} down`} disabled={index === fallback.order.length - 1} onClick={() => set({ order: moveBrain(fallback.order, index, 1) })}>↓</button>
              </li>
            );
          })}
        </ol>
        <div className="set-row">
          <div className="grow">
            <p className="meta">
              {status?.lastSync
                ? `Bot profiles updated ${formatClock(Date.parse(status.lastSync.at), now, timezone)}: ${status.lastSync.rows.filter((row) => row.written).length} changed.`
                : "Bot profiles use this order through Hermes."}
            </p>
          </div>
          <button type="button" className="text-btn" onClick={() => set({ order: [...DEFAULT_FALLBACK_ORDER] })}>Reset order</button>
        </div>
      </div>
    </section>
  );
}
