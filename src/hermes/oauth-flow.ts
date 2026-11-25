import { createHash, randomBytes } from "node:crypto";
import { endpointAllowed } from "../shared/registry";

export type OAuthServer = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
};

type FetchLike = typeof fetch;

function httpsUrl(value: unknown): string {
  if (typeof value !== "string" || !endpointAllowed(value)) return "";
  return value;
}

export function pkcePair(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, state: randomBytes(16).toString("base64url") };
}

export function authorizeUrl(server: OAuthServer, clientId: string, redirect: string, challenge: string, state: string, scope = "", extra: Record<string, string> = {}): string {
  const url = new URL(server.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  if (scope.trim()) url.searchParams.set("scope", scope.trim());
  for (const [key, value] of Object.entries(extra)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

export function googleOAuthServer(): OAuthServer {
  return {
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: "https://oauth2.googleapis.com/token",
    registrationEndpoint: "",
  };
}

export function microsoftOAuthServer(tenant: string): OAuthServer {
  const clean = /^[A-Za-z0-9-]{1,64}$/.test(tenant.trim()) ? tenant.trim() : "common";
  const base = `https://login.microsoftonline.com/${clean}/oauth2/v2.0`;
  return {
    authorizationEndpoint: `${base}/authorize`,
    tokenEndpoint: `${base}/token`,
    registrationEndpoint: "",
  };
}

export function readCallback(raw: string, expectedState: string): { code: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: "Sign-in did not return to My Bot." };
  }
  if (url.searchParams.get("state") !== expectedState) return { error: "Sign-in did not match this attempt." };
  const code = url.searchParams.get("code")?.trim() || "";
  if (!code) return { error: "Sign-in did not finish." };
  return { code };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function discoverOAuth(mcpUrl: string, fetchImpl: FetchLike = fetch): Promise<OAuthServer | null> {
  if (!endpointAllowed(mcpUrl)) return null;
  const origin = new URL(mcpUrl).origin;
  const resource = await fetchImpl(`${origin}/.well-known/oauth-protected-resource`).then(readJson).catch(() => null);
  const issuer = resource && typeof resource === "object"
    ? httpsUrl((resource as { authorization_servers?: unknown[] }).authorization_servers?.[0])
    : "";
  const metadataUrl = issuer
    ? `${new URL(issuer).origin}/.well-known/oauth-authorization-server`
    : `${origin}/.well-known/oauth-authorization-server`;
  const metadata = await fetchImpl(metadataUrl).then(async (response) => (response.ok ? readJson(response) : null)).catch(() => null);
  if (!metadata || typeof metadata !== "object") return null;
  const row = metadata as { authorization_endpoint?: unknown; token_endpoint?: unknown; registration_endpoint?: unknown };
  const authorizationEndpoint = httpsUrl(row.authorization_endpoint);
  const tokenEndpoint = httpsUrl(row.token_endpoint);
  const registrationEndpoint = httpsUrl(row.registration_endpoint);
  if (!authorizationEndpoint || !tokenEndpoint || !registrationEndpoint) return null;
  return { authorizationEndpoint, tokenEndpoint, registrationEndpoint };
}

export async function revokeAccessToken(token: string, fetchImpl: FetchLike = fetch): Promise<boolean> {
  const value = token.trim();
  if (!value) return false;
  try {
    const response = await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: value }),
    });
    return response.ok || response.status === 400;
  } catch {
    return false;
  }
}

export async function registerClient(server: OAuthServer, redirect: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const response = await fetchImpl(server.registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "My Bot",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const body = await readJson(response);
  const clientId = body && typeof body === "object" ? (body as { client_id?: unknown }).client_id : "";
  if (!response.ok || typeof clientId !== "string" || !clientId.trim()) {
    throw new Error("That service did not accept My Bot’s sign-in. Paste an API key instead.");
  }
  return clientId.trim();
}

export type SavedToken = {
  token: string;
  refresh: string;
  expiresAt: number;
  tokenEndpoint: string;
  clientId: string;
};

export function tokenFromResponse(body: unknown, server: { tokenEndpoint: string; clientId: string }, now: number): SavedToken | null {
  if (!body || typeof body !== "object") return null;
  const row = body as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  if (typeof row.access_token !== "string" || !row.access_token.trim()) return null;
  const expiresIn = typeof row.expires_in === "number" ? row.expires_in : 3600;
  return {
    token: row.access_token.trim(),
    refresh: typeof row.refresh_token === "string" ? row.refresh_token.trim() : "",
    expiresAt: now + expiresIn * 1000,
    tokenEndpoint: server.tokenEndpoint,
    clientId: server.clientId,
  };
}

export function packToken(token: SavedToken): string {
  return JSON.stringify({
    token: token.token,
    refresh: token.refresh,
    expiresAt: token.expiresAt,
    tokenEndpoint: token.tokenEndpoint,
    clientId: token.clientId,
  });
}

export function unpackToken(plain: string): SavedToken {
  if (!plain.startsWith("{")) {
    return { token: plain, refresh: "", expiresAt: 0, tokenEndpoint: "", clientId: "" };
  }
  try {
    const body = JSON.parse(plain) as Partial<SavedToken>;
    return {
      token: typeof body.token === "string" ? body.token : "",
      refresh: typeof body.refresh === "string" ? body.refresh : "",
      expiresAt: typeof body.expiresAt === "number" ? body.expiresAt : 0,
      tokenEndpoint: typeof body.tokenEndpoint === "string" ? body.tokenEndpoint : "",
      clientId: typeof body.clientId === "string" ? body.clientId : "",
    };
  } catch {
    return { token: "", refresh: "", expiresAt: 0, tokenEndpoint: "", clientId: "" };
  }
}
