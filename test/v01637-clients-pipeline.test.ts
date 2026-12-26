import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchClientGroups, fetchDealOwnership, fetchRelationships, saveDealOwnershipRemote } from "../src/elevation/clients-pipeline";
import { clientGroups } from "../src/shared/client-groups";
import { parseClientGroups, parseOwnership, parseRelationships } from "../src/shared/clients-pipeline";

type HandlerPayload = {
  saved: unknown;
  ownership: unknown;
  relationships: unknown;
  groups: unknown;
  dealId: string;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01637-clients-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/clients-pipeline.ts")) && existsSync(path.join(root, "tests/unit/desktop-clients-pipeline-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "clients-pipeline-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-clients-pipeline-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_CLIENTS_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.37 clients, pipeline, and intake", () => {
  it("parses ownership, relationships, and client groups from the web handlers", async () => {
    const payload = loadHandlerPayload();
    const ownership = parseOwnership(payload.ownership);
    const relationships = parseRelationships(payload.relationships);
    const groups = parseClientGroups(payload.groups);
    expect(ownership?.rows.map((row) => row.name)).toEqual(["Jordan Hale", "Morgan Hale"]);
    expect(ownership?.total).toBe(100);
    expect(relationships?.[0]?.businessName).toBe("Acme HVAC Services");
    expect(groups?.stillNeeded[0]?.dealId).toBe(payload.dealId);

    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/desktop/ownership") && !url.includes("dealId")) return Response.json(payload.saved);
      if (url.includes("/api/desktop/ownership")) return Response.json(payload.ownership);
      if (url.includes("/api/desktop/relationships")) return Response.json(payload.relationships);
      return Response.json(payload.groups);
    }) as typeof fetch;
    const loaded = await fetchDealOwnership({ token: "token", dealId: payload.dealId, fetchImpl, origin: "https://elevate.test" });
    const saved = await saveDealOwnershipRemote({ token: "token", dealId: payload.dealId, rows: ownership?.rows ?? [], fetchImpl, origin: "https://elevate.test" });
    const people = await fetchRelationships({ token: "token", fetchImpl, origin: "https://elevate.test" });
    const pipeline = await fetchClientGroups({ token: "token", fetchImpl, origin: "https://elevate.test" });
    expect(loaded.ok && loaded.data[0]?.guarantor).toBe(true);
    expect(saved.ok && saved.data).toHaveLength(2);
    expect(people.ok && people.data[0]?.people.length).toBeGreaterThan(0);
    expect(pipeline.ok && pipeline.data.groups.length).toBeGreaterThan(0);
  });

  it("groups clients that share an email and keeps a draft from looking submitted", () => {
    const groups = clientGroups([
      { id: "c1", name: "Jordan Hale", company: "Acme HVAC Services", email: "jordan@acmehvac.example", phone: "" },
      { id: "c2", name: "Jordan Hale", company: "Acme HVAC Holdings", email: "Jordan@acmehvac.example", phone: "" },
      { id: "c3", name: "Riley Chen", company: "Summit Plumbing Group", email: "", phone: "" },
    ]);
    expect(groups.find((group) => group.email === "jordan@acmehvac.example")?.clients).toHaveLength(2);
    const loader = readFileSync(path.resolve(__dirname, "../src/elevation/data-deal-room.ts"), "utf8");
    const view = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    expect(loader).toContain('source: "intake-draft", answers: draft');
    expect(loader).toContain('submittedAt: null, source: "intake-draft"');
    expect(view).toContain("Draft, not submitted.");
    expect(view).toContain("Seller intake draft");
  });

  it("shows the business dashboard, client groups, relationships, ownership, and stage columns", () => {
    const workspace = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationWorkspace.tsx"), "utf8");
    const nav = readFileSync(path.resolve(__dirname, "../src/renderer/elevation-nav.ts"), "utf8");
    expect(workspace).toContain("Still needed");
    expect(workspace).toContain("Client groups");
    expect(workspace).toContain("Engagements by stage");
    expect(workspace).toContain("new Notification");
    expect(nav).toContain('label: "Relationships"');
    expect(nav).toContain('label: "Ownership"');
  });
});
