import { useCallback, useEffect, useState } from "react";
import { moneyLabel, type CreditPolicy, type DealLoanSuite, type LoanBoard, type ReviewQueue, type UseOfFundsStudio } from "../../shared/loan-suite";

type Api = NonNullable<typeof window.hermesDesk.elevation>;

function api(): Api | undefined {
  return window.hermesDesk.elevation;
}

export function ElevationLoanBoard({ onOpenDeal }: { onOpenDeal: (id: string) => void }) {
  const [board, setBoard] = useState<LoanBoard | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("name");
  const [dealId, setDealId] = useState("");
  const [lender, setLender] = useState("");
  const [status, setStatus] = useState("Submitted");
  const [submittedOn, setSubmittedOn] = useState("");
  const [notice, setNotice] = useState("");

  const reload = useCallback(() => {
    void api()?.loanBoard(q, sort).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "The loan board could not be loaded."); return; }
      setError("");
      setBoard(result.data);
      setDealId((current) => current || result.data.deals[0]?.id || "");
    });
  }, [q, sort]);
  useEffect(() => { reload(); }, [reload]);

  return (
    <section className="elevation-panel elevation-loan-suite">
      <h2>Loan board</h2>
      <p>Stage changes are saved on the loan file. This board reads the latest loan-stage note for each deal.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      <form className="elevation-loan-form" onSubmit={(event) => {
        event.preventDefault();
        void api()?.saveLenderSubmission({ dealId, lender, status, submittedOn }).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The lender submission could not be saved."); return; }
          setNotice("Lender submission recorded.");
          setLender("");
          reload();
        });
      }}>
        <label>Deal
          <select value={dealId} onChange={(event) => setDealId(event.target.value)} required>
            {(board?.deals ?? []).map((deal) => <option key={deal.id} value={deal.id}>{deal.businessName}</option>)}
          </select>
        </label>
        <label>Lender<input value={lender} onChange={(event) => setLender(event.target.value)} required maxLength={120} /></label>
        <label>Status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            {(board?.statuses ?? ["Submitted"]).map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>Date<input type="date" value={submittedOn} onChange={(event) => setSubmittedOn(event.target.value)} /></label>
        <button className="text-btn primary" type="submit">Record submission</button>
      </form>
      <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); reload(); }}>
        <label>Search<input value={q} onChange={(event) => setQ(event.target.value)} maxLength={80} /></label>
        <label>Sort
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="name">Name</option>
            <option value="amount">Amount</option>
          </select>
        </label>
        <button className="text-btn" type="submit">Apply</button>
      </form>
      <div className="elevation-loan-board">
        {(board?.columns ?? []).map((column) => (
          <section key={column.stage}>
            <h3>{column.stage}</h3>
            {column.deals.length === 0 ? <p>None</p> : column.deals.map((deal) => (
              <article key={deal.id}>
                <button className="text-btn" type="button" onClick={() => onOpenDeal(deal.id)}>{deal.businessName}</button>
                <p className="meta">{deal.contactName}</p>
                {deal.submissions.map((row) => <p key={row.id}>{row.title}</p>)}
              </article>
            ))}
          </section>
        ))}
      </div>
    </section>
  );
}

export function ElevationUseOfFunds() {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [product, setProduct] = useState("sba_7a");
  const [useId, setUseId] = useState("working_capital");
  const [studio, setStudio] = useState<UseOfFundsStudio | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void api()?.useOfFunds({ description, amount, product, useId }).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "Use of funds could not be evaluated."); return; }
      setError("");
      setStudio(result.data);
    });
  }, [description, amount, product, useId]);

  return (
    <section className="elevation-panel elevation-loan-suite">
      <h2>Use of funds</h2>
      <p>SOP 50 10 8.1 eligibility from the description, program, and use of proceeds. Flags are computed by Elevate Web OS. Nothing is loaded from a live Elevation file.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <form className="elevation-loan-form" onSubmit={(event) => event.preventDefault()}>
        <label>What the business does<input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} /></label>
        <label>Requested amount<input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" /></label>
        <label>Program
          <select value={product} onChange={(event) => setProduct(event.target.value)}>
            {(studio?.products ?? [{ id: "sba_7a", label: "SBA 7(a)" }]).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>Use of proceeds
          <select value={useId} onChange={(event) => setUseId(event.target.value)}>
            {(studio?.uses ?? [{ id: "working_capital", label: "Working Capital" }]).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </form>
      <h3>SOP 50 10 8.1 flags</h3>
      <ul>
        {(studio?.warnings ?? []).map((warning) => (
          <li key={warning.id}>
            <strong>{warning.severity} · {warning.title}</strong>
            <p>{warning.detail}</p>
            <p className="meta">{warning.citation}</p>
          </li>
        ))}
        {studio && studio.warnings.length === 0 ? <li>No SOP flags for this description and use of proceeds.</li> : null}
      </ul>
    </section>
  );
}

