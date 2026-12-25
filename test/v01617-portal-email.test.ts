import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendPortalEmail } from "../src/elevation/client-link";
import { elevationDemo, resetDemoClientLinkForTests } from "../src/elevation/demo-data";
import { ElevationService } from "../src/elevation/service";
import { memoryCipher } from "../src/hermes/secret-box";
import {
  CLIENT_LINK_COPY,
  CLIENT_LINK_ENDPOINT,
  CLIENT_LINK_ORIGIN,
  allowedPortalEmailUrl,
  sentToCopy,
} from "../src/shared/client-link";
import { REQUEST_FROM_CLIENT_COPY } from "../src/shared/elevation-portal-copy";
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

describe("v0.16.17 portal email send contract", () => {
  it("posts action send to the fixed Elevate Web OS origin and keeps the token out of the body", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(CLIENT_LINK_ENDPOINT);
      expect(init?.method).toBe("POST");
      expect(init?.redirect).toBe("manual");
      expect(String(init?.body)).not.toContain(TOKEN);
      expect(JSON.parse(String(init?.body))).toEqual({
        action: "send",
        dealId: "demo-acme-hvac",
        kind: "portal_link",
        email: "owner@acmehvac.example",
        role: "client",
        recipientName: "Acme Owner LLC",
      });
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
      return jsonResponse(200, {
        ok: true,
        to: "owner@acmehvac.example",
        url: GOOD_URL,
        messageId: "msg-portal-1",
      });
    });
    const result = await sendPortalEmail({
      token: TOKEN,
      request: {
        dealId: "demo-acme-hvac",
        kind: "portal_link",
        email: "owner@acmehvac.example",
        recipientName: "Acme Owner LLC",
        role: "client",
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: true,
      to: "owner@acmehvac.example",
      url: GOOD_URL,
      messageId: "msg-portal-1",
    });
  });

  it("sends document requests and NDA signing links with the matching kind", async () => {
    for (const kind of ["document_request", "nda_signing"] as const) {
      const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.action).toBe("send");
        expect(body.kind).toBe(kind);
        expect(body.role).toBe(kind === "nda_signing" ? "buyer" : "client");
        return jsonResponse(200, {
          ok: true,
          to: "buyer@acmehvac.example",
          url: GOOD_URL,
          messageId: `msg-${kind}`,
        });
      });
      const result = await sendPortalEmail({
        token: TOKEN,
        request: {
          dealId: "demo-acme-hvac",
          kind,
          email: "buyer@acmehvac.example",
          itemTitle: kind === "document_request" ? "Example buyer NDA" : undefined,
          message: "Please review this week.",
          role: kind === "nda_signing" ? "buyer" : "client",
        },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.messageId).toBe(`msg-${kind}`);
    }
  });

  it("rejects a bad email, an unsafe url, and a missing send service", async () => {
    const bad = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "not-an-email", role: "client" },
      fetchImpl: (async () => jsonResponse(200, { ok: true })) as typeof fetch,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toBe(CLIENT_LINK_COPY.badRecipient);

    const unsafe = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: (async () => jsonResponse(200, {
        ok: true,
        to: "owner@acmehvac.example",
        url: "https://evil.example/portal/steal",
        messageId: "msg-1",
      })) as typeof fetch,
    });
    expect(unsafe.ok).toBe(false);
    if (!unsafe.ok) expect(unsafe.message).toBe(CLIENT_LINK_COPY.unsafeUrl);

    const missing = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "nda_signing", email: "buyer@acmehvac.example", role: "buyer" },
      fetchImpl: (async () => jsonResponse(404, "<html>missing</html>", { "content-type": "text/html" })) as typeof fetch,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.message).toBe(CLIENT_LINK_COPY.sendMissing);
  });

  it("maps website send errors to plain English and never logs the token", async () => {
    const signedOut = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: (async () => jsonResponse(401, { ok: false, code: "signed_out", message: "" })) as typeof fetch,
    });
    expect(signedOut.ok).toBe(false);
    if (!signedOut.ok) expect(signedOut.message).toBe(CLIENT_LINK_COPY.signedOut);

    const failed = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: (async () => jsonResponse(200, { ok: false, code: "error", message: "" })) as typeof fetch,
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.message).toBe(CLIENT_LINK_COPY.sendFailed);

    const client = readFileSync(path.join(root, "src/elevation/client-link.ts"), "utf8");
    expect(client).not.toContain("console.log");
    expect(client).not.toContain("RESEND_API_KEY");
    expect(allowedPortalEmailUrl(GOOD_URL)).toBe(GOOD_URL);
    expect(allowedPortalEmailUrl(`${CLIENT_LINK_ORIGIN}/invite/demo-nda`)).toBe(`${CLIENT_LINK_ORIGIN}/invite/demo-nda`);
    expect(sentToCopy("owner@acmehvac.example")).toBe("Sent to owner@acmehvac.example");
    expect(REQUEST_FROM_CLIENT_COPY).toContain("send the request from Elevate OS");
    expect(CLIENT_LINK_COPY.sendYourself).toContain("Send the link by email from Elevate OS");
  });
});

describe("v0.16.17 demo send and session refresh", () => {
  it("sends demo portal, document, and NDA emails without a Resend key", () => {
    process.env.HERMES_DESK_CLIENT_LINK_DEMO = "none";
    resetDemoClientLinkForTests();
    const portal = elevationDemo.sendPortalEmail({
      dealId: "demo-acme-hvac",
      kind: "portal_link",
      email: "owner@acmehvac.example",
      role: "client",
    });
    expect(portal.ok).toBe(true);
    if (portal.ok) {
      expect(portal.to).toBe("owner@acmehvac.example");
      expect(portal.url).toContain("/portal/");
    }
    const nda = elevationDemo.sendPortalEmail({
      dealId: "demo-acme-hvac",
      kind: "nda_signing",
      email: "buyer@acmehvac.example",
      role: "buyer",
    });
    expect(nda.ok && nda.to).toBe("buyer@acmehvac.example");
  });

  it("refreshes an expiring session before sending and never returns the token", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "portal-email-"));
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
      expect(JSON.parse(String(init?.body)).action).toBe("send");
      return jsonResponse(200, {
        ok: true,
        to: "owner@acmehvac.example",
        url: GOOD_URL,
        messageId: "msg-live-1",
      });
    });
    vi.stubGlobal("fetch", fetchImpl);
    const result = await service.sendPortalEmail({
      dealId: "demo-acme-hvac",
      kind: "portal_link",
      email: "owner@acmehvac.example",
      role: "client",
    });
    expect(client.auth.refreshSession).toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain("fresh-access-token-value");
    expect(JSON.stringify(result)).not.toContain("stale-access-token-value");
    rmSync(dir, { recursive: true, force: true });
  });
});
