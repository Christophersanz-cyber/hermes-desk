import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendPortalEmail } from "../src/elevation/client-link";
import {
  CLIENT_LINK_COPY,
  CLIENT_LINK_ENDPOINT,
  CLIENT_LINK_ORIGIN,
  sendButtonLabel,
  sendingToCopy,
  sentToCopy,
} from "../src/shared/client-link";

const TOKEN = "header.payload.signature-demo-token-value";
const GOOD_URL = `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`;

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("v0.16.18 portal send status contract", () => {
  it("posts action send and accepts the live Elevate Web OS success payload", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(CLIENT_LINK_ENDPOINT);
      expect(JSON.parse(String(init?.body))).toEqual({
        action: "send",
        dealId: "demo-acme-hvac",
        kind: "portal_link",
        email: "owner@acmehvac.example",
        role: "client",
      });
      return jsonResponse(200, {
        ok: true,
        sent: true,
        to: "owner@acmehvac.example",
        url: GOOD_URL,
        messageId: "msg-portal-18",
      });
    });
    const result = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: true,
      to: "owner@acmehvac.example",
      url: GOOD_URL,
      messageId: "msg-portal-18",
    });
  });

  it("surfaces Elevate Web OS send errors from the error field and HTTP status", async () => {
    const missingKey = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "portal_link", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: (async () => jsonResponse(503, { ok: false, error: "Resend is not configured. The email was not sent." })) as typeof fetch,
    });
    expect(missingKey.ok).toBe(false);
    if (!missingKey.ok) expect(missingKey.message).toBe("Resend is not configured. The email was not sent.");

    const deal = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "nda_signing", email: "buyer@acmehvac.example", role: "buyer" },
      fetchImpl: (async () => jsonResponse(404, { ok: false, error: "That deal was not found." })) as typeof fetch,
    });
    expect(deal.ok).toBe(false);
    if (!deal.ok) expect(deal.message).toBe("That deal was not found.");

    const failed = await sendPortalEmail({
      token: TOKEN,
      request: { dealId: "demo-acme-hvac", kind: "document_request", email: "owner@acmehvac.example", role: "client" },
      fetchImpl: (async () => jsonResponse(502, { ok: false })) as typeof fetch,
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.message).toContain("HTTP 502");
  });

  it("keeps Sending and Sent button copy ready for the renderer", () => {
    expect(sendButtonLabel(CLIENT_LINK_COPY.sendPortal, "sending")).toBe("Sending...");
    expect(sendButtonLabel(CLIENT_LINK_COPY.sendPortal, "sent")).toBe("Sent");
    expect(sendButtonLabel(CLIENT_LINK_COPY.sendNda, "idle")).toBe("Send NDA link");
    expect(sendingToCopy("owner@acmehvac.example")).toBe("Sending email to owner@acmehvac.example...");
    expect(sentToCopy("owner@acmehvac.example")).toBe("Sent to owner@acmehvac.example");
    expect(CLIENT_LINK_COPY.needEmail).toBe("Enter a client email address first.");
    const ui = readFileSync(path.join(path.resolve(__dirname, ".."), "src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    expect(ui).toContain("sendButtonLabel");
    expect(ui).toContain("setPortalError");
    expect(ui).toContain("sendingToCopy");
    expect(ui).not.toContain("if (!result.ok) return;");
  });
});
