import { useState } from "react";
import type { WebOsQuestionThread } from "../../shared/web-os-desktop";

export function ElevationClientQuestions({
  threads,
  loading,
  error,
  replyLabel = "Reply to client",
  sendLabel = "Send reply",
  empty = "No client questions yet.",
  onRetry,
  onReply,
}: {
  threads: WebOsQuestionThread[];
  loading: boolean;
  error: string | null;
  replyLabel?: string;
  sendLabel?: string;
  empty?: string;
  onRetry: () => void;
  onReply: (dealId: string, reply: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  if (error) {
    return (
      <div className="elevation-error" role="alert">
        <p>{error}</p>
        <button className="text-btn primary" type="button" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (loading) return <p className="meta">Loading client questions…</p>;
  if (!threads.length) return <p className="meta">{empty}</p>;
  return (
    <div className="elevation-questions">
      {threads.map((thread) => (
        <QuestionThreadCard
          key={thread.id}
          thread={thread}
          replyLabel={replyLabel}
          sendLabel={sendLabel}
          onReply={onReply}
        />
      ))}
    </div>
  );
}

function QuestionThreadCard({
  thread,
  replyLabel,
  sendLabel,
  onReply,
}: {
  thread: WebOsQuestionThread;
  replyLabel: string;
  sendLabel: string;
  onReply: (dealId: string, reply: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  return (
    <article className="elevation-question-thread">
      <header className="elevation-question-head">
        <div>
          <strong>{thread.businessName || "Engagement"}</strong>
          <p className="meta">{[thread.contactName, thread.clientEmail].filter(Boolean).join(" · ") || "Client"}</p>
        </div>
        {thread.needsReply ? <span className="elevation-pill elevation-awaiting">Awaiting reply</span> : <span className="elevation-pill">Replied</span>}
      </header>
      <ol className="elevation-question-messages">
        {thread.messages.map((message) => (
          <li key={message.id} className={message.role === "advisor" ? "advisor" : "client"}>
            <span className="meta">{message.role === "advisor" ? "Advisor" : (message.authorName || thread.contactName || "Client")}</span>
            <p>{message.body}</p>
            {message.createdAt ? <span className="meta">{new Date(message.createdAt).toLocaleString()}</span> : null}
          </li>
        ))}
      </ol>
      <label className="elevation-field">
        {replyLabel}
        <textarea
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Write a reply the client will see in Elevate Web OS"
        />
      </label>
      <div className="row-actions">
        <button
          className="text-btn primary"
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => {
            setBusy(true);
            setStatus("");
            void onReply(thread.dealId, draft.trim()).then((result) => {
              setBusy(false);
              if (!result.ok) {
                setStatus(result.message || "The reply could not be sent.");
                return;
              }
              setDraft("");
              setStatus("Reply sent to the client.");
            }).catch((error: unknown) => {
              setBusy(false);
              setStatus(error instanceof Error ? error.message : "The reply could not be sent.");
            });
          }}
        >{busy ? "Sending..." : sendLabel}</button>
        {status ? <span className="meta" role="status">{status}</span> : null}
      </div>
    </article>
  );
}
