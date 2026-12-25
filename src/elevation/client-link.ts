import {
  CLIENT_LINK_COPY,
  CLIENT_LINK_ENDPOINT,
  CLIENT_LINK_ORIGIN,
  CLIENT_LINK_TIMEOUT_MS,
  allowedClientLinkUrl,
  allowedPortalEmailUrl,
  draftUrlsAllowed,
  isClientLinkWebsiteCode,
  isPortalEmailKind,
  isPortalEmailRole,
  looksLikeEmail,
  type ClientLinkDataErr,
  type ClientLinkDataResult,
  type ClientLinkDraft,
  type ClientLinkRecord,
  type ClientLinkRequest,
  type ClientLinkStatus,
  type ClientLinkWebsiteCode,
  type SendPortalEmailRequest,
  type SendPortalEmailResult,
} from "../shared/client-link";

type FetchLike = typeof fetch;

function fail(
  message: string,
  retryable = false,
  code: "signed-out" | "offline" | "error" = "error",
  websiteCode: ClientLinkWebsiteCode | null = null,
): ClientLinkDataErr {
  return { ok: false, code, websiteCode, message, retryable };
}

function isHtml(contentType: string, body: string): boolean {
  const type = contentType.toLowerCase();
  const trimmed = body.trim().slice(0, 32).toLowerCase();
  return type.includes("text/html") || trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.startsWith("<");
}

function websiteText(payload: Record<string, unknown>): string {
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  const error = typeof payload.error === "string" ? payload.error.trim() : "";
  return message || error;
}

function safeWebsiteText(message: string): string {
  const safe = message.trim().slice(0, 180);
  if (safe && !/https?:\/\//i.test(safe) && !/bearer\s+/i.test(safe) && !/eyJ/.test(safe)) return safe;
  return "";
}

function mapWebsiteCode(code: string, message: string, fallback: string = CLIENT_LINK_COPY.generic): ClientLinkDataErr {
  const websiteCode = isClientLinkWebsiteCode(code) ? code : "error";
  if (websiteCode === "invalid") return fail(CLIENT_LINK_COPY.invalid, false, "error", websiteCode);
  if (websiteCode === "signed_out") return fail(CLIENT_LINK_COPY.signedOut, false, "signed-out", websiteCode);
  if (websiteCode === "mfa_required") return fail(CLIENT_LINK_COPY.mfa, false, "signed-out", websiteCode);
  if (websiteCode === "forbidden") return fail(CLIENT_LINK_COPY.forbidden, false, "error", websiteCode);
  if (websiteCode === "deal") return fail(safeWebsiteText(message) || CLIENT_LINK_COPY.deal, false, "error", websiteCode);
  if (websiteCode === "exists") return fail(CLIENT_LINK_COPY.exists, false, "error", websiteCode);
  const safe = safeWebsiteText(message);
  if (safe) return fail(safe, true, "error", websiteCode);
  return fail(fallback, true, "error", websiteCode);
}

function parseStatus(value: unknown): ClientLinkStatus | null {
  if (value === "active" || value === "expired" || value === "revoked") return value;
  return null;
}

function parseLink(value: unknown): ClientLinkRecord | null | "unsafe" {
  if (value == null) return null;
  if (!value || typeof value !== "object") return "unsafe";
  const row = value as Record<string, unknown>;
  const url = allowedClientLinkUrl(typeof row.url === "string" ? row.url : "");
  const email = typeof row.email === "string" ? row.email.trim() : "";
  const expiresAt = typeof row.expiresAt === "string" ? row.expiresAt : "";
  const status = parseStatus(row.status);
  if (!url || !email || !expiresAt || !status) return "unsafe";
  return { url, email, expiresAt, status };
}

function parseDraft(value: unknown): ClientLinkDraft | null | "unsafe" {
  if (value == null) return null;
  if (!value || typeof value !== "object") return "unsafe";
  const row = value as Record<string, unknown>;
  const draft: ClientLinkDraft = {
    to: typeof row.to === "string" ? row.to : "",
    subject: typeof row.subject === "string" ? row.subject : "",
    body: typeof row.body === "string" ? row.body : "",
  };
  if (!draftUrlsAllowed(draft)) return "unsafe";
  return draft;
}

export function cleanClientLinkRequest(input: ClientLinkRequest): ClientLinkRequest | ClientLinkDataResult {
  const action = input.action;
  const dealId = String(input.dealId ?? "").trim();
  if (action !== "get" && action !== "create" && action !== "replace") return fail(CLIENT_LINK_COPY.invalid);
  if (!dealId) return fail(CLIENT_LINK_COPY.deal);
  const email = input.email?.trim() ?? "";
  const contactName = input.contactName?.trim() ?? "";
  const organization = input.organization?.trim() ?? "";
  if (action !== "get") {
    if (!looksLikeEmail(email)) return fail(CLIENT_LINK_COPY.badEmail);
  }
  return {
    action,
    dealId,
    ...(email ? { email } : {}),
    ...(contactName ? { contactName } : {}),
    ...(organization ? { organization } : {}),
  };
}

async function postAdvisorClientLink(options: {
  token: string;
  body: unknown;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  missingMessage?: string;
  genericMessage?: string;
}): Promise<{ ok: true; payload: Record<string, unknown>; status: number } | ClientLinkDataErr> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CLIENT_LINK_TIMEOUT_MS;
  const missingMessage = options.missingMessage ?? CLIENT_LINK_COPY.missing;
  const genericMessage = options.genericMessage ?? CLIENT_LINK_COPY.generic;
  let response: Response;
  try {
    response = await fetchImpl(CLIENT_LINK_ENDPOINT, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${options.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(options.body),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("abort") || message.includes("timeout")) return fail(CLIENT_LINK_COPY.timeout, true, "offline");
    return fail(CLIENT_LINK_COPY.offline, true, "offline");
  }

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    return fail(CLIENT_LINK_COPY.redirect);
  }
  if (response.url) {
    try {
      const finalUrl = new URL(response.url);
      if (finalUrl.origin !== CLIENT_LINK_ORIGIN) return fail(CLIENT_LINK_COPY.redirect);
    } catch {
      return fail(CLIENT_LINK_COPY.redirect);
    }
  }

  let body: string;
  try {
    body = await response.text();
  } catch {
    return fail(genericMessage, true);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if ((response.status === 404 || response.status === 405 || response.status === 403) && isHtml(contentType, body)) {
    return fail(missingMessage, true);
  }
  if (isHtml(contentType, body)) return fail(CLIENT_LINK_COPY.html, true);

  let parsed: unknown;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    if (response.status === 404 || response.status === 405) return fail(missingMessage, true);
    return fail(CLIENT_LINK_COPY.html, true);
  }

  if (!parsed || typeof parsed !== "object") {
    if (response.status === 404 || response.status === 405) return fail(missingMessage, true);
    return fail(`${genericMessage} HTTP ${response.status}.`, true);
  }
  const payload = parsed as Record<string, unknown>;
  const detail = websiteText(payload);
  if (payload.ok === false || response.status === 409) {
    const code = String(payload.code ?? (response.status === 409 ? "exists" : response.status === 404 ? "deal" : "error"));
    const mapped = mapWebsiteCode(code, detail, genericMessage);
    if (!mapped.ok && !safeWebsiteText(detail) && !response.ok && mapped.message === genericMessage) {
      return fail(`${genericMessage} HTTP ${response.status}.`, mapped.retryable, mapped.code, mapped.websiteCode);
    }
    return mapped;
  }
  if (response.status === 401) return fail(CLIENT_LINK_COPY.signedOut, false, "signed-out", "signed_out");
  if (response.status === 403) return fail(CLIENT_LINK_COPY.forbidden, false, "error", "forbidden");
  if (response.status === 404 || response.status === 405) {
    return fail(safeWebsiteText(detail) || missingMessage, true);
  }
  if (!response.ok || payload.ok !== true) {
    return fail(safeWebsiteText(detail) || `${genericMessage} HTTP ${response.status}.`, true);
  }
  return { ok: true, payload, status: response.status };
}

