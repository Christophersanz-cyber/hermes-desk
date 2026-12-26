import { useState } from "react";
import type { ElevationDataResult } from "../../shared/elevation";
import type { WebOsIndustryRow, WebOsLibraryItem, WebOsSopSearch } from "../../shared/web-os-desktop";
import { WEB_OS_DESKTOP_COPY, webOsLibraryFileQuery } from "../../shared/web-os-desktop";

type KnowledgeView = "sop" | "industry" | "resources";

export function ElevationKnowledge({
  sop,
  industry,
  resources,
  sopQuery,
  industryQuery,
  resourceSearch,
  resourceCategory,
  sopLoading,
  industryLoading,
  resourcesLoading,
  sopError,
  industryError,
  resourcesError,
  onSopQuery,
  onIndustryQuery,
  onResourceSearch,
  onResourceCategory,
  onRetrySop,
  onRetryIndustry,
  onRetryResources,
  onNotice,
}: {
  sop: WebOsSopSearch | null;
  industry: WebOsIndustryRow[];
  resources: WebOsLibraryItem[];
  sopQuery: string;
  industryQuery: string;
  resourceSearch: string;
  resourceCategory: string;
  sopLoading: boolean;
  industryLoading: boolean;
  resourcesLoading: boolean;
  sopError: { message: string; retryable: boolean } | null;
  industryError: { message: string; retryable: boolean } | null;
  resourcesError: { message: string; retryable: boolean } | null;
  onSopQuery: (value: string) => void;
  onIndustryQuery: (value: string) => void;
  onResourceSearch: (value: string) => void;
  onResourceCategory: (value: string) => void;
  onRetrySop: () => void;
  onRetryIndustry: () => void;
  onRetryResources: () => void;
  onNotice: (message: string) => void;
}) {
  const api = window.hermesDesk.elevation;
  const [view, setView] = useState<KnowledgeView>("sop");
  const categories = ["all", ...new Set(resources.map((row) => row.category).filter(Boolean))];

  return (
    <section className="elevation-panel elevation-knowledge">
      <h2>Knowledge</h2>
      <p className="meta">SBA SOP 50 10 8.1, industry benchmarks, and the Elevate Web OS resources library. Results load from Elevate Web OS at runtime.</p>
      <div className="elevation-view-toggle" role="tablist" aria-label="Knowledge sections">
        <button type="button" className={view === "sop" ? "on" : ""} onClick={() => setView("sop")}>SBA SOP 50 10 8.1 Search</button>
        <button type="button" className={view === "industry" ? "on" : ""} onClick={() => setView("industry")}>Industry Benchmarks</button>
        <button type="button" className={view === "resources" ? "on" : ""} onClick={() => setView("resources")}>Resources Library</button>
      </div>
      {view === "sop" ? (
        <div>
          <div className="elevation-toolbar">
            <input
              className="elevation-search"
              aria-label="Search SOP 50 10 8.1"
              placeholder="Search SOP 50 10 8.1"
              value={sopQuery}
              onChange={(event) => onSopQuery(event.target.value)}
            />
          </div>
          {sopError ? (
            <div className="elevation-error" role="alert">
              <p>{sopError.message || WEB_OS_DESKTOP_COPY.sopMissing}</p>
              {sopError.retryable ? <button className="text-btn primary" type="button" onClick={onRetrySop}>Retry</button> : null}
            </div>
          ) : sopLoading ? <p className="meta">Searching SOP 50 10 8.1…</p> : (
            <>
              {sop?.summary ? <p className="elevation-knowledge-summary">{sop.summary}</p> : <p className="meta">{sopQuery.trim() ? "No SOP excerpts matched that search." : "Loaded SOP 50 10 8.1 excerpts. Search by keyword or section id to narrow the list."}</p>}
              <ul className="elevation-list">
                {(sop?.hits ?? []).map((hit) => (
                  <li key={`${hit.citation}-${hit.sectionId}`}>
                    <strong>{hit.citation}</strong>
                    <p>{hit.excerpt}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
      {view === "industry" ? (
        <div>
          <div className="elevation-toolbar">
            <input
              className="elevation-search"
              aria-label="Search industry benchmarks"
              placeholder="Industry or NAICS"
              value={industryQuery}
              onChange={(event) => onIndustryQuery(event.target.value)}
            />
          </div>
          {industryError ? (
            <div className="elevation-error" role="alert">
              <p>{industryError.message || WEB_OS_DESKTOP_COPY.industryMissing}</p>
              {industryError.retryable ? <button className="text-btn primary" type="button" onClick={onRetryIndustry}>Retry</button> : null}
            </div>
          ) : industryLoading ? <p className="meta">Loading industry benchmarks…</p> : (
            <table className="elevation-table">
              <thead><tr><th>Industry</th><th>NAICS</th><th>SDE multiple</th><th>SDE %</th><th>EBITDA %</th><th>Net income %</th><th>Cost structure</th><th>Notes</th></tr></thead>
              <tbody>
                {industry.map((row) => (
                  <tr key={`${row.naics}-${row.industry}`}>
                    <td>{row.industry}</td>
                    <td>{row.naics || "—"}</td>
                    <td>{row.sdeMultipleLow !== null && row.sdeMultipleHigh !== null ? `${row.sdeMultipleLow}–${row.sdeMultipleHigh}` : "—"}</td>
                    <td>{row.sdeCostPct != null ? `${row.sdeCostPct}%` : "—"}</td>
                    <td>{row.ebitdaPct != null ? `${row.ebitdaPct}%` : "—"}</td>
                    <td>{row.netIncomePct != null ? `${row.netIncomePct}%` : "—"}</td>
                    <td>{row.costStructure || "—"}</td>
                    <td>{row.notes || "—"}</td>
                  </tr>
                ))}
                {industry.length === 0 && <tr><td colSpan={8}>{industryQuery.trim() ? "No industry matches that search." : "No industry benchmarks loaded."}</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      ) : null}
      {view === "resources" ? (
        <div>
          <div className="elevation-toolbar">
            <input className="elevation-search" aria-label="Search resources" placeholder="Search resources" value={resourceSearch} onChange={(event) => onResourceSearch(event.target.value)} />
            <select aria-label="Resource category" value={resourceCategory} onChange={(event) => onResourceCategory(event.target.value)}>
              {categories.map((item) => <option key={item} value={item}>{item === "all" ? "All categories" : item}</option>)}
            </select>
          </div>
          {resourcesError ? (
            <div className="elevation-error" role="alert">
              <p>{resourcesError.message}</p>
              {resourcesError.retryable ? <button className="text-btn primary" type="button" onClick={onRetryResources}>Retry</button> : null}
            </div>
          ) : resourcesLoading ? <p className="meta">Loading resources…</p> : (
            <ul className="elevation-library-list">
              {resources.map((row) => (
                <li key={row.id}>
                  <div className="elevation-library-copy">
                    <strong>{row.title}</strong>
                    <div className="meta">{row.fileName}</div>
                    <p className="elevation-library-meta">
                      <span>{row.category}</span>
                      <span>{row.source === "builtin" ? "Web OS built-in" : "Workspace"}</span>
                    </p>
                  </div>
                  <div className="elevation-row-actions">
                    <button className="text-btn" type="button" onClick={() => void api?.openTemplate(row.id).then((result) => onNotice(result.ok ? `Opened ${result.data.file}` : result.message))}>Open</button>
                    <button className="text-btn" type="button" onClick={() => void api?.downloadWebOsLibraryFile(webOsLibraryFileQuery(row)).then((result: ElevationDataResult<{ file: string }>) => onNotice(result.ok ? `Saved to ${result.data.file}` : result.message))}>Download / Save to C:\</button>
                    <button className="text-btn" type="button" onClick={() => void api?.openWebOs("/settings?tab=resources")}>Open in Elevate Web OS</button>
                  </div>
                </li>
              ))}
              {resources.length === 0 && <li className="meta">No resources yet.</li>}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
