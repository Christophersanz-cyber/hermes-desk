import { describe, expect, it } from "vitest";
import { callConnector } from "../src/hermes/connector-api";
import { authorizeUrl, GOOGLE_REDIRECT_HELP, googleOAuthServer, loopbackRedirectUri, MICROSOFT_REDIRECT_HELP, microsoftOAuthServer, oauthLoopbackHost, readCallback, tokenExchangeError, tokenFromResponse, tokenRequestBody } from "../src/hermes/oauth-flow";
import { signInConnector } from "../src/main/oauth-session";
import { connectorCredentialTarget, pickConnectorAccount } from "../src/shared/connectors";
import { findDesktopApp, tileOpensDesktop } from "../src/shared/desktop-app";
import { readWslMemory, wslConfigWithMemory } from "../src/shared/wsl-memory";
import { defaultToolsDocument, saveToolDraft } from "../src/shared/tools";
import { ToolCatalog } from "../src/hermes/tool-store";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("real connectors", () => {
  it("fails OAuth immediately when the client ID or browser is missing", async () => {
    await expect(signInConnector({
      clientId: "",
      scopes: ["email"],
      server: googleOAuthServer(),
      openBrowser: () => undefined,
    })).rejects.toThrow(/client ID/);
    await expect(signInConnector({
      clientId: "123456789-abc.apps.googleusercontent.com",
      scopes: ["email"],
      server: googleOAuthServer(),
      openBrowser: async () => {
        throw new Error("The browser did not open.");
      },
    })).rejects.toThrow(/browser did not open/);
  });

  it("names Google's token errors instead of a generic no-token line", () => {
    expect(tokenExchangeError(401, { error: "invalid_client", error_description: "Unauthorized" })).toMatch(/client secret/i);
    expect(tokenExchangeError(400, { error: "redirect_uri_mismatch" })).toMatch(/Desktop/);
    expect(tokenExchangeError(400, { error: "invalid_grant" })).toMatch(/invalid_grant/);
    expect(tokenExchangeError(200, null)).toMatch(/did not return JSON/);
    expect(tokenExchangeError(200, { token_type: "Bearer" })).toMatch(/no access_token/);
    expect(tokenExchangeError(400, { error: "invalid_request", error_description: "client_secret is missing." })).toMatch(/client secret/i);
    const token = tokenFromResponse(
      { access_token: "ya29.a", refresh_token: "1//r", expires_in: "3599" },
      { tokenEndpoint: "https://oauth2.googleapis.com/token", clientId: "desktop" },
      1_000,
    );
    expect(token?.token).toBe("ya29.a");
    expect(token?.expiresAt).toBe(1_000 + 3599 * 1000);
    const posted = tokenRequestBody({
      code: "4/abc",
      redirectUri: "http://127.0.0.1:9/callback",
      clientId: "desktop",
      verifier: "verifier",
      clientSecret: "GOCSPX-secret",
    }).toString();
    expect(posted).toContain("code_verifier=verifier");
    expect(posted).toContain("client_secret=GOCSPX-secret");
    expect(tokenRequestBody({
      code: "4/abc",
      redirectUri: "http://127.0.0.1:9/callback",
      clientId: "desktop",
      verifier: "verifier",
    }).toString()).not.toContain("client_secret=");
    expect(readCallback("http://127.0.0.1:9/callback?error=access_denied&state=s", "s").error).toMatch(/Test user|Audience|same Client ID/);
    expect(readCallback("http://127.0.0.1:9/callback?state=s", "s")).toEqual({ error: "Sign-in did not return an authorization code." });
    expect(tokenExchangeError(400, { error: "invalid_request", error_description: "The redirect_uri is not valid. It must match a redirect URI that is registered for the client." }, "Microsoft")).toBe(MICROSOFT_REDIRECT_HELP);
    expect(readCallback("http://localhost:9/callback?error=invalid_request&error_description=redirect_uri%20is%20not%20valid", "s", "Microsoft").error).toBe(MICROSOFT_REDIRECT_HELP);
    const azureRedirect = {
      error: "invalid_request",
      error_description: "AADSTS50011: The redirect URI 'http://localhost:53124/callback' specified in the request does not match the redirect URIs configured for the application. See https://aka.ms/redirectUriMismatchError.",
    };
    expect(tokenExchangeError(400, azureRedirect)).toBe(MICROSOFT_REDIRECT_HELP);
    expect(tokenExchangeError(400, azureRedirect)).not.toMatch(/Google/);
    expect(tokenExchangeError(400, azureRedirect, "Google")).toBe(MICROSOFT_REDIRECT_HELP);
    expect(tokenExchangeError(400, { error: "redirect_uri_mismatch" })).toBe(GOOGLE_REDIRECT_HELP);
    expect(readCallback("http://localhost:9/callback?error=invalid_request&error_description=AADSTS50011%3A%20The%20redirect%20URI%20does%20not%20match", "s").error).toBe(MICROSOFT_REDIRECT_HELP);
    expect(readCallback("http://localhost:9/callback?error=invalid_request&error_description=AADSTS50011%3A%20The%20redirect%20URI%20does%20not%20match", "s", "Google").error).not.toMatch(/Google rejected/);
  });

  it("sends localhost to Microsoft and 127.0.0.1 to Google", async () => {
    expect(oauthLoopbackHost(googleOAuthServer())).toBe("127.0.0.1");
    expect(oauthLoopbackHost(microsoftOAuthServer("common"))).toBe("localhost");
    expect(loopbackRedirectUri("localhost", 53124)).toBe("http://localhost:53124/callback");
    let microsoftRedirect = "";
    await expect(signInConnector({
      clientId: "11111111-1111-1111-1111-111111111111",
      scopes: ["Mail.Read"],
      server: microsoftOAuthServer("common"),
      fetchImpl: async (_url, init) => {
        microsoftRedirect = String(init?.body);
        return new Response(JSON.stringify({ access_token: "EwB", expires_in: 3600 }), { status: 200 });
      },
      extra: { prompt: "select_account" },
      openBrowser: async (url) => {
        const parsed = new URL(url);
        const redirect = parsed.searchParams.get("redirect_uri") || "";
        expect(redirect).toMatch(/^http:\/\/localhost:\d+\/callback$/);
        expect(parsed.searchParams.get("prompt")).toBe("select_account");
        const port = new URL(redirect).port;
        await fetch(`http://127.0.0.1:${port}/callback?code=MsAuth&state=${parsed.searchParams.get("state")}`);
      },
    })).resolves.toMatchObject({ token: "EwB" });
    expect(microsoftRedirect).toContain("redirect_uri=http%3A%2F%2Flocalhost");
    expect(microsoftRedirect).not.toContain("127.0.0.1");
  });

  it("names Microsoft token failures even when the caller forgets the brand", async () => {
    let tokenUrl = "";
    await expect(signInConnector({
      clientId: "11111111-1111-1111-1111-111111111111",
      scopes: ["Mail.Read"],
      server: microsoftOAuthServer("common"),
      brand: "Microsoft",
      fetchImpl: async (url, init) => {
        tokenUrl = String(url);
        void init;
        return new Response(JSON.stringify({
          error: "invalid_request",
          error_description: "The redirect_uri is not valid. It must match a redirect URI that is registered for the client.",
        }), { status: 400 });
      },
      openBrowser: async (url) => {
        const parsed = new URL(url);
        expect(parsed.origin).toBe("https://login.microsoftonline.com");
        const redirect = parsed.searchParams.get("redirect_uri") || "";
        expect(redirect).toMatch(/^http:\/\/localhost:\d+\/callback$/);
        await fetch(`http://127.0.0.1:${new URL(redirect).port}/callback?code=MsAuth&state=${parsed.searchParams.get("state")}`);
      },
    })).rejects.toThrow(/Microsoft rejected the redirect URI/);
    expect(tokenUrl).toContain("login.microsoftonline.com");
    expect(tokenUrl).not.toContain("googleapis.com");
  });

  it("exchanges the loopback code with PKCE and surfaces a missing Desktop secret", async () => {
    let posted = "";
    await expect(signInConnector({
      clientId: "123456789-abc.apps.googleusercontent.com",
      scopes: ["email"],
      server: googleOAuthServer(),
      fetchImpl: async (_url, init) => {
        posted = String(init?.body);
        return new Response(JSON.stringify({ error: "invalid_client", error_description: "Unauthorized" }), { status: 401 });
      },
      openBrowser: async (url) => {
        const parsed = new URL(url);
        await fetch(`${parsed.searchParams.get("redirect_uri")}?code=4/auth-code&state=${parsed.searchParams.get("state")}`);
      },
    })).rejects.toThrow(/client secret/i);
    expect(posted).toContain("code_verifier=");
    expect(posted).toContain("grant_type=authorization_code");
    expect(posted).toContain("redirect_uri=http%3A%2F%2F127.0.0.1");
    expect(posted).not.toContain("client_secret=");
  });

  it("includes the Desktop client secret on the token POST", async () => {
    let posted = "";
    const token = await signInConnector({
      clientId: "123456789-abc.apps.googleusercontent.com",
      clientSecret: "GOCSPX-desktopsecret",
      scopes: ["email"],
      server: googleOAuthServer(),
      fetchImpl: async (_url, init) => {
        posted = String(init?.body);
        return new Response(JSON.stringify({ access_token: "ya29.a", refresh_token: "1//r", expires_in: "3599" }), { status: 200 });
      },
      openBrowser: async (url) => {
        const parsed = new URL(url);
        await fetch(`${parsed.searchParams.get("redirect_uri")}?code=4/auth-code&state=${parsed.searchParams.get("state")}`);
      },
    });
    expect(token.token).toBe("ya29.a");
    expect(posted).toContain("client_secret=GOCSPX-desktopsecret");
    expect(posted).toContain("code_verifier=");
  });

  it("asks Google for the least Gmail scopes and a PKCE challenge", () => {
    const url = new URL(authorizeUrl(
      googleOAuthServer(),
      "desktop-client",
      "http://127.0.0.1:9/callback",
      "challenge",
      "state",
      "openid email https://www.googleapis.com/auth/gmail.readonly",
      { access_type: "offline", prompt: "select_account consent" },
    ));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toContain("gmail.readonly");
    expect(url.searchParams.get("client_secret")).toBeNull();
  });

  it("names the Credential Manager target per account", () => {
    expect(connectorCredentialTarget("gmail")).toBe("Elevate OS connector gmail");
    expect(connectorCredentialTarget("gmail-2")).toBe("Elevate OS connector gmail-2");
  });

  it("asks which account when several are connected and none is the default", () => {
    const picked = pickConnectorAccount([
      { id: "gmail", label: "Home", identity: "home@example.com", preferred: false },
      { id: "gmail-2", label: "Work Gmail", identity: "work@example.com", preferred: false },
    ], "");
    expect("ask" in picked).toBe(true);
    const named = pickConnectorAccount([
      { id: "gmail", label: "Home", identity: "home@example.com", preferred: false },
      { id: "gmail-2", label: "Work Gmail", identity: "work@example.com", preferred: true },
    ], "");
    expect(named).toEqual({ id: "gmail-2" });
  });

  it("reads one Gmail message from the real Gmail URL", async () => {
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gmail",
      action: "test",
      input: "",
      token: "token-value",
      fetchImpl: async (url, init) => {
        calls.push(String(url));
        expect((init?.headers as Headers).get("authorization")).toBe("Bearer token-value");
        if (String(url).includes("/messages?")) return json({ messages: [{ id: "m1" }] });
        return json({ payload: { headers: [{ name: "Subject", value: "Hello" }, { name: "From", value: "sam@example.com" }] } });
      },
    });
    expect(calls[0]).toContain("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    expect(text).toContain("Hello");
    expect(text).not.toContain("token-value");
  });

  it("adds a Gmail label by name", async () => {
    const calls: string[] = [];
    const text = await callConnector({
      connectorId: "gmail",
      action: "labels",
      input: "id: m1\nfolder: Work",
      token: "token-value",
      fetchImpl: async (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (String(url).endsWith("/labels")) return json({ labels: [{ id: "Label_1", name: "Work" }] });
        return json({ id: "m1" });
      },
    });
    expect(calls.some((item) => item.startsWith("POST") && item.includes("/messages/m1/modify"))).toBe(true);
    expect(text).toContain("Work");
    expect(text).not.toContain("token-value");
  });

  it("lists GitHub repositories", async () => {
    const text = await callConnector({
      connectorId: "github",
      action: "repos",
      input: "",
      token: "ghp_secret",
      fetchImpl: async () => json([{ full_name: "chris/hermes-desk" }]),
    });
    expect(text).toContain("chris/hermes-desk");
    expect(text).not.toContain("ghp_secret");
  });
});

