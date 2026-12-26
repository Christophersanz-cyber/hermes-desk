import { describe, expect, it } from "vitest";
import {
  fetchWebOsEnvelopes,
  fetchWebOsIndustry,
  fetchWebOsLibrary,
  fetchWebOsSop,
} from "../src/elevation/web-os-desktop";
import { mergeLibraryItems, WEB_OS_DESKTOP_COPY } from "../src/shared/web-os-desktop";
import { extractLoginUrl, loginCliArgs } from "../src/shared/subscription-login";
import { haloWebOsKnowledgeQuery } from "../src/elevation/halo";
import { formatHaloKnowledgeBlock } from "../src/shared/web-os-desktop";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("desktop Elevate Web OS client", () => {
  it("sends the advisor Bearer token to the desktop library, SOP, industry, and envelope routes", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, auth: new Headers(init?.headers).get("Authorization") });
      if (url.includes("/api/desktop/library")) {
        return jsonResponse(200, {
          templates: [
            { id: "shipped:nda.pdf", title: "Example Florida NDA Blank Form", fileName: "nda.pdf", category: "form", kind: "template", source: "shipped", downloadPath: "/api/desktop/library/file?name=nda.pdf" },
            { id: "ws-1", title: "Example workspace checklist", fileName: "check.md", category: "checklist", kind: "template", source: "workspace", downloadPath: "/api/desktop/library/file?id=ws-1" },
          ],
          resources: [
            { id: "res-1", title: "Example valuation notes", fileName: "valuation.md", category: "valuation", kind: "resource", source: "shipped", downloadPath: "/api/desktop/library/file?id=res-1" },
          ],
        });
      }
      if (url.includes("/api/desktop/sop")) {
        return jsonResponse(200, {
          source: "SBA SOP 50 10 8.1",
          query: url.includes("q=eligibility") ? "eligibility" : "",
          summary: url.includes("q=eligibility") ? "Example data summary" : "",
          matches: [{ id: "A", section: "A", title: "Example", excerpt: "Example data excerpt", score: 1 }],
        });
      }
      if (url.includes("/api/desktop/industry")) {
        return jsonResponse(200, {
          edition: "2026-10",
          total: 1,
          rows: [{ industry: "Example HVAC services", naics: "000001", sdeMultipleLow: 2.1, sdeMultipleHigh: 3.4, sdeMultipleText: "2.1–3.4", costStructure: "SDE 42% of sales · EBITDA 30%", notes: null }],
        });
      }
      return jsonResponse(200, {
        envelopes: [{
          envelopeId: "env-1",
          status: "sent",
          dealId: "deal-1",
          sendBlank: true,
          signers: [{ signerId: "s1", slot: 1, name: "Example Buyer", email: "buyer@examplehvac.test", status: "sent" }],
        }],
      });
    };

    const library = await fetchWebOsLibrary({ token: "tok-1", fetchImpl });
    const templates = await fetchWebOsLibrary({ token: "tok-1", kind: "template", fetchImpl });
    const resources = await fetchWebOsLibrary({ token: "tok-1", kind: "resource", fetchImpl });
    const sop = await fetchWebOsSop({ token: "tok-1", query: "eligibility", fetchImpl });
    const sopBrowse = await fetchWebOsSop({ token: "tok-1", query: "", fetchImpl });
    const industry = await fetchWebOsIndustry({ token: "tok-1", query: "", fetchImpl });
    const envelopes = await fetchWebOsEnvelopes({ token: "tok-1", dealId: "deal-1", fetchImpl });

    expect(library.ok && library.data.map((row) => row.source)).toEqual(["builtin", "workspace", "builtin"]);
    expect(templates.ok && templates.data.map((row) => row.kind)).toEqual(["template", "template"]);
    expect(resources.ok && resources.data.map((row) => row.title)).toEqual(["Example valuation notes"]);
    expect(sop.ok && sop.data.hits[0]?.citation).toBe("A · Example");
    expect(sopBrowse.ok && sopBrowse.data.hits).toHaveLength(1);
    expect(industry.ok && industry.data[0]?.industry).toBe("Example HVAC services");
    expect(industry.ok && industry.data[0]?.sdeCostPct).toBe(42);
    expect(envelopes.ok && envelopes.data.envelopes[0]?.envelopeId).toBe("env-1");
    expect(calls.every((row) => row.auth === "Bearer tok-1")).toBe(true);
    expect(calls.some((row) => row.url.startsWith("https://elevate-web-os.vercel.app/api/desktop/"))).toBe(true);
  });

  it("returns a clear fallback when the desktop route is missing", async () => {
    const fetchImpl: typeof fetch = async () => new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    const library = await fetchWebOsLibrary({ token: "tok-1", fetchImpl });
    const envelopes = await fetchWebOsEnvelopes({ token: "tok-1", dealId: "deal-1", fetchImpl });
    expect(library.ok).toBe(false);
    if (!library.ok) expect(library.message).toBe(WEB_OS_DESKTOP_COPY.libraryMissing);
    expect(envelopes.ok).toBe(false);
    if (!envelopes.ok) expect(envelopes.message).toBe(WEB_OS_DESKTOP_COPY.envelopesMissing);
  });

  it("merges Web OS built-in templates with workspace uploads", () => {
    const merged = mergeLibraryItems(
      [{ id: "builtin:nda", fileName: "nda.pdf", title: "Example Florida NDA Blank Form" }],
      [{ id: "ws-1", fileName: "check.md", title: "Example workspace checklist" }],
    );
    expect(merged.map((row) => row.title)).toEqual([
      "Example Florida NDA Blank Form",
      "Example workspace checklist",
    ]);
  });

  it("builds a Halo knowledge query and formats live SOP and industry rows", () => {
    expect(haloWebOsKnowledgeQuery({ customPrompt: "SDE multiple", businessName: "Acme HVAC Services" })).toContain("Acme HVAC Services");
    const block = formatHaloKnowledgeBlock({
      sop: { query: "equity", summary: "Example data summary", hits: [{ citation: "Example SOP · B", sectionId: "B", heading: "Example", excerpt: "Example data excerpt" }] },
      industry: [{ industry: "Example HVAC services", naics: "000001", sdeMultipleLow: 2.1, sdeMultipleHigh: 3.4, sdeCostPct: 42, edition: "Example data" }],
      libraryTitles: ["Example Florida NDA Blank Form"],
    });
    expect(block).toContain("Example SOP · B");
    expect(block).toContain("Example HVAC services");
    expect(block).toContain("Example Florida NDA Blank Form");
  });
});

describe("Claude CLI sign-in helpers", () => {
  it("runs claude auth login and extracts the OAuth URL", () => {
    expect(loginCliArgs("claude")).toEqual({ file: "claude", args: ["auth", "login"] });
    expect(extractLoginUrl("Open https://claude.ai/oauth/authorize?code=1 to continue")).toContain("https://claude.ai/oauth/authorize");
    expect(extractLoginUrl("Visit https://example.com/not-claude")).toBeNull();
  });
});
