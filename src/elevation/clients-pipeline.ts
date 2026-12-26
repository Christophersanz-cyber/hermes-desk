import {
  parseClientGroups,
  parseOwnership,
  parseRelationships,
  type DeskClientGroup,
  type DeskOwnerRow,
  type DeskRelationshipGroup,
  type DeskStillNeeded,
} from "../shared/clients-pipeline";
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

async function requestDesk(options: {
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

export async function fetchDealOwnership(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskOwnerRow[]>> {
  const result = await requestDesk({ ...options, path: `/api/desktop/ownership?dealId=${encodeURIComponent(options.dealId)}` });
  if (!result.ok) return result;
  const parsed = parseOwnership(result.json);
  if (!parsed) return fail("The ownership response did not match Elevate Web OS.");
  return { ok: true, data: parsed.rows };
}

export async function saveDealOwnershipRemote(options: { token: string; dealId: string; rows: DeskOwnerRow[]; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskOwnerRow[]>> {
  const result = await requestDesk({ ...options, path: "/api/desktop/ownership", method: "POST", body: { dealId: options.dealId, rows: options.rows } });
  if (!result.ok) return result;
  const parsed = parseOwnership(result.json);
  if (!parsed) return fail("The ownership response did not match Elevate Web OS.");
  return { ok: true, data: parsed.rows };
}

export async function fetchRelationships(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskRelationshipGroup[]>> {
  const result = await requestDesk({ ...options, path: "/api/desktop/relationships" });
  if (!result.ok) return result;
  const groups = parseRelationships(result.json);
  if (!groups) return fail("The relationships response did not match Elevate Web OS.");
  return { ok: true, data: groups };
}

export async function fetchClientGroups(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<{ groups: DeskClientGroup[]; stillNeeded: DeskStillNeeded[] }>> {
  const result = await requestDesk({ ...options, path: "/api/desktop/client-groups" });
  if (!result.ok) return result;
  const parsed = parseClientGroups(result.json);
  if (!parsed) return fail("The client group response did not match Elevate Web OS.");
  return { ok: true, data: parsed };
}
