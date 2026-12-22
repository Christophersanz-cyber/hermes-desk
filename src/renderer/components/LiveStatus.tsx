import { useEffect, useState } from "react";
import { formatElapsed, liveStatusText, spanMs, workedLabel } from "../../shared/live-status";
import { Halo } from "./Halo";

/** A ticking m:ss counter from a real start time; nothing is shown until that time is known. */
export function ElapsedTimer({ startedAt, now }: { startedAt: string | null | undefined; now?: number }) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt || now !== undefined) return undefined;
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt, now]);
  const ms = spanMs(startedAt, now ?? tick);
  if (ms === null) return null;
  return <span className="elapsed" data-testid="live-elapsed" aria-hidden="true">{formatElapsed(ms)}</span>;
}

/**
 * The line under the chat while a bot works. It shows the latest step the brain really reported
 * (a tool call, a command, a file it opened) with a light sweep across the text, or "Thinking…"
 * when the brain has not reported a step. It never makes one up. The counter beside it counts
 * from the real start of the work (the time Elevate OS received the message).
 */
export function LiveStatus({ text, startedAt, now, color }: { text: string | null | undefined; startedAt?: string | null; now?: number; color?: string }) {
  const line = liveStatusText(text);
  return (
    <div className="working live-status" role="status" aria-live="polite">
      {color && <Halo size={28} color={color} state="thinking" className="live-halo" />}
      <span className="shimmer-text" data-testid="live-status" title={line}>{line}</span>
      <ElapsedTimer startedAt={startedAt} now={now} />
    </div>
  );
}

/** "Worked for 34s" on a finished reply, from the timestamps saved with it. */
export function WorkedStamp({ worked }: { worked?: { startedAt: string; finishedAt: string } | null }) {
  const label = workedLabel(worked);
  return label ? <p className="worked-stamp" data-testid="worked-stamp">{label}</p> : null;
}
