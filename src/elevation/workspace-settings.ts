import { parseWorkspaceSettings, type DeskWorkspaceSettings } from "../shared/workspace-settings";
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

async function requestSettings(options: { token: string; method?: "GET" | "POST"; body?: unknown; fetchImpl?: FetchLike; origin?: string }): Promise<WebOsDesktopResult<DeskWorkspaceSettings>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = options.origin ?? ELEVATE_WEB_OS_DESKTOP_ORIGIN;
  let response: Response;
  try {
    response = await fetchImpl(webOsDesktopUrl("/api/desktop/settings", origin), {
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
    return fail(message || "Elevate Web OS could not finish the settings request.", response.status >= 500, "error");
  }
  const parsed = parseWorkspaceSettings(json);
  if (!parsed) return fail("The settings response did not match Elevate Web OS.");
  return { ok: true, data: parsed };
}

export function fetchWorkspaceSettings(options: { token: string; fetchImpl?: FetchLike; origin?: string }) {
  return requestSettings(options);
}

export function postWorkspaceSettings(options: { token: string; body: Record<string, unknown>; fetchImpl?: FetchLike; origin?: string }) {
  return requestSettings({ ...options, method: "POST" });
}
