import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchManagedDocuments, postManagedDocument } from "../src/elevation/document-manage";
import { parseManagedDocumentList, parseManagedDocumentResult } from "../src/shared/document-manage";

type HandlerPayload = {
  listed: unknown;
  renamed: unknown;
  moved: unknown;
  dealId: string;
  documentId: string;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01635-document-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/documents.ts")) && existsSync(path.join(root, "tests/unit/desktop-documents-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "data-room-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-documents-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_DOCUMENT_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.35 desktop data room against Elevate Web OS handlers", () => {
  it("parses filed, renamed, and moved documents from the website handlers", async () => {
    const payload = loadHandlerPayload();
    const listed = parseManagedDocumentList(payload.listed);
    expect(listed?.some((row) => row.folder === "Tax" && row.name.includes("tax return"))).toBe(true);
    expect(parseManagedDocumentResult(payload.renamed)?.name).toBe("Acme HVAC 2024 P&L.txt");
    expect(parseManagedDocumentResult(payload.moved)?.folder).toBe("Outreach");

    const listedAgain = await fetchManagedDocuments({
      token: "test-token",
      dealId: payload.dealId,
      fetchImpl: async () => new Response(JSON.stringify(payload.listed), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(listedAgain.ok && listedAgain.data[0]?.folder).toBe("Tax");

    const renamed = await postManagedDocument({
      token: "test-token",
      body: { action: "rename", documentId: payload.documentId, name: "Acme HVAC 2024 P&L.txt" },
      fetchImpl: async () => new Response(JSON.stringify(payload.renamed), { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect(renamed.ok && "name" in renamed.data ? renamed.data.name : "").toBe("Acme HVAC 2024 P&L.txt");
  });

  it("keeps rename, move, delete, and template removal on the desktop screens", () => {
    const room = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationDataRoom.tsx"), "utf8");
    const docs = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationEngagementRoom.tsx"), "utf8");
    const templates = readFileSync(path.resolve(__dirname, "../src/renderer/components/ElevationFormsTemplates.tsx"), "utf8");
    expect(room).toContain("Rename");
    expect(room).toContain("Delete document");
    expect(room).toContain("Upload");
    expect(room).not.toContain("Upload from a laptop");
    expect(docs).toContain("DocumentManageButtons");
    expect(templates).toContain("Remove template");
    expect(templates).toContain("Type {removeTitle}");
  });
});