export function ElevationReviewQueue({ onOpenDeal }: { onOpenDeal: (id: string) => void }) {
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api()?.reviewQueue().then((result) => {
      if (!result?.ok) { setError(result?.message ?? "The review queue could not be loaded."); return; }
      setQueue(result.data);
    });
  }, []);
  return (
    <section className="elevation-panel elevation-loan-suite">
      <h2>Review queue</h2>
      <p>Deals with a PDF that is not approved, or a document that was held. Open the deal review to approve or hold a return.</p>
      {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      <ul>
        {(queue?.rows ?? []).map((row) => (
          <li key={row.dealId}>
            <button className="text-btn" type="button" onClick={() => onOpenDeal(row.dealId)}>{row.businessName}</button>
            <p>{row.pdfCount} PDF{row.pdfCount === 1 ? "" : "s"} · pending {row.pending.length} · held {row.held.length}</p>
            {row.pending.length ? <p>Pending: {row.pending.join(", ")}</p> : null}
            {row.held.length ? <p>Held: {row.held.join(", ")}</p> : null}
          </li>
        ))}
        {queue && queue.rows.length === 0 ? <li>No deals are waiting on document review.</li> : null}
      </ul>
    </section>
  );
}

export function ElevationCreditPolicy() {
  const [policy, setPolicy] = useState<CreditPolicy | null>(null);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const reload = () => {
    void api()?.creditPolicy().then((result) => {
      if (!result?.ok) { setNotice(result?.message ?? "The credit policy could not be loaded."); return; }
      setPolicy(result.data);
      setEnabled(result.data.rules.filter((rule) => rule.enabled).map((rule) => rule.id));
    });
  };
  useEffect(() => { reload(); }, []);
  return (
    <section className="elevation-panel elevation-loan-suite">
      <h2>Credit policy</h2>
      <p>Turn a rule off to keep it out of the next version. Older versions stay in the history.</p>
      {notice ? <p className="elevation-notice" role="status">{notice}</p> : null}
      <form onSubmit={(event) => {
        event.preventDefault();
        void api()?.saveCreditPolicy(enabled).then((result) => {
          if (!result?.ok) { setNotice(result?.message ?? "The credit policy could not be saved."); return; }
          setNotice("Credit policy saved.");
          reload();
        });
      }}>
        {(policy?.rules ?? []).map((rule) => (
          <label key={rule.id} className="elevation-loan-check">
            <input
              type="checkbox"
              checked={enabled.includes(rule.id)}
              onChange={(event) => setEnabled((current) => event.target.checked ? [...current, rule.id] : current.filter((id) => id !== rule.id))}
            />
            <span><strong>{rule.name}</strong> · {rule.group} · {rule.citation}</span>
          </label>
        ))}
        <button className="text-btn primary" type="submit">Save a new version</button>
      </form>
      <h3>History</h3>
      <ul>
        {(policy?.history ?? []).map((row) => <li key={row.id}>Version {row.version} · {row.createdAt}</li>)}
        {policy && policy.history.length === 0 ? <li>No saved version yet. The deal uses the default rules.</li> : null}
      </ul>
    </section>
  );
}

const DEAL_VIEWS = [
  { id: "los", label: "SBA 7(a)" },
  { id: "capacity", label: "Loan capacity" },
  { id: "scenarios", label: "Scenarios" },
  { id: "credit", label: "Credit policy" },
  { id: "underwriting", label: "Underwriting" },
  { id: "preflight", label: "Preflight" },
  { id: "reports", label: "Reports" },
  { id: "review", label: "Document review" },
  { id: "master", label: "Financial master" },
] as const;

export function ElevationDealLoans({ dealId, initialView = "los" }: { dealId: string; initialView?: string }) {
  const [view, setView] = useState(initialView);
  const [suite, setSuite] = useState<DealLoanSuite | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reload = useCallback(() => {
    void api()?.dealLoanSuite(dealId).then((result) => {
      if (!result?.ok) { setError(result?.message ?? "The loan file could not be loaded."); return; }
      setError("");
      setSuite(result.data);
    });
  }, [dealId]);
  useEffect(() => { reload(); }, [reload]);

  const save = (action: Record<string, unknown>) => {
    void api()?.saveDealLoanAction(dealId, action).then((result) => {
      if (!result?.ok) { setNotice(result?.message ?? "The loan file could not be saved."); return; }
      setSuite(result.data.suite);
      setNotice(result.data.draft ? result.data.draft : "Saved on this engagement.");
    });
  };

  if (error) return <p className="elevation-error" role="alert">{error}</p>;
  if (!suite) return <p className="meta">Loading loan file…</p>;

  return (
    <section className="elevation-panel elevation-loan-suite">
      <h2>{suite.deal.businessName}</h2>
      <p>{suite.deal.contactName}</p>
      {notice ? <pre className="elevation-loan-draft">{notice}</pre> : null}
      <div className="elevation-view-toggle elevation-loan-views" role="tablist" aria-label="Loan views">
        {DEAL_VIEWS.map((item) => (
          <button key={item.id} type="button" className={view === item.id ? "on" : ""} onClick={() => setView(item.id)}>{item.label}</button>
        ))}
      </div>
      {view === "los" ? <LosView suite={suite} onSave={save} onDownload={(report, format) => {
        void api()?.downloadDealLoanReport(dealId, { report, format }).then((result) => {
          setNotice(result?.ok ? `Saved ${result.data.file}` : result?.message ?? "The report could not be downloaded.");
        });
      }} /> : null}
      {view === "capacity" ? <CapacityView suite={suite} onSave={save} /> : null}
      {view === "scenarios" ? <ScenariosView suite={suite} onSave={save} /> : null}
      {view === "credit" ? <CreditView suite={suite} /> : null}
      {view === "underwriting" ? <UnderwritingView suite={suite} onSave={save} /> : null}
      {view === "preflight" ? <PreflightView suite={suite} onSave={save} /> : null}
      {view === "reports" ? <ReportsView suite={suite} dealId={dealId} onSave={save} onNotice={setNotice} /> : null}
      {view === "review" ? <ReviewView suite={suite} onSave={save} /> : null}
      {view === "master" ? <MasterView suite={suite} onSave={save} /> : null}
    </section>
  );
}

