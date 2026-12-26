import { parseBuyerInviteLink, parseBuyersBoard, parseCpaLink, type DeskBuyersBoard } from "../shared/buyers-portal";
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

async function requestBuyers(options: {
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
    return fail(message || "Elevate Web OS could not finish the buyer request.", response.status >= 500, "error");
  }
  return { ok: true, json };
}

export async function fetchBuyersBoard(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskBuyersBoard>> {
  const result = await requestBuyers({ ...options, path: `/api/desktop/buyers?dealId=${encodeURIComponent(options.dealId)}` });
  if (!result.ok) return result;
  const board = parseBuyersBoard(result.json);
  if (!board) return fail("The buyers response did not match Elevate Web OS.");
  return { ok: true, data: board };
}

export async function postBuyersAction(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskBuyersBoard | { url: string; expiresAt: string }>> {
  const result = await requestBuyers({ ...options, path: "/api/desktop/buyers", method: "POST" });
  if (!result.ok) return result;
  if (options.body.action === "cpa") {
    const link = parseCpaLink(result.json);
    if (!link) return fail("The accountant link response did not match Elevate Web OS.");
    return { ok: true, data: link };
  }
  if (options.body.action === "invite") {
    const link = parseBuyerInviteLink(result.json);
    if (!link) return fail("The buyer invite response did not match Elevate Web OS.");
    return { ok: true, data: link };
  }
  const board = parseBuyersBoard(result.json);
  if (!board) return fail("The buyers response did not match Elevate Web OS.");
  return { ok: true, data: board };
}
