import { describe, expect, it } from "vitest";
import {
  fetchWebOsEnvelopes,
  fetchWebOsQuestions,
  replyWebOsQuestion,
  sendWebOsEnvelope,
} from "../src/elevation/web-os-desktop";
import {
  parseWebOsEnvelopePanel,
  parseWebOsIndustryRows,
  parseWebOsQuestionThreads,
  webOsTemplatesPageUrl,
} from "../src/shared/web-os-desktop";
import { parseClientIntakeDetail, parseSellerIntakeRecord } from "../src/shared/seller-intake";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("v0.16.32 desktop contracts against live Elevate Web OS field names", () => {
  it("reads envelope id, signer id, portalUrl, and legacy signed accesses", () => {
    const panel = parseWebOsEnvelopePanel({
      dealId: "deal-1",
      contacts: [],
      envelopes: [{
        id: "env-live-1",
        title: "Elevation HFC Florida NDA",
        status: "partially_signed",
        createdAt: "2026-12-21T15:00:00.000Z",
        updatedAt: "2026-12-21T16:20:00.000Z",
        signers: [{
          id: "signer-live-1",
          slot: 1,
          name: "Example Buyer LLC",
          email: "buyer@examplehvac.test",
          role: "Buyer",
          status: "signed",
          signedAt: "2026-12-21T16:10:00.000Z",
          portalUrl: "https://elevate-web-os.vercel.app/portal/example-token?nda=1",
        }],
        signedPdfPath: "/api/desktop/deals/deal-1/envelopes/env-live-1/pdf",
        blankPdfPath: "/api/desktop/deals/deal-1/nda/blank",
      }],
      legacySignedAccesses: [{
        accessId: "access-legacy-1",
        signerName: "Example Prior Signer",
        signerEmail: "prior@examplehvac.test",
        signedAt: "2026-11-02T12:00:00.000Z",
        signedPdfPath: "/api/desktop/deals/deal-1/nda/signed?accessId=access-legacy-1",
      }],
    });
    expect(panel.envelopes[0]?.envelopeId).toBe("env-live-1");
    expect(panel.envelopes[0]?.modeKnown).toBe(false);
    expect(panel.envelopes[0]?.signers[0]?.signerId).toBe("signer-live-1");
    expect(panel.envelopes[0]?.signers[0]?.portalUrl).toContain("/portal/example-token");
    expect(panel.legacySignedAccesses[0]?.accessId).toBe("access-legacy-1");
  });

  it("posts blank/prefill mode, sendEmail, and signer fields the website requires", async () => {
    const bodies: unknown[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === "POST") {
        bodies.push(JSON.parse(String(init.body ?? "{}")));
        return jsonResponse(200, {
          ok: true,
          envelopeId: "env-live-1",
          signerId: "signer-live-2",
          signingUrl: "https://elevate-web-os.vercel.app/portal/example-token?nda=1",
          emailSent: false,
        });
      }
      if (url.includes("/envelopes")) {
        return jsonResponse(200, {
          envelopes: [{
            id: "env-live-1",
            status: "sent",
            signers: [{ id: "signer-live-2", slot: 1, name: "Example Buyer LLC", email: "buyer@examplehvac.test", status: "sent", portalUrl: "https://elevate-web-os.vercel.app/portal/example-token?nda=1" }],
          }],
          legacySignedAccesses: [],
        });
      }
      return jsonResponse(404, { ok: false });
    };

    const copied = await sendWebOsEnvelope({
      token: "tok-1",
      fetchImpl,
      request: {
        dealId: "deal-1",
        sendBlank: false,
        intent: "copy",
        signer: { name: "Example Buyer LLC", email: "buyer@examplehvac.test", title: "Member", role: "Buyer" },
        prefillFields: { effectiveDate: "2026-12-21", partyName: "Example Buyer LLC", partyLocation: "Example City, FL", title: "Member" },
      },
    });
    expect(copied.ok && copied.data.url).toContain("/portal/example-token");
    expect(copied.ok && copied.data.sent).toBe(false);
    expect(bodies[0]).toMatchObject({
      mode: "prefill",
      sendEmail: false,
      signerName: "Example Buyer LLC",
      signerEmail: "buyer@examplehvac.test",
      signerRole: "Buyer",
      prefill: { effectiveDate: "2026-12-21", partyName: "Example Buyer LLC", partyLocation: "Example City, FL", title: "Member" },
    });
  });

  it("reads question threads from list {threads} and deal {thread} using from/detail", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/desktop/questions")) {
        return jsonResponse(200, {
          ok: true,
          threads: [{
            dealId: "deal-1",
            businessName: "Acme HVAC Services",
            contactName: "Acme Owner LLC",
            needsReply: true,
            latestAt: "2026-12-21T16:40:00.000Z",
            messages: [{
              id: "msg-1",
              from: "client",
              title: "Client question",
              detail: "Can you confirm the working-capital peg before we send the LOI?",
              createdAt: "2026-12-21T16:40:00.000Z",
              actorId: null,
            }],
          }],
        });
      }
      return jsonResponse(200, {
        ok: true,
        thread: {
          dealId: "deal-1",
          businessName: "Acme HVAC Services",
          contactName: "Acme Owner LLC",
          needsReply: true,
          latestAt: "2026-12-21T16:40:00.000Z",
          messages: [{
            id: "msg-1",
            from: "client",
            title: "Client question",
            detail: "Can you confirm the working-capital peg before we send the LOI?",
            createdAt: "2026-12-21T16:40:00.000Z",
            actorId: null,
          }],
        },
      });
    };

    const listed = await fetchWebOsQuestions({ token: "tok-1", fetchImpl });
    const deal = await fetchWebOsQuestions({ token: "tok-1", dealId: "deal-1", fetchImpl });
    expect(listed.ok && listed.data[0]?.messages[0]?.body).toContain("working-capital peg");
    expect(listed.ok && listed.data[0]?.messages[0]?.role).toBe("client");
    expect(deal.ok && deal.data[0]?.dealId).toBe("deal-1");
    expect(parseWebOsQuestionThreads({ ok: true, thread: { dealId: "deal-1", messages: [{ from: "advisor", title: "Advisor reply", detail: "The peg is still under review.", createdAt: "2026-12-21T17:00:00.000Z" }] } })[0]?.messages[0]?.role).toBe("advisor");
  });

  it("reloads the deal thread after a reply that returns emailed and message", async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      if (init?.method === "POST") {
        return jsonResponse(200, {
          ok: true,
          emailed: true,
          message: { id: "msg-2", from: "advisor", title: "Advisor reply", detail: "The peg is still under review.", createdAt: "2026-12-21T17:00:00.000Z" },
        });
      }
      return jsonResponse(200, {
        ok: true,
        thread: {
          dealId: "deal-1",
          businessName: "Acme HVAC Services",
          contactName: "Acme Owner LLC",
          needsReply: false,
          latestAt: "2026-12-21T17:00:00.000Z",
          messages: [
            { id: "msg-1", from: "client", title: "Client question", detail: "Can you confirm the working-capital peg?", createdAt: "2026-12-21T16:40:00.000Z" },
            { id: "msg-2", from: "advisor", title: "Advisor reply", detail: "The peg is still under review.", createdAt: "2026-12-21T17:00:00.000Z" },
          ],
        },
      });
    };
    const replied = await replyWebOsQuestion({ token: "tok-1", dealId: "deal-1", reply: "The peg is still under review.", fetchImpl });
    expect(replied.ok && replied.data.emailed).toBe(true);
    expect(replied.ok && replied.data.thread?.messages).toHaveLength(2);
  });

  it("reads every industry benchmark field the website returns", () => {
    const rows = parseWebOsIndustryRows({
      edition: "2026-10",
      total: 1,
      rows: [{
        industry: "Example HVAC services",
        naics: "000001",
        sdeMultipleText: "2.1–3.4",
        sdeMultipleLow: 2.1,
        sdeMultipleHigh: 3.4,
        costStructure: "SDE 42% of sales · EBITDA 30% · Net income 18%",
        notes: "Example data notes",
      }],
    });
    expect(rows[0]).toMatchObject({
      sdeCostPct: 42,
      ebitdaPct: 30,
      netIncomePct: 18,
      costStructure: "SDE 42% of sales · EBITDA 30% · Net income 18%",
      notes: "Example data notes",
    });
  });

  it("opens Forms and Templates on the live settings tab", () => {
    expect(webOsTemplatesPageUrl()).toBe("https://elevate-web-os.vercel.app/settings?tab=templates");
  });

  it("parses submitted client intake detail and seller intake records", () => {
    const answers = parseClientIntakeDetail("Company: Acme HVAC Services. Contact: Acme Owner LLC. Industry: HVAC services. Location: Example City, FL. Looking for: Sell the business. Revenue: $5.74M. Client intake interview.");
    expect(answers.map((row) => row.label)).toEqual(["Company", "Contact", "Industry", "Location", "Looking for", "Revenue"]);
    expect(answers.find((row) => row.label === "Company")?.value).toBe("Acme HVAC Services");
    expect(parseSellerIntakeRecord({ owner_role: "Runs daily operations", hours_per_week: "45", other_notes: "Example data" })).toEqual([
      { label: "What the owner does", value: "Runs daily operations" },
      { label: "Owner hours per week", value: "45" },
      { label: "Other notes", value: "Example data" },
    ]);
  });

  it("loads envelopes through the desktop GET route", async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse(200, {
      dealId: "deal-1",
      envelopes: [{ id: "env-live-1", status: "sent", signers: [{ id: "s1", slot: 1, name: "Example Buyer", email: "buyer@examplehvac.test", status: "sent" }] }],
      legacySignedAccesses: [],
    });
    const envelopes = await fetchWebOsEnvelopes({ token: "tok-1", dealId: "deal-1", fetchImpl });
    expect(envelopes.ok && envelopes.data.envelopes[0]?.envelopeId).toBe("env-live-1");
  });
});
