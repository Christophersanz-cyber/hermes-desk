import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runDealBuild, type DealBuilderHost } from "../src/elevation/deal-builder";
import type { ElevationImportPreview } from "../src/shared/elevation";

async function writeFixture(dir: string, name: string, body: string): Promise<string> {
  const filePath = path.join(dir, name);
  await writeFile(filePath, body, "utf8");
  return filePath;
}

describe("deal builder orchestration", () => {
  it("builds a sell-side engagement section by section from synthetic files", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "halo-deal-"));
    const files = [
      { name: "Harborlight_1065.txt", path: await writeFixture(dir, "Harborlight_1065.txt", "Form 1065\nName of partnership: Harborlight Manufacturing LLC\nGross receipts 4200000\nOrdinary business income 510000\n") },
      { name: "Elena_Voss_K-1.txt", path: await writeFixture(dir, "Elena_Voss_K-1.txt", "Schedule K-1 (Form 1065)\nPartner's name: Elena Voss\nPartner's identifying number: 000-00-0000\nOwnership percentage: 60%\nMailing address: 100 Harbor Way, Portland, OR 97201\n") },
      { name: "Harborlight_PL.txt", path: await writeFixture(dir, "Harborlight_PL.txt", "Harborlight Manufacturing LLC\nProfit and Loss\nRevenue 4200000\nCOGS 2100000\nNet income 480000\n") },
    ];
    const uploaded: string[] = [];
    const contacts: string[] = [];
    const notes: string[] = [];
    let checklist: Array<{ title: string; status: string }> = [];
    const host: DealBuilderHost = {
      readFile: async (filePath) => {
        const { readFile } = await import("node:fs/promises");
        return readFile(filePath);
      },
      createEngagement: async (input) => {
        expect(input.name).toMatch(/Harborlight/);
        expect(input.side).toBe("sell");
        return { id: "deal-harborlight", name: input.name };
      },
      uploadDocument: async (_id, input) => { uploaded.push(`${input.folder}:${input.name}`); },
      saveContact: async (_id, contact) => {
        contacts.push(contact.name);
        expect(JSON.stringify(contact)).not.toMatch(/\d{3}-\d{2}-\d{4}/);
      },
      applyWorkbookPreview: async (_id, preview: ElevationImportPreview) => preview.mappings.filter((row) => row.enabled).length,
      saveListing: async () => undefined,
      saveCimDraft: async () => undefined,
      addDealNote: async (_id, note) => { notes.push(note); },
      syncMissingItems: async (_id, items) => { checklist = items; },
    };
    const steps: string[] = [];
    const result = await runDealBuild(host, {
      requestId: "test-build",
      files,
      engagementType: "auto",
      instructions: "Create a sell-side engagement",
    }, {
      onStep: (label) => steps.push(label),
    });
    expect(result.ok, result.ok ? "" : result.message).toBe(true);
    if (!result.ok) return;
    expect(result.summary.engagementName).toMatch(/Harborlight/);
    expect(result.summary.owners[0]?.name).toBe("Elena Voss");
    expect(uploaded.some((row) => row.includes("Tax Returns"))).toBe(true);
    expect(contacts).toContain("Elena Voss");
    expect(notes.join(" ")).toMatch(/SDE|CIM|Sell-side|Harborlight/i);
    expect(checklist.some((row) => row.status === "received")).toBe(true);
    expect(result.summary.missingCount).toBeGreaterThan(0);
    expect(steps.some((step) => /Scan/.test(step))).toBe(true);
    expect(steps).toContain("Create Engagement Record");
    expect(steps).toContain("Audit & Create/Update Missing Items List");
  });
});
