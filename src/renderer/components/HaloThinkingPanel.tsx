import { useState } from "react";
import type { ElevationHaloStep } from "../../shared/elevation";
import { formatWorked, spanMs, workedLabel } from "../../shared/live-status";
import { ElapsedTimer } from "./LiveStatus";

export function HaloThinkingPanel({
  running,
  startedAt,
  finishedAt,
  steps,
  thinking,
  defaultOpen = false,
}: {
  running: boolean;
  startedAt: string | null;
  finishedAt?: string | null;
  steps: ElevationHaloStep[];
  thinking: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const worked = !running && startedAt && finishedAt
    ? workedLabel({ startedAt, finishedAt })
    : null;
  const finishedMs = !running && startedAt && finishedAt ? spanMs(startedAt, finishedAt) : null;
  const latest = steps.at(-1)?.label;
  const hasDetail = steps.length > 0 || Boolean(thinking.trim());

  return (
    <div className={`halo-thinking${open ? " open" : ""}${running ? " running" : ""}`} data-testid="halo-thinking">
      <button
        type="button"
        className="halo-thinking-toggle"
        aria-expanded={open}
        aria-controls="halo-thinking-body"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="halo-thinking-caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
        <span className="halo-thinking-title">{running ? "Halo is thinking…" : "Halo is thinking"}</span>
        {running && latest && latest !== "Halo is thinking…" ? <span className="halo-thinking-latest">{latest}</span> : null}
        {running ? <ElapsedTimer startedAt={startedAt} /> : null}
        {!running && worked ? <span className="halo-thinking-worked">{worked}</span> : null}
        {!running && !worked && finishedMs !== null ? <span className="halo-thinking-worked">{formatWorked(finishedMs)}</span> : null}
      </button>
      {open && (
        <div id="halo-thinking-body" className="halo-thinking-body" role="region" aria-label="Halo thinking details">
          {!hasDetail && <p className="halo-thinking-empty">{running ? "Waiting for the first step from Halo…" : "Halo did not report steps for this reply."}</p>}
          {steps.length > 0 && (
            <ol className="halo-thinking-steps">
              {steps.map((step) => (
                <li key={step.id}>
                  <strong>{step.label}</strong>
                  {step.detail ? <span>{step.detail}</span> : null}
                </li>
              ))}
            </ol>
          )}
          {thinking.trim() ? (
            <pre className="halo-thinking-text">{thinking}</pre>
          ) : null}
        </div>
      )}
    </div>
  );
}
