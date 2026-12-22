import { useEffect, type ReactNode } from "react";
import type { DeskBriefDetail, DeskBriefSubItem, DeskBriefTask, DeskCalendarEvent, DeskMailRecapItem, DeskNotificationItem } from "../../shared/desk-brief";
import { calendarOpenLabel } from "../../shared/desk-brief";
import { formatCalendarInstant, isDateOnlyCalendarValue } from "../../shared/desk-calendar";
import { CloseIcon } from "../icons";

export function DetailModal({
  title,
  children,
  onClose,
  onBack,
  actions,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onBack?: () => void;
  actions?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-back detail-modal-back" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-modal-title">
        <div className="detail-modal-head">
          {onBack ? <button className="text-btn" type="button" onClick={onBack}>← Back</button> : <span />}
          <h2 id="detail-modal-title">{title}</h2>
          <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="detail-modal-body">{children}</div>
        <div className="row-actions detail-modal-foot">
          {actions}
          <button className="text-btn primary" type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function CalendarDetailBody({ event }: {
  event: DeskCalendarEvent;
  onOpenSource?: () => void;
}) {
  const range = isDateOnlyCalendarValue(event.start)
    ? `${formatCalendarInstant(event.start)} – ${formatCalendarInstant(event.end)}`
    : `${new Date(event.start).toLocaleString()} – ${new Date(event.end).toLocaleTimeString()}`;
  return (
    <>
      <p><strong>{event.title}</strong></p>
      <p className="meta">{range}</p>
      {(event.calendarName || event.provider) && (
        <p><span className="meta">Calendar · </span>{event.calendarName || (event.provider === "outlook" ? "Outlook Calendar" : event.provider === "google" ? "Google Calendar" : "Calendar")}</p>
      )}
      {event.organizer && <p><span className="meta">Organizer · </span>{event.organizer}</p>}
      {event.location && <p><span className="meta">Location · </span>{event.location}</p>}
      {event.attendees?.length ? (
        <p><span className="meta">Attendees · </span>{event.attendees.join(", ")}</p>
      ) : null}
      {event.description && <div className="detail-scroll"><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{event.description}</p></div>}
    </>
  );
}

function MotionLinkRow({ url, label }: { url?: string; label: string }) {
  if (!url) return null;
  return <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openExternal(url)}>{label}</button>;
}

export function TaskDetailBody({
  task,
  onDrillSub,
}: {
  task: DeskBriefTask;
  onDrillSub?: (item: DeskBriefSubItem) => void;
}) {
  return (
    <>
      <p><strong>{task.tool}</strong> · {task.status}</p>
      <p className="meta">Started {new Date(task.createdAt).toLocaleString()}{task.updatedAt ? ` · updated ${new Date(task.updatedAt).toLocaleString()}` : ""}</p>
      <MotionLinkRow url={task.sourceUrl} label="Open source" />
      {task.output && (
        <div className="detail-scroll" role="log" aria-label="Task output">
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{task.output}</p>
        </div>
      )}
      {task.logs.length > 0 && (
        <div className="detail-scroll">
          <p className="meta">Logs</p>
          <ul className="detail-log-list">
            {task.logs.map((line, index) => <li key={`${task.id}-log-${index}`}>{line}</li>)}
          </ul>
        </div>
      )}
      {task.subItems?.length ? (
        <div className="detail-subcards">
          <p className="meta">Items in this brief</p>
          {task.subItems.map((item) => (
            <button key={item.id} type="button" className="detail-subcard" onClick={() => onDrillSub?.(item)}>
              <strong>{item.title}</strong>
              {item.detail && <span className="meta">{item.detail.slice(0, 160)}</span>}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function MailDetailBody({ mail, onOpenSource }: { mail: DeskMailRecapItem; onOpenSource?: () => void }) {
  return (
    <>
      {mail.from && <p><span className="meta">From · </span>{mail.from}</p>}
      {mail.subject && <p><span className="meta">Subject · </span>{mail.subject}</p>}
      <p className="meta">{new Date(mail.at).toLocaleString()}</p>
      <div className="detail-scroll"><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{mail.body}</p></div>
      <MotionLinkRow url={mail.sourceUrl} label={mail.sourceLabel ? `Open ${mail.sourceLabel}` : "Open webmail"} />
      {mail.filePath && (
        <button className="text-btn" type="button" onClick={() => { onOpenSource?.(); void window.hermesDesk.elevation?.openLocalFile(mail.filePath!); }}>
          Open local recap file
        </button>
      )}
    </>
  );
}

export function NotificationDetailBody({ item }: { item: DeskNotificationItem }) {
  return (
    <>
      <p className="meta">{item.kind === "approval" ? "Approval" : "Alert"} · {new Date(item.at).toLocaleString()}</p>
      {item.sourceLabel && <p><span className="meta">Source · </span>{item.sourceLabel}</p>}
      <p style={{ whiteSpace: "pre-wrap" }}>{item.detail}</p>
    </>
  );
}

export function SubItemDetailBody({ item }: { item: DeskBriefSubItem }) {
  return (
    <>
      <p><strong>{item.title}</strong></p>
      {item.start && <p className="meta">{formatCalendarInstant(item.start)}{item.end ? ` – ${formatCalendarInstant(item.end)}` : ""}</p>}
      {item.detail && <div className="detail-scroll"><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{item.detail}</p></div>}
      {item.sourceUrl && (
        <button className="text-btn primary" type="button" onClick={() => void window.hermesDesk.openExternal(item.sourceUrl!)}>Open source</button>
      )}
    </>
  );
}

export function detailTitleFor(stack: DeskBriefDetail): string {
  if (stack.kind === "calendar") return stack.event.title;
  if (stack.kind === "task") return stack.task.title;
  if (stack.kind === "mail") return stack.mail.title;
  if (stack.kind === "notification") return stack.item.title;
  return stack.item.title;
}

export function renderBriefDetailBody(
  detail: DeskBriefDetail,
  handlers: {
    onDrillSub?: (item: DeskBriefSubItem) => void;
    onOpenSource?: () => void;
  } = {},
): ReactNode {
  if (detail.kind === "calendar") return <CalendarDetailBody event={detail.event} onOpenSource={handlers.onOpenSource} />;
  if (detail.kind === "task") return <TaskDetailBody task={detail.task} onDrillSub={handlers.onDrillSub} />;
  if (detail.kind === "mail") return <MailDetailBody mail={detail.mail} onOpenSource={handlers.onOpenSource} />;
  if (detail.kind === "notification") return <NotificationDetailBody item={detail.item} />;
  return <SubItemDetailBody item={detail.item} />;
}

export function sourceActionFor(
  detail: DeskBriefDetail,
  handlers: { goToBot?: (botId: string) => void },
): ReactNode {
  if (detail.kind === "task" && detail.task.sourceUrl) {
    return (
      <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openExternal(detail.task.sourceUrl!)}>Go to source</button>
    );
  }
  if (detail.kind === "task" && detail.task.botId && handlers.goToBot) {
    return <button className="text-btn" type="button" onClick={() => handlers.goToBot?.(detail.task.botId!)}>Open bot thread</button>;
  }
  if (detail.kind === "notification" && detail.item.botId && handlers.goToBot) {
    return <button className="text-btn" type="button" onClick={() => handlers.goToBot?.(detail.item.botId!)}>Open approval chat</button>;
  }
  if (detail.kind === "calendar") {
    const event = detail.event;
    return (
      <>
        {event.meetingUrl ? (
          <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openExternal(event.meetingUrl!)}>Join meeting</button>
        ) : null}
        {(event.sourceUrl || event.htmlLink) ? (
          <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openExternal(event.sourceUrl || event.htmlLink!)}>
            {calendarOpenLabel(event)}
          </button>
        ) : null}
      </>
    );
  }
  return null;
}