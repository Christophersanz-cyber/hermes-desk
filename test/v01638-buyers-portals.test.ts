import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchBuyersBoard, postBuyersAction } from "../src/elevation/buyers-portal";
import { parseBuyerInviteLink, parseBuyersBoard, parseCpaLink } from "../src/shared/buyers-portal";
import { parseWebOsEnvelope } from "../src/shared/web-os-desktop";

type HandlerPayload = {
  buyers: unknown;
  cpa: unknown;
  invite: unknown;
  envelopes: { envelopes: unknown[] };
  dealId: string;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01638-buyers-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/buyers.ts")) && existsSync(path.join(root, "tests/unit/desktop-buyers-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "buyers-portal-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-buyers-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_BUYERS_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.38 buyers, CPA handoff, and NDA mode", () => {
  it("parses buyers, CPA links, invites, and prefill envelope mode from the web handlers", async () => {
    const payload = loadHandlerPayload();
    const board = parseBuyersBoard(payload.buyers);
    const cpa = parseCpaLink(payload.cpa);
    const invite = parseBuyerInviteLink(payload.invite);
    const envelope = parseWebOsEnvelope(payload.envelopes.envelopes[0]);
    expect(board?.buyers[0]?.contactName).toBe("Riley Chen");
    expect(board?.pendingInvites[0]?.contactName).toBe("Sam Ortiz");
    expect(board?.tours).toHaveLength(1);
    expect(cpa?.url).toContain("/portal/cpa/");
    expect(invite?.url).toContain("/portal/");
    expect(envelope?.modeKnown).toBe(true);
    expect(envelope?.sendBlank).toBe(false);
    expect(envelope?.prefillFields.partyName).toBe("Riley Chen");

    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { action?: string };
        if (body.action === "cpa") return Response.json(payload.cpa);
        if (body.action === "invite") return Response.json(payload.invite);
        return Response.json(payload.buyers);
      }
      expect(url).toContain("/api/desktop/buyers");
      return Response.json(payload.buyers);
    }) as typeof fetch;
    const loaded = await fetchBuyersBoard({ token: "token", dealId: payload.dealId, fetchImpl, origin: "https://elevate.test" });
    const link = await postBuyersAction({ token: "token", body: { action: "cpa", dealId: payload.dealId }, fetchImpl, origin: "https://elevate.test" });
    const created = await postBuyersAction({ token: "token", body: { action: "invite", dealId: payload.dealId }, fetchImpl, origin: "https://elevate.test" });
    expect(loaded.ok && loaded.data.buyers[0]?.organization).toBe("Example Buyer LLC");
    expect(link.ok && "url" in link.data && link.data.url.includes("/portal/cpa/")).toBe(true);
    expect(created.ok && "url" in created.data && created.data.url.includes("/portal/")).toBe(true);
  });

  it("shows the real NDA mode and a Buyers tab", () => {
    const panel = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationNdaPanel.tsx"), "utf8");
    const nav = readFileSync(path.resolve(__dirname, "../src/renderer/elevation-nav.ts"), "utf8");
    const buyers = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationBuyers.tsx"), "utf8");
    expect(panel).toContain('envelope.modeKnown === false ? "Live envelope"');
    expect(panel).toContain("Sent blank");
    expect(nav).toContain('label: "Buyers"');
    expect(buyers).toContain("Create accountant link");
    expect(buyers).toContain("Create buyer link");
    expect(buyers).toContain("The link is not emailed.");
  });
});
