import {
  ELEVATE_WEB_OS_DESKTOP_ORIGIN,
  WEB_OS_DESKTOP_COPY,
  WEB_OS_DESKTOP_TIMEOUT_MS,
  allowedWebOsSigningUrl,
  parseWebOsEnvelope,
  parseWebOsEnvelopePanel,
  parseWebOsIndustryRows,
  parseWebOsLibraryItems,
  parseWebOsQuestionThread,
  parseWebOsQuestionThreads,
  parseWebOsSopSearch,
  webOsDesktopUrl,
  type WebOsDesktopErr,
  type WebOsDesktopResult,
  type WebOsEnvelopePanel,
  type WebOsEnvelopeSend,
  type WebOsEnvelopeSendResult,
  type WebOsFilePayload,
  type WebOsIndustryRow,
  type WebOsLibraryItem,
  type WebOsQuestionReplyResult,
  type WebOsQuestionThread,
  type WebOsSopSearch,
} from "../shared/web-os-desktop";

type FetchLike = typeof fetch;

function fail(
  message: string,
  retryable = false,
  code: WebOsDesktopErr["code"] = "error",
): WebOsDesktopErr {
  return { ok: false, code, message, retryable };
}

function isHtml(contentType: string, body: string): boolean {
  const type = contentType.toLowerCase();
  const trimmed = body.trim().slice(0, 32).toLowerCase();
  return type.includes("text/html") || trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.startsWith("<");
}

function missingStatus(status: number): boolean {
  return status === 404 || status === 405 || status === 501;
}

