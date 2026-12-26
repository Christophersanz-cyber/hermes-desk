import type { ElevationDataResult } from "../shared/elevation";
import type { CreditPolicy, DealLoanSuite, LoanBoard, LosMath, ReviewQueue, UseOfFundsStudio } from "../shared/loan-suite";
import { DEMO_ENGAGEMENT_ID } from "./demo-data";

function ok<T>(data: T): ElevationDataResult<T> {
  return { ok: true, data };
}

const DEMO_DEAL = {
  id: DEMO_ENGAGEMENT_ID,
  businessName: "Acme HVAC Services",
  contactName: "Jordan Hale",
  amountCents: 185_000_000,
  summary: "Invented HVAC company used only in this demo.",
};

let boardStage = "Pre-qualification";
let submissions: LoanBoard["columns"][number]["deals"][number]["submissions"] = [];
let creditEnabled = ["for-profit", "located-us", "size", "activity", "citizenship", "character", "repayment", "proceeds", "elsewhere", "equity"];
const suiteState = emptySuite();

function emptySuite(): DealLoanSuite {
  return {
    canEdit: true,
    deal: DEMO_DEAL,
    reader: {
      revenue: 2_450_000,
      netIncome: 310_000,
      grossSde: 420_000,
      revenueSource: "Invented demo reader",
      netIncomeSource: "Invented demo reader",
      grossSdeSource: "Invented demo reader",
    },
    los: {
      stages: [
        "Stage 1: Screening and term sheet",
        "Stage 2: Documents and verification",
        "Stage 3: Cash flow and ratios",
        "Stage 4: Full underwriting and the five Cs",
        "Stage 5: Credit memorandum",
      ],
      stageWork: [
        { id: "interview", label: "Interview", work: "Save the parties, the loan purpose, and the contact record." },
        { id: "documents", label: "Documents", work: "File each return and mark which company it belongs to." },
        { id: "eligibility", label: "Eligibility", work: "Record each credit-policy result." },
        { id: "structure", label: "Structure", work: "Save a named scenario with amount, rate, term, and collateral." },
        { id: "closing", label: "Closing", work: "Generate the term sheet, screening worksheet, checklist, and credit memo." },
      ],
      stageNotes: [],
      requested: 1_850_000,
      ratePct: 11.5,
      termMonths: 120,
      math: demoMath(1_850_000, 11.5, 120, 420_000),
      cashFlowNote: "Invented demo reader",
      exports: [
        { report: "term_sheet", format: "pdf", label: "Term sheet" },
        { report: "screening", format: "docx", label: "Screening worksheet" },
        { report: "document_checklist", format: "pdf", label: "Checklist" },
        { report: "credit_memo", format: "docx", label: "Credit memo" },
        { report: "lender_package", format: "zip", label: "Lender package" },
      ],
    },
    capacity: {
      input: { requestedAmount: 1_850_000, ratePct: 11.5, amortMonths: 120 },
      result: { ok: true, recommended: 1_850_000 },
      text: "Recommended 1850000\nInvented demo capacity from Gross SDE 420,000.",
      saved: null,
      requestTypes: [{ id: "business_acquisition", label: "Business acquisition" }],
      products: [{ id: "sba_7a", label: "SBA 7(a)" }],
      split: { owner: "related", inDeal: true, note: "Invented related-party rent split.", adjustedSde: 420_000 },
      historical: [{ label: "FY2025", cashFlow: 420_000, debtService: 180_000, dscr: 2.33 }],
    },
    scenarios: {
      saved: [{
        id: "demo-scenario",
        name: "SBA 7(a)",
        active: true,
        requestedAmount: 1_850_000,
        projectCost: null,
        equityInjection: null,
        sellerNote: null,
        loans: [{
          name: "Term loan",
          loanType: "business_acquisition",
          product: "sba_7a",
          amount: 1_850_000,
          rateMode: "fixed",
          fixedRate: 11.5,
          prime: null,
          spread: null,
          termMonths: 120,
          amortMonths: 120,
          interestOnlyMonths: 0,
          lien: "First",
          collateral: null,
          coverage: null,
          payment: 311_000,
          dscr: 1.35,
        }],
      }],
      activeId: "demo-scenario",
      requested: 1_850_000,
      requestTypes: [{ id: "business_acquisition", label: "Business acquisition" }],
      products: [{ id: "sba_7a", label: "SBA 7(a)" }],
      rateSensitivity: [
        { shockBps: -200, ratePct: 9.5, annualDebt: 286_000, dscr: 1.47, note: "-200 bp" },
        { shockBps: -100, ratePct: 10.5, annualDebt: 298_000, dscr: 1.41, note: "-100 bp" },
        { shockBps: 0, ratePct: 11.5, annualDebt: 311_000, dscr: 1.35, note: "Base rate" },
        { shockBps: 100, ratePct: 12.5, annualDebt: 324_000, dscr: 1.3, note: "+100 bp" },
        { shockBps: 200, ratePct: 13.5, annualDebt: 337_000, dscr: 1.25, note: "+200 bp" },
      ],
    },
    credit: {
      findings: [
        { rule: { id: "for-profit", name: "Operating for-profit business", citation: "Invented demo check", group: "eligibility" }, result: "PASS", detail: "Acme HVAC Services is an invented for-profit company." },
        { rule: { id: "repayment", name: "Repayment from cash flow", citation: "Invented demo check", group: "underwriting" }, result: "VERIFY", detail: "Gross SDE 420,000 is on the invented demo file." },
      ],
      rules: [
        { id: "for-profit", name: "Operating for-profit business", enabled: true, citation: "Invented demo check", group: "eligibility" },
        { id: "repayment", name: "Repayment from cash flow", enabled: true, citation: "Invented demo check", group: "underwriting" },
      ],
    },
    underwriting: {
      stages: ["Interview", "Documents", "Eligibility", "Structure", "Collateral", "Closing"],
      fields: [
        { id: "purpose", stage: "Interview", label: "Loan purpose", readerValue: "Business acquisition", advisorValue: "Business acquisition" },
        { id: "revenue", stage: "Documents", label: "Revenue from the returns", readerValue: "$2,450,000", advisorValue: "$2,450,000" },
        { id: "sde", stage: "Eligibility", label: "Gross SDE", readerValue: "$420,000", advisorValue: "$420,000" },
        { id: "structure", stage: "Structure", label: "Proposed structure", readerValue: "SBA 7(a) term loan", advisorValue: "SBA 7(a) term loan" },
        { id: "collateral", stage: "Collateral", label: "Collateral description", readerValue: "Equipment", advisorValue: "Equipment" },
        { id: "closing", stage: "Closing", label: "Closing conditions", readerValue: "Insurance binder", advisorValue: "Insurance binder" },
      ],
    },
    preflight: {
      form: { loanAmount: "1850000", useOfProceeds: "Business acquisition", sources: "Loan and equity", collateral: "Equipment", guarantors: "Jordan Hale", bank: "Live Oak Bank", bankStatus: "Not sent" },
      banks: ["Live Oak Bank", "SouthState Bank"],
      statuses: ["Package Sent", "In Underwriting", "Term Sheet Received", "Approved"],
      partnerBanks: [],
      emailNote: "This records the bank, status, BDO, and amount. Nothing is emailed unless you copy a draft.",
    },
    reports: {
      groups: ["Financials", "Underwriting / Credit", "Lender package", "Term sheet"],
      reports: [
        { id: "term_sheet", group: "Term sheet", name: "Preliminary term sheet", formats: ["pdf", "docx"], sections: [{ id: "borrower", label: "Borrower" }, { id: "amount", label: "Amount" }] },
        { id: "credit_memo", group: "Underwriting / Credit", name: "Credit memorandum", formats: ["pdf", "docx"], sections: [{ id: "executive-summary", label: "Executive summary" }] },
        { id: "lender_package", group: "Lender package", name: "Lender package", formats: ["zip", "pdf"], sections: [{ id: "summary", label: "Summary" }] },
        { id: "cim", group: "Marketing", name: "Confidential information memorandum", formats: ["pdf", "docx"], sections: [{ id: "cover-page", label: "Cover page" }] },
      ],
      completeness: [{ id: "financial-summary", label: "Financial summary", state: "ready", detail: "A reader figure is on the documents." }],
      presets: [],
      sellerCimSections: 6,
      buyerCimSections: 5,
      scenarios: ["SBA 7(a)"],
    },
    review: {
      returns: [{ name: "acme-hvac-2025.pdf", form: "1120-S", revenue: 2_450_000, netIncome: 310_000, interest: 18_000, depreciation: 42_000, note: "Invented demo return", decision: null }],
    },
    financialMaster: {
      period: "FY2025",
      rows: [
        { key: "revenue", label: "Revenue", reader: 2_450_000, workbook: 2_450_000, state: "match", detail: "Reader and workbook agree within $1." },
        { key: "grossSde", label: "Gross SDE", reader: 420_000, workbook: 420_000, state: "match", detail: "Reader and workbook agree within $1." },
      ],
      debt: { scheduleCents: 18_500_000, balanceSheetCents: 18_500_000, differenceCents: 0, state: "reconciled", detail: "Debt schedule ties to the balance sheet." },
      signed: null,
    },
  };
}

