import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestClientLink } from "../src/elevation/client-link";
import { elevationDemo, resetDemoClientLinkForTests } from "../src/elevation/demo-data";
import { ElevationService } from "../src/elevation/service";
import { memoryCipher } from "../src/hermes/secret-box";
import {
  CLIENT_LINK_COPY,
  CLIENT_LINK_ENDPOINT,
  CLIENT_LINK_ORIGIN,
  allowedClientLinkUrl,
  realContactName,
} from "../src/shared/client-link";
import { defaultElevationWorkspaceConfig } from "../src/shared/elevation";

const root = path.resolve(__dirname, "..");
const TOKEN = "header.payload.signature-demo-token-value";
const GOOD_URL = `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`;

function host() {
  return {
    pickFiles: async () => [],
    pickFinancialFiles: async () => [],
    readFile: async () => Buffer.from(""),
    gdriveToken: async () => null,
    gdriveSearch: async () => [],
    gdriveDownload: async () => null,
    printHtmlToPdf: async () => undefined,
  };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.HERMES_DESK_ELEVATION_DEMO;
  delete process.env.HERMES_DESK_CLIENT_LINK_DEMO;
  resetDemoClientLinkForTests();
});

describe("v0.16.11 client upload link contract", () => {
  it("posts only to the fixed Elevate Web OS origin and keeps the token out of the body", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(CLIENT_LINK_ENDPOINT);
      expect(init?.method).toBe("POST");
      expect(init?.redirect).toBe("manual");
      expect(String(init?.body)).not.toContain(TOKEN);
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
      return jsonResponse(200, {
        ok: true,
        link: { url: GOOD_URL, email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
        draft: { to: "owner@acmehvac.example", subject: "Upload documents", body: `Use ${GOOD_URL}` },
      });
    });
    const result = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.link?.status).toBe("active");
      expect(result.data.link?.url).toBe(GOOD_URL);
    }
  });

  it("returns no link yet", async () => {
    const result = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: (async () => jsonResponse(200, { ok: true, link: null, draft: null })) as typeof fetch,
    });
    expect(result).toEqual({ ok: true, data: { link: null, draft: null } });
  });

  it("returns expired and revoked states", async () => {
    for (const status of ["expired", "revoked"] as const) {
      const result = await requestClientLink({
        token: TOKEN,
        request: { action: "get", dealId: "demo-acme-hvac" },
        fetchImpl: (async () => jsonResponse(200, {
          ok: true,
          link: { url: GOOD_URL, email: "owner@acmehvac.example", expiresAt: "2026-12-01T17:00:00.000Z", status },
          draft: null,
        })) as typeof fetch,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.data.link?.status).toBe(status);
    }
  });

  it("maps each website error code to plain English", async () => {
    const cases: Array<[string, string]> = [
      ["invalid", CLIENT_LINK_COPY.invalid],
      ["signed_out", CLIENT_LINK_COPY.signedOut],
      ["mfa_required", CLIENT_LINK_COPY.mfa],
      ["forbidden", CLIENT_LINK_COPY.forbidden],
      ["deal", CLIENT_LINK_COPY.deal],
      ["exists", CLIENT_LINK_COPY.exists],
      ["error", CLIENT_LINK_COPY.generic],
    ];
    for (const [code, message] of cases) {
      const result = await requestClientLink({
        token: TOKEN,
        request: { action: "create", dealId: "demo-acme-hvac", email: "owner@acmehvac.example" },
        fetchImpl: (async () => jsonResponse(200, { ok: false, code, message: "" })) as typeof fetch,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toBe(message);
        expect(result.websiteCode).toBe(code);
      }
    }
  });

  it("carries exists from a 409 get or create response", async () => {
    for (const action of ["get", "create"] as const) {
      const result = await requestClientLink({
        token: TOKEN,
        request: { action, dealId: "demo-acme-hvac", email: "owner@acmehvac.example" },
        fetchImpl: (async () => jsonResponse(409, { ok: false, code: "exists", message: "hidden" })) as typeof fetch,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.websiteCode).toBe("exists");
        expect(result.message).toBe(CLIENT_LINK_COPY.exists);
      }
    }
  });

  it("explains a missing endpoint, HTML, redirect, timeout, and an unsafe url", async () => {
    const missing = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: (async () => jsonResponse(404, "<html>missing</html>", { "content-type": "text/html" })) as typeof fetch,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.message).toBe(CLIENT_LINK_COPY.missing);

    const html = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: (async () => jsonResponse(200, "<!doctype html><html></html>", { "content-type": "text/html" })) as typeof fetch,
    });
    expect(html.ok).toBe(false);
    if (!html.ok) expect(html.message).toBe(CLIENT_LINK_COPY.html);

    const redirect = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: (async () => new Response("", { status: 302, headers: { location: "https://example.com/" } })) as typeof fetch,
    });
    expect(redirect.ok).toBe(false);
    if (!redirect.ok) expect(redirect.message).toBe(CLIENT_LINK_COPY.redirect);

    const timeout = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      timeoutMs: 5,
      fetchImpl: ((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      })) as typeof fetch,
    });
    expect(timeout.ok).toBe(false);
    if (!timeout.ok) expect(timeout.message).toBe(CLIENT_LINK_COPY.timeout);

    const unsafe = await requestClientLink({
      token: TOKEN,
      request: { action: "get", dealId: "demo-acme-hvac" },
      fetchImpl: (async () => jsonResponse(200, {
        ok: true,
        link: { url: "https://evil.example/portal/steal", email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" },
        draft: null,
      })) as typeof fetch,
    });
    expect(unsafe.ok).toBe(false);
    if (!unsafe.ok) expect(unsafe.message).toBe(CLIENT_LINK_COPY.unsafeUrl);
  });

  it("allows only https portal urls on the Elevate Web OS origin", () => {
    expect(allowedClientLinkUrl(GOOD_URL)).toBe(GOOD_URL);
    expect(allowedClientLinkUrl(`${CLIENT_LINK_ORIGIN}/portal/`)).toBe(`${CLIENT_LINK_ORIGIN}/portal/`);
    expect(allowedClientLinkUrl(`${CLIENT_LINK_ORIGIN}/login`)).toBeNull();
    expect(allowedClientLinkUrl("https://evil.example/portal/x")).toBeNull();
    expect(allowedClientLinkUrl("http://elevate-os-rose.vercel.app/portal/x")).toBeNull();
    expect(realContactName("Primary contact")).toBe("");
    expect(realContactName("Acme Owner LLC")).toBe("Acme Owner LLC");
  });
});

