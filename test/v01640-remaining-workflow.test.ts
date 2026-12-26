import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchCollaborators, fetchLimitedPartners, postCollaborator, postLimitedPartner } from "../src/elevation/remaining-workflow";
import { parseCollaboratorBoard, parseLimitedPartners } from "../src/shared/remaining-workflow";

type HandlerPayload = {
  dealId: string;
  partners: unknown;
  collaborators: unknown;
  storagePath: string;
  legacyPath: string;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01640-remaining-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/remaining-workflow.ts")) && existsSync(path.join(root, "tests/unit/desktop-remaining-workflow-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "remaining-workflow-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-remaining-workflow-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_REMAINING_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.40 remaining workflow", () => {
  it("parses limited partners and collaborators from the Elevate Web OS handlers", async () => {
    const payload = loadHandlerPayload();
    const partners = parseLimitedPartners(payload.partners);
    const board = parseCollaboratorBoard(payload.collaborators);
    expect(partners?.[0]).toEqual({ email: "partner@examplelp.test", access: "read-only" });
    expect(board?.collaborators[0]?.name).toBe("Casey Nguyen");
    expect(board?.collaborators[0]?.permission).toBe("view");
    expect(payload.storagePath).toContain(`/${payload.dealId}/`);
    expect(payload.legacyPath).not.toContain(`/${payload.dealId}/`);

    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/desktop/partners") && init?.method === "POST") return new Response(JSON.stringify(payload.partners), { status: 200 });
      if (url.includes("/api/desktop/partners")) return new Response(JSON.stringify(payload.partners), { status: 200 });
      if (url.includes("/api/desktop/collaborators")) return new Response(JSON.stringify(payload.collaborators), { status: 200 });
      return new Response("missing", { status: 404 });
    }) as typeof fetch;
    const loadedPartners = await fetchLimitedPartners({ token: "token", fetchImpl, origin: "https://elevate.test" });
    const savedPartner = await postLimitedPartner({ token: "token", body: { action: "add", email: "partner@examplelp.test" }, fetchImpl, origin: "https://elevate.test" });
    const loadedBoard = await fetchCollaborators({ token: "token", dealId: payload.dealId, fetchImpl, origin: "https://elevate.test" });
    const savedBoard = await postCollaborator({ token: "token", body: { action: "save", dealId: payload.dealId }, fetchImpl, origin: "https://elevate.test" });
    expect(loadedPartners.ok && loadedPartners.data[0]?.access).toBe("read-only");
    expect(savedPartner.ok).toBe(true);
    expect(loadedBoard.ok && loadedBoard.data.collaborators[0]?.name).toBe("Casey Nguyen");
    expect(savedBoard.ok).toBe(true);
  });

  it("keeps confirmation copy and does not add client portal appearance controls", () => {
    const partners = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationPartners.tsx"), "utf8");
    const collaborators = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationCollaborators.tsx"), "utf8");
    expect(partners).toContain("Type the email to remove");
    expect(partners).toContain("read-only");
    expect(collaborators).toContain("Type the name to remove");
    expect(collaborators).toContain("view or edit permission");
    expect(partners).not.toContain("Appearance");
    expect(collaborators).not.toContain("Install");
  });
});