function demoMath(principal: number, ratePct: number, termMonths: number, grossSde: number | null): LosMath {
  const monthlyRate = ratePct / 100 / 12;
  const monthly = monthlyRate === 0 ? principal / termMonths : (principal * monthlyRate * (1 + monthlyRate) ** termMonths) / ((1 + monthlyRate) ** termMonths - 1);
  const annualDebt = monthly * 12;
  return {
    principal,
    ratePct,
    termMonths,
    guarantyPct: 75,
    guaranteedAmount: Math.round(principal * 0.75),
    fee: Math.round(principal * 0.75 * 0.035),
    monthly: Math.round(monthly),
    annualDebt,
    dscr: grossSde && annualDebt > 0 ? Math.round((grossSde / annualDebt) * 100) / 100 : null,
  };
}

export const loanSuiteDemo = {
  loanBoard: (q = "", sort = "name"): ElevationDataResult<LoanBoard> => {
    const deal = {
      id: DEMO_DEAL.id,
      businessName: DEMO_DEAL.businessName,
      contactName: DEMO_DEAL.contactName,
      amountCents: DEMO_DEAL.amountCents,
      submissions,
    };
    const needle = q.trim().toLowerCase();
    const visible = !needle || `${deal.businessName} ${deal.contactName}`.toLowerCase().includes(needle);
    const stages = ["Pre-qualification", "Documents", "Underwriting", "Commitment", "Closed"];
    return ok({
      stages,
      statuses: ["Submitted", "In review", "Committed", "Declined"],
      query: { q, sort },
      deals: visible ? [{ id: deal.id, businessName: deal.businessName, contactName: deal.contactName, amountCents: deal.amountCents }] : [],
      columns: stages.map((stage) => ({ stage, deals: visible && stage === boardStage ? [deal] : [] })),
    });
  },
  saveLenderSubmission: (input: { dealId: string; lender: string; status: string; submittedOn: string }): ElevationDataResult<true> => {
    if (!input.lender.trim() || !input.status.trim()) return { ok: false, code: "error", message: "Enter a lender and a status.", retryable: false };
    submissions = [{ id: `demo-sub-${Date.now()}`, title: input.lender, detail: JSON.stringify(input), createdAt: new Date().toISOString() }, ...submissions];
    return ok(true);
  },
  useOfFunds: (input: { description?: string; amount?: string; product?: string; useId?: string }): ElevationDataResult<UseOfFundsStudio> => {
    const amount = Number(String(input.amount ?? "").replace(/[^0-9.]/g, "")) || 0;
    const warnings = /casino|cannabis|nonprofit/i.test(input.description ?? "")
      ? [{ id: "ineligible", severity: "block", title: "Invented ineligible activity flag", detail: "This demo description matches an invented ineligible-activity check.", citation: "Invented demo check" }]
      : [];
    return ok({
      description: input.description ?? "",
      amount,
      product: input.product ?? "sba_7a",
      useId: input.useId ?? "working_capital",
      products: [{ id: "sba_7a", label: "SBA 7(a)" }, { id: "sba_504", label: "SBA 504" }],
      uses: [
        { id: "working_capital", label: "Working Capital", detail: "Payroll, inventory float, and operating cushion" },
        { id: "equipment", label: "Auto & Equipment", detail: "Machinery, vehicles, and similar fixed assets" },
        { id: "business_acquisition", label: "Business Acquisition", detail: "Change of ownership" },
      ],
      warnings,
    });
  },
  losMath: (input: { principal: string; ratePct: string; termMonths: string; grossSde: number | null }): ElevationDataResult<LosMath> =>
    ok(demoMath(Number(input.principal) || 0, Number(input.ratePct) || 0, Number(input.termMonths) || 120, input.grossSde)),
  reviewQueue: (): ElevationDataResult<ReviewQueue> => ok({
    rows: suiteState.review.returns.some((row) => row.decision !== "approved")
      ? [{ dealId: DEMO_DEAL.id, businessName: DEMO_DEAL.businessName, contactName: DEMO_DEAL.contactName, pdfCount: 1, pending: suiteState.review.returns.filter((row) => row.decision !== "approved").map((row) => row.name), held: suiteState.review.returns.filter((row) => row.decision === "held").map((row) => row.name), approved: [] }]
      : [],
  }),
  creditPolicy: (): ElevationDataResult<CreditPolicy> => ok({
    rules: suiteState.credit.rules.map((rule) => ({ ...rule, enabled: creditEnabled.includes(rule.id), check: rule.id })),
    history: [],
  }),
  saveCreditPolicy: (enabled: string[]): ElevationDataResult<true> => {
    creditEnabled = enabled;
    return ok(true);
  },
  dealSuite: (dealId: string): ElevationDataResult<DealLoanSuite> => {
    if (dealId !== DEMO_DEAL.id) return { ok: false, code: "error", message: "That deal was not found.", retryable: false };
    return ok(structuredClone(suiteState));
  },
  saveDealAction: (dealId: string, action: Record<string, unknown>): ElevationDataResult<{ suite: DealLoanSuite; draft: string | null }> => {
    if (dealId !== DEMO_DEAL.id) return { ok: false, code: "error", message: "That deal was not found.", retryable: false };
    const kind = String(action.action ?? "");
    let draft: string | null = null;
    if (kind === "saveLoanStage") boardStage = String(action.detail ?? boardStage);
    if (kind === "saveLosStage") suiteState.los.stageNotes = [{ id: `note-${Date.now()}`, title: String(action.stage ?? ""), detail: String(action.note ?? "") }, ...suiteState.los.stageNotes];
    if (kind === "saveLosCalculator") {
      const principal = Number(action.amount ?? action.requestedAmount) || suiteState.los.requested;
      const ratePct = Number(action.fixedRate ?? action.ratePct) || suiteState.los.ratePct;
      const termMonths = Number(action.termMonths) || suiteState.los.termMonths;
      suiteState.los.requested = principal;
      suiteState.los.ratePct = ratePct;
      suiteState.los.termMonths = termMonths;
      suiteState.los.math = demoMath(principal, ratePct, termMonths, suiteState.reader.grossSde);
    }
    if (kind === "saveLoanCapacity") suiteState.capacity.saved = { title: "Recommended 1850000" };
    if (kind === "saveHistoricalDscr") {
      const cashFlow = Number(action.cashFlow);
      const debtService = Number(action.debtService);
      suiteState.capacity.historical = [...suiteState.capacity.historical, { label: String(action.label ?? ""), cashFlow, debtService, dscr: debtService > 0 ? cashFlow / debtService : null }];
    }
    if (kind === "saveLoanPackage") {
      suiteState.scenarios.saved = [{ id: `demo-${Date.now()}`, name: String(action.name ?? "Scenario"), active: true, requestedAmount: Number(action.requestedAmount) || 0, loans: Array.isArray(action.loans) ? action.loans : [] }, ...suiteState.scenarios.saved];
    }
    if (kind === "saveUnderwriting" && Array.isArray(action.fields)) suiteState.underwriting.fields = action.fields as DealLoanSuite["underwriting"]["fields"];
    if (kind === "savePreflight") {
      suiteState.preflight.form = {
        loanAmount: String(action.loanAmount ?? ""),
        useOfProceeds: String(action.useOfProceeds ?? ""),
        sources: String(action.sources ?? ""),
        collateral: String(action.collateral ?? ""),
        guarantors: String(action.guarantors ?? ""),
        bank: String(action.bank ?? ""),
        bankStatus: String(action.bankStatus ?? "Not sent"),
      };
    }
    if (kind === "savePartnerBank") {
      suiteState.preflight.partnerBanks = [{ bank: String(action.bank ?? ""), status: String(action.status ?? ""), bdo: String(action.bdo ?? ""), amount: String(action.amount ?? ""), notes: String(action.notes ?? "") }, ...suiteState.preflight.partnerBanks];
    }
    if (kind === "partnerBankDraft") {
      draft = `Draft only. This message is not sent.\nTo: ${String(action.bank ?? "the partner bank")}\nSubject: Lender package for ${DEMO_DEAL.businessName}`;
    }
    if (kind === "saveReportPreset") {
      suiteState.reports.presets = [{ id: `preset-${Date.now()}`, title: String(action.name ?? "Preset"), reportId: String(action.reportId ?? "cim"), scenario: String(action.scenario ?? ""), sections: Array.isArray(action.sections) ? action.sections.map(String) : [] }, ...suiteState.reports.presets];
    }
    if (kind === "approveReview") {
      suiteState.review.returns = suiteState.review.returns.map((row) => row.name === action.document ? { ...row, decision: String(action.decision ?? "held") } : row);
    }
    if (kind === "saveReviewedFigures") suiteState.financialMaster.signed = { note: String(action.note ?? ""), signedAt: new Date().toISOString() };
    return ok({ suite: structuredClone(suiteState), draft });
  },
  downloadReport: (report: string, format: string): ElevationDataResult<{ folder: string; file: string }> =>
    ok({ folder: "C:\\Elevation HFC\\Deals\\Acme HVAC Services", file: `C:\\Elevation HFC\\Deals\\Acme HVAC Services\\${report}.${format}` }),
};