function LosView({ suite, onSave, onDownload }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void; onDownload: (report: string, format: string) => void }) {
  const [principal, setPrincipal] = useState(suite.los.requested > 0 ? String(Math.round(suite.los.requested)) : "");
  const [requestedAmount, setRequestedAmount] = useState(suite.los.requested > 0 ? String(Math.round(suite.los.requested)) : "");
  const [projectCost, setProjectCost] = useState("");
  const [equityInjection, setEquityInjection] = useState("");
  const [sellerNote, setSellerNote] = useState("");
  const [rate, setRate] = useState(String(suite.los.ratePct));
  const [months, setMonths] = useState(String(suite.los.termMonths));
  const [math, setMath] = useState(suite.los.math);
  const [stageNote, setStageNote] = useState<Record<string, string>>({});
  const [recordStage, setRecordStage] = useState(suite.los.stages[0] ?? "");
  const [calcStage, setCalcStage] = useState(0);
  useEffect(() => {
    void api()?.losMath({ principal, ratePct: rate, termMonths: months, grossSde: suite.reader.grossSde }).then((result) => {
      if (result?.ok) setMath(result.data);
    });
  }, [principal, rate, months, suite.reader.grossSde]);
  return (
    <div>
      <p>Each stage records the work for that stage. The proposed principal starts from this engagement&apos;s amount. DSCR uses complete cash flow only. {suite.reader.grossSde == null ? suite.los.cashFlowNote : `Cash flow used for DSCR is reader Gross SDE ${moneyLabel(suite.reader.grossSde)}.`}</p>
      {suite.los.stageNotes.map((note) => <p key={note.id}>{note.title}: {note.detail}</p>)}
      <form className="elevation-loan-form" onSubmit={(event) => {
        event.preventDefault();
        onSave({ action: "saveLosCalculator", amount: principal, requestedAmount, projectCost, equityInjection, sellerNote, fixedRate: rate, termMonths: months });
      }}>
        <div className="elevation-loan-stages" role="tablist" aria-label="SBA 7(a) stages">
          {suite.los.stages.map((label, index) => (
            <button key={label} type="button" className={index === calcStage ? "on" : ""} onClick={() => setCalcStage(index)}>{label}</button>
          ))}
        </div>
        <p>{suite.los.stages[calcStage]}. {suite.reader.grossSde == null ? suite.los.cashFlowNote || "Combined Gross SDE is not complete, so DSCR is not calculated from a partial total." : `Cash flow used for DSCR is reader Gross SDE ${moneyLabel(suite.reader.grossSde)}.`}</p>
        <label>Proposed principal<input value={principal} onChange={(event) => setPrincipal(event.target.value)} inputMode="decimal" /></label>
        <label>Requested amount<input value={requestedAmount} onChange={(event) => setRequestedAmount(event.target.value)} inputMode="decimal" /></label>
        <label>Total project / purchase cost<input value={projectCost} onChange={(event) => setProjectCost(event.target.value)} inputMode="decimal" /></label>
        <label>Borrower cash equity injection<input value={equityInjection} onChange={(event) => setEquityInjection(event.target.value)} inputMode="decimal" /></label>
        <label>Seller standby note<input value={sellerNote} onChange={(event) => setSellerNote(event.target.value)} inputMode="decimal" /></label>
        <label>Annual rate, percent<input value={rate} onChange={(event) => setRate(event.target.value)} inputMode="decimal" /></label>
        <label>Term, months<input value={months} onChange={(event) => setMonths(event.target.value)} inputMode="decimal" /></label>
        <p>SBA guaranty {math.guarantyPct}% · {moneyLabel(math.guaranteedAmount)}</p>
        <p>Upfront guaranty fee {moneyLabel(math.fee)}</p>
        <p>Monthly payment {moneyLabel(math.monthly)}</p>
        <p>Business DSCR {math.dscr == null ? "needs reader Gross SDE" : math.dscr.toFixed(2)}</p>
        {suite.canEdit ? <button className="text-btn primary" type="submit">Save on this deal</button> : null}
      </form>
      <p className="elevation-loan-exports">
        {suite.los.exports.map((item) => (
          <button key={item.label} className="text-btn" type="button" onClick={() => onDownload(item.report, item.format)}>{item.label}</button>
        ))}
      </p>
      {suite.los.stageWork.map((stage) => (
        <form key={stage.id} className="elevation-loan-form" onSubmit={(event) => {
          event.preventDefault();
          onSave({ action: "saveLosStage", stage: stage.label, note: stageNote[stage.id] ?? "" });
        }}>
          <h3>{stage.label}</h3>
          <p>{stage.work}</p>
          <label>Work recorded<textarea value={stageNote[stage.id] ?? ""} onChange={(event) => setStageNote((current) => ({ ...current, [stage.id]: event.target.value }))} maxLength={800} required /></label>
          {suite.canEdit ? <button className="text-btn primary" type="submit">Save {stage.label}</button> : null}
        </form>
      ))}
      <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "saveLoanStage", detail: recordStage }); }}>
        <label>Stage to record
          <select value={recordStage} onChange={(event) => setRecordStage(event.target.value)}>
            {suite.los.stages.map((stage) => <option key={stage}>{stage}</option>)}
          </select>
        </label>
        {suite.canEdit ? <button className="text-btn primary" type="submit">Save stage</button> : null}
      </form>
    </div>
  );
}

