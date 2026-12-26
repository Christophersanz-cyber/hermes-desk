import { describe, expect, it } from "vitest";
import {
  parseWebOsIndustryRows,
  parseWebOsLibraryItems,
  parseWebOsSopSearch,
  webOsLibraryFileQuery,
} from "../src/shared/web-os-desktop";
import { fetchWebOsLibrary, fetchWebOsLibraryFile, fetchWebOsSop } from "../src/elevation/web-os-desktop";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const liveLibrary = {
  templates: [
    {
      id: "shipped:Example_NDA.pdf",
      title: "Example Florida NDA Blank Form",
      kind: "template",
      category: "form",
      description: "Example data",
      fileName: "Example_NDA.pdf",
      source: "shipped",
      downloadPath: "/api/desktop/library/file?name=Example_NDA.pdf",
      updatedAt: null,
    },
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Example workspace checklist",
      kind: "template",
      category: "checklist",
      description: "Example data",
      fileName: "check.md",
      source: "workspace",
      downloadPath: "/api/desktop/library/file?id=11111111-1111-4111-8111-111111111111",
      updatedAt: "2026-12-20T12:00:00.000Z",
    },
  ],
  resources: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      title: "Example valuation notes",
      kind: "resource",
      category: "valuation",
      description: "Example data",
      fileName: "valuation.md",
      source: "shipped",
      downloadPath: "/api/desktop/library/file?id=22222222-2222-4222-8222-222222222222",
      updatedAt: "2026-12-18T14:38:00.000Z",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      title: "Example workspace note",
      kind: "resource",
      category: "note",
      description: "Example data",
      fileName: "note.md",
      source: "workspace",
      downloadPath: "/api/desktop/library/file?id=33333333-3333-4333-8333-333333333333",
      updatedAt: "2026-12-21T12:00:00.000Z",
    },
  ],
};

describe("v0.16.30 library, SOP, and industry shapes", () => {
  it("reads the live templates and resources arrays and keeps forms separate from resources", () => {
    const all = parseWebOsLibraryItems(liveLibrary);
    const templates = parseWebOsLibraryItems(liveLibrary, "template");
    const resources = parseWebOsLibraryItems(liveLibrary, "resource");
    expect(all).toHaveLength(4);
    expect(templates.map((row) => row.title)).toEqual([
      "Example Florida NDA Blank Form",
      "Example workspace checklist",
    ]);
    expect(resources.map((row) => row.title)).toEqual([
      "Example valuation notes",
      "Example workspace note",
    ]);
    expect(templates[0]?.source).toBe("builtin");
    expect(resources[0]?.source).toBe("builtin");
    expect(webOsLibraryFileQuery(templates[0]!)).toEqual({ name: "Example_NDA.pdf" });
    expect(webOsLibraryFileQuery(resources[0]!)).toEqual({ id: "22222222-2222-4222-8222-222222222222" });
    expect(webOsLibraryFileQuery(templates[1]!)).toEqual({ id: "11111111-1111-4111-8111-111111111111" });
  });

  it("reads SOP matches from a browse or search payload", () => {
    const browse = parseWebOsSopSearch({
      source: "SBA SOP 50 10 8.1",
      query: "",
      summary: "",
      matches: [{ id: "A.1", section: "A.1", title: "Example heading", excerpt: "Example data excerpt", score: 0 }],
    }, "");
    expect(browse.hits).toHaveLength(1);
    expect(browse.hits[0]?.citation).toBe("A.1 · Example heading");
    expect(browse.hits[0]?.excerpt).toBe("Example data excerpt");
  });

  it("reads industry rows and SDE cost from the live benchmark payload", () => {
    const rows = parseWebOsIndustryRows({
      edition: "2026-10",
      total: 1,
      rows: [{
        industry: "Example HVAC services",
        naics: "000001",
        sdeMultipleText: "2.1–3.4",
        sdeMultipleLow: 2.1,
        sdeMultipleHigh: 3.4,
        costStructure: "SDE 42% of sales · EBITDA 30%",
        notes: null,
      }],
    });
    expect(rows[0]).toMatchObject({
      industry: "Example HVAC services",
      sdeMultipleLow: 2.1,
      sdeMultipleHigh: 3.4,
      sdeCostPct: 42,
      edition: "2026-10",
    });
  });

  it("opens shipped templates by file name and shipped resources by id", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/api/desktop/library/file")) {
        return new Response("example-bytes", {
          status: 200,
          headers: {
            "content-type": "text/plain",
            "content-disposition": 'attachment; filename="Example_NDA.pdf"',
          },
        });
      }
      if (url.includes("/api/desktop/sop")) {
        return jsonResponse(200, {
          query: "",
          summary: "",
          matches: [{ id: "A", section: "A", title: "Example", excerpt: "Example data excerpt", score: 0 }],
        });
      }
      return jsonResponse(200, liveLibrary);
    };
    const templates = await fetchWebOsLibrary({ token: "tok-1", kind: "template", fetchImpl });
    const resources = await fetchWebOsLibrary({ token: "tok-1", kind: "resource", fetchImpl });
    const sop = await fetchWebOsSop({ token: "tok-1", query: "", fetchImpl });
    const shipped = templates.ok ? templates.data[0] : null;
    const resource = resources.ok ? resources.data[0] : null;
    const templateFile = shipped ? await fetchWebOsLibraryFile({ token: "tok-1", ...webOsLibraryFileQuery(shipped), fetchImpl }) : null;
    const resourceFile = resource ? await fetchWebOsLibraryFile({ token: "tok-1", ...webOsLibraryFileQuery(resource), fetchImpl }) : null;
    expect(templates.ok && templates.data).toHaveLength(2);
    expect(resources.ok && resources.data).toHaveLength(2);
    expect(sop.ok && sop.data.hits[0]?.heading).toBe("Example");
    expect(templateFile?.ok && templateFile.data.fileName).toBe("Example_NDA.pdf");
    expect(resourceFile?.ok).toBe(true);
    expect(calls.some((url) => url.includes("/api/desktop/library/file?name=Example_NDA.pdf"))).toBe(true);
    expect(calls.some((url) => url.includes("/api/desktop/library/file?id=22222222-2222-4222-8222-222222222222"))).toBe(true);
    expect(calls.some((url) => url.includes("/api/desktop/sop?q=&limit=20"))).toBe(true);
  });
});
