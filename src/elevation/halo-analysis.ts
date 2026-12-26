import {
  parseHaloAnalysis,
  parseHaloDealSpread,
  parseHaloFacts,
  parseHaloLanded,
  parseHaloSpreadList,
  type HaloDealSpread,
  type HaloDeskAnalysis,
  type HaloDeskFact,
  type HaloLandedImport,
  type HaloSpreadDeal,
} from "../shared/halo-analysis";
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

async function requestHalo(options: {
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
    return fail(message || "Elevate Web OS could not finish the Halo request.", response.status >= 500, "error");
  }
  return { ok: true, json };
}

export async function fetchHaloAnalysis(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloDeskAnalysis>> {
  const result = await requestHalo({ ...options, path: `/api/desktop/analysis?dealId=${encodeURIComponent(options.dealId)}` });
  if (!result.ok) return result;
  const analysis = parseHaloAnalysis(result.json);
  if (!analysis) return fail("The analysis response did not match Elevate Web OS.");
  return { ok: true, data: analysis };
}

export async function postHaloAnalysis(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloDeskAnalysis | HaloLandedImport>> {
  const result = await requestHalo({ ...options, path: "/api/desktop/analysis", method: "POST" });
  if (!result.ok) return result;
  if (options.body.action === "land") {
    const landed = parseHaloLanded(result.json);
    if (!landed) return fail("The import result did not match Elevate Web OS.");
    return { ok: true, data: landed };
  }
  const analysis = parseHaloAnalysis(result.json);
  if (!analysis) return fail("The analysis response did not match Elevate Web OS.");
  return { ok: true, data: analysis };
}

export async function fetchHaloFacts(options: { token: string; dealId?: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloDeskFact[]>> {
  const query = options.dealId ? `?dealId=${encodeURIComponent(options.dealId)}` : "";
  const result = await requestHalo({ ...options, path: `/api/desktop/facts${query}` });
  if (!result.ok) return result;
  const facts = parseHaloFacts(result.json);
  if (!facts) return fail("The cited facts response did not match Elevate Web OS.");
  return { ok: true, data: facts };
}

export async function fetchHaloSpreads(options: { token: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloSpreadDeal[]>> {
  const result = await requestHalo({ ...options, path: "/api/desktop/spreads" });
  if (!result.ok) return result;
  const spreads = parseHaloSpreadList(result.json);
  if (!spreads) return fail("The spreads response did not match Elevate Web OS.");
  return { ok: true, data: spreads };
}

export async function fetchHaloDealSpread(options: { token: string; dealId: string; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloDealSpread>> {
  const result = await requestHalo({ ...options, path: `/api/desktop/spreads?dealId=${encodeURIComponent(options.dealId)}` });
  if (!result.ok) return result;
  const spread = parseHaloDealSpread(result.json);
  if (!spread) return fail("The deal spread response did not match Elevate Web OS.");
  return { ok: true, data: spread };
}

export async function postHaloSpread(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<HaloDealSpread>> {
  const result = await requestHalo({ ...options, path: "/api/desktop/spreads", method: "POST" });
  if (!result.ok) return result;
  const spread = parseHaloDealSpread(result.json);
  if (!spread) return fail("The spread response did not match Elevate Web OS.");
  return { ok: true, data: spread };
}
