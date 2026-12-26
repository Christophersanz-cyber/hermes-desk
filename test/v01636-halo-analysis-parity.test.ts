import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchHaloAnalysis, fetchHaloDealSpread, fetchHaloFacts, fetchHaloSpreads, postHaloAnalysis } from "../src/elevation/halo-analysis";
import { parseHaloAnalysis, parseHaloDealSpread, parseHaloFacts, parseHaloLanded, parseHaloSpreadList } from "../src/shared/halo-analysis";

type HandlerPayload = {
  analysis: unknown;
  facts: unknown;
  spread: unknown;
  spreads: unknown;
  landed: unknown;
  dealId: string;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01636-halo-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/halo-analysis.ts")) && existsSync(path.join(root, "tests/unit/desktop-halo-analysis-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "halo-analysis-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-halo-analysis-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_HALO_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.36 desktop Halo analysis against Elevate Web OS handlers", () => {
  it("parses analysis, cited facts, spreads, and a landed import from the website handlers", async () => {
    const payload = loadHandlerPayload();
    const analysis = parseHaloAnalysis(payload.analysis);
    expect(analysis?.businessName).toBe("Acme HVAC Services");
    expect(analysis?.readerNote).toContain("Switching Halo's brain does not change these reader figures");
    expect(parseHaloFacts(payload.facts)?.some((fact) => fact.key === "Revenue" && fact.value === "1200000")).toBe(true);
    expect(parseHaloDealSpread(payload.spread)?.cells.find((cell) => cell.id === "revenue")?.display).toBe("$1,200,000");
    expect(parseHaloSpreadList(payload.spreads)?.[0]?.contactName).toBe("Jordan Hale");
    expect(parseHaloLanded(payload.landed)?.analysis.recordedSummary).toContain("Revenue");
    expect(parseHaloLanded(payload.landed)?.spread.snapshots.length).toBeGreaterThan(0);

    const loaded = await fetchHaloAnalysis({
      token: "test-token",
      dealId: payload.dealId,
      fetchImpl: async () => new Response(JSON.stringify(payload.analysis), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(loaded.ok && loaded.data.contactName).toBe("Jordan Hale");

    const facts = await fetchHaloFacts({
      token: "test-token",
      dealId: payload.dealId,
      fetchImpl: async () => new Response(JSON.stringify(payload.facts), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(facts.ok && facts.data[0]?.documentName).toBe("acme-hvac-pl.txt");

    const spread = await fetchHaloDealSpread({
      token: "test-token",
      dealId: payload.dealId,
      fetchImpl: async () => new Response(JSON.stringify(payload.spread), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(spread.ok && spread.data.layout.name).toContain("SDE");

    const spreads = await fetchHaloSpreads({
      token: "test-token",
      fetchImpl: async () => new Response(JSON.stringify(payload.spreads), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(spreads.ok && spreads.data[0]?.cells.some((cell) => cell.display === "$1,200,000")).toBe(true);

    const landed = await postHaloAnalysis({
      token: "test-token",
      body: { action: "land", dealId: payload.dealId },
      fetchImpl: async () => new Response(JSON.stringify(payload.landed), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(landed.ok && "facts" in landed.data && landed.data.facts[0]?.key).toBe("Revenue");
  });

  it("keeps analysis, facts, and spreads on the desktop screens and lands imports with Halo", () => {
    const workspace = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationWorkspace.tsx"), "utf8");
    const room = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    const service = readFileSync(path.resolve(__dirname, "../src/elevation/service.ts"), "utf8");
    const nav = readFileSync(path.resolve(__dirname, "../src/renderer/elevation-nav.ts"), "utf8");
    expect(nav).toContain('label: "Cited Facts"');
    expect(nav).toContain('label: "Spreads"');
    expect(nav).toContain('label: "Analysis"');
    expect(workspace).toContain("ElevationCitedFacts");
    expect(workspace).toContain("ElevationSpreads");
    expect(room).toContain("ElevationDealAnalysis");
    expect(room).toContain("ElevationDealSpread");
    expect(service).toContain("landHaloImport");
    expect(service).toContain("webHaloMemories");
    expect(service).not.toContain("Upload from a laptop");
  });
});
