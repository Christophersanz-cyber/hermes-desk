import { describe, expect, it } from "vitest";
import { applyChecklistPatch, buildChecklist, emptyFilings, parseFilings } from "../src/elevation/checklist";

describe("elevation checklist", () => {
  it("marks waived and uploaded statuses from filings", () => {
    const filings = parseFilings(JSON.stringify({ filed: { doc_pl: ["P&L_2024.pdf"] }, waived: { "bor-debt-sched": "Not applicable" } }));
    const rows = buildChecklist({ filings, approved: {}, overrides: { items: [] }, documentNames: [] });
    expect(rows.find((row) => row.id === "doc_pl")?.status).toBe("uploaded");
    expect(rows.find((row) => row.id === "bor-debt-sched")?.status).toBe("waived");
  });

  it("applies status patches for advisor updates", () => {
    const base = emptyFilings();
    const approved = applyChecklistPatch(base, {}, "doc_pl", "approved", "Reviewed");
    expect(approved.approved.doc_pl).toBe("Reviewed");
    const waived = applyChecklistPatch(approved.filings, approved.approved, "doc_tax_returns", "waived", "Client exempt");
    expect(waived.filings.waived.doc_tax_returns).toBe("Client exempt");
  });
});