describe("v0.16.11 demo client link and session refresh", () => {
  it("serves demo none, active, expired, revoked, and error states", () => {
    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "none";
    resetDemoClientLinkForTests();
    expect(elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" })).toEqual({ ok: true, data: { link: null, draft: null } });

    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "active";
    resetDemoClientLinkForTests();
    const active = elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(active.ok && active.data.link?.status).toBe("active");

    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "expired";
    resetDemoClientLinkForTests();
    const expired = elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(expired.ok && expired.data.link?.status).toBe("expired");

    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "revoked";
    resetDemoClientLinkForTests();
    const revoked = elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(revoked.ok && revoked.data.link?.status).toBe("revoked");

    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "error";
    resetDemoClientLinkForTests();
    const failed = elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.message).toBe(CLIENT_LINK_COPY.generic);

    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "exists";
    resetDemoClientLinkForTests();
    const hidden = elevationDemo.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(hidden.ok).toBe(false);
    if (!hidden.ok) expect(hidden.websiteCode).toBe("exists");
    const replaced = elevationDemo.clientLink({ action: "replace", dealId: "demo-acme-hvac", email: "owner@acmehvac.example" });
    expect(replaced.ok && replaced.data.link?.status).toBe("active");
  });

  it("refreshes an expiring session and never returns the token", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "client-link-"));
    const fresh = {
      access_token: "fresh-access-token-value",
      refresh_token: "refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "user-1", email: "advisor@elevationhfc.com" },
    };
    const stale = { ...fresh, access_token: "stale-access-token-value", expires_at: Math.floor(Date.now() / 1000) + 10 };
    const client = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: stale } }),
        refreshSession: vi.fn().mockResolvedValue({ data: { session: fresh }, error: null }),
        setSession: vi.fn().mockResolvedValue({ data: { session: stale }, error: null }),
        signOut: vi.fn(),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe() { /* no-op */ } } } })),
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2" } }),
        },
      },
    };
    const service = new ElevationService(
      dir,
      memoryCipher(),
      () => ({ ...defaultElevationWorkspaceConfig(), supabaseUrl: "https://demo.supabase.co", supabaseAnonKey: "anon" }),
      host(),
    );
    (service as unknown as { buildClient: () => typeof client }).buildClient = () => client;
    (service as unknown as { client: typeof client }).client = client;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer fresh-access-token-value");
      return jsonResponse(200, { ok: true, link: null, draft: null });
    });
    vi.stubGlobal("fetch", fetchImpl);
    const result = await service.clientLink({ action: "get", dealId: "demo-acme-hvac" });
    expect(client.auth.refreshSession).toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain("fresh-access-token-value");
    expect(JSON.stringify(result)).not.toContain("stale-access-token-value");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("v0.16.11 wiring", () => {
  it("keeps the token in the main process and sends through Elevate Web OS", () => {
    const ipc = readFileSync(path.join(root, "src/elevation/ipc.ts"), "utf8");
    const preload = readFileSync(path.join(root, "src/main/preload.ts"), "utf8");
    const room = readFileSync(path.join(root, "src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    const client = readFileSync(path.join(root, "src/elevation/client-link.ts"), "utf8");
    const android = readFileSync(path.join(root, "android/app/src/main/java/app/mybot/android/ui/ElevationScreens.kt"), "utf8");
    expect(ipc).toContain("elevation:client-link");
    expect(preload).toContain("elevation:client-link");
    expect(ipc).toContain("elevation:portal-email-send");
    expect(preload).toContain("elevation:portal-email-send");
    expect(room).toContain("Client upload link");
    expect(room).toContain("Refresh");
    expect(room).toContain("CLIENT_LINK_COPY.anyone");
    expect(room).toContain("CLIENT_LINK_COPY.sendYourself");
    expect(room).toContain("Copy email text");
    expect(room).toContain("Copy link");
    expect(room).toContain("Open client view");
    expect(room).not.toContain("access_token");
    expect(room).not.toContain("sendMail");
    expect(client).toContain('redirect: "manual"');
    expect(client).toContain('action: "send"');
    expect(client).not.toContain("console.log");
    expect(client).not.toContain("RESEND");
    expect(android).not.toContain("Elevate Web OS");
    expect(android).toContain("Documents");
  });
});