async function requestDesktop(options: {
  token: string;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
  accept?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  origin?: string;
  missingMessage?: string;
}): Promise<{ ok: true; response: Response; body: Buffer; contentType: string } | WebOsDesktopErr> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = options.origin ?? ELEVATE_WEB_OS_DESKTOP_ORIGIN;
  const timeoutMs = options.timeoutMs ?? WEB_OS_DESKTOP_TIMEOUT_MS;
  const missingMessage = options.missingMessage ?? WEB_OS_DESKTOP_COPY.missing;
  let response: Response;
  try {
    response = await fetchImpl(webOsDesktopUrl(options.path, origin), {
      method: options.method ?? "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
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
  if (response.url) {
    try {
      const finalUrl = new URL(response.url);
      if (finalUrl.origin !== origin) return fail(WEB_OS_DESKTOP_COPY.redirect, true, "missing");
    } catch {
      return fail(WEB_OS_DESKTOP_COPY.redirect, true, "missing");
    }
  }

  let body: Buffer;
  try {
    body = Buffer.from(await response.arrayBuffer());
  } catch {
    return fail(WEB_OS_DESKTOP_COPY.generic, true);
  }
  const contentType = response.headers.get("content-type") ?? "";
  const text = body.toString("utf8");
  if (response.status === 401) return fail(WEB_OS_DESKTOP_COPY.signedOut, false, "signed-out");
  if (missingStatus(response.status) || ((response.status === 403) && isHtml(contentType, text))) {
    return fail(missingMessage, true, "missing");
  }
  if (!response.ok) {
    if (isHtml(contentType, text)) return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
    try {
      const parsed = JSON.parse(text) as { message?: unknown; error?: unknown };
      const message = typeof parsed.message === "string" ? parsed.message : typeof parsed.error === "string" ? parsed.error : "";
      if (message && !/bearer\s+/i.test(message) && !/eyJ/.test(message)) return fail(message.slice(0, 180), true);
    } catch {
      /* keep generic */
    }
    return fail(WEB_OS_DESKTOP_COPY.generic, true);
  }
  return { ok: true, response, body, contentType };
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

function fileNameFromDisposition(header: string | null, fallback: string): string {
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(header ?? "");
  const raw = match?.[1] ? decodeURIComponent(match[1].replace(/"/g, "").trim()) : "";
  return raw || fallback;
}

export async function fetchWebOsLibrary(options: {
  token: string;
  search?: string;
  category?: string;
  kind?: "template" | "resource";
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsLibraryItem[]>> {
  const params = new URLSearchParams();
  if (options.search?.trim()) params.set("q", options.search.trim());
  if (options.category && options.category !== "all") params.set("category", options.category);
  const suffix = params.toString() ? `?${params}` : "";
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/library${suffix}`,
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.libraryMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  const search = options.search?.trim().toLowerCase() ?? "";
  const category = options.category && options.category !== "all" ? options.category.toLowerCase() : "";
  const rows = parseWebOsLibraryItems(parsed, options.kind).filter((row) => {
    if (category && row.category.toLowerCase() !== category) return false;
    if (!search) return true;
    return `${row.title} ${row.description} ${row.fileName} ${row.category}`.toLowerCase().includes(search);
  });
  return { ok: true, data: rows };
}

export async function fetchWebOsLibraryFile(options: {
  token: string;
  id?: string;
  name?: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  const params = new URLSearchParams();
  if (options.name) params.set("name", options.name);
  if (options.id) params.set("id", options.id);
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/library/file?${params}`,
    accept: "*/*",
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.libraryMissing,
  });
  if (!result.ok) return result;
  if (isHtml(result.contentType, result.body.toString("utf8").slice(0, 32))) {
    return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
  }
  return {
    ok: true,
    data: {
      fileName: fileNameFromDisposition(result.response.headers.get("content-disposition"), options.name || "template.bin"),
      mimeType: result.contentType || "application/octet-stream",
      bytes: result.body,
    },
  };
}

export async function fetchWebOsSop(options: {
  token: string;
  query: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsSopSearch>> {
  const q = options.query.trim();
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/sop?q=${encodeURIComponent(q)}&limit=20`,
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.sopMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  return { ok: true, data: parseWebOsSopSearch(parsed, q) };
}

export async function fetchWebOsIndustry(options: {
  token: string;
  query: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsIndustryRow[]>> {
  const q = options.query.trim();
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/industry?q=${encodeURIComponent(q)}`,
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.industryMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  return { ok: true, data: parseWebOsIndustryRows(parsed) };
}

export async function fetchWebOsEnvelopes(options: {
  token: string;
  dealId: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsEnvelopePanel>> {
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/envelopes`,
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.envelopesMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  return { ok: true, data: parseWebOsEnvelopePanel(parsed) };
}

export async function sendWebOsEnvelope(options: {
  token: string;
  request: WebOsEnvelopeSend;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsEnvelopeSendResult>> {
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/deals/${encodeURIComponent(options.request.dealId)}/envelopes`,
    method: "POST",
    body: {
      envelopeId: options.request.envelopeId,
      mode: options.request.sendBlank ? "blank" : "prefill",
      sendEmail: options.request.intent === "send",
      signerName: options.request.signer.name,
      signerEmail: options.request.signer.email,
      signerRole: options.request.signer.role,
      prefill: {
        effectiveDate: options.request.prefillFields?.effectiveDate ?? "",
        partyName: options.request.prefillFields?.partyName ?? "",
        partyLocation: options.request.prefillFields?.partyLocation ?? "",
        title: options.request.prefillFields?.title ?? options.request.signer.title ?? "",
      },
    },
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.envelopesMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  const row = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  const rawUrl = typeof row.signingUrl === "string" ? row.signingUrl : typeof row.url === "string" ? row.url : "";
  const url = allowedWebOsSigningUrl(rawUrl, options.origin) ?? "";
  const emailSent = typeof row.emailSent === "boolean" ? row.emailSent : row.sent === true;
  let envelope = parseWebOsEnvelope(row.envelope);
  if (!envelope) {
    const listed = await fetchWebOsEnvelopes({
      token: options.token,
      dealId: options.request.dealId,
      fetchImpl: options.fetchImpl,
      origin: options.origin,
    });
    if (listed.ok) {
      const envelopeId = typeof row.envelopeId === "string" ? row.envelopeId : "";
      envelope = listed.data.envelopes.find((item) => item.envelopeId === envelopeId) ?? listed.data.envelopes[0] ?? null;
    }
  }
  return {
    ok: true,
    data: {
      to: typeof row.to === "string" ? row.to : options.request.signer.email,
      url,
      sent: emailSent && options.request.intent === "send",
      envelope,
    },
  };
}

export async function fetchWebOsQuestions(options: {
  token: string;
  dealId?: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsQuestionThread[]>> {
  const path = options.dealId
    ? `/api/desktop/deals/${encodeURIComponent(options.dealId)}/questions`
    : "/api/desktop/questions";
  const result = await requestDesktop({
    token: options.token,
    path,
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.questionsMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  return { ok: true, data: parseWebOsQuestionThreads(parsed) };
}

export async function replyWebOsQuestion(options: {
  token: string;
  dealId: string;
  reply: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsQuestionReplyResult>> {
  const reply = options.reply.trim();
  if (!reply) return fail(WEB_OS_DESKTOP_COPY.replyEmpty, false);
  const result = await requestDesktop({
    token: options.token,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/questions`,
    method: "POST",
    body: { reply },
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.questionsMissing,
  });
  if (!result.ok) return result;
  const parsed = parseJson(result.body, result.contentType);
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as WebOsDesktopErr).ok === false) return parsed as WebOsDesktopErr;
  const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  let thread = parseWebOsQuestionThread(root.thread ?? root.data ?? parsed);
  if (!thread) {
    const listed = await fetchWebOsQuestions({
      token: options.token,
      dealId: options.dealId,
      fetchImpl: options.fetchImpl,
      origin: options.origin,
    });
    if (listed.ok) thread = listed.data[0] ?? null;
  }
  return {
    ok: true,
    data: {
      thread,
      emailed: root.emailed === true,
    },
  };
}

async function fetchPdf(options: {
  token: string;
  path: string;
  fallbackName: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  const result = await requestDesktop({
    token: options.token,
    path: options.path,
    accept: "application/pdf,*/*",
    fetchImpl: options.fetchImpl,
    origin: options.origin,
    missingMessage: WEB_OS_DESKTOP_COPY.envelopesMissing,
  });
  if (!result.ok) return result;
  if (isHtml(result.contentType, result.body.toString("utf8").slice(0, 32))) {
    return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
  }
  return {
    ok: true,
    data: {
      fileName: fileNameFromDisposition(result.response.headers.get("content-disposition"), options.fallbackName),
      mimeType: result.contentType || "application/pdf",
      bytes: result.body,
    },
  };
}

export function fetchWebOsEnvelopePdf(options: {
  token: string;
  dealId: string;
  envelopeId: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  return fetchPdf({
    ...options,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/envelopes/${encodeURIComponent(options.envelopeId)}/pdf`,
    fallbackName: "Signed_NDA.pdf",
  });
}

export function fetchWebOsBlankNda(options: {
  token: string;
  dealId: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  return fetchPdf({
    ...options,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/nda/blank`,
    fallbackName: "NDA_Blank_Form.pdf",
  });
}

export function fetchWebOsSignedNda(options: {
  token: string;
  dealId: string;
  accessId: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<WebOsFilePayload>> {
  return fetchPdf({
    ...options,
    path: `/api/desktop/deals/${encodeURIComponent(options.dealId)}/nda/signed?accessId=${encodeURIComponent(options.accessId)}`,
    fallbackName: "Signed_NDA.pdf",
  });
}

export async function loadHaloWebOsKnowledge(options: {
  token: string;
  query: string;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<{
  sop: WebOsSopSearch | null;
  industry: WebOsIndustryRow[];
  libraryTitles: string[];
  libraryItems: Array<{ title: string; description: string; category: string }>;
  knowledgeNotes: string[];
  diagnostics: string[];
}> {
  const query = options.query.trim().slice(0, 240);
  const [sop, industry, library] = await Promise.all([
    query ? fetchWebOsSop({ ...options, query }) : Promise.resolve({ ok: false as const, code: "error" as const, message: "No knowledge query was available.", retryable: false }),
    fetchWebOsIndustry({ ...options, query }),
    fetchWebOsLibrary({ ...options, search: "" }),
  ]);
  const diagnostics: string[] = [];
  if (!sop.ok) diagnostics.push(sop.message || "SBA SOP search is unavailable.");
  if (!industry.ok) diagnostics.push(industry.message || "Industry benchmarks are unavailable.");
  if (!library.ok) diagnostics.push(library.message || "Forms & Templates library is unavailable.");
  const libraryItems = library.ok
    ? library.data.map((row) => ({ title: row.title, description: row.description, category: row.category }))
    : [];
  const knowledgeNotes = library.ok
    ? library.data
      .filter((row) => /knowledge|sop|guide|note/i.test(`${row.category} ${row.kind} ${row.title}`))
      .slice(0, 8)
      .map((row) => `${row.title}: ${row.description || row.fileName}`)
    : [];
  return {
    sop: sop.ok ? sop.data : null,
    industry: industry.ok ? industry.data : [],
    libraryTitles: library.ok ? library.data.map((row) => row.title) : [],
    libraryItems,
    knowledgeNotes,
    diagnostics,
  };
}
