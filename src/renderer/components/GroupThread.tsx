import { useEffect, useRef, useState } from "react";
import type { DeskGroup, DeskMessage } from "../../shared/types";
import { MarkdownView } from "./MarkdownView";
import { SendIcon } from "../icons";

export function GroupThread({ group }: { group: DeskGroup }) {
  const slug = `group-${group.id}`;
  const [messages, setMessages] = useState<DeskMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const requestRef = useRef("");
  const scroller = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void window.hermesDesk.messages(slug).then(setMessages).catch((error: Error) => setNotice(error.message));
    void window.hermesDesk.markRead(slug);
  }, [slug]);

  useEffect(() => window.hermesDesk.onChat(({ requestId, event }) => {
    if (requestId !== requestRef.current) return;
    if (event.type === "status") setNotice(event.text);
    if (event.type === "done" || event.type === "error") {
      setWorking(false);
      if (event.type === "error") setNotice(event.text);
      void window.hermesDesk.messages(slug).then(setMessages);
    }
  }), [slug]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages, working]);

  async function send() {
    const text = draft.trim();
    if (!text || working) return;
    setDraft("");
    setWorking(true);
    setNotice("");
    const requestId = crypto.randomUUID();
    requestRef.current = requestId;
    setMessages((current) => [...current, {
      id: requestId,
      role: "user",
      text,
      createdAt: new Date().toISOString(),
      parentId: null,
      attachments: [],
      reactions: [],
    }]);
    try {
      await window.hermesDesk.startChat({ requestId, slug, text, parentId: null, attachments: [] });
    } catch (error) {
      setWorking(false);
      setNotice(error instanceof Error ? error.message : "The message was not sent.");
    }
  }

  const count = group.members.length === 1 ? "1 bot" : `${group.members.length} bots`;
  return (
    <>
      <header className="group-head">
        <strong>{group.name}</strong>
        <span>{count}. Each member answers in this chat.</span>
      </header>
      <div className="messages" ref={scroller}>
        {!messages.length && <div className="empty">Messages in this group stay on this computer.</div>}
        {messages.map((message) => (
          <article key={message.id} className={`msg ${message.role}`}>
            {message.role !== "user" && <span className="meta">{message.model || message.role}</span>}
            <div className="bubble">{message.role === "assistant" ? <MarkdownView text={message.text} /> : <p>{message.text}</p>}</div>
          </article>
        ))}
      </div>
      {notice && <p className="meta" role="status">{notice}</p>}
      <div className="composer-wrap">
        <div className="composer">
          <textarea aria-label={`Message ${group.name}`} placeholder={`Message ${group.name}`} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }} />
          <button className="send-btn" aria-label="Send" disabled={!draft.trim() || working} onClick={() => void send()}><SendIcon /></button>
        </div>
      </div>
    </>
  );
}
