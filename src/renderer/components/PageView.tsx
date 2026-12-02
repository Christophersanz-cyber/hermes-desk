import { useEffect, useMemo, useState } from "react";
import type { DeskPage, LibraryEntry, PageDocument, PageSection } from "../../shared/types";
import { documentFromLegacy } from "../../shared/page";
import { MarkdownView } from "./MarkdownView";

function documentOf(page: DeskPage): PageDocument {
  return page.document?.sections?.length ? page.document : documentFromLegacy(page.title, page.body);
}

export function pageSubtitle(page: DeskPage, author?: string): string {
  const document = documentOf(page);
  const intro = document.sections.find((section) => section.type === "markdown");
  const line = intro?.type === "markdown" ? intro.body.trim().split(/\n+/)[0]?.replace(/^#+\s*/, "").trim() : "";
  if (line && line.length <= 140 && line !== document.title) return line;
  return [author ? `Written by ${author}` : "", "Stored on this computer."].filter(Boolean).join(". ");
}

function ChartSvg({ section }: { section: Extract<PageSection, { type: "chart" }> }) {
  const width = 640;
  const height = 220;
  const pad = 28;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const values = section.series.flatMap((item) => item.values);
  const max = Math.max(1, ...values.map((n) => Math.abs(n)));
  const colors = ["var(--accent)", "#7ddec4", "#ffd27a", "#ffb0c2", "#d4c4ff"];
  if (section.kind === "pie") {
    const totals = section.labels.map((_, i) => section.series.reduce((sum, item) => sum + (item.values[i] ?? 0), 0));
    const sum = totals.reduce((a, b) => a + b, 0) || 1;
    let angle = -Math.PI / 2;
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(innerW, innerH) / 2;
    return (
      <svg className="page-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={section.title || "Pie chart"}>
        {totals.map((value, i) => {
          const slice = (value / sum) * Math.PI * 2;
          const x1 = cx + r * Math.cos(angle);
          const y1 = cy + r * Math.sin(angle);
          angle += slice;
          const x2 = cx + r * Math.cos(angle);
          const y2 = cy + r * Math.sin(angle);
          const large = slice > Math.PI ? 1 : 0;
          return <path key={section.labels[i]} d={`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`} fill={colors[i % colors.length]} />;
        })}
      </svg>
    );
  }
  if (section.kind === "line") {
    return (
      <svg className="page-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={section.title || "Line chart"}>
        {section.series.map((item, s) => {
          const pts = item.values.map((value, i) => {
            const x = pad + (section.labels.length <= 1 ? innerW / 2 : (i / (section.labels.length - 1)) * innerW);
            const y = pad + innerH - (value / max) * innerH;
            return `${x},${y}`;
          }).join(" ");
          return <polyline key={item.name} fill="none" stroke={colors[s % colors.length]} strokeWidth="2.5" points={pts} />;
        })}
      </svg>
    );
  }
  const groups = section.labels.length || 1;
  const barW = innerW / groups / Math.max(1, section.series.length + 0.4);
  return (
    <svg className="page-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={section.title || "Bar chart"}>
      {section.series.map((item, s) => item.values.map((value, i) => {
        const h = (Math.abs(value) / max) * innerH;
        const x = pad + (i * innerW) / groups + s * barW;
        const y = pad + innerH - h;
        return <rect key={`${item.name}-${i}`} x={x} y={y} width={barW * 0.9} height={h} rx="3" fill={colors[s % colors.length]} />;
      }))}
    </svg>
  );
}

function TableBlock({ section }: { section: Extract<PageSection, { type: "table" }> }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ col: 0, dir: 1 as 1 | -1 });
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? section.rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(needle)))
      : section.rows;
    return [...filtered].sort((a, b) => a[sort.col]?.localeCompare(b[sort.col] ?? "", undefined, { numeric: true }) * sort.dir);
  }, [query, section.rows, sort]);
  return (
    <div className="page-table">
      <div className="page-table-head">
        {section.caption && <p className="page-kicker">{section.caption}</p>}
        <input aria-label="Filter table" value={query} placeholder="Filter" onChange={(event) => setQuery(event.target.value)} />
      </div>
      <table>
        <thead>
          <tr>
            {section.columns.map((column, index) => (
              <th key={column}>
                <button
                  className="text-btn"
                  type="button"
                  onClick={() => setSort((current) => ({ col: index, dir: current.col === index ? current.dir === 1 ? -1 : 1 : 1 }))}
                >{column}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {section.columns.map((_, c) => <td key={c}>{row[c] ?? ""}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function mapItem(document: PageDocument, itemId: string, done: boolean): PageDocument {
  return {
    ...document,
    sections: document.sections.map((section) => {
      if (section.type !== "checklist") return section;
      return { ...section, items: section.items.map((item) => item.id === itemId ? { ...item, done } : item) };
    }),
  };
}

function clearItems(document: PageDocument): PageDocument {
  return {
    ...document,
    sections: document.sections.map((section) => {
      if (section.type !== "checklist") return section;
      return { ...section, items: section.items.map((item) => ({ ...item, done: false })) };
    }),
  };
}

function checklistCounts(document: PageDocument): { done: number; total: number } {
  const items = document.sections.flatMap((section) => section.type === "checklist" ? section.items : []);
  return { done: items.filter((item) => item.done).length, total: items.length };
}

function ChecklistBlock({
  section,
  onToggle,
}: {
  section: Extract<PageSection, { type: "checklist" }>;
  onToggle: (itemId: string, done: boolean) => void;
}) {
  const done = section.items.filter((item) => item.done).length;
  return (
    <section className="page-check" aria-label={section.title || "Checklist"}>
      {section.title && (
        <div className="page-check-head">
          <h2>{section.title}</h2>
          <span>{done} of {section.items.length}</span>
        </div>
      )}
      <ul>
        {section.items.map((item) => (
          <li key={item.id} className={item.done ? "done" : ""}>
            <label>
              <input
                type="checkbox"
                checked={item.done}
                aria-label={item.text}
                onChange={(event) => onToggle(item.id, event.target.checked)}
              />
              <span>{item.text}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SectionView({ section, onToggle }: { section: PageSection; onToggle: (itemId: string, done: boolean) => void }) {
  if (section.type === "markdown") return <div className="page-prose"><MarkdownView text={section.body} /></div>;
  if (section.type === "table") return <TableBlock section={section} />;
  if (section.type === "chart") {
    return (
      <figure className="page-chart-wrap">
        {section.title && <figcaption>{section.title}</figcaption>}
        <ChartSvg section={section} />
      </figure>
    );
  }
  if (section.type === "checklist") return <ChecklistBlock section={section} onToggle={onToggle} />;
  if (section.type === "callout") return <aside className={`page-callout ${section.tone}`}>{section.body}</aside>;
  return (
    <div className="page-stat">
      <strong>{section.value}</strong>
      <span>{section.label}</span>
      {section.hint && <span className="page-stat-hint">{section.hint}</span>}
    </div>
  );
}

function ArticleBody({ sections, onToggle }: { sections: PageSection[]; onToggle: (itemId: string, done: boolean) => void }) {
  const blocks: PageSection[][] = [];
  let stats: Extract<PageSection, { type: "stat" }>[] = [];
  const flush = () => {
    if (stats.length) {
      blocks.push(stats);
      stats = [];
    }
  };
  for (const section of sections) {
    if (section.type === "stat") stats.push(section);
    else {
      flush();
      blocks.push([section]);
    }
  }
  flush();
  return (
    <>
      {blocks.map((group, index) => (
        group[0]?.type === "stat"
          ? <div key={index} className="page-stat-grid">{group.map((section, i) => <SectionView key={i} section={section} onToggle={onToggle} />)}</div>
          : <SectionView key={index} section={group[0]} onToggle={onToggle} />
      ))}
    </>
  );
}

export function PageView({ page, author, shareUrl, onClose, onBack, onPage }: {
  page: DeskPage;
  author?: string;
  shareUrl?: string;
  onClose: () => void;
  onBack?: () => void;
  onPage?: (page: DeskPage) => void;
}) {
  const [document, setDocument] = useState(() => documentOf(page));
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => { setDocument(documentOf(page)); }, [page]);
  const counts = checklistCounts(document);
  const subtitle = pageSubtitle({ ...page, document }, author);
  const toggle = (itemId: string, done: boolean) => {
    const previous = document;
    setDocument(mapItem(previous, itemId, done));
    void window.hermesDesk.checkPageItem(page.id, itemId, done).then((next) => {
      setDocument(documentOf(next));
      onPage?.(next);
    }).catch(() => setDocument(previous));
  };
  const clearTicks = () => {
    const previous = document;
    setDocument(clearItems(previous));
    setConfirmClear(false);
    void window.hermesDesk.clearPage(page.id).then((next) => {
      setDocument(documentOf(next));
      onPage?.(next);
    }).catch(() => setDocument(previous));
  };
  return (
    <section className="page-workspace" aria-label={document.title}>
      <header className="page-toolbar">
        <button className="text-btn" type="button" onClick={onBack ?? onClose}>{onBack ? "All pages" : "Back to chat"}</button>
        <div className="page-toolbar-actions">
          {counts.total > 0 && !confirmClear && (
            <button className="text-btn" type="button" onClick={() => setConfirmClear(true)}>Clear ticks</button>
          )}
          {confirmClear && (
            <>
              <span className="page-confirm">Clear all ticks?</span>
              <button className="text-btn danger" type="button" onClick={clearTicks}>Clear</button>
              <button className="text-btn" type="button" onClick={() => setConfirmClear(false)}>Cancel</button>
            </>
          )}
          {shareUrl && (
            <button
              className="share-pill"
              type="button"
              aria-label="Share page"
              onClick={() => {
                void navigator.clipboard?.writeText(shareUrl).then(() => setCopied(true)).catch(() => setCopied(false));
              }}
            >{copied ? "Copied link" : "Share"}</button>
          )}
          <button className="text-btn" type="button" onClick={onClose}>Close</button>
        </div>
      </header>
      <div className="page-canvas">
        <article className="page-article">
          <p className="page-kicker">Page</p>
          <h1>{document.title}</h1>
          <p className="page-lede">{subtitle}</p>
          {counts.total > 0 && (
            <div className="page-progress" aria-label={`${counts.done} of ${counts.total} done`}>
              <span>{counts.done} of {counts.total} done</span>
              <div className="page-progress-bar"><span style={{ width: `${Math.round((counts.done / counts.total) * 100)}%` }} /></div>
            </div>
          )}
          <ArticleBody sections={document.sections} onToggle={toggle} />
        </article>
      </div>
    </section>
  );
}

export function PageIndex({
  pages,
  onOpen,
  onClose,
}: {
  pages: { id: string; title: string }[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <section className="page-workspace" aria-label="Pages">
      <header className="page-toolbar">
        <button className="text-btn" type="button" onClick={onClose}>Back to chat</button>
      </header>
      <div className="page-canvas">
        <div className="page-article">
          <p className="page-kicker">Pages</p>
          <h1>Pages</h1>
          <p className="page-lede">Reports, dashboards, and trackers this bot wrote. Open one to read it full-canvas, with chat beside it.</p>
          {pages.length ? (
            <div className="page-index">
              {pages.map((page) => (
                <button key={page.id} className="page-index-card" type="button" aria-label={`Open page ${page.title}`} onClick={() => onOpen(page.id)}>
                  <span className="page-kicker">Page</span>
                  <strong>{page.title}</strong>
                  <span>Open</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="page-lede">Ask this bot to make a page with a table or a chart. It will show up here.</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function PageWorkspace({
  page,
  pages,
  author,
  shareUrl,
  onOpen,
  onClose,
  onPage,
}: {
  page: DeskPage | null;
  pages: LibraryEntry[];
  author?: string;
  shareUrl?: string;
  onOpen: (id: string) => void;
  onClose: () => void;
  onPage?: (page: DeskPage) => void;
}) {
  const listed = pages.filter((entry) => entry.kind === "page" && entry.pageId).map((entry) => ({ id: entry.pageId, title: entry.name }));
  if (!page) return <PageIndex pages={listed} onOpen={onOpen} onClose={onClose} />;
  return (
    <PageView
      page={page}
      author={author}
      shareUrl={shareUrl}
      onClose={onClose}
      onBack={() => onOpen("")}
      onPage={onPage}
    />
  );
}

export function PageCard({ title, onOpen }: { title: string; onOpen: () => void }) {
  return (
    <div className="page-card" role="group" aria-label={title}>
      <span className="page-kicker">Page</span>
      <strong>{title}</strong>
      <button className="text-btn primary" type="button" onClick={onOpen}>Open</button>
    </div>
  );
}
