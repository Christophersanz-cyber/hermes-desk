import { useEffect, useState } from "react";
import { headlinePeriod, monthlyTotals, multipleRange, periodsOf, rollup, rollupCompany } from "../../elevation/web-workbook/compute";
import { formatAuditTime, formatPlain, parseDollarsToCents } from "../../elevation/web-workbook/format";
import { MONTH_KEYS, WORKBOOK_PAGES, workbookPageLabel, type WorkbookPageId } from "../../elevation/web-workbook/pages";
import {
  ANNUAL_DEBT_SERVICE_KEY,
  BALANCE_LINES,
  CASHFLOW_LINES,
  VALUATION_MULTIPLE_HIGH_KEY,
  VALUATION_MULTIPLE_LOW_KEY,
  advisorNoteLine,
  assumptionDisplay,
  assumptionLine,
  combinedStatementCents,
  debtDisplayedCents,
  debtScheduleRows,
  debtScheduleTotals,
  displayedStatementCents,
  statementPeriods,
  type StatementLineDef,
} from "../../elevation/web-workbook/statements";
import type { WorkbookCompany, WorkbookFile, WorkbookLine, WorkbookPagesSnapshot } from "../../elevation/web-workbook/types";
import { citedLineName } from "../../elevation/web-workbook/source-crop";
import { WorkbookSourcePdfView, WorkbookSourceScanView } from "./WorkbookSourceView";
import type { ElevationWorkbookCoverExportKind } from "../../shared/elevation";

type Query = { view: string; year: string; status: string };

