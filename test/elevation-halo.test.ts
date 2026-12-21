import { describe, expect, it } from "vitest";
import {
  buildHaloEngagementContext,
  buildHaloPromptBundle,
  formatEngagementContext,
  haloDraftEmailGuardrail,
  haloRunTriggersEmailSend,
  mergeHaloSkills,
  resolveHaloBrain,
  haloProviderUnavailableMessage,
  builtInHaloSkills,
} from "../src/elevation/halo";
import type { ElevationEngagementDetail } from "../src/shared/elevation";
import type { ModelAvailability } from "../src/shared/models";

const sampleDetail: ElevationEngagementDetail = {
  id: "deal-1",
  name: "Acme HVAC",
  stage: "Diligence",
  value: 2_500_000,
  nextStep: "Collect Q4",
  side: "sell",
  summary: "Regional HVAC platform",
  clientName: "Acme Owner",
  updatedAt: null,
  workspaceId: "ws-1",
  contactPhone: "",
  contactEmail: "owner@example.com",
  closingDate: "2026-03-01",
  closingStatus: "On track",
  milestones: "LOI signed",
};

describe("elevation halo skills", () => {
  it("merges built-ins with local and analysis_active_skills rows", () => {
    const merged = mergeHaloSkills(
      [{ id: "cim-section-draft", enabled: false }],
      [{ id: "financial-extraction", enabled: true, systemPrompt: "Remote prompt" }],
    );
    expect(merged.find((row) => row.id === "financial-extraction")?.systemPrompt).toBe("Remote prompt");
    expect(merged.find((row) => row.id === "cim-section-draft")?.enabled).toBe(false);
    expect(merged.length).toBe(builtInHaloSkills().length);
  });

  it("assembles engagement context for prompts", () => {
    const context = buildHaloEngagementContext({
      detail: sampleDetail,
      checklist: [{ id: "c1", title: "Tax returns", group: "Financial", status: "requested", notes: "" }],
      documents: [{ id: "d1", name: "P&L 2024.pdf", folder: "Financial", mimeType: "application/pdf", byteSize: 1000, version: 1, createdAt: null, storagePath: "" }],
      gates: [{ id: "g1", workflowId: "w1", workflowName: "Sell-side", stageName: "Diligence", gateName: "QoE review", status: "pending", decidedBy: "", note: "", createdAt: null }],
      metrics: [{ periodId: "p1", revenue: 1_200_000, revenueGrowthPct: 5, grossProfit: 400_000, grossMarginPct: 33, ebitda: 250_000, adjustedEbitda: 280_000, sde: 300_000, netIncome: 180_000, dscr: 1.4, debtToEbitda: 2.1, valuationLow: 1_000_000, valuationHigh: 1_500_000 }],
    });
    const text = formatEngagementContext(context);
    expect(text).toContain("Acme HVAC");
    expect(text).toContain("Tax returns");
    expect(text).toContain("P&L 2024.pdf");
    expect(text).toContain("QoE review");
    expect(text).toContain("Adj. EBITDA");
  });

  it("blocks draft-only email guardrail language that implies auto-send", () => {
    expect(haloDraftEmailGuardrail("client-checklist-followup", "Please send the email now via SMTP").ok).toBe(false);
    expect(haloDraftEmailGuardrail("client-checklist-followup", "Draft for your review:\n\nHi team,").ok).toBe(true);
    expect(haloRunTriggersEmailSend()).toBe(false);
  });

  it("resolves provider selection and fallback messaging", () => {
    expect(resolveHaloBrain("claude-code", "ollama")).toBe("claude");
    expect(resolveHaloBrain("default", "chatgpt")).toBe("chatgpt");
    const availability: ModelAvailability = {
      claude: false,
      claudeModels: [],
      chatgpt: false,
      chatgptModels: [],
      grok: false,
      grokModels: [],
      nous: false,
      ollama: false,
      ollamaModels: [],
    };
    expect(haloProviderUnavailableMessage("ollama", "ollama")).toMatch(/Ollama/i);
    expect(buildHaloPromptBundle(mergeHaloSkills([], []), {
      skillId: "sde-ebitda-review",
      context: buildHaloEngagementContext({ detail: sampleDetail }),
    })).toMatchObject({ skillId: "sde-ebitda-review" });
    void availability;
  });
});