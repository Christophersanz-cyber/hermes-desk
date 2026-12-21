import { useEffect, type ReactNode } from "react";
import { CloseIcon } from "../icons";

export function DetailModal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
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
          <h2 id="detail-modal-title">{title}</h2>
          <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="detail-modal-body">{children}</div>
        <div className="row-actions">
          <button className="text-btn primary" type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function CalendarDetailBody({ event }: {
  event: {
    title: string;
    start: string;
    end: string;
    location?: string;
    attendees?: string[];
    description?: string;
    meetingUrl?: string;
  };
}) {
  const range = `${new Date(event.start).toLocaleString()} – ${new Date(event.end).toLocaleTimeString()}`;
  return (
    <>
      <p><strong>{event.title}</strong></p>
      <p className="meta">{range}</p>
      {event.location && <p><span className="meta">Location · </span>{event.location}</p>}
      {event.attendees?.length ? (
        <p><span className="meta">Attendees · </span>{event.attendees.join(", ")}</p>
      ) : null}
      {event.description && <div className="detail-scroll"><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{event.description}</p></div>}
      {event.meetingUrl && (
        <button className="text-btn" type="button" onClick={() => void window.hermesDesk.openExternal(event.meetingUrl!)}>Open meeting link</button>
      )}
    </>
  );
}