import {
  parseManagedDocumentList,
  parseManagedDocumentResult,
  type ManagedDocumentView,
} from "../shared/document-manage";
import {
  ELEVATE_WEB_OS_DESKTOP_ORIGIN,
  WEB_OS_DESKTOP_COPY,
  WEB_OS_DESKTOP_TIMEOUT_MS,
  webOsDesktopUrl,
  type WebOsDesktopErr,
  type WebOsDesktopResult,
} from "../shared/web-os-desktop";

type FetchLike = typeof fetch;

function fail(message: string, retryable = false, code: WebOsDesktopErr["code"] = "error"): WebOsDesktopErr {
  return { ok: false, code, message, retryable };
}

async function requestDocuments(options: {
  token: string;
  method?: "GET" | "POST";
  path: string;
  body?: unknown;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<{ ok: true; json: unknown } | WebOsDesktopErr> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = options.origin ?? ELEVATE_WEB_OS_DESKTOP_ORIGIN;
  let response: Response;
  try {
    response = await fetchImpl(webOsDesktopUrl(options.path, origin), {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${options.token}`,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(WEB_OS_DESKTOP_TIMEOUT_MS),
    });
  } catch {
    return fail(WEB_OS_DESKTOP_COPY.offline, true, "offline");
  }
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (contentType.includes("text/html") || text.trim().slice(0, 15).toLowerCase().startsWith("<!doctype") || text.trim().startsWith("<")) {
    return fail(WEB_OS_DESKTOP_COPY.html, true, "missing");
  }
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    return fail("Elevate Web OS did not return document data.", true, "missing");
  }
  if (!response.ok) {
    const message = json && typeof json === "object" && "message" in json && typeof (json as { message: unknown }).message === "string"
      ? (json as { message: string }).message
      : "The document could not be updated.";
    return fail(message, response.status >= 500);
  }
  return { ok: true, json };
}

export async function fetchManagedDocuments(options: { token: string; dealId?: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<ManagedDocumentView[]>> {
  const suffix = options.dealId ? `?dealId=${encodeURIComponent(options.dealId)}` : "";
  const remote = await requestDocuments({ ...options, path: `/api/desktop/documents${suffix}` });
  if (!remote.ok) return remote;
  const documents = parseManagedDocumentList(remote.json);
  return documents ? { ok: true, data: documents } : fail("Elevate Web OS did not return the document list.", true, "missing");
}

export async function postManagedDocument(options: {
  token: string;
  body: Record<string, unknown>;
  fetchImpl?: FetchLike;
  origin?: string;
}): Promise<WebOsDesktopResult<ManagedDocumentView | { id: string; name: string }>> {
  const remote = await requestDocuments({ ...options, method: "POST", path: "/api/desktop/documents" });
  if (!remote.ok) return remote;
  const document = parseManagedDocumentResult(remote.json);
  if (document) return { ok: true, data: document };
  const root = remote.json && typeof remote.json === "object" ? remote.json as Record<string, unknown> : null;
  const removed = root?.removed && typeof root.removed === "object" ? root.removed as Record<string, unknown> : null;
  if (root?.ok === true && removed && typeof removed.id === "string") {
    return { ok: true, data: { id: removed.id, name: typeof removed.name === "string" ? removed.name : typeof removed.title === "string" ? removed.title : "" } };
  }
  return fail("Elevate Web OS did not confirm the document change.", true, "missing");
}
