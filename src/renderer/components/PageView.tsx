import { useMemo, useState } from "react";
import type { DeskPage, PageDocument, PageSection } from "../../shared/types";
import { documentFromLegacy } from "../../shared/page";
import { MarkdownView } from "./MarkdownView";

function documentOf(page: DeskPage): PageDocument {
  return page.document?.sections?.length ? page.document : documentFromLegacy(page.title, page.body);
}

function ChartSvg({ section }: { section: Extract<PageSection, { type: "chart" }> }) {
  const width = 320;
  const height = 160;
  const pad = 24;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const values = section.series.flatMap((item) => item.values);
  const max = Math.max(1, ...values.map((n) => Math.abs(n)));
  const colors = ["#116dd2", "#7ddec4", "#ffd27a", "#ffb0c2", "#d4c4ff"];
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
          return <polyline key={item.name} fill="none" stroke={colors[s % colors.length]} strokeWidth="2" points={pts} />;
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
        return <rect key={`${item.name}-${i}`} x={x} y={y} width={barW * 0.9} height={h} fill={colors[s % colors.length]} />;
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
      {section.caption && <p className="meta">{section.caption}</p>}
      <input aria-label="Filter table" value={query} placeholder="Filter" onChange={(event) => setQuery(event.target.value)} />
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

function SectionView({ section }: { section: PageSection }) {
  if (section.type === "markdown") return <MarkdownView text={section.body} />;
  if (section.type === "table") return <TableBlock section={section} />;
  if (section.type === "chart") {
    return (
      <figure className="page-chart-wrap">
        {section.title && <figcaption>{section.title}</figcaption>}
        <ChartSvg section={section} />
      </figure>
    );
  }
  if (section.type === "checklist") {
    return (
      <ul className="page-check">
        {section.items.map((item) => (
          <li key={item.text}><input type="checkbox" checked={item.done} readOnly /> {item.text}</li>
        ))}
      </ul>
    );
  }
  if (section.type === "callout") return <aside className={`page-callout ${section.tone}`}>{section.body}</aside>;
  return (
    <div className="page-stat">
      <strong>{section.value}</strong>
      <span>{section.label}</span>
      {section.hint && <span className="meta">{section.hint}</span>}
    </div>
  );
}

export function PageView({ page, author, shareUrl, onClose }: {
  page: DeskPage;
  author?: string;
  shareUrl?: string;
  onClose: () => void;
}) {
  const document = documentOf(page);
  return (
    <section className="page-view" aria-label={document.title}>
      <button className="text-btn" type="button" onClick={onClose}>Back to chat</button>
      <h2>{document.title}</h2>
      <p className="meta">{author ? `Written by ${author}. ` : ""}Stored on this computer.</p>
      {shareUrl && <p className="meta">Share on your tailnet: {shareUrl}</p>}
      {document.sections.map((section, index) => <SectionView key={index} section={section} />)}
    </section>
  );
}

export function PageCard({ title, onOpen }: { title: string; onOpen: () => void }) {
  return (
    <div className="page-card" role="group" aria-label={title}>
      <strong>Page</strong>
      <p>{title}</p>
      <button className="text-btn primary" type="button" onClick={onOpen}>Open</button>
    </div>
  );
}