function CapacityView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  const input = suite.capacity.input;
  const [form, setForm] = useState({
    requestType: String(input.requestType ?? "business_acquisition"),
    product: String(input.product ?? "sba_7a"),
    targetDscr: String(input.targetDscr ?? ""),
    ratePct: String(input.ratePct ?? 11.5),
    amortMonths: String(input.amortMonths ?? 120),
    interestOnlyMonths: String(input.interestOnlyMonths ?? 0),
    requestedAmount: String(input.requestedAmount ?? ""),
    projectCost: String(input.projectCost ?? ""),
    equityInjection: String(input.equityInjection ?? ""),
    sellerNote: String(input.sellerFinancing ?? ""),
    existingAnnualDebt: String(input.existingAnnualDebt ?? 0),
    collateral: String(input.collateralValue ?? ""),
    advanceRate: "",
    locRepayment: String(input.locRepayment ?? "interest_only"),
    locTermOutMonths: String(input.locTermOutMonths ?? ""),
  });
  const [split, setSplit] = useState({ owner: "related", inDeal: true, value: "", marketRent: "", currentRent: "" });
  const [year, setYear] = useState({ label: "", cashFlow: "", debtService: "" });
  return (
    <div>
      <p>This uses the skill Loan capacity and recommended amount. It works backward from Gross SDE. Terms come from the active scenario.</p>
      <pre className="elevation-loan-draft">{suite.capacity.text}</pre>
      {suite.capacity.saved ? <p>A result is already saved on this deal ({suite.capacity.saved.title}). Saving again keeps the newer result.</p> : null}
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "saveLoanCapacity", ...form }); }}>
          <label>Request type
            <select value={form.requestType} onChange={(event) => setForm({ ...form, requestType: event.target.value })}>
              {suite.capacity.requestTypes.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
            </select>
          </label>
          <label>Product
            <select value={form.product} onChange={(event) => setForm({ ...form, product: event.target.value })}>
              {suite.capacity.products.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
            </select>
          </label>
          {([
            ["targetDscr", "Target DSCR"],
            ["ratePct", "Rate %"],
            ["amortMonths", "Amortization months"],
            ["interestOnlyMonths", "Interest-only months"],
            ["requestedAmount", "Requested amount"],
            ["projectCost", "Project cost"],
            ["equityInjection", "Equity injection"],
            ["sellerNote", "Seller financing"],
            ["existingAnnualDebt", "Existing annual debt"],
            ["collateral", "Collateral value"],
            ["advanceRate", "Advance rate"],
            ["locTermOutMonths", "Term-out months"],
          ] as const).map(([key, label]) => (
            <label key={key}>{label}<input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>
          ))}
          <label>Line of credit repayment
            <select value={form.locRepayment} onChange={(event) => setForm({ ...form, locRepayment: event.target.value })}>
              <option value="interest_only">Interest only</option>
              <option value="term_out">Term out</option>
            </select>
          </label>
          <button className="text-btn primary" type="submit">Save capacity result</button>
        </form>
      ) : null}
      <h3>Operating business and real estate</h3>
      <p>{String(suite.capacity.split.note ?? "")}{suite.capacity.split.adjustedSde == null ? "" : ` Adjusted Gross SDE ${suite.capacity.split.adjustedSde}.`}</p>
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "saveRealEstateSplit", ...split }); }}>
          <label>Owner
            <select value={split.owner} onChange={(event) => setSplit({ ...split, owner: event.target.value })}>
              <option value="related">Related</option>
              <option value="third">Third party</option>
            </select>
          </label>
          <label className="elevation-loan-check"><input type="checkbox" checked={split.inDeal} onChange={(event) => setSplit({ ...split, inDeal: event.target.checked })} /> Property is in the deal</label>
          <label>Value<input value={split.value} onChange={(event) => setSplit({ ...split, value: event.target.value })} /></label>
          <label>Market rent<input value={split.marketRent} onChange={(event) => setSplit({ ...split, marketRent: event.target.value })} /></label>
          <label>Current rent<input value={split.currentRent} onChange={(event) => setSplit({ ...split, currentRent: event.target.value })} /></label>
          <button className="text-btn primary" type="submit">Save split</button>
        </form>
      ) : null}
      <h3>Historical DSCR</h3>
      <p>DSCR stays blank until debt service is typed. Cash flow is not copied from sample workbook text.</p>
      <ul>{suite.capacity.historical.map((row) => <li key={row.label}>{row.label}: {row.dscr == null ? "Blank" : row.dscr}</li>)}</ul>
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "saveHistoricalDscr", ...year }); }}>
          <label>Year<input value={year.label} onChange={(event) => setYear({ ...year, label: event.target.value })} required /></label>
          <label>Cash flow<input value={year.cashFlow} onChange={(event) => setYear({ ...year, cashFlow: event.target.value })} /></label>
          <label>Debt service<input value={year.debtService} onChange={(event) => setYear({ ...year, debtService: event.target.value })} /></label>
          <button className="text-btn primary" type="submit">Add year</button>
        </form>
      ) : null}
    </div>
  );
}