export async function requestClientLink(options: {
  token: string;
  request: ClientLinkRequest;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): Promise<ClientLinkDataResult> {
  const cleaned = cleanClientLinkRequest(options.request);
  if ("ok" in cleaned) return cleaned;
  const posted = await postAdvisorClientLink({
    token: options.token,
    body: cleaned,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  if (!posted.ok) return posted;

  const link = parseLink(posted.payload.link);
  if (link === "unsafe") return fail(CLIENT_LINK_COPY.unsafeUrl);
  const draft = parseDraft(posted.payload.draft);
  if (draft === "unsafe") return fail(CLIENT_LINK_COPY.unsafeUrl);
  return { ok: true, data: { link, draft } };
}

export function cleanSendPortalEmailRequest(input: SendPortalEmailRequest): SendPortalEmailRequest | ClientLinkDataErr {
  const dealId = String(input.dealId ?? "").trim();
  const kind = String(input.kind ?? "").trim();
  const email = String(input.email ?? "").trim();
  const role = String(input.role ?? "").trim();
  const recipientName = String(input.recipientName ?? "").trim().slice(0, 120);
  const itemTitle = String(input.itemTitle ?? "").trim().slice(0, 160);
  const message = String(input.message ?? "").trim().slice(0, 400);
  if (!dealId) return fail(CLIENT_LINK_COPY.deal);
  if (!isPortalEmailKind(kind) || !isPortalEmailRole(role)) return fail(CLIENT_LINK_COPY.invalid);
  if (!looksLikeEmail(email)) return fail(CLIENT_LINK_COPY.badRecipient);
  return {
    dealId,
    kind,
    email,
    role,
    ...(recipientName ? { recipientName } : {}),
    ...(itemTitle ? { itemTitle } : {}),
    ...(message ? { message } : {}),
  };
}

export async function sendPortalEmail(options: {
  token: string;
  request: SendPortalEmailRequest;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}): Promise<SendPortalEmailResult> {
  const cleaned = cleanSendPortalEmailRequest(options.request);
  if ("ok" in cleaned) return cleaned;
  const posted = await postAdvisorClientLink({
    token: options.token,
    body: { action: "send", ...cleaned },
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    missingMessage: CLIENT_LINK_COPY.sendMissing,
    genericMessage: CLIENT_LINK_COPY.sendFailed,
  });
  if (!posted.ok) return posted;

  const to = typeof posted.payload.to === "string" ? posted.payload.to.trim() : cleaned.email;
  const messageId = typeof posted.payload.messageId === "string" ? posted.payload.messageId.trim() : "";
  const rawUrl = typeof posted.payload.url === "string" ? posted.payload.url : "";
  const url = rawUrl ? allowedPortalEmailUrl(rawUrl) : "";
  if (rawUrl && !url) return fail(CLIENT_LINK_COPY.unsafeUrl);
  if (!looksLikeEmail(to) || (!messageId && posted.payload.sent !== true)) return fail(CLIENT_LINK_COPY.sendFailed, true);
  return { ok: true, to, url: url ?? "", messageId: messageId || "sent" };
}
