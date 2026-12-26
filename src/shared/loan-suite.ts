export type LoanBoardDeal = {
  id: string;
  businessName: string;
  contactName: string;
  amountCents: number | null;
  submissions: Array<{ id: string; title: string; detail: string; createdAt: string }>;
};

export type LoanBoard = {
  stages: string[];
  statuses: string[];
  query: { q: string; sort: string };
  deals: Array<{ id: string; businessName: string; contactName: string; amountCents: number | null }>;
  columns: Array<{ stage: string; deals: LoanBoardDeal[] }>;
};

export type UseOfFundsStudio = {
  description: string;
  amount: number;
  product: string;
  useId: string;
  products: Array<{ id: string; label: string }>;
  uses: Array<{ id: string; label: string; detail: string }>;
  warnings: Array<{ id: string; severity: string; title: string; detail: string; citation: string }>;
};

export type LosMath = {
  principal: number;
  ratePct: number;
  termMonths: number;
  guarantyPct: number;
  guaranteedAmount: number;
  fee: number;
  monthly: number;
  annualDebt: number;
  dscr: number | null;
};

export type CreditPolicy = {
  rules: Array<{ id: string; group: string; name: string; enabled: boolean; citation: string; check: string }>;
  history: Array<{ id: string; version: number; createdAt: string }>;
};

export type ReviewQueue = {
  rows: Array<{
    dealId: string;
    businessName: string;
    contactName: string;
    pdfCount: number;
    pending: string[];
    held: string[];
    approved: string[];
  }>;
};

export type DealLoanSuite = {
  canEdit: boolean;
  deal: { id: string; businessName: string; contactName: string; amountCents: number | null; summary: string };
  reader: {
    revenue: number | null;
    netIncome: number | null;
    grossSde: number | null;
    revenueSource: string | null;
    netIncomeSource: string | null;
    grossSdeSource: string | null;
  };
  los: {
    stages: string[];
    stageWork: Array<{ id: string; label: string; work: string }>;
    stageNotes: Array<{ id: string; title: string; detail: string }>;
    requested: number;
    ratePct: number;
    termMonths: number;
    math: LosMath;
    cashFlowNote: string | null;
    exports: Array<{ report: string; format: string; label: string }>;
  };
  capacity: {
    input: Record<string, unknown>;
    result: Record<string, unknown>;
    text: string;
    saved: { title: string } | null;
    requestTypes: Array<{ id: string; label: string }>;
    products: Array<{ id: string; label: string }>;
    split: Record<string, unknown>;
    historical: Array<{ label: string; cashFlow: number | null; debtService: number | null; dscr: number | null }>;
  };
  scenarios: {
    saved: Array<Record<string, unknown>>;
    activeId: string;
    requested: number;
    requestTypes: Array<{ id: string; label: string }>;
    products: Array<{ id: string; label: string }>;
    rateSensitivity: Array<{ shockBps: number; ratePct: number | null; annualDebt: number | null; dscr: number | null; note: string }>;
  };
  credit: {
    findings: Array<{ rule: { id: string; name: string; citation: string; group: string }; result: string; detail: string }>;
    rules: Array<{ id: string; name: string; enabled: boolean; citation: string; group: string }>;
  };
  underwriting: {
    stages: string[];
    fields: Array<{ id: string; stage: string; label: string; readerValue: string; advisorValue: string }>;
  };
  preflight: {
    form: { loanAmount: string; useOfProceeds: string; sources: string; collateral: string; guarantors: string; bank: string; bankStatus: string };
    banks: string[];
    statuses: string[];
    partnerBanks: Array<Record<string, string>>;
    emailNote: string;
  };
  reports: {
    groups: string[];
    reports: Array<{ id: string; group: string; name: string; formats: string[]; sections: Array<{ id: string; label: string }> }>;
    completeness: Array<{ id: string; label: string; state: string; detail: string }>;
    presets: Array<{ id: string; title: string; reportId: string; scenario: string; sections: string[] }>;
    sellerCimSections: number;
    buyerCimSections: number;
    scenarios: string[];
  };
  review: {
    returns: Array<{
      name: string;
      form: string;
      revenue: number | null;
      netIncome: number | null;
      interest: number | null;
      depreciation: number | null;
      note: string;
      decision: string | null;
    }>;
  };
  financialMaster: {
    period: string;
    rows: Array<{ key: string; label: string; reader: number | null; workbook: number | null; state: string; detail: string }>;
    debt: { scheduleCents: number | null; balanceSheetCents: number | null; differenceCents: number | null; state: string; detail: string };
    signed: { note: string; signedAt: string } | null;
  };
};

export const LOAN_SUITE_COPY = {
  missing: "Elevate Web OS does not have the desktop loan suite yet. Try again after the website is updated.",
} as const;

function rec(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseLoanBoard(value: unknown): LoanBoard | null {
  const root = rec(value);
  const board = rec(root?.board) ?? root;
  if (!board || !Array.isArray(board.columns) || !Array.isArray(board.deals)) return null;
  return board as LoanBoard;
}

export function parseUseOfFundsStudio(value: unknown): UseOfFundsStudio | null {
  const root = rec(value);
  const studio = rec(root?.studio) ?? root;
  if (!studio || !Array.isArray(studio.warnings) || !Array.isArray(studio.uses)) return null;
  return studio as UseOfFundsStudio;
}

export function parseLosMath(value: unknown): LosMath | null {
  const root = rec(value);
  const math = rec(root?.math) ?? root;
  if (!math || typeof math.guarantyPct !== "number") return null;
  return math as LosMath;
}

export function parseCreditPolicy(value: unknown): CreditPolicy | null {
  const root = rec(value);
  const policy = rec(root?.policy) ?? root;
  if (!policy || !Array.isArray(policy.rules)) return null;
  return policy as CreditPolicy;
}

export function parseReviewQueue(value: unknown): ReviewQueue | null {
  const root = rec(value);
  const queue = rec(root?.queue) ?? root;
  if (!queue || !Array.isArray(queue.rows)) return null;
  return queue as ReviewQueue;
}

export function parseDealLoanSuite(value: unknown): DealLoanSuite | null {
  const root = rec(value);
  const suite = rec(root?.suite) ?? root;
  if (!suite || !rec(suite.deal) || !rec(suite.los) || !rec(suite.capacity) || !rec(suite.scenarios)) return null;
  if (!rec(suite.credit) || !rec(suite.underwriting) || !rec(suite.preflight) || !rec(suite.reports)) return null;
  if (!rec(suite.review) || !rec(suite.financialMaster)) return null;
  return suite as DealLoanSuite;
}

export function loanSuiteDraft(value: unknown): string | null {
  const root = rec(value);
  return typeof root?.draft === "string" ? root.draft : null;
}

export function moneyLabel(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "Not entered";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

void str;
void num;
