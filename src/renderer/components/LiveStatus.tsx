import { liveStatusText } from "../../shared/live-status";

/**
 * The line under the chat while a bot works. It shows the latest step the brain really reported
 * (a tool call, a command, a file it opened) with a light sweep across the text, or "Thinking…"
 * when the brain has not reported a step. It never makes one up.
 */
export function LiveStatus({ text }: { text: string | null | undefined }) {
  const line = liveStatusText(text);
  return (
    <div className="working live-status" role="status" aria-live="polite">
      <span className="shimmer-text" data-testid="live-status" title={line}>{line}</span>
    </div>
  );
}
