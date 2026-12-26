import {
  LOAN_SUITE_COPY,
  parseCreditPolicy,
  parseDealLoanSuite,
  parseLoanBoard,
  parseLosMath,
  parseReviewQueue,
  parseUseOfFundsStudio,
  loanSuiteDraft,
  type CreditPolicy,
  type DealLoanSuite,
  type LoanBoard,
  type LosMath,
  type ReviewQueue,
  type UseOfFundsStudio,
} from "../shared/loan-suite";
import {
  ELEVATE_WEB_OS_DESKTOP_ORIGIN,
  WEB_OS_DESKTOP_COPY,
  WEB_OS_DESKTOP_TIMEOUT_MS,
  webOsDesktopUrl,
  type WebOsDesktopErr,
  type WebOsDesktopResult,
  type WebOsFilePayload,
} from "../shared/web-os-desktop";

type FetchLike = typeof fetch;

function fail(message: string, retryable = false, code: WebOsDesktopErr["code"] = "error"): WebOsDesktopErr {
  return { ok: false, code, message, retryable };
}

function isHtml(contentType: string, body: string): boolean {
  const type = contentType.toLowerCase();
  const trimmed = body.trim().slice(0, 32).toLowerCase();
  return type.includes("text/html") || trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.startsWith("<");
}

async function requestLoan(options: {
  token: string;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
  accept?: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<{ ok: true; body: Buffer; contentType: string; fileName: string | null } | WebOsDesktopErr> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = options.origin ?? ELEVATE_WEB_OS_DESKTOP_ORIGIN;
  let response: Response;
  try {
    response = await fetchImpl(webOsDesktopUrl(options.path, origin), {
      method: options.method ?? "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(WEB_OS_DESKTOP_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${options.token}`,
        Accept: options.accept ?? "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("abort") || message.includes("timeout")) return fail(WEB_OS_DESKTOP_COPY.timeout, true, "offline");
    return fail(WEB_OS_DESKTOP_COPY.offline, true, "offline");
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return fail(WEB_OS_DESKTOP_COPY.redirect, true, "missing");
  }
  const body = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get("content-type") ?? "";
  const text = body.toString("utf8");
  if (response.status === 401) return fail(WEB_OS_DESKTOP_COPY.signedOut, false, "signed-out");
  if (response.status === 404 || response.status === 405 || response.status === 501 || (response.status === 403 && isHtml(contentType, text))) {
    return fail(LOAN_SUITE_COPY.missing, true, "missing");
  }
  if (!response.ok) {
    if (isHtml(contentType, text)) return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
    try {
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed.message === "string" && parsed.message) return fail(parsed.message.slice(0, 180), true);
    } catch {
      /* keep generic */
    }
    return fail(WEB_OS_DESKTOP_COPY.generic, true);
  }
  const disposition = response.headers.get("content-disposition");
  const match = disposition?.match(/filename="([^"]+)"/);
  return { ok: true, body, contentType, fileName: match?.[1] ?? null };
}

function parseJson(body: Buffer, contentType: string): unknown | WebOsDesktopErr {
  const text = body.toString("utf8");
  if (isHtml(contentType, text)) return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
  }
}

export async function fetchLoanBoard(options: { token: string; q?: string; sort?: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<LoanBoard>> {
  const params = new URLSearchParams();
  if (options.q) params.set("q", options.q);
  if (options.sort) params.set("sort", options.sort);
  const suffix = params.toString() ? `?${params}` : "";
  const remote = await requestLoan({ ...options, path: `/api/desktop/loan-board${suffix}` });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  const board = parseLoanBoard(parsed);
  return board ? { ok: true, data: board } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function saveLoanBoardSubmission(options: {
  token: string;
  dealId: string;
  lender: string;
  status: string;
  submittedOn: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<true>> {
  const remote = await requestLoan({
    ...options,
    path: "/api/desktop/loan-board",
    method: "POST",
    body: { dealId: options.dealId, lender: options.lender, status: options.status, submittedOn: options.submittedOn },
  });
  if (!remote.ok) return remote;
  return { ok: true, data: true };
}

export async function fetchUseOfFunds(options: {
  token: string;
  description?: string;
  amount?: string;
  product?: string;
  useId?: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<UseOfFundsStudio>> {
  const remote = await requestLoan({
    ...options,
    path: "/api/desktop/use-of-funds",
    method: "POST",
    body: {
      description: options.description ?? "",
      amount: options.amount ?? "",
      product: options.product ?? "sba_7a",
      useId: options.useId ?? "working_capital",
    },
  });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const studio = parseUseOfFundsStudio(parsed);
  return studio ? { ok: true, data: studio } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function fetchLosMath(options: {
  token: string;
  principal: string;
  ratePct: string;
  termMonths: string;
  grossSde: number | null;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<LosMath>> {
  const remote = await requestLoan({
    ...options,
    path: "/api/desktop/los-math",
    method: "POST",
    body: { principal: options.principal, ratePct: options.ratePct, termMonths: options.termMonths, grossSde: options.grossSde },
  });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const math = parseLosMath(parsed);
  return math ? { ok: true, data: math } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function fetchReviewQueue(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<ReviewQueue>> {
  const remote = await requestLoan({ ...options, path: "/api/desktop/review-queue" });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const queue = parseReviewQueue(parsed);
  return queue ? { ok: true, data: queue } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function fetchCreditPolicy(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<CreditPolicy>> {
  const remote = await requestLoan({ ...options, path: "/api/desktop/credit-policy" });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const policy = parseCreditPolicy(parsed);
  return policy ? { ok: true, data: policy } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function saveCreditPolicy(options: { token: string; enabled: string[]; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<true>> {
  const remote = await requestLoan({ ...options, path: "/api/desktop/credit-policy", method: "POST", body: { enabled: options.enabled } });
  if (!remote.ok) return remote;
  return { ok: true, data: true };
}

export async function fetchDealLoanSuite(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DealLoanSuite>> {
  const remote = await requestLoan({ ...options, path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/loans` });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const suite = parseDealLoanSuite(parsed);
  return suite ? { ok: true, data: suite } : fail(LOAN_SUITE_COPY.missing, true, "missing");
}

export async function saveDealLoanAction(options: {
  token: string;
  dealId: string;
  action: Record<string, unknown>;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<{ suite: DealLoanSuite; draft: string | null }>> {
  const remote = await requestLoan({
    ...options,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/loans`,
    method: "POST",
    body: options.action,
  });
  if (!remote.ok) return remote;
  const parsed = parseJson(remote.body, remote.contentType);
  const suite = parseDealLoanSuite(parsed);
  if (!suite) return fail(LOAN_SUITE_COPY.missing, true, "missing");
  return { ok: true, data: { suite, draft: loanSuiteDraft(parsed) } };
}

export async function downloadDealLoanReport(options: {
  token: string;
  dealId: string;
  report: string;
  format: string;
  sections?: string;
  scenario?: string;
  preset?: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  const params = new URLSearchParams({ report: options.report, format: options.format });
  if (options.sections) params.set("sections", options.sections);
  if (options.scenario) params.set("scenario", options.scenario);
  if (options.preset) params.set("preset", options.preset);
  const remote = await requestLoan({
    ...options,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/loans/download?${params}`,
    accept: "*/*",
  });
  if (!remote.ok) return remote;
  return {
    ok: true,
    data: {
      fileName: remote.fileName || `${options.report}.${options.format}`,
      mimeType: remote.contentType,
      bytes: new Uint8Array(remote.body),
    },
  };
}
