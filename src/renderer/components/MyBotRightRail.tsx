import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CalendarRailView } from "../../shared/desk-calendar-window";
import { calendarWindowForView } from "../../shared/desk-calendar-window";
import type { DeskBriefDetail, DeskBriefSnapshot, DeskBriefSubItem, DeskCalendarEvent } from "../../shared/desk-brief";
import { CalendarRailWidget } from "./CalendarRailWidget";
import { listEventsForView } from "./calendar-rail-utils";
import { DEFAULT_RIGHT_RAIL_ORDER, type RightRailSectionId } from "../../shared/rail-layout";
import { CloseIcon } from "../icons";
import {
  DetailModal,
  detailTitleFor,
  renderBriefDetailBody,
  sourceActionFor,
} from "./DetailModal";

const SECTION_LABELS: Record<RightRailSectionId, string> = {
  calendar: "Calendar",
  tasks: "Tasks & Brief",
  mail: "Mail",
  notifications: "Notifications",
};

export function MyBotRightRail({
  order,
  onOrder,
  rightOpen,
  onClose,
  onPersistOrder,
  onOpenBot,
}: {
  order: RightRailSectionId[];
  onOrder: (next: RightRailSectionId[]) => void;
  rightOpen: boolean;
  onClose: () => void;
  onPersistOrder: (next: RightRailSectionId[]) => void;
  onOpenBot?: (slug: string) => void;
}) {
  const [brief, setBrief] = useState<DeskBriefSnapshot | null>(null);
  const [calView, setCalView] = useState<CalendarRailView>("month");
  const [calAnchor, setCalAnchor] = useState(() => new Date());
  const [calSelected, setCalSelected] = useState(() => new Date());
  const [calEvents, setCalEvents] = useState<DeskCalendarEvent[]>([]);
  const [stack, setStack] = useState<DeskBriefDetail[]>([]);
  const [dragSection, setDragSection] = useState<RightRailSectionId | null>(null);
  const [dropBefore, setDropBefore] = useState<RightRailSectionId | null>(null);

  useEffect(() => {
    let cancel = false;
    const load = () => {
      void window.hermesDesk.deskBrief?.().then((snap) => {
        if (!cancel) setBrief(snap);
      }).catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 8000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let cancel = false;
    const load = () => {
      const windowRange = calendarWindowForView(calView, calAnchor);
      void window.hermesDesk.deskBriefCalendar?.(windowRange).then((rows) => {
        if (!cancel) setCalEvents(Array.isArray(rows) ? rows : []);
      }).catch(() => {
        if (!cancel) setCalEvents([]);
      });
    };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [calView, calAnchor]);

  const sections = order.length ? order : [...DEFAULT_RIGHT_RAIL_ORDER];
  const visibleCalendar = listEventsForView(calView, calAnchor, calSelected, calEvents);
  const detail = stack.length ? stack[stack.length - 1]! : null;

  function openDetail(next: DeskBriefDetail) {
    setStack([next]);
  }

  function drillSub(item: DeskBriefSubItem, parent: DeskBriefDetail) {
    if (item.kind === "calendar-event" && item.start) {
      const start = item.start;
      const end = item.end ?? item.start;
      setStack((rows) => [...rows, {
        kind: "calendar",
        event: {
          id: item.id,
          title: item.title,
          start,
          end,
          description: item.detail,
          sourceUrl: item.sourceUrl,
        },
      }]);
      return;
    }
    setStack((rows) => [...rows, { kind: "sub", parent, item }]);
  }

  function closeDetail() {
    setStack([]);
  }

  function backDetail() {
    setStack((rows) => (rows.length <= 1 ? [] : rows.slice(0, -1)));
  }

  function dropOn(target: RightRailSectionId) {
    if (!dragSection || dragSection === target) {
      setDragSection(null);
      setDropBefore(null);
      return;
    }
    const next = [...sections];
    const from = next.indexOf(dragSection);
    const to = next.indexOf(target);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    const insertAt = dropBefore === target ? to : to + (from < to ? 0 : 1);
    next.splice(insertAt, 0, dragSection);
    onOrder(next);
    onPersistOrder(next);
    setDragSection(null);
    setDropBefore(null);
  }

  let detailBody: ReactNode = null;
  if (detail) {
    detailBody = renderBriefDetailBody(detail, {
      onDrillSub: (item) => drillSub(item, detail),
      onOpenSource: closeDetail,
    });
  }

  const footActions = detail ? sourceActionFor(detail, {
    goToBot: (slug) => {
      closeDetail();
      onOpenBot?.(slug);
    },
  }) : null;

  return (
    <>
      <aside className={rightOpen ? "info mybot-rail" : "info mybot-rail closed"} aria-label="Elevate OS briefing rail" aria-hidden={!rightOpen}>
        <div className="info-top">
          <button className="icon-btn" aria-label="Close briefing rail" onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="info-scroll mybot-rail-scroll">
          {sections.map((sectionId) => (
            <section
              key={sectionId}
              className={`rail-section-card${dragSection === sectionId ? " dragging" : ""}${dropBefore === sectionId ? " drop-target" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setDropBefore(sectionId); }}
              onDrop={(event) => { event.preventDefault(); dropOn(sectionId); }}
            >
              <header className="rail-section-head" draggable onDragStart={() => setDragSection(sectionId)} onDragEnd={() => { setDragSection(null); setDropBefore(null); }}>
                <span className="rail-grip" aria-hidden="true">⋮⋮</span>
                <h3>{SECTION_LABELS[sectionId]}</h3>
              </header>
              {sectionId === "calendar" && (
                <>
                  <CalendarRailWidget
                    view={calView}
                    onView={setCalView}
                    anchor={calAnchor}
                    selected={calSelected}
                    onAnchor={setCalAnchor}
                    onSelect={setCalSelected}
                    events={calEvents}
                  />
                  <CalendarSection
                    brief={{ calendar: visibleCalendar, calendarDetail: brief?.calendarDetail, tasks: [], mail: [], notifications: [] }}
                    onOpen={(event) => openDetail({ kind: "calendar", event })}
                  />
                </>
              )}
              {sectionId === "tasks" && <TasksSection brief={brief} onOpen={(task) => openDetail({ kind: "task", task })} />}
              {sectionId === "mail" && <MailSection brief={brief} onOpen={(mail) => openDetail({ kind: "mail", mail })} />}
              {sectionId === "notifications" && <NotificationsSection brief={brief} onOpen={(item) => openDetail({ kind: "notification", item })} />}
            </section>
          ))}
        </div>
      </aside>
      {detail && (
        <DetailModal
          title={detailTitleFor(detail)}
          onClose={closeDetail}
          onBack={stack.length > 1 ? backDetail : undefined}
          actions={footActions}
        >
          {detailBody}
        </DetailModal>
      )}
    </>
  );
}

function CalendarSection({ brief, onOpen }: { brief: DeskBriefSnapshot | null; onOpen: (event: DeskBriefSnapshot["calendar"][0]) => void }) {
  const rows = brief?.calendar ?? [];
  if (!rows.length) return <p className="meta">{brief?.calendarDetail ?? "Loading calendar…"}</p>;
  return (
    <ul className="rail-item-list">
      {rows.map((event) => (
        <li key={event.id}>
          <button type="button" className="rail-item-btn" onClick={() => onOpen(event)}>
            <strong>{event.title}</strong>
            <span className="meta">{new Date(event.start).toLocaleString()}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function TasksSection({ brief, onOpen }: { brief: DeskBriefSnapshot | null; onOpen: (task: DeskBriefSnapshot["tasks"][0]) => void }) {
  const rows = brief?.tasks ?? [];
  if (!rows.length) return <p className="meta">No active tasks. Long jobs show up here while they run.</p>;
  return (
    <ul className="rail-item-list">
      {rows.map((task) => (
        <li key={task.id}>
          <button type="button" className="rail-item-btn" onClick={() => onOpen(task)}>
            <strong>{task.title}</strong>
            <span className="meta">{task.tool} · {task.status}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function MailSection({ brief, onOpen }: { brief: DeskBriefSnapshot | null; onOpen: (mail: DeskBriefSnapshot["mail"][0]) => void }) {
  const rows = brief?.mail ?? [];
  if (!rows.length) return <p className="meta">No recent mail recaps from Hermes.</p>;
  return (
    <ul className="rail-item-list">
      {rows.map((mail) => (
        <li key={mail.id}>
          <button type="button" className="rail-item-btn" onClick={() => onOpen(mail)}>
            <strong>{mail.title}</strong>
            <span className="meta">{mail.preview}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NotificationsSection({ brief, onOpen }: { brief: DeskBriefSnapshot | null; onOpen: (item: DeskBriefSnapshot["notifications"][0]) => void }) {
  const rows = brief?.notifications ?? [];
  if (!rows.length) return <p className="meta">No pending approvals.</p>;
  return (
    <ul className="rail-item-list">
      {rows.map((item) => (
        <li key={item.id}>
          <button type="button" className="rail-item-btn" onClick={() => onOpen(item)}>
            <strong>{item.title}</strong>
            <span className="meta">{item.detail}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function useRightRailOrder(settingsOrder: string[] | undefined): RightRailSectionId[] {
  return useMemo(() => {
    const base = settingsOrder?.length ? settingsOrder : [...DEFAULT_RIGHT_RAIL_ORDER];
    return base.filter((id): id is RightRailSectionId => id in SECTION_LABELS);
  }, [settingsOrder]);
}