type ScenarioLoanDraft = {
  name: string;
  loanType: string;
  product: string;
  amount: string;
  rateMode: "prime_plus" | "fixed";
  fixedRate: string;
  prime: string;
  spread: string;
  termMonths: string;
  amortMonths: string;
  interestOnlyMonths: string;
  collateral: string;
  lien: string;
};

function emptyLoan(index: number, requested: string): ScenarioLoanDraft {
  return {
    name: index === 0 ? "Term loan" : "",
    loanType: "business_acquisition",
    product: "sba_7a",
    amount: index === 0 ? requested : "",
    rateMode: "prime_plus",
    fixedRate: "11.5",
    prime: "7.5",
    spread: "4",
    termMonths: "120",
    amortMonths: "120",
    interestOnlyMonths: "0",
    collateral: "",
    lien: index === 0 ? "First" : "",
  };
}

function ScenariosView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  const requestedDefault = suite.scenarios.requested > 0 ? String(suite.scenarios.requested) : "";
  const [name, setName] = useState("SBA 7(a)");
  const [requestedAmount, setRequestedAmount] = useState(requestedDefault);
  const [active, setActive] = useState(true);
  const [projectCost, setProjectCost] = useState("");
  const [equityInjection, setEquityInjection] = useState("");
  const [sellerNote, setSellerNote] = useState("");
  const [existingAnnualDebt, setExistingAnnualDebt] = useState("0");
  const [locRepayment, setLocRepayment] = useState("interest_only");
  const [locTermOutMonths, setLocTermOutMonths] = useState("60");
  const [targetDscr, setTargetDscr] = useState("");
  const [loans, setLoans] = useState<ScenarioLoanDraft[]>([emptyLoan(0, requestedDefault), emptyLoan(1, requestedDefault)]);
  const updateLoan = (index: number, patch: Partial<ScenarioLoanDraft>) => {
    setLoans((current) => current.map((loan, loanIndex) => loanIndex === index ? { ...loan, ...patch } : loan));
  };
  return (
    <div>
      <p>One saved place for the loan request, the rate, the term, and the collateral. A scenario can hold several loans. The active scenario is the one the SBA 7(a) calculator and the capacity skill use.</p>
      <ul>
        {suite.scenarios.saved.map((scenario, index) => (
          <li key={String(scenario.id ?? index)}>
            <strong>{String(scenario.name ?? "Scenario")}{scenario.active ? " · Active" : ""}</strong>
            <p>Project {String(scenario.projectCost ?? "blank")} · Requested {String(scenario.requestedAmount ?? "blank")} · Equity {String(scenario.equityInjection ?? "blank")} · Seller note {String(scenario.sellerNote ?? "blank")}</p>
            {Array.isArray(scenario.loans) ? scenario.loans.map((loan, loanIndex) => {
              const row = loan as Record<string, unknown>;
              const rateText = row.rateMode === "fixed" ? `fixed ${String(row.fixedRate ?? "blank")}%` : `prime ${String(row.prime ?? "blank")} plus ${String(row.spread ?? "blank")}`;
              return (
                <p key={loanIndex}>
                  {String(row.name ?? "Loan")} · {String(row.loanType ?? "blank")} · {String(row.product ?? "blank")} · {String(row.amount ?? "blank")} · {rateText} · term {String(row.termMonths ?? "blank")} · amort {String(row.amortMonths ?? "blank")} · interest-only {String(row.interestOnlyMonths ?? 0)} · lien {String(row.lien || "blank")} · collateral {String(row.collateral ?? "blank")} · coverage {row.coverage == null ? "blank" : Number(row.coverage).toFixed(2)} · annual debt {row.payment == null ? "blank" : Math.round(Number(row.payment)).toLocaleString("en-US")} · DSCR {row.dscr == null ? String(row.dscrNote ?? "needs complete cash flow") : Number(row.dscr).toFixed(2)}
                </p>
              );
            }) : null}
          </li>
        ))}
      </ul>
      <h3>Rate sensitivity</h3>
      <p>DSCR if the active scenario rate moves by 100 or 200 basis points. A missing cash-flow total stays blank.</p>
      <ul>
        {suite.scenarios.rateSensitivity.map((row) => (
          <li key={row.shockBps}>{row.note}: rate {row.ratePct == null ? "blank" : `${row.ratePct}%`} · annual debt {row.annualDebt == null ? "blank" : Math.round(row.annualDebt).toLocaleString("en-US")} · DSCR {row.dscr == null ? "blank" : row.dscr.toFixed(2)}</li>
        ))}
      </ul>
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => {
          event.preventDefault();
          onSave({
            action: "saveLoanPackage",
            name,
            active,
            requestedAmount,
            projectCost,
            equityInjection,
            sellerNote,
            existingAnnualDebt,
            locRepayment,
            locTermOutMonths,
            targetDscr,
            loans,
          });
        }}>
          <label>Scenario name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} /></label>
          <label>Requested amount<input value={requestedAmount} onChange={(event) => setRequestedAmount(event.target.value)} inputMode="decimal" /></label>
          <label className="elevation-loan-check"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Active scenario</label>
          <label>Total project cost<input value={projectCost} onChange={(event) => setProjectCost(event.target.value)} inputMode="decimal" /></label>
          <label>Equity injection<input value={equityInjection} onChange={(event) => setEquityInjection(event.target.value)} inputMode="decimal" /></label>
          <label>Seller standby note<input value={sellerNote} onChange={(event) => setSellerNote(event.target.value)} inputMode="decimal" /></label>
          <label>Existing annual debt that remains<input value={existingAnnualDebt} onChange={(event) => setExistingAnnualDebt(event.target.value)} inputMode="decimal" /></label>
          <label>Line of credit repayment
            <select value={locRepayment} onChange={(event) => setLocRepayment(event.target.value)}>
              <option value="interest_only">Interest only</option>
              <option value="term_out">Term out</option>
            </select>
          </label>
          <label>Term-out months<input value={locTermOutMonths} onChange={(event) => setLocTermOutMonths(event.target.value)} inputMode="numeric" /></label>
          <label>Target DSCR override<input value={targetDscr} onChange={(event) => setTargetDscr(event.target.value)} inputMode="decimal" /></label>
          {loans.map((loan, index) => {
            const note = loan.rateMode === "fixed" ? Number(loan.fixedRate) : Number(loan.prime) + Number(loan.spread);
            return (
              <fieldset key={index} className="elevation-loan-loan">
                <legend>Loan {index + 1}</legend>
                <label>Name<input value={loan.name} onChange={(event) => updateLoan(index, { name: event.target.value })} maxLength={80} /></label>
                <label>Request type
                  <select value={loan.loanType} onChange={(event) => updateLoan(index, { loanType: event.target.value })}>
                    {suite.scenarios.requestTypes.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
                  </select>
                </label>
                <label>Product
                  <select value={loan.product} onChange={(event) => updateLoan(index, { product: event.target.value })}>
                    {suite.scenarios.products.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
                  </select>
                </label>
                <label>Amount<input value={loan.amount} onChange={(event) => updateLoan(index, { amount: event.target.value })} inputMode="decimal" /></label>
                <label>Rate
                  <select value={loan.rateMode} onChange={(event) => updateLoan(index, { rateMode: event.target.value === "fixed" ? "fixed" : "prime_plus" })}>
                    <option value="prime_plus">Prime plus spread</option>
                    <option value="fixed">Fixed</option>
                  </select>
                </label>
                {loan.rateMode === "fixed" ? (
                  <label>Fixed rate %<input value={loan.fixedRate} onChange={(event) => updateLoan(index, { fixedRate: event.target.value })} inputMode="decimal" /></label>
                ) : (
                  <>
                    <label>Prime %<input value={loan.prime} onChange={(event) => updateLoan(index, { prime: event.target.value })} inputMode="decimal" /></label>
                    <label>Spread %<input value={loan.spread} onChange={(event) => updateLoan(index, { spread: event.target.value })} inputMode="decimal" /></label>
                  </>
                )}
                <p>Note rate {Number.isFinite(note) ? note : "blank"}%</p>
                <label>Term months<input value={loan.termMonths} onChange={(event) => updateLoan(index, { termMonths: event.target.value })} inputMode="numeric" /></label>
                <label>Amortization months<input value={loan.amortMonths} onChange={(event) => updateLoan(index, { amortMonths: event.target.value })} inputMode="numeric" /></label>
                <label>Interest-only months<input value={loan.interestOnlyMonths} onChange={(event) => updateLoan(index, { interestOnlyMonths: event.target.value })} inputMode="numeric" /></label>
                <label>Collateral value<input value={loan.collateral} onChange={(event) => updateLoan(index, { collateral: event.target.value })} inputMode="decimal" /></label>
                <label>Lien<input value={loan.lien} onChange={(event) => updateLoan(index, { lien: event.target.value })} maxLength={80} /></label>
              </fieldset>
            );
          })}
          <button className="text-btn primary" type="submit">Save scenario</button>
        </form>
      ) : null}
    </div>
  );
}

