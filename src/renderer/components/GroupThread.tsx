import { useEffect, useRef, useState } from "react";
import type { DeskGroup, DeskMessage, DeskPage } from "../../shared/types";
import { MarkdownView } from "./MarkdownView";
import { PageCard, PageView } from "./PageView";
import { QuestionCard } from "./QuestionCard";
import { SendIcon } from "../icons";
import { LiveStatus, WorkedStamp } from "./LiveStatus";
import { JumpToLatest, useChatFollow } from "./JumpToLatest";

export function GroupThread({ group, onDeleted }: { group: DeskGroup; onDeleted?: () => void }) {
  const slug = `group-${group.id}`;
  const [messages, setMessages] = useState<DeskMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [live, setLive] = useState("");
  const [workStart, setWorkStart] = useState<string | null>(null);
  const [openPage, setOpenPage] = useState<DeskPage | null>(null);
  const requestRef = useRef("");
  const chatScroll = useChatFollow(slug, messages, `${working ? 1 : 0}|${live}`);

  useEffect(() => {
    void window.hermesDesk.messages(slug).then(setMessages).catch((error: Error) => setNotice(error.message));
    void window.hermesDesk.markRead(slug);
  }, [slug]);

  useEffect(() => window.hermesDesk.onChat(({ requestId, event }) => {
    if (requestId !== requestRef.current) return;
    if (event.type === "status") setNotice(event.text);
    if (event.type === "activity") setLive(event.text);
    if (event.type === "start") setWorkStart(event.startedAt);
    if (event.type === "approval" || event.type === "clarify") {
      void window.hermesDesk.messages(slug).then(setMessages);
    }
    if (event.type === "done" || event.type === "error") {
      setWorking(false);
      if (event.type === "error") setNotice(event.text);
      void window.hermesDesk.messages(slug).then(setMessages);
    }
  }), [slug]);

  async function send() {
    const text = draft.trim();
    if (!text || working) return;
    setLive("");
    setWorkStart(null);
    setDraft("");
    setWorking(true);
    setNotice("");
    chatScroll.pin();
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
    <div className="group-thread">
      <header className="group-head">
        <strong>{group.name}</strong>
        <span>{count}. Each member answers in this chat.</span>
        <button className="text-btn danger" type="button" onClick={() => {
          void window.hermesDesk.deleteGroup(group.id).then(() => onDeleted?.());
        }}>Delete group</button>
      </header>
      <div className={openPage ? "page-split" : "chat-flow"}>
      {openPage && <PageView page={openPage} onClose={() => setOpenPage(null)} onPage={setOpenPage} />}
      <div className={openPage ? "page-chat" : "chat-flow"}>
      <div className="messages-wrap">
      <div className="messages" ref={chatScroll.ref}>
        {!messages.length && <div className="empty">Messages in this group stay on this computer.</div>}
        {messages.map((message) => (
          <article key={message.id} className={`msg ${message.role}`}>
            {message.role === "approval" ? (
              <div className="banner">
                <strong>Approval</strong>
                <p>{message.text}</p>
                {message.approvalState === "pending" ? (
                  <div className="row-actions">
                    <button className="text-btn primary" type="button" onClick={() => void window.hermesDesk.answerApproval(message.id, "once").then(() => window.hermesDesk.messages(slug).then(setMessages))}>Once</button>
                    <button className="text-btn danger" type="button" onClick={() => void window.hermesDesk.answerApproval(message.id, "deny").then(() => window.hermesDesk.messages(slug).then(setMessages))}>Deny</button>
                  </div>
                ) : (
                  <p>{message.approvalState === "once" ? "Allowed once" : "Denied"}</p>
                )}
              </div>
            ) : (
              <>
                {message.role !== "user" && <span className="meta">{message.model || message.role}</span>}
                {!message.clarify && (
                  <div className="bubble">{message.role === "assistant" ? <MarkdownView text={message.text} /> : <p>{message.text}</p>}</div>
                )}
                {message.role === "assistant" && <WorkedStamp worked={message.worked} />}
                {message.page && <PageCard title={message.page.title} onOpen={() => { void window.hermesDesk.page(message.page!.id).then(setOpenPage); }} />}
                {(message.question || message.clarify) && <QuestionCard slug={slug} message={message} />}
              </>
            )}
          </article>
        ))}
      </div>
      <JumpToLatest visible={chatScroll.away} fresh={chatScroll.fresh} onJump={chatScroll.jump} />
      </div>
      {working && <LiveStatus text={live} startedAt={workStart} />}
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
      </div>
      </div>
    </div>
  );
}
