import { parseCollaboratorBoard, parseLimitedPartners, type DeskCollaboratorBoard, type DeskLimitedPartner } from "../shared/remaining-workflow";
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

async function requestJson(options: {
  token: string;
  path: string;
  method?: "GET" | "POST";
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
      redirect: "manual",
      signal: AbortSignal.timeout(WEB_OS_DESKTOP_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${options.token}`,
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("abort") || message.includes("timeout")) return fail(WEB_OS_DESKTOP_COPY.timeout, true, "offline");
    return fail(WEB_OS_DESKTOP_COPY.offline, true, "offline");
  }
  if (response.status === 401) return fail(WEB_OS_DESKTOP_COPY.signedOut, false, "signed-out");
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const message = json && typeof json === "object" && "message" in json ? String((json as { message?: unknown }).message ?? "") : "";
    return fail(message || "Elevate Web OS could not finish that request.", response.status >= 500, "error");
  }
  return { ok: true, json };
}

export async function fetchLimitedPartners(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskLimitedPartner[]>> {
  const result = await requestJson({ ...options, path: "/api/desktop/partners" });
  if (!result.ok) return result;
  const partners = parseLimitedPartners(result.json);
  if (!partners) return fail("The limited partner response did not match Elevate Web OS.");
  return { ok: true, data: partners };
}

export async function postLimitedPartner(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskLimitedPartner[]>> {
  const result = await requestJson({ ...options, path: "/api/desktop/partners", method: "POST" });
  if (!result.ok) return result;
  const partners = parseLimitedPartners(result.json);
  if (!partners) return fail("The limited partner response did not match Elevate Web OS.");
  return { ok: true, data: partners };
}

export async function fetchCollaborators(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskCollaboratorBoard>> {
  const result = await requestJson({ ...options, path: `/api/desktop/collaborators?dealId=${encodeURIComponent(options.dealId)}` });
  if (!result.ok) return result;
  const board = parseCollaboratorBoard(result.json);
  if (!board) return fail("The collaborator response did not match Elevate Web OS.");
  return { ok: true, data: board };
}

export async function postCollaborator(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskCollaboratorBoard>> {
  const result = await requestJson({ ...options, path: "/api/desktop/collaborators", method: "POST" });
  if (!result.ok) return result;
  const board = parseCollaboratorBoard(result.json);
  if (!board) return fail("The collaborator response did not match Elevate Web OS.");
  return { ok: true, data: board };
}