export function ElevationWorkbookPages({
  snapshot,
  onNotice,
  onReload,
}: {
  snapshot: WorkbookPagesSnapshot;
  onNotice: (message: string) => void;
  onReload: (next: WorkbookPagesSnapshot) => void;
}) {
  const api = window.hermesDesk.elevation;
  const periods = periodsOf(snapshot.lines);
  const [page, setPage] = useState<WorkbookPageId>("summary");
  const [view, setView] = useState("combined");
  const [year, setYear] = useState(() => headlinePeriod(snapshot.lines));
  const [status, setStatus] = useState("all");
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const locked = snapshot.lock.locked;
  const rollPeriod = year === "all" ? headlinePeriod(snapshot.lines) : year;
  const totals = rollup(snapshot.companies, snapshot.lines, rollPeriod);
  const visible = view === "combined" || view === "unassigned"
    ? snapshot.companies
    : snapshot.companies.filter((company) => company.id === view);
  const unassigned = snapshot.files.filter((file) => !file.companyId);
  const sourceLine = sourceId && !sourceId.startsWith("total:") ? snapshot.lines.find((line) => line.id === sourceId) ?? null : null;
  const query: Query = { view, year, status };

  async function mutate(run: () => Promise<{ ok: true; data: { pages?: WorkbookPagesSnapshot } } | { ok: false; message: string }>, okMessage: string) {
    const result = await run();
    if (!result.ok) {
      onNotice(result.message);
      return;
    }
    if (result.data.pages) onReload(result.data.pages);
    onNotice(okMessage);
  }

  return (
    <div className="elevation-web-workbook">
      <nav className="elevation-web-workbook-rail" aria-label="Workbook pages">
        <p className="elevation-web-workbook-kicker">Deal pages</p>
        <p className="elevation-web-workbook-name">{snapshot.businessName}</p>
        <p className="elevation-web-workbook-contact">Contact: {snapshot.contactName}</p>
        <ul>
          {WORKBOOK_PAGES.map((item) => (
            <li key={item.id}>
              <button type="button" className={page === item.id ? "on" : ""} aria-current={page === item.id ? "page" : undefined} onClick={() => setPage(item.id)}>
                {item.label}
              </button>
            </li>
          ))}
        </ul>
        <p className="elevation-web-workbook-kicker">Company detail</p>
        <ul className="elevation-web-workbook-companies">
          {snapshot.companies.map((company) => (
            <li key={company.id}>
              <button type="button" className="elevation-web-workbook-company" onClick={() => { setView(company.id); setPage("addbacks"); }}>
                <span className={company.kind === "real_estate" ? "gold" : "mint"}>●</span> {company.code} · {company.name}
              </button>
              <p>{company.included ? "Included" : "Excluded"}</p>
              <ul>
                {periods.map((period) => (
                  <li key={period}>
                    <button type="button" className="elevation-web-workbook-year" onClick={() => { setView(company.id); setYear(period); setPage("sde"); }}>
                      {period}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p className="elevation-web-workbook-kicker">Unassigned files</p>
        <ul>
          {unassigned.map((file) => (
            <li key={file.id}>
              <button type="button" className="elevation-web-workbook-file" onClick={() => { setView("unassigned"); setPage("addbacks"); }}>
                {file.name}
                <span>{file.period}</span>
              </button>
            </li>
          ))}
          {unassigned.length === 0 ? <li>None</li> : null}
        </ul>
      </nav>
      <div className="elevation-web-workbook-main">
        <header className="elevation-web-workbook-head">
          <div>
            <p className="elevation-web-workbook-kicker">{workbookPageLabel(page)}</p>
            <h2>{snapshot.businessName}</h2>
            <p>Contact: {snapshot.contactName}</p>
          </div>
          <div className="elevation-web-workbook-head-actions">
            {snapshot.companies.some((company) => company.sample) ? <p className="elevation-web-workbook-sample">Sample engagement with invented figures</p> : null}
            <button
              type="button"
              role="switch"
              aria-checked={!locked}
              className="elevation-web-workbook-lock"
              onClick={() => {
                void api?.workbookSetLock(snapshot.dealId, !locked).then((result) => {
                  if (!result.ok) { onNotice(result.message); return; }
                  if (result.data.pages) onReload(result.data.pages);
                  onNotice(result.data.workbook.locked === false ? "Shared workbook unlocked." : "Shared workbook locked.");
                });
              }}
            >
              {locked ? "Locked" : "Edit mode"}
            </button>
          </div>
        </header>
        <p className={"elevation-web-workbook-banner " + (locked ? "locked" : "open")}>
          {locked
            ? "This page is locked. Turn on editing to change amounts, statuses, file assignments, or company switches. Each saved change is added to the audit log."
            : "Editing is on. Saving a figure, status, file assignment, or company switch writes an audit entry."}
        </p>
        {snapshot.companies.length === 0 ? (
          <EmptyCompanies
            locked={locked}
            onCreate={(name, code, kind) => mutate(() => api!.workbookCreateCompany(snapshot.dealId, name, code, kind), "Company created.")}
          />
        ) : (
          <>
            <ControlBar
              companies={snapshot.companies}
              periods={periods}
              year={year}
              view={view}
              status={status}
              locked={locked}
              unassignedCount={unassigned.length}
              onView={setView}
              onYear={setYear}
              onStatus={setStatus}
              onInclude={(companyId, included) => mutate(() => api!.workbookSetCompanyIncluded(snapshot.dealId, companyId, included), included ? "Company included in combined totals." : "Company excluded from combined totals.")}
            />
            {page === "cover" ? <CoverPage snapshot={snapshot} totals={totals} locked={locked} onSaveText={(lineId, textValue) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { textValue }), "Saved to workbook.")} onExport={(kind) => {
              void api?.workbookCoverExport(snapshot.dealId, kind).then((result) => {
                if (!result.ok) { onNotice(result.message); return; }
                onNotice(`Exported to ${result.data.filePath}`);
              });
            }} /> : null}
            {page === "summary" ? <SummaryPage totals={totals} year={rollPeriod} onSource={setSourceId} /> : null}
            {page === "sde" ? <SdePage companies={visible} lines={snapshot.lines} year={year} periods={periods} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "balance" ? <StatementPage title="Balance sheet" pageId="balance" defs={BALANCE_LINES} companies={visible} lines={snapshot.lines} year={year} periods={statementPeriods(snapshot.lines, ["balance"]).length ? statementPeriods(snapshot.lines, ["balance"]) : periods} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "cashflow" ? <StatementPage title="Cash flow" pageId="cashflow" defs={CASHFLOW_LINES} companies={visible} lines={snapshot.lines} year={year} periods={statementPeriods(snapshot.lines, ["cashflow"]).length ? statementPeriods(snapshot.lines, ["cashflow"]) : periods} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "addbacks" ? <AddbacksPage companies={visible} lines={snapshot.lines} year={rollPeriod} status={status} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} onSaveStatus={(lineId, next) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { status: next }), "Saved to workbook.")} /> : null}
            {page === "assumptions" ? <AssumptionsPage lines={snapshot.lines} totals={totals} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} onSaveText={(lineId, textValue) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { textValue }), "Saved to workbook.")} /> : null}
            {page === "loan" ? <LoanPage lines={snapshot.lines} totals={totals} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "debt" ? <DebtPage companies={visible} lines={snapshot.lines} year={rollPeriod} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "real-estate" ? <RealEstatePage companies={snapshot.companies} lines={snapshot.lines} totals={totals} year={rollPeriod} locked={locked} onSource={setSourceId} onSaveAmount={(lineId, amount) => mutate(() => api!.workbookUpdateLine(snapshot.dealId, lineId, { amountCents: amount }), "Saved to workbook.")} /> : null}
            {page === "monthly" ? <MonthlyPage companies={visible} lines={snapshot.lines} year={rollPeriod} onSource={setSourceId} /> : null}
            {view === "unassigned" ? <UnassignedList files={snapshot.files} companies={snapshot.companies} locked={locked} onAssign={(fileId, companyId) => mutate(() => api!.workbookAssignFile(snapshot.dealId, fileId, companyId), "File assigned.")} /> : null}
            {unassigned.length > 0 && view !== "unassigned" ? (
              <div className="elevation-web-workbook-unassigned">
                {unassigned.map((file) => (
                  <p key={file.id}>Unassigned: {file.name}, {file.period}. {file.note}</p>
                ))}
                <button type="button" className="text-btn primary" onClick={() => setView("unassigned")}>Assign file</button>
              </div>
            ) : null}
            <section className="elevation-web-workbook-audit">
              <button type="button" aria-expanded={auditOpen} onClick={() => setAuditOpen((value) => !value)}>
                <span>Audit trail</span>
                <span>{snapshot.audit.length}</span>
              </button>
              {auditOpen ? (
                <ol>
                  {snapshot.audit.length === 0 ? <li>No workbook edits yet.</li> : snapshot.audit.map((entry) => (
                    <li key={entry.id}>
                      <p>{formatAuditTime(entry.createdAt)} · {entry.actorName}</p>
                      <p>{entry.fieldLabel}</p>
                      <p>{entry.oldValue ? `${entry.oldValue} → ${entry.newValue}` : entry.newValue}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
            </section>
            {sourceLine ? <SourcePanel dealId={snapshot.dealId} line={sourceLine} onClose={() => setSourceId(null)} onNotice={onNotice} /> : null}
            {sourceId?.startsWith("total:") ? <TotalSource metric={sourceId.slice(6)} totals={totals} onClose={() => setSourceId(null)} /> : null}
          </>
        )}
        <span className="sr-only">{query.view}</span>
      </div>
    </div>
  );
}

function ControlBar({
  companies, periods, year, view, status, locked, unassignedCount, onView, onYear, onStatus, onInclude,
}: {
  companies: WorkbookCompany[];
  periods: string[];
  year: string;
  view: string;
  status: string;
  locked: boolean;
  unassignedCount: number;
  onView: (view: string) => void;
  onYear: (year: string) => void;
  onStatus: (status: string) => void;
  onInclude: (companyId: string, included: boolean) => void;
}) {
  return (
    <div className="elevation-web-workbook-controls">
      <div className="elevation-web-workbook-pills">
        <span>View:</span>
        <button type="button" className={view === "combined" ? "on" : ""} onClick={() => onView("combined")}>Combined view</button>
        {companies.map((company) => (
          <button key={company.id} type="button" className={view === company.id ? "on" : ""} onClick={() => onView(company.id)}>
            <span className={company.kind === "real_estate" ? "gold" : "mint"}>●</span> {companyViewLabel(company)}
          </button>
        ))}
        <button type="button" className={view === "unassigned" ? "on" : ""} onClick={() => onView("unassigned")}>
          Unassigned{unassignedCount > 0 ? ` · ${unassignedCount} file${unassignedCount === 1 ? "" : "s"}` : ""}
        </button>
        <span>Year:</span>
        <button type="button" className={year === "all" ? "on" : ""} onClick={() => onYear("all")}>All years</button>
        {periods.map((period) => (
          <button key={period} type="button" className={year === period ? "on" : ""} onClick={() => onYear(period)}>{period}</button>
        ))}
        <span>Status:</span>
        {(["all", "accepted", "suggested", "rejected"] as const).map((item) => (
          <button key={item} type="button" className={status === item ? "on" : ""} onClick={() => onStatus(item)}>
            {item === "all" ? "All" : item[0]!.toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      <div className="elevation-web-workbook-include">
        <span>Include in combined:</span>
        {companies.map((company) => (
          <button
            key={company.id}
            type="button"
            role="switch"
            aria-checked={company.included}
            disabled={locked}
            onClick={() => onInclude(company.id, !company.included)}
          >
            {company.code} · {company.included ? "Included" : "Excluded"}
          </button>
        ))}
        <span>Applies to every page and is logged in the audit file.</span>
      </div>
    </div>
  );
}

function companyViewLabel(company: WorkbookCompany): string {
  const short = company.name.replace(/,?\s*(Inc\.|LLC|L\.L\.C\.)/gi, "").split(/\s+/).slice(1, 3).join(" ");
  return `${company.code} · ${short || company.name}`;
}

function CoverPage({ snapshot, totals, locked, onSaveText, onExport }: { snapshot: WorkbookPagesSnapshot; totals: ReturnType<typeof rollup>; locked: boolean; onSaveText: (lineId: string, text: string) => void; onExport: (kind: ElevationWorkbookCoverExportKind) => void }) {
  const note = advisorNoteLine(snapshot.lines);
  const destinations: Array<[string, ElevationWorkbookCoverExportKind, string]> = [
    ["Excel workbook", "xlsx", "Same tabs as these pages."],
    ["CIM and deal summary", "cim", "Uses the SDE and revenue shown here."],
    ["Audit CSV", "audit-csv", "Every workbook edit."],
    ["Audit JSON", "audit-json", "The same audit file as JSON."],
  ];
  return (
    <div className="elevation-web-workbook-stack">
      <section className="elevation-web-workbook-card">
        <h3>Companies</h3>
        <ul>
          {snapshot.companies.map((company) => (
            <li key={company.id}>{company.code} · {company.name} · {company.kind === "operating" ? "Operating" : "Real estate"} · {company.included ? "Included" : "Excluded"}{company.sample ? " · Sample" : ""}</li>
          ))}
        </ul>
        <p>Global SDE {formatPlain(totals.globalSde)} for {totals.period}</p>
      </section>
      <section className="elevation-web-workbook-card">
        <h3>Advisor note</h3>
        <p>This note stays on the advisor workbook. It is not shown on the client portal.</p>
        {note && !locked && note.editable ? <TextSave line={note} onSave={onSaveText} multiline /> : <p>{note?.textValue || "No advisor note is stored yet."}</p>}
      </section>
      <section className="elevation-web-workbook-card">
        <h3>Where these pages send their numbers</h3>
        <ul>
          {destinations.map(([label, kind, detail]) => (
            <li key={kind}>
              <button type="button" className="elevation-web-workbook-source" onClick={() => onExport(kind)}>{label}</button>
              <p>{detail}</p>
            </li>
          ))}
        </ul>
        {snapshot.files.some((file) => !file.companyId) ? <p>Unassigned files are excluded from every export total.</p> : null}
      </section>
    </div>
  );
}

function SummaryPage({ totals, year, onSource }: { totals: ReturnType<typeof rollup>; year: string; onSource: (id: string) => void }) {
  const rows = [
    { label: "Revenue", pick: (row: ReturnType<typeof rollup>["companies"][number]) => (row.company.kind === "operating" ? row.revenue : null), total: totals.revenue, metric: "revenue" },
    { label: "EBITDA", pick: (row: ReturnType<typeof rollup>["companies"][number]) => (row.company.kind === "operating" ? row.ebitda : null), total: totals.ebitda, metric: "ebitda" },
    { label: "Accepted add-backs", pick: (row: ReturnType<typeof rollup>["companies"][number]) => (row.company.kind === "operating" ? row.acceptedAddbacks : null), total: totals.acceptedAddbacks, metric: "addbacks" },
    { label: "SDE", pick: (row: ReturnType<typeof rollup>["companies"][number]) => (row.company.kind === "operating" ? row.sde : null), total: totals.operatingSde, metric: "sde" },
  ];
  return (
    <section className="elevation-web-workbook-card">
      <h3>Consolidated summary · {year}</h3>
      <p>Combined view: {totals.companies.filter((row) => row.company.included).length} of {totals.companies.length} companies included.</p>
      <table className="elevation-table elevation-fin-table">
        <thead>
          <tr>
            <th>Line</th>
            {totals.companies.map((row) => <th key={row.company.id}>{row.company.code}<span>{row.company.included ? "Included" : "Excluded"}</span></th>)}
            <th>Combined</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th>{row.label}</th>
              {totals.companies.map((company) => (
                <td key={company.company.id}>{company.company.included ? <Figure cents={row.pick(company)} onClick={() => onSource(`total:${row.metric}`)} /> : "Not included"}</td>
              ))}
              <td><Figure cents={row.total} onClick={() => onSource(`total:${row.metric}`)} /></td>
            </tr>
          ))}
          <tr>
            <th>Global SDE</th>
            <td colSpan={totals.companies.length}>
              {totals.realEstateIncluded
                ? `Operating SDE ${formatPlain(totals.operatingSde)} minus intercompany rent ${formatPlain(totals.intercompanyRentRemoved)} plus real-estate depreciation ${formatPlain(totals.reDepreciationAdded)} and interest ${formatPlain(totals.reInterestAdded)}.`
                : "Same as combined operating SDE while real-estate companies are off."}
            </td>
            <td><Figure cents={totals.globalSde} onClick={() => onSource("total:global")} /></td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

const SDE_BRIDGE_KEYS = new Set(["revenue", "net_income", "taxes", "interest", "depreciation", "amortization", "other_income", "ebitda"]);
const INCOME_STATEMENT_KEYS = ["revenue", "cogs", "gross_profit", "operating_expenses", "ebitda", "depreciation", "interest", "taxes", "owner_compensation", "net_income"];

function SdePage({ companies, lines, year, periods, locked, onSource, onSaveAmount }: { companies: WorkbookCompany[]; lines: WorkbookLine[]; year: string; periods: string[]; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void }) {
  const columns = year === "all" ? periods : [year];
  const focus = companies[0];
  const companyColumns = year !== "all";
  const labels = ["Revenue", "Net income (book)", "Income taxes", "Interest expense", "Depreciation", "Amortization", "Other income (excluded)", "EBITDA", "Accepted add-backs", "SDE"];
  const incomePeriod = year === "all" ? headlinePeriod(lines) : year;
  const extraIncome = [...new Set(lines.filter((line) => line.page === "sde" && !SDE_BRIDGE_KEYS.has(line.lineKey)).map((line) => line.lineKey))];
  const incomeKeys = [...INCOME_STATEMENT_KEYS, ...extraIncome.filter((key) => !INCOME_STATEMENT_KEYS.includes(key))];
  return (
    <div className="elevation-web-workbook-stack">
      <section className="elevation-web-workbook-card">
        <h3>SDE and EBITDA bridge</h3>
        <table className="elevation-table elevation-fin-table">
          <thead>
            <tr>
              <th>Line</th>
              {companyColumns ? companies.map((company) => <th key={company.id}>{company.code}</th>) : columns.map((period) => <th key={period}>{period}</th>)}
            </tr>
          </thead>
          <tbody>
            {labels.map((label) => (
              <tr key={label}>
                <th>{label}</th>
                {companyColumns
                  ? companies.map((company) => <td key={company.id}>{sdeCell(lines, company, year === "all" ? headlinePeriod(lines) : year, label, locked, onSource, onSaveAmount)}</td>)
                  : columns.map((period) => <td key={period}>{focus ? sdeCell(lines, focus, period, label, locked, onSource, onSaveAmount) : "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="elevation-web-workbook-card">
        <h3>Income statement · {incomePeriod}</h3>
        <p>These income figures use the same shared workbook lines. Unlock editing to change an amount. Click a figure to open the original document.</p>
        <table className="elevation-table elevation-fin-table">
          <thead>
            <tr>
              <th>Line</th>
              {companies.map((company) => <th key={company.id}>{company.code}</th>)}
            </tr>
          </thead>
          <tbody>
            {incomeKeys.map((key) => {
              const label = lines.find((line) => line.page === "sde" && line.lineKey === key)?.label ?? key.replace(/_/g, " ");
              const present = companies.some((company) => lines.some((line) => line.companyId === company.id && line.page === "sde" && line.lineKey === key && line.period === incomePeriod));
              if (!present) return null;
              return (
                <tr key={key}>
                  <th>{label}</th>
                  {companies.map((company) => {
                    const line = lines.find((item) => item.companyId === company.id && item.page === "sde" && item.lineKey === key && item.period === incomePeriod);
                    if (!line) return <td key={company.id}>—</td>;
                    return (
                      <td key={company.id}>
                        <span className="elevation-web-workbook-figure-source">
                          {!locked && line.editable ? <AmountSave line={line} onSave={onSaveAmount} /> : <Figure cents={line.amountCents} onClick={() => onSource(line.id)} />}
                          <button type="button" className="elevation-web-workbook-source" onClick={() => onSource(line.id)}>Source</button>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function sdeCell(lines: WorkbookLine[], company: WorkbookCompany, period: string, label: string, locked: boolean, onSource: (id: string) => void, onSaveAmount: (lineId: string, amount: number) => void) {
  const row = rollupCompany(company, lines, period);
  const keyByLabel: Record<string, string> = {
    Revenue: "revenue",
    "Net income (book)": "net_income",
    "Income taxes": "taxes",
    "Interest expense": "interest",
    Depreciation: "depreciation",
    Amortization: "amortization",
    "Other income (excluded)": "other_income",
  };
  if (label === "Accepted add-backs") return <Figure cents={row.acceptedAddbacks} onClick={() => onSource("total:addbacks")} />;
  if (label === "SDE") return <Figure cents={row.sde} onClick={() => onSource("total:sde")} />;
  if (label === "EBITDA") return <Figure cents={row.ebitda} onClick={() => onSource("total:ebitda")} />;
  const key = keyByLabel[label];
  const line = lines.find((item) => item.companyId === company.id && item.period === period && item.lineKey === key);
  if (!line) return formatPlain(label === "Revenue" ? row.revenue : null);
  if (!locked && line.editable) {
    return (
      <span className="elevation-web-workbook-edit-source">
        <AmountSave line={line} onSave={onSaveAmount} />
        <button type="button" className="elevation-web-workbook-source" onClick={() => onSource(line.id)}>Source</button>
      </span>
    );
  }
  return <Figure cents={line.amountCents} onClick={() => onSource(line.id)} />;
}

function StatementPage({
  title, pageId, defs, companies, lines, year, periods, locked, onSource, onSaveAmount,
}: {
  title: string;
  pageId: "balance" | "cashflow";
  defs: StatementLineDef[];
  companies: WorkbookCompany[];
  lines: WorkbookLine[];
  year: string;
  periods: string[];
  locked: boolean;
  onSource: (id: string) => void;
  onSaveAmount: (lineId: string, amount: number) => void;
}) {
  const columns = year === "all" ? periods : [year];
  const extraKeys = [...new Set(lines.filter((line) => line.page === pageId && !defs.some((def) => def.key === line.lineKey)).map((line) => line.lineKey))];
  const rows = [...defs, ...extraKeys.map((key) => ({ key, label: lines.find((line) => line.page === pageId && line.lineKey === key)?.label ?? key, calculated: false }))];
  const focusPeriod = year === "all" ? columns[0] ?? headlinePeriod(lines) : year;
  return (
    <section className="elevation-web-workbook-card">
      <h3>{title} · {year === "all" ? "All years" : year}</h3>
      <p>These figures stay on this page. Combined totals add included companies only and are not added into SDE.</p>
      {year === "all" ? companies.map((company) => (
        <div key={company.id}>
          <h4>{company.code} · {company.name} · {company.included ? "Included" : "Excluded"}</h4>
          <table className="elevation-table elevation-fin-table">
            <thead><tr><th>Line</th>{columns.map((period) => <th key={period}>{period}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th>{row.label}{row.calculated ? <span>Calculated when no stored figure is saved</span> : null}</th>
                  {columns.map((period) => <td key={period}><StatementCell lines={lines} company={company} pageId={pageId} lineKey={row.key} period={period} locked={locked} onSource={onSource} onSaveAmount={onSaveAmount} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )) : (
        <table className="elevation-table elevation-fin-table">
          <thead>
            <tr>
              <th>Line</th>
              {companies.map((company) => <th key={company.id}>{company.code}<span>{company.included ? "Included" : "Excluded"}</span></th>)}
              <th>Combined</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th>{row.label}{row.calculated ? <span>Calculated when no stored figure is saved</span> : null}</th>
                {companies.map((company) => <td key={company.id}><StatementCell lines={lines} company={company} pageId={pageId} lineKey={row.key} period={focusPeriod} locked={locked} onSource={onSource} onSaveAmount={onSaveAmount} /></td>)}
                <td>{formatPlain(combinedStatementCents(companies, lines, pageId, row.key, focusPeriod))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {year === "all" && companies.length > 1 ? (
        <div>
          <h4>Combined · included companies</h4>
          <table className="elevation-table elevation-fin-table">
            <thead><tr><th>Line</th>{columns.map((period) => <th key={period}>{period}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th>{row.label}</th>
                  {columns.map((period) => <td key={period}>{formatPlain(combinedStatementCents(companies, lines, pageId, row.key, period))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function StatementCell({ lines, company, pageId, lineKey, period, locked, onSource, onSaveAmount }: {
  lines: WorkbookLine[]; company: WorkbookCompany; pageId: string; lineKey: string; period: string; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void;
}) {
  const shown = displayedStatementCents(lines, company.id, pageId, lineKey, period);
  if (shown.line && !locked && shown.line.editable) return <AmountSave line={shown.line} onSave={onSaveAmount} />;
  if (shown.line) return <Figure cents={shown.cents} onClick={() => onSource(shown.line!.id)} />;
  return formatPlain(shown.cents);
}

function AddbacksPage({ companies, lines, year, status, locked, onSource, onSaveAmount, onSaveStatus }: {
  companies: WorkbookCompany[]; lines: WorkbookLine[]; year: string; status: string; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void; onSaveStatus: (lineId: string, status: "accepted" | "rejected" | "suggested") => void;
}) {
  return (
    <div className="elevation-web-workbook-stack">
      {companies.map((company) => {
        const rows = lines.filter((line) => line.companyId === company.id && line.bucket === "addback" && line.period === year && (status === "all" || line.status === status));
        const counted = rows.filter((line) => line.status === "accepted").reduce((sum, line) => sum + (line.amountCents ?? 0), 0);
        return (
          <section key={company.id} className="elevation-web-workbook-card">
            <h3>{company.code} · {company.name} · {company.included ? "Included" : "Excluded"}</h3>
            {!company.included ? <p>Excluded from the combined view. Its add-backs are kept but not counted.</p> : null}
            <table className="elevation-table elevation-fin-table">
              <thead><tr>{["Item", "Amount", "Status", "Counted in SDE", "Source"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
              <tbody>
                {rows.map((line) => (
                  <tr key={line.id}>
                    <th>{line.label}</th>
                    <td>{!locked && line.editable ? <AmountSave line={line} onSave={onSaveAmount} /> : <Figure cents={line.amountCents} onClick={() => onSource(line.id)} />}</td>
                    <td>
                      {!locked ? (
                        <StatusSave line={line} onSave={onSaveStatus} />
                      ) : (
                        <span>{line.status ? line.status[0]!.toUpperCase() + line.status.slice(1) : "Unset"}</span>
                      )}
                    </td>
                    <td>{formatPlain(line.status === "accepted" && company.included ? line.amountCents : 0)}</td>
                    <td>
                      <button type="button" className="elevation-web-workbook-source" onClick={() => onSource(line.id)}>
                        {line.sourceLabel}{line.sourceLine ? ` · ${line.sourceLine}` : ""}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Subtotal counted in SDE {formatPlain(company.included ? counted : 0)}</p>
          </section>
        );
      })}
    </div>
  );
}

function AssumptionsPage({ lines, totals, locked, onSource, onSaveAmount, onSaveText }: {
  lines: WorkbookLine[]; totals: ReturnType<typeof rollup>; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void; onSaveText: (lineId: string, text: string) => void;
}) {
  const multiple = assumptionLine(lines, "sde_multiple");
  const own = assumptionLine(lines, "own_multiple");
  const annualDebt = assumptionLine(lines, ANNUAL_DEBT_SERVICE_KEY);
  const multipleLow = assumptionLine(lines, VALUATION_MULTIPLE_LOW_KEY);
  const multipleHigh = assumptionLine(lines, VALUATION_MULTIPLE_HIGH_KEY);
  const range = multipleRange(multiple?.textValue);
  return (
    <section className="elevation-web-workbook-card">
      <h3>Assumptions · follows the included companies</h3>
      <dl className="elevation-web-workbook-dl">
        <dt>Base revenue, {totals.period}</dt>
        <dd><Figure cents={totals.revenue} onClick={() => onSource("total:revenue")} /></dd>
        <dt>Base SDE, {totals.period}</dt>
        <dd><Figure cents={totals.globalSde} onClick={() => onSource("total:global")} /></dd>
        <dt>SDE multiple</dt>
        <dd>{multiple ? (!locked && multiple.editable ? <TextSave line={multiple} onSave={onSaveText} /> : multiple.textValue) : "—"}</dd>
        <dt>Value on SDE</dt>
        <dd>{range ? `${formatPlain(Math.round(totals.globalSde * range.low))} to ${formatPlain(Math.round(totals.globalSde * range.high))}` : "Set a multiple such as 2.4 to 3.1"}</dd>
        <dt>Valuation multiple low</dt>
        <dd>{assumptionValue(multipleLow, locked, onSource, onSaveAmount, onSaveText)}</dd>
        <dt>Valuation multiple high</dt>
        <dd>{assumptionValue(multipleHigh, locked, onSource, onSaveAmount, onSaveText)}</dd>
        <dt>Annual debt service</dt>
        <dd>
          {annualDebt
            ? (!locked && annualDebt.editable && annualDebt.amountCents != null
              ? <AmountSave line={annualDebt} onSave={onSaveAmount} />
              : annualDebt.amountCents != null
                ? <Figure cents={annualDebt.amountCents} onClick={() => onSource(annualDebt.id)} />
                : assumptionDisplay(annualDebt) || "—")
            : "—"}
        </dd>
        <dt>Companies with their own multiple</dt>
        <dd>{own ? (!locked && own.editable ? <TextSave line={own} onSave={onSaveText} /> : own.textValue) : "—"}</dd>
      </dl>
    </section>
  );
}

function assumptionValue(line: WorkbookLine | null, locked: boolean, onSource: (id: string) => void, onSaveAmount: (lineId: string, amount: number) => void, onSaveText: (lineId: string, text: string) => void) {
  if (!line) return "—";
  if (line.textValue) return !locked && line.editable ? <TextSave line={line} onSave={onSaveText} /> : line.textValue;
  if (!locked && line.editable && line.amountCents != null) return <AmountSave line={line} onSave={onSaveAmount} />;
  if (line.amountCents != null) return <Figure cents={line.amountCents} onClick={() => onSource(line.id)} />;
  return assumptionDisplay(line) || "—";
}

function LoanPage({ lines, totals, locked, onSource, onSaveAmount }: { lines: WorkbookLine[]; totals: ReturnType<typeof rollup>; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void }) {
  const request = lines.find((line) => line.lineKey === "request" && line.page === "loan");
  return (
    <section className="elevation-web-workbook-card">
      <h3>Loan request</h3>
      <p>Support is global SDE {formatPlain(totals.globalSde)} from the companies included in the combined view.</p>
      {request ? (
        !locked ? <AmountSave line={request} onSave={onSaveAmount} /> : <p>Requested amount <Figure cents={request.amountCents} onClick={() => onSource(request.id)} /></p>
      ) : <p>No requested amount is stored yet.</p>}
    </section>
  );
}

function DebtPage({ companies, lines, year, locked, onSource, onSaveAmount }: { companies: WorkbookCompany[]; lines: WorkbookLine[]; year: string; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void }) {
  const rows = debtScheduleRows(lines, companies, year);
  const totals = debtScheduleTotals(lines, companies, year);
  return (
    <section className="elevation-web-workbook-card">
      <h3>Debt schedule · {year}</h3>
      <p>Loan balances, scheduled principal, scheduled interest, and total debt service are listed separately. Included-company totals add each kind on its own. Total debt service is not added to principal and interest.</p>
      <table className="elevation-table elevation-fin-table">
        <thead><tr>{["Company", "Instrument", "Amount", "Source"].map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
        <tbody>
          {rows.map((line) => {
            const company = companies.find((item) => item.id === line.companyId);
            const cents = debtDisplayedCents(line, lines);
            return (
              <tr key={line.id}>
                <td>{company?.code} {company && !company.included ? "(excluded)" : ""}</td>
                <td>{line.label}</td>
                <td>{!locked && line.editable ? <AmountSave line={line} onSave={onSaveAmount} /> : <Figure cents={cents} onClick={() => onSource(line.id)} />}</td>
                <td><button type="button" className="elevation-web-workbook-source" onClick={() => onSource(line.id)}>{line.sourceLabel}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>Loan balances for included companies {formatPlain(totals.loanBalances)}</p>
      <p>Scheduled principal for included companies {formatPlain(totals.scheduledPrincipal)}</p>
      <p>Scheduled interest for included companies {formatPlain(totals.scheduledInterest)}</p>
      <p>Total debt service for included companies {formatPlain(totals.totalDebtService)}</p>
    </section>
  );
}

function RealEstatePage({ companies, lines, totals, year, locked, onSource, onSaveAmount }: { companies: WorkbookCompany[]; lines: WorkbookLine[]; totals: ReturnType<typeof rollup>; year: string; locked: boolean; onSource: (id: string) => void; onSaveAmount: (lineId: string, amount: number) => void }) {
  const estate = companies.filter((company) => company.kind === "real_estate");
  return (
    <section className="elevation-web-workbook-card">
      <h3>Real estate and intercompany eliminations · {year}</h3>
      {estate.map((company) => {
        const rows = lines.filter((line) => line.companyId === company.id && line.page === "real-estate" && line.period === year);
        return (
          <div key={company.id}>
            <p>{company.name} · {company.included ? "Included" : "Excluded"}</p>
            <ul>
              {rows.map((line) => (
                <li key={line.id} className="elevation-web-workbook-estate-row">
                  <span>{line.label}</span>
                  {!locked && line.editable ? <AmountSave line={line} onSave={onSaveAmount} /> : <Figure cents={line.amountCents} onClick={() => onSource(line.id)} />}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p>Global SDE is {formatPlain(totals.globalSde)}. {totals.realEstateIncluded ? "Intercompany rent is removed because a real-estate company is included, then real-estate depreciation and interest are added back." : "Real-estate companies are excluded, so global SDE matches combined operating SDE."}</p>
    </section>
  );
}

function MonthlyPage({ companies, lines, year, onSource }: { companies: WorkbookCompany[]; lines: WorkbookLine[]; year: string; onSource: (id: string) => void }) {
  const months = monthlyTotals(companies, lines, year);
  return (
    <section className="elevation-web-workbook-card">
      <h3>Month-by-month revenue · {year}</h3>
      <table className="elevation-table elevation-fin-table">
        <thead>
          <tr>
            <th>Month</th>
            {companies.map((company) => <th key={company.id}>{company.code}</th>)}
            <th>Combined</th>
          </tr>
        </thead>
        <tbody>
          {months.map((month) => (
            <tr key={month.month}>
              <th>{MONTH_KEYS.includes(month.month as (typeof MONTH_KEYS)[number]) ? month.month : month.month}</th>
              {companies.map((company) => {
                const line = lines.find((item) => item.companyId === company.id && item.bucket === "monthly" && item.period === year && item.lineKey === month.month);
                return <td key={company.id}>{line ? <Figure cents={month.byCompany[company.id] ?? 0} onClick={() => onSource(line.id)} /> : formatPlain(month.byCompany[company.id] ?? 0)}</td>;
              })}
              <td>{formatPlain(month.combined)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function UnassignedList({ files, companies, locked, onAssign }: { files: WorkbookFile[]; companies: WorkbookCompany[]; locked: boolean; onAssign: (fileId: string, companyId: string) => void }) {
  const open = files.filter((file) => !file.companyId);
  if (open.length === 0) return null;
  return (
    <section className="elevation-web-workbook-card">
      <h3>Unassigned files</h3>
      <ul>
        {open.map((file) => (
          <li key={file.id}>
            <p>{file.name} · {file.period}</p>
            <p>{file.note}</p>
            {!locked ? <AssignForm companies={companies} onAssign={(companyId) => onAssign(file.id, companyId)} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AssignForm({ companies, onAssign }: { companies: WorkbookCompany[]; onAssign: (companyId: string) => void }) {
  const [companyId, setCompanyId] = useState("");
  return (
    <form className="elevation-web-workbook-assign" onSubmit={(event) => { event.preventDefault(); if (companyId) onAssign(companyId); }}>
      <label>
        Assign file
        <select aria-label="Assign file to company" value={companyId} onChange={(event) => setCompanyId(event.target.value)} required>
          <option value="" disabled>Choose a company</option>
          {companies.map((company) => <option key={company.id} value={company.id}>{company.code} · {company.name}</option>)}
        </select>
      </label>
      <button type="submit" className="text-btn primary">Assign file</button>
    </form>
  );
}

function EmptyCompanies({ locked, onCreate }: { locked: boolean; onCreate: (name: string, code: string, kind: string) => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState("operating");
  return (
    <section className="elevation-web-workbook-card">
      <h3>No workbook companies yet</h3>
      <p>Import a financial statement with Halo, or create a company. Combined totals stay empty until a company is included.</p>
      <form className="elevation-web-workbook-create" onSubmit={(event) => { event.preventDefault(); onCreate(name, code, kind); }}>
        <label>Company name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></label>
        <label>Code<input value={code} onChange={(event) => setCode(event.target.value)} required maxLength={8} /></label>
        <label>Kind
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="operating">Operating</option>
            <option value="real_estate">Real estate</option>
          </select>
        </label>
        <button type="submit" className="text-btn" disabled={locked}>Create company</button>
      </form>
      {locked ? <p>Turn on editing before creating a company.</p> : null}
    </section>
  );
}

function AmountSave({ line, onSave }: { line: WorkbookLine; onSave: (lineId: string, amount: number) => void }) {
  const [value, setValue] = useState(line.amountCents == null ? "" : String(line.amountCents / 100));
  return (
    <form className="elevation-web-workbook-edit" onSubmit={(event) => {
      event.preventDefault();
      const cents = parseDollarsToCents(value);
      if (cents == null) return;
      onSave(line.id, cents);
    }}>
      <input aria-label={`${line.label} amount`} value={value} onChange={(event) => setValue(event.target.value)} />
      <button type="submit">Save</button>
    </form>
  );
}

function TextSave({ line, onSave, multiline }: { line: WorkbookLine; onSave: (lineId: string, text: string) => void; multiline?: boolean }) {
  const [value, setValue] = useState(line.textValue ?? "");
  return (
    <form className="elevation-web-workbook-edit" onSubmit={(event) => { event.preventDefault(); onSave(line.id, value); }}>
      {multiline ? <textarea aria-label={line.label} value={value} onChange={(event) => setValue(event.target.value)} rows={4} /> : <input aria-label={line.label} value={value} onChange={(event) => setValue(event.target.value)} />}
      <button type="submit">Save</button>
    </form>
  );
}

function StatusSave({ line, onSave }: { line: WorkbookLine; onSave: (lineId: string, status: "accepted" | "rejected" | "suggested") => void }) {
  const [value, setValue] = useState(line.status ?? "suggested");
  return (
    <form className="elevation-web-workbook-edit" onSubmit={(event) => { event.preventDefault(); onSave(line.id, value); }}>
      <select aria-label={`${line.label} status`} value={value} onChange={(event) => setValue(event.target.value as "accepted" | "rejected" | "suggested")}>
        <option value="accepted">Accepted</option>
        <option value="rejected">Rejected</option>
        <option value="suggested">Suggested</option>
      </select>
      <button type="submit">Save</button>
    </form>
  );
}

function Figure({ cents, onClick }: { cents: number | null; onClick: () => void }) {
  return <button type="button" className="elevation-web-workbook-source" onClick={onClick}>{formatPlain(cents)}</button>;
}

function SourcePanel({ dealId, line, onClose, onNotice }: { dealId: string; line: WorkbookLine; onClose: () => void; onNotice: (message: string) => void }) {
  const api = window.hermesDesk.elevation;
  const [doc, setDoc] = useState<{ name: string; mimeType: string; bytes: Uint8Array } | null>(null);
  const [missing, setMissing] = useState(!line.documentId);
  useEffect(() => {
    if (!line.documentId || !api?.workbookSourceDocument) {
      setMissing(!line.documentId);
      setDoc(null);
      return;
    }
    let cancelled = false;
    void api.workbookSourceDocument(dealId, line.documentId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setMissing(true);
        onNotice(result.message);
        return;
      }
      const binary = Uint8Array.from(atob(result.data.bytesBase64), (char) => char.charCodeAt(0));
      setDoc({ name: result.data.name, mimeType: result.data.mimeType, bytes: binary });
      setMissing(false);
    });
    return () => { cancelled = true; };
  }, [api, dealId, line.documentId, onNotice]);
  const isPdf = Boolean(doc && (doc.mimeType === "application/pdf" || doc.name.toLowerCase().endsWith(".pdf")));
  const isImage = Boolean(doc && doc.mimeType.startsWith("image/"));
  function openFull() {
    if (!doc) return;
    const blob = new Blob([doc.bytes.slice()], { type: doc.mimeType });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
  }
  return (
    <section role="dialog" aria-label="Source page" className="elevation-web-workbook-source-panel">
      <div>
        <h3>Source of {line.highlight || line.label}</h3>
        <button type="button" className="text-btn" onClick={onClose}>Close</button>
      </div>
      <dl className="elevation-web-workbook-dl">
        <dt>Document</dt>
        <dd>{line.documentId ? doc?.name || line.sourceLabel : "No original document"}</dd>
        <dt>Page</dt>
        <dd>{line.sourcePage ? `PDF page ${line.sourcePage}` : "—"}</dd>
        <dt>Line</dt>
        <dd>{citedLineName(line)}</dd>
      </dl>
      {isPdf && doc ? <WorkbookSourcePdfView bytes={doc.bytes} pageNumber={line.sourcePage ?? 1} highlight={line.highlight} onOpenFull={openFull} /> : null}
      {isImage && doc ? <WorkbookSourceScanView bytes={doc.bytes} mimeType={doc.mimeType} onOpenFull={openFull} /> : null}
      {missing ? <p>No original document is stored for this figure.</p> : null}
      {doc && !isPdf && !isImage ? <p>The original file is stored, and it is not a PDF or scanned page that can be shown here.</p> : null}
    </section>
  );
}

function TotalSource({ metric, totals, onClose }: { metric: string; totals: ReturnType<typeof rollup>; onClose: () => void }) {
  const value = metric === "revenue" ? totals.revenue : metric === "ebitda" ? totals.ebitda : metric === "addbacks" ? totals.acceptedAddbacks : metric === "sde" ? totals.operatingSde : totals.globalSde;
  return (
    <section role="dialog" aria-label="Calculated total" className="elevation-web-workbook-source-panel">
      <div>
        <h3>How {formatPlain(value)} is calculated</h3>
        <button type="button" className="text-btn" onClick={onClose}>Close</button>
      </div>
      <p>Combined totals add included operating companies only. Suggested and rejected add-backs count as zero. Unassigned files are excluded. Global SDE {totals.realEstateIncluded ? "removes intercompany rent and adds real-estate depreciation and interest" : "matches operating SDE while real estate is excluded"}.</p>
      <p>{formatPlain(value)}</p>
    </section>
  );
}