describe("tool icon and pin", () => {
  it("saves an uploaded icon and an unpin for Your Imagination", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tool-icon-"));
    const catalog = new ToolCatalog(dir);
    const saved = catalog.save({
      id: "your-imagination",
      name: "Your Imagination",
      url: "http://127.0.0.1:7860",
      iconData: PNG,
      pinned: false,
    });
    expect(saved.pinned).toBe(false);
    expect(saved.iconData).toContain("data:image/png");
    expect(saved.url).toBe("http://127.0.0.1:7860/");
    const bytes = readFileSync(catalog.iconFile("your-imagination"));
    expect(bytes[0]).toBe(0x89);
    const again = new ToolCatalog(dir);
    expect(again.find("your-imagination")).toMatchObject({ pinned: false });
    expect(again.find("your-imagination")?.iconData).toContain("data:image/png");
    const unpinned = saveToolDraft(defaultToolsDocument(), { id: "cursor", pinned: false });
    expect("tool" in unpinned && unpinned.tool.pinned).toBe(false);
  });
});

describe("desktop apps", () => {
  it("finds Cursor.exe under the local programs folder", () => {
    expect(tileOpensDesktop("cursor")).toBe(false);
    expect(tileOpensDesktop("claude")).toBe(false);
    const file = findDesktopApp("cursor", (candidate) => candidate.endsWith("\\Programs\\cursor\\Cursor.exe"), {
      LOCALAPPDATA: "C:\\Users\\chris\\AppData\\Local",
    });
    expect(file).toBe("C:\\Users\\chris\\AppData\\Local\\Programs\\cursor\\Cursor.exe");
  });
});

describe("wsl memory", () => {
  it("warns under 24 GB and writes memory and swap without dropping other lines", () => {
    const report = readWslMemory("[wsl2]\nmemory=8GB\nswap=2GB\n");
    expect(report.low).toBe(true);
    expect(report.totalGb).toBe(10);
    const next = wslConfigWithMemory("[wsl2]\nlocalhostForwarding=true\n", "16GB", "16GB");
    expect(next).toContain("localhostForwarding=true");
    expect(next).toContain("memory=16GB");
    expect(next).toContain("swap=16GB");
    expect(readWslMemory(next).low).toBe(false);
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}
