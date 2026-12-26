import { useCallback, useEffect, useState } from "react";
import { figureLabel, type HaloDealSpread, type HaloDeskAnalysis, type HaloDeskFact, type HaloSpreadDeal } from "../../shared/halo-analysis";

type Api = NonNullable<typeof window.hermesDesk.elevation>;

function api(): Api | undefined {
  return window.hermesDesk.elevation;
}

export function ElevationCitedFacts({ dealId }: { dealId?: string }) {
  const [facts, setFacts] = useState<HaloDeskFact[]>([]);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    const load = api()?.haloFacts;
    if (!load) { setError("Cited facts could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Cited facts could not be loaded."); return; }
      setError("");
      setFacts(result.data);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  const groups = new Map<string, HaloDeskFact[]>();
  for (const fact of facts) {
    const key = `${fact.businessName} · ${fact.contactName}`;
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  return (
    <section className="elevation-panel">
      <h2>Cited facts</h2>
      <p>Each figure stays beside the document and page it came from.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {facts.length === 0 && !error ? <p>No facts extracted yet.</p> : null}
      {[...groups.entries()].map(([label, rows]) => (
        <div key={label}>
          <h3>{label}</h3>
          <ul className="elevation-fact-list">
            {rows.map((fact) => (
              <li key={fact.id}>
                <strong>{fact.key}</strong> {fact.value}
                <span> · {Math.round(fact.confidence * 100)}%</span>
                <p>{fact.documentName}, page {fact.pageNumber}</p>
                <blockquote>{fact.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function ElevationSpreads({ onOpenDeal }: { onOpenDeal: (id: string) => void }) {
  const [rows, setRows] = useState<HaloSpreadDeal[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = api()?.haloSpreads;
    if (!load) { setError("Spreads could not be loaded."); return; }
    void load().then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Spreads could not be loaded."); return; }
      setRows(result.data);
    });
  }, []);
  return (
    <section className="elevation-panel">
      <h2>Live spreads</h2>
      <p>Cited figures for each engagement. Open a deal to save a snapshot or choose a layout.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <ul>
        {rows.map((row) => (
          <li key={row.dealId}>
            <button type="button" className="text-btn" onClick={() => onOpenDeal(row.dealId)}>
              {row.businessName} · Contact: {row.contactName}
            </button>
            <p>{row.cells.filter((cell) => ["revenue", "ebitda", "ebitda-margin"].includes(cell.id)).map((cell) => `${cell.label} ${cell.display}`).join(" · ")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ElevationDealAnalysis({ dealId }: { dealId: string }) {
  const [analysis, setAnalysis] = useState<HaloDeskAnalysis | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reload = useCallback(() => {
    const load = api()?.haloAnalysis;
    if (!load) { setError("The analysis could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "The analysis could not be loaded."); return; }
      setError("");
      setAnalysis(result.data);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  if (!analysis) return <section className="elevation-panel"><h2>Analysis</h2>{error ? <p className="elevation-error" role="alert">{error}</p> : <p>Loading the reader analysis.</p>}</section>;
  return (
    <section className="elevation-panel">
      <h2>Analysis</h2>
      <p>{analysis.businessName} · Contact: {analysis.contactName}</p>
      <p>The document reader is the source of truth. The client teaser withholds net income, add-backs, and follow-ups.</p>
      <p>{analysis.readerNote}</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      {analysis.recordedSummary ? <p>Last recorded run: {analysis.recordedSummary}</p> : null}
      <div className="elevation-skill-row">
        {analysis.skills.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className="text-btn"
            onClick={() => {
              void api()?.haloAnalysisAction?.(dealId, skill.active ? "remove-skill" : "add-skill", skill.id).then((result) => {
                if (!result?.ok) { setNotice(result?.message ?? "The skill could not be changed."); return; }
                setAnalysis(result.data);
              });
            }}
          >
            {skill.active ? "Remove" : "Add"} {skill.name}
          </button>
        ))}
      </div>
      <button type="button" className="text-btn primary" onClick={() => {
        void api()?.haloAnalysisAction?.(dealId, "record").then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The analysis run could not be recorded."); return; }
          setNotice("Analysis run recorded with the active skills.");
          setAnalysis(result.data);
        });
      }}>Record this analysis run</button>
      <article>
        <h3>{analysis.view.title}</h3>
        <p>{analysis.view.source}</p>
        <ol>{analysis.view.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        {analysis.view.returns.length ? (
          <>
            <h3>Returns read</h3>
            <ul>
              {analysis.view.returns.map((row) => (
                <li key={row.name}>
                  {row.name} · {row.form}
                  {row.revenue != null ? ` · Revenue ${figureLabel(row.revenue, null)}` : ""}
                  {row.netIncome != null ? ` · Net income ${figureLabel(row.netIncome, null)}` : ""}
                  {row.constructed != null ? ` · Gross SDE ${figureLabel(row.constructed, null)}` : ""}
                  {row.ocr ? " · OCR" : ""}
                  {row.note ? ` · ${row.note}` : ""}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <h3>Reader figures</h3>
        <p>Revenue {figureLabel(analysis.view.reader.revenue, analysis.view.reader.revenueSource)}</p>
        <p>Net income {figureLabel(analysis.view.reader.netIncome, analysis.view.reader.netIncomeSource)}</p>
        <p>Gross SDE {figureLabel(analysis.view.reader.grossSde, analysis.view.reader.grossSdeSource)}</p>
        <h3>Client teaser</h3>
        <p>Revenue {figureLabel(analysis.view.teaser.revenue, analysis.view.teaser.revenueSource)}</p>
        <p>Net income {figureLabel(analysis.view.teaser.netIncome, analysis.view.teaser.netIncomeSource)}</p>
        <p>Gross SDE {figureLabel(analysis.view.teaser.grossSde, analysis.view.teaser.grossSdeSource)}</p>
        {analysis.view.needsInput.length ? <><h3>Follow-up</h3><ul>{analysis.view.needsInput.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
        {analysis.resources.length ? <><h3>Knowledge used</h3><ul>{analysis.resources.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
        {analysis.memories.length ? <><h3>Memory used</h3><ul>{analysis.memories.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
      </article>
      <ElevationCitedFacts dealId={dealId} />
    </section>
  );
}

export function ElevationDealSpread({ dealId }: { dealId: string }) {
  const [spread, setSpread] = useState<HaloDealSpread | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [layoutId, setLayoutId] = useState("");
  const reload = useCallback(() => {
    const load = api()?.haloDealSpread;
    if (!load) { setError("The spread could not be loaded."); return; }
    void load(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "The spread could not be loaded."); return; }
      setError("");
      setSpread(result.data);
      setLayoutId(result.data.layout.id);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);
  if (!spread) return <section className="elevation-panel"><h2>Spread</h2>{error ? <p className="elevation-error" role="alert">{error}</p> : <p>Loading the live spread.</p>}</section>;
  return (
    <section className="elevation-panel">
      <h2>Live spread</h2>
      <p>{spread.businessName} · Contact: {spread.contactName}</p>
      <p>Model {spread.model}. The live spread stays the calculated spread from cited facts.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      <label>Layout used when this workbook is filled
        <select value={layoutId} onChange={(event) => setLayoutId(event.target.value)}>
          {spread.layouts.map((layout) => <option key={layout.id} value={layout.id}>{layout.name} · version {layout.version}</option>)}
        </select>
      </label>
      <button type="button" className="text-btn" onClick={() => {
        void api()?.haloSpreadAction?.(dealId, "layout", layoutId).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The layout could not be saved."); return; }
          setNotice("Spread layout saved for this deal.");
          setSpread(result.data);
        });
      }}>Use this layout</button>
      <button type="button" className="text-btn primary" onClick={() => {
        void api()?.haloSpreadAction?.(dealId, "save").then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The snapshot could not be saved."); return; }
          setNotice("Spread snapshot saved.");
          setSpread(result.data);
        });
      }}>Recalculate and save</button>
      <table>
        <thead><tr><th>Line</th><th>Figure</th><th>Formula</th><th>Citation</th></tr></thead>
        <tbody>
          {spread.cells.map((cell) => (
            <tr key={cell.id}>
              <td>{cell.label}</td>
              <td>{cell.display}</td>
              <td>{cell.formula}</td>
              <td>{cell.sources.map((source) => `${source.documentName}, page ${source.pageNumber}`).join("; ") || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Saved snapshots</h3>
      {spread.snapshots.length === 0 ? <p>No snapshots saved yet.</p> : (
        <ul>{spread.snapshots.map((snapshot) => <li key={snapshot.id}>{snapshot.createdAt}</li>)}</ul>
      )}
    </section>
  );
}