function CreditView({ suite }: { suite: DealLoanSuite }) {
  return (
    <div>
      <p>Each check is PASS, NEEDS DATA, or VERIFY. A partial cash-flow total is NEEDS DATA.</p>
      <ul>
        {suite.credit.findings.map((finding) => (
          <li key={finding.rule.id}>
            <strong>{finding.rule.name} · {finding.result}</strong>
            <p>{finding.detail}</p>
            <p className="meta">{finding.rule.citation}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UnderwritingView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  const [fields, setFields] = useState(suite.underwriting.fields);
  useEffect(() => { setFields(suite.underwriting.fields); }, [suite.underwriting.fields]);
  return (
    <div>
      <p>Each stage keeps the reader value beside the advisor value. Reset copies the reader value back.</p>
      {suite.underwriting.stages.map((stage) => (
        <section key={stage}>
          <h3>{stage}</h3>
          {fields.filter((field) => field.stage === stage).map((field) => (
            <div key={field.id} className="elevation-loan-form">
              <p><strong>{field.label}</strong><br />Reader: {field.readerValue}</p>
              {suite.canEdit ? (
                <>
                  <label>Advisor value<input value={field.advisorValue} onChange={(event) => setFields((current) => current.map((item) => item.id === field.id ? { ...item, advisorValue: event.target.value } : item))} /></label>
                  <button className="text-btn primary" type="button" onClick={() => onSave({ action: "saveUnderwriting", fields })}>Save</button>
                  <button className="text-btn" type="button" onClick={() => onSave({ action: "saveUnderwriting", fields, resetId: field.id })}>Reset to reader value</button>
                </>
              ) : <p>Advisor: {field.advisorValue}</p>}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function PreflightView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  const [form, setForm] = useState(suite.preflight.form);
  const [bank, setBank] = useState(suite.preflight.banks[0] ?? "");
  const [status, setStatus] = useState(suite.preflight.statuses[0] ?? "");
  const [bdo, setBdo] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  return (
    <div>
      <p>Loan request, sources and uses, collateral, guarantors, and the bank tracker. Empty fields stay blank.</p>
      <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "savePreflight", ...form }); }}>
        {([
          ["loanAmount", "Loan request"],
          ["bank", "Bank"],
          ["bankStatus", "Bank tracker"],
          ["useOfProceeds", "Use of proceeds"],
          ["sources", "Sources and uses"],
          ["collateral", "Collateral"],
          ["guarantors", "Guarantors"],
        ] as const).map(([key, label]) => (
          <label key={key}>{label}<input value={form[key]} disabled={!suite.canEdit} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>
        ))}
        {suite.canEdit ? <button className="text-btn primary" type="submit">Save preflight</button> : null}
      </form>
      <h3>Partner bank package</h3>
      <p>{suite.preflight.emailNote}</p>
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "savePartnerBank", bank, status, bdo, amount, notes }); }}>
          <label>Bank
            <select value={bank} onChange={(event) => setBank(event.target.value)}>{suite.preflight.banks.map((item) => <option key={item}>{item}</option>)}</select>
          </label>
          <label>Status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>{suite.preflight.statuses.map((item) => <option key={item}>{item}</option>)}</select>
          </label>
          <label>BDO<input value={bdo} onChange={(event) => setBdo(event.target.value)} /></label>
          <label>Amount<input value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label>Notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          <button className="text-btn primary" type="submit">Save bank status</button>
          <button className="text-btn" type="button" onClick={() => onSave({ action: "partnerBankDraft", bank, amount, bdo, notes })}>Copy draft email</button>
        </form>
      ) : null}
      <ul>{suite.preflight.partnerBanks.map((row, index) => <li key={index}>{row.bank} · {row.status} · {row.amount}</li>)}</ul>
    </div>
  );
}

function ReportsView({ suite, dealId, onSave, onNotice }: { suite: DealLoanSuite; dealId: string; onSave: (action: Record<string, unknown>) => void; onNotice: (value: string) => void }) {
  const [name, setName] = useState("");
  const [reportId, setReportId] = useState(suite.reports.reports[0]?.id ?? "cim");
  const [scenario, setScenario] = useState("");
  const [sections, setSections] = useState<string[]>([]);
  const download = (report: string, format: string, extra?: { sections?: string; scenario?: string; preset?: string }) => {
    void api()?.downloadDealLoanReport(dealId, { report, format, ...extra }).then((result) => {
      onNotice(result?.ok ? `Saved ${result.data.file}` : result?.message ?? "The report could not be downloaded.");
    });
  };
  return (
    <div>
      <p>{suite.reports.reports.length} reports in {suite.reports.groups.length} groups. A section with no source figure is left unconfirmed. Seller CIM keeps the asking-price section. Buyer CIM leaves it out.</p>
      <p className="elevation-loan-exports">
        <button className="text-btn" type="button" onClick={() => download("cim", "docx", { preset: "seller-cim" })}>Seller CIM</button>
        <button className="text-btn" type="button" onClick={() => download("cim", "docx", { preset: "buyer-cim" })}>Buyer CIM</button>
        <button className="text-btn" type="button" onClick={() => download("lender_package", "zip")}>Lender package ZIP</button>
        <button className="text-btn" type="button" onClick={() => download("sde_bridge", "xlsx")}>SDE bridge XLSX</button>
      </p>
      <p>Buyer FAQ stays on the deal package for this engagement.</p>
      <h3>Completeness</h3>
      <ul>{suite.reports.completeness.map((row) => <li key={row.id}>{row.label}: {row.state === "needs_input" ? row.detail : "Ready"}</li>)}</ul>
      <p>A selected section that still reads to be confirmed during due diligence blocks that download. Missing figures are not filled in.</p>
      <form className="elevation-loan-form" onSubmit={(event) => {
        event.preventDefault();
        onSave({ action: "saveReportPreset", name, reportId, scenario, sections });
      }}>
        <h3>Custom preset</h3>
        <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <label>Report
          <select value={reportId} onChange={(event) => { setReportId(event.target.value); setSections([]); }}>
            {suite.reports.reports.map((report) => <option key={report.id} value={report.id}>{report.name}</option>)}
          </select>
        </label>
        <label>Scenario
          <select value={scenario} onChange={(event) => setScenario(event.target.value)}>
            <option value="">No scenario</option>
            {suite.reports.scenarios.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        {suite.reports.reports.flatMap((report) => report.sections.map((section) => (
          <label key={`${report.id}-${section.id}`} className="elevation-loan-check">
            <input type="checkbox" checked={sections.includes(section.id)} onChange={(event) => setSections((current) => event.target.checked ? [...current, section.id] : current.filter((id) => id !== section.id))} />
            {report.name}: {section.label}
          </label>
        )))}
        {suite.canEdit ? <button className="text-btn primary" type="submit">Save preset</button> : null}
      </form>
      {suite.reports.presets.map((preset) => (
        <p key={preset.id}>
          <button className="text-btn" type="button" onClick={() => download(preset.reportId, "docx", { sections: preset.sections.join(","), scenario: preset.scenario })}>{preset.title}</button>
        </p>
      ))}
      {suite.reports.groups.map((group) => (
        <section key={group}>
          <h3>{group}</h3>
          {suite.reports.reports.filter((report) => report.group === group).map((report) => (
            <article key={report.id}>
              <p><strong>{report.name}</strong></p>
              <p className="meta">{report.sections.length} sections · {report.formats.join(", ")}{report.id === "cim" ? ` · seller ${suite.reports.sellerCimSections} / buyer ${suite.reports.buyerCimSections}` : ""}</p>
              <p className="elevation-loan-exports">
                {report.formats.map((format) => <button key={format} className="text-btn" type="button" onClick={() => download(report.id, format)}>{format.toUpperCase()}</button>)}
              </p>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}

function ReviewView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  return (
    <div>
      <p>Lines the form reader took from the files on this engagement. A thin text layer is not filled in.</p>
      <ul>
        {suite.review.returns.map((row) => (
          <li key={row.name}>
            {row.name} · {row.form}{row.decision ? ` · ${row.decision}` : ""}
            {row.revenue != null ? ` · Revenue ${moneyLabel(row.revenue)}` : ""}
            {row.netIncome != null ? ` · Net income ${moneyLabel(row.netIncome)}` : ""}
            {row.interest != null ? ` · Interest ${moneyLabel(row.interest)}` : ""}
            {row.depreciation != null ? ` · Depreciation ${moneyLabel(row.depreciation)}` : ""}
            {row.note ? ` · ${row.note}` : ""}
            {suite.canEdit ? (
              <span>
                <button className="text-btn primary" type="button" onClick={() => onSave({ action: "approveReview", document: row.name, decision: "approved" })}>Approve</button>
                <button className="text-btn" type="button" onClick={() => onSave({ action: "approveReview", document: row.name, decision: "held" })}>Hold</button>
              </span>
            ) : null}
          </li>
        ))}
        {suite.review.returns.length === 0 ? <li>No PDF was on this engagement.</li> : null}
      </ul>
    </div>
  );
}

function MasterView({ suite, onSave }: { suite: DealLoanSuite; onSave: (action: Record<string, unknown>) => void }) {
  const [note, setNote] = useState("");
  return (
    <div>
      <h3>Financial master comparison</h3>
      <p>Reader figures from the documents sit beside the workbook headline for {suite.financialMaster.period}.</p>
      <ul>
        {suite.financialMaster.rows.map((row) => (
          <li key={row.key}>{row.label}: reader {moneyLabel(row.reader)} · workbook {moneyLabel(row.workbook)} · {row.state === "match" ? "Match" : row.state === "mismatch" ? "Does not match" : "Needs data"}</li>
        ))}
      </ul>
      <h3>Debt to balance sheet</h3>
      <p>{suite.financialMaster.debt.detail}</p>
      {suite.financialMaster.signed ? <p>Reviewed figures signed off {suite.financialMaster.signed.signedAt}{suite.financialMaster.signed.note ? ` · ${suite.financialMaster.signed.note}` : ""}.</p> : <p>Reviewed figures are not signed off yet.</p>}
      {suite.canEdit ? (
        <form className="elevation-loan-form" onSubmit={(event) => { event.preventDefault(); onSave({ action: "saveReviewedFigures", note }); }}>
          <label>Sign-off note<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={400} /></label>
          <button className="text-btn primary" type="submit">Sign off reviewed figures</button>
        </form>
      ) : null}
    </div>
  );
}
