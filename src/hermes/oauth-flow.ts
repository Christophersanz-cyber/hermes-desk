import { createHash, randomBytes } from "node:crypto";
import { endpointAllowed } from "../shared/registry";

export type OAuthServer = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
};

export type OAuthBrand = "Google" | "Microsoft";

const MICROSOFT_HOST = /login\.microsoftonline\.com|login\.microsoft\.com|sts\.windows\.net/i;

export const GOOGLE_REDIRECT_HELP =
  "Google rejected the redirect URI. Elevate OS uses http://127.0.0.1 with a random port. That is allowed for Desktop clients. Web clients need the exact URI. Recreate the client as type Desktop app.";

export const MICROSOFT_REDIRECT_HELP =
  "Microsoft rejected the redirect URI (AADSTS50011). Elevate OS sends http://localhost:<port>/callback. In Azure → App registration → Authentication → Mobile and desktop applications, add http://localhost and http://localhost/callback (no trailing slash). Turn on Allow public client flows.";

export function oauthBrand(server: OAuthServer): OAuthBrand {
  const haystack = `${server.authorizationEndpoint}\n${server.tokenEndpoint}`;
  return MICROSOFT_HOST.test(haystack) ? "Microsoft" : "Google";
}

export function oauthLoopbackHost(server: OAuthServer, brand: OAuthBrand = oauthBrand(server)): "localhost" | "127.0.0.1" {
  return brand === "Microsoft" ? "localhost" : "127.0.0.1";
}

export function microsoftOAuthError(code: string, detail: string): boolean {
  const combined = `${code} ${detail}`;
  return /aadsts\d+/i.test(combined)
    || MICROSOFT_HOST.test(combined)
    || /must match a redirect uri that is registered for the client/i.test(combined)
    || /reply url/i.test(combined);
}

export function redirectUriFailed(code: string, detail: string): boolean {
  const combined = `${code} ${detail}`.toLowerCase();
  return code === "redirect_uri_mismatch"
    || combined.includes("redirect_uri")
    || combined.includes("redirect uri")
    || combined.includes("aadsts50011")
    || combined.includes("reply url");
}

export function resolveOAuthBrand(brand: OAuthBrand | undefined, code = "", detail = ""): OAuthBrand {
  if (microsoftOAuthError(code, detail)) return "Microsoft";
  return brand === "Microsoft" ? "Microsoft" : "Google";
}

export function redirectMismatchMessage(brand: OAuthBrand): string {
  return brand === "Microsoft" ? MICROSOFT_REDIRECT_HELP : GOOGLE_REDIRECT_HELP;
}

export function loopbackRedirectUri(host: string, port: number): string {
  return `http://${host}:${port}/callback`;
}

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

export function readCallback(raw: string, expectedState: string, brand: OAuthBrand = "Google"): { code: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: "Sign-in did not return to Elevate OS." };
  }
  const denied = url.searchParams.get("error")?.trim() || "";
  if (denied) {
    const detail = url.searchParams.get("error_description")?.trim() || "";
    const resolved = resolveOAuthBrand(brand, denied, detail);
    if (denied === "access_denied") {
      if (resolved === "Microsoft") return { error: "Microsoft sign-in was cancelled or denied. Try Continue again and pick the account. If Azure says the redirect URI is not valid, add http://localhost and http://localhost/callback under Authentication → Mobile and desktop applications, and turn on Allow public client flows." };
      return { error: "Google did not authorize this account (access_denied). If you cancelled, try Continue again and pick the other Gmail. If the app is unverified or the consent screen is in Testing, add that second Gmail as a Test user on Google Cloud → OAuth consent screen → Audience. Keep the same Client ID — do not replace it." };
    }
    if (redirectUriFailed(denied, detail)) {
      return { error: redirectMismatchMessage(resolved) };
    }
    return { error: `${resolved} sign-in failed (${denied}${detail ? `: ${detail}` : ""}).` };
  }
  if (url.searchParams.get("state") !== expectedState) return { error: "Sign-in did not match this attempt." };
  const code = url.searchParams.get("code")?.trim() || "";
  if (!code) return { error: "Sign-in did not return an authorization code." };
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
      client_name: "Elevate OS",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const body = await readJson(response);
  const clientId = body && typeof body === "object" ? (body as { client_id?: unknown }).client_id : "";
  if (!response.ok || typeof clientId !== "string" || !clientId.trim()) {
    throw new Error("That service did not accept Elevate OS’s sign-in. Paste an API key instead.");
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

function expiresInSeconds(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 3600;
}

export function tokenFromResponse(body: unknown, server: { tokenEndpoint: string; clientId: string }, now: number): SavedToken | null {
  if (!body || typeof body !== "object") return null;
  const row = body as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  if (typeof row.access_token !== "string" || !row.access_token.trim()) return null;
  return {
    token: row.access_token.trim(),
    refresh: typeof row.refresh_token === "string" ? row.refresh_token.trim() : "",
    expiresAt: now + expiresInSeconds(row.expires_in) * 1000,
    tokenEndpoint: server.tokenEndpoint,
    clientId: server.clientId,
  };
}

export function tokenRequestBody(input: {
  code: string;
  redirectUri: string;
  clientId: string;
  verifier: string;
  clientSecret?: string;
}): URLSearchParams {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    code_verifier: input.verifier,
  });
  const secret = input.clientSecret?.trim() || "";
  if (secret) body.set("client_secret", secret);
  return body;
}

export function tokenExchangeError(status: number, body: unknown, brand: OAuthBrand = "Google"): string {
  const row = body && typeof body === "object" ? body as { error?: unknown; error_description?: unknown } : null;
  const code = typeof row?.error === "string" ? row.error.trim() : "";
  const detail = typeof row?.error_description === "string" ? row.error_description.trim() : "";
  const combined = `${code} ${detail}`.toLowerCase();
  const resolved = resolveOAuthBrand(brand, code, detail);
  if (resolved === "Google" && (status === 401 || code === "invalid_client" || combined.includes("client_secret"))) {
    return "Google rejected the client. Desktop OAuth JSON includes a client secret (GOCSPX-…). Paste it under Sign-in apps. Google still labels it a secret, but it is not treated as confidential for installed apps. Elevate OS already sends PKCE.";
  }
  if (redirectUriFailed(code, detail)) {
    return redirectMismatchMessage(resolved);
  }
  if (code === "invalid_grant") {
    return `${resolved} rejected the sign-in code (invalid_grant). Try Continue again. If it keeps failing, the client ID may not match this app.`;
  }
  if (code === "invalid_request" && detail) {
    return `${resolved} rejected the token request: ${detail}`;
  }
  if (code) {
    return `${resolved} token error (${code}${detail ? `: ${detail}` : ""}; HTTP ${status || 0}).`;
  }
  if (!body) return `${resolved}'s token URL did not return JSON (HTTP ${status || 0}).`;
  if (status && status !== 200) return `${resolved}'s token URL returned HTTP ${status} with no access token.`;
  return `${resolved} signed you in, but the token response had no access_token.`;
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
