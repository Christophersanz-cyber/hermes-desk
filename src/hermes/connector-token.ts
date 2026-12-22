import { endpointAllowed } from "../shared/registry";
import { tokenFromResponse, type SavedToken } from "./oauth-flow";

export type ConnectorRefreshResult =
  | { ok: true; token: SavedToken; refreshed: boolean }
  | { ok: false; kind: "sign-in" | "transient"; token: string };

type FetchLike = typeof fetch;

function refreshBody(saved: SavedToken, googleClientSecret: string): URLSearchParams {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: saved.refresh,
    client_id: saved.clientId,
  });
  const secret = saved.tokenEndpoint.includes("googleapis.com") ? googleClientSecret.trim() : "";
  if (secret) body.set("client_secret", secret);
  return body;
}

function definitiveRefreshFailure(status: number, body: unknown): boolean {
  if (status === 401) return true;
  if (!body || typeof body !== "object") return status === 400;
  const row = body as { error?: unknown; error_description?: unknown };
  const error = typeof row.error === "string" ? row.error.toLowerCase() : "";
  const detail = typeof row.error_description === "string" ? row.error_description.toLowerCase() : "";
  if (error === "invalid_grant" || error === "invalid_client" || error === "unauthorized_client") return true;
  if (detail.includes("expired") || detail.includes("revoked") || detail.includes("invalid")) return status >= 400 && status < 500;
  return status === 400;
}

export async function refreshConnectorAccessToken(
  saved: SavedToken,
  options: {
    googleClientSecret?: string;
    fetchImpl?: FetchLike;
    now?: number;
  } = {},
): Promise<ConnectorRefreshResult> {
  const now = options.now ?? Date.now();
  if (!saved.token) return { ok: false, kind: "sign-in", token: "" };
  const needsRefresh = Boolean(saved.expiresAt && saved.expiresAt < now + 60_000 && saved.refresh && endpointAllowed(saved.tokenEndpoint));
  if (!needsRefresh) return { ok: true, token: saved, refreshed: false };
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(saved.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: refreshBody(saved, options.googleClientSecret ?? ""),
    });
    const body = await response.json().catch(() => null);
    const next = tokenFromResponse(body, { tokenEndpoint: saved.tokenEndpoint, clientId: saved.clientId }, now);
    if (!response.ok || !next) {
      if (definitiveRefreshFailure(response.status, body)) {
        return { ok: false, kind: "sign-in", token: "" };
      }
      return { ok: false, kind: "transient", token: saved.expiresAt && saved.expiresAt > now ? saved.token : "" };
    }
    if (!next.refresh) next.refresh = saved.refresh;
    return { ok: true, token: next, refreshed: true };
  } catch {
    return { ok: false, kind: "transient", token: saved.expiresAt && saved.expiresAt > now ? saved.token : "" };
  }
}
