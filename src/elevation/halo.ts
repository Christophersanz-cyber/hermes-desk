import type {
  ElevationApprovalGate,
  ElevationChecklistItem,
  ElevationCimSection,
  ElevationDocument,
  ElevationEngagementDetail,
  ElevationHaloEngine,
  ElevationHaloSkillId,
  ElevationImportPreview,
  ElevationPeriodMetrics,
} from "../shared/elevation";
import type { BrainId } from "../shared/brain";

export type { ElevationHaloSkillId };

export type ElevationHaloSkill = {
  id: ElevationHaloSkillId;
  name: string;
  description: string;
  enabled: boolean;
  systemPrompt: string;
  userPromptTemplate: string;
  draftOnlyEmail: boolean;
};

export type ElevationHaloSkillRow = {
  id: ElevationHaloSkillId;
  enabled: boolean;
  systemPrompt?: string;
  userPromptTemplate?: string;
};

export type ElevationHaloEngagementContext = {
  businessName: string;
  clientName: string;
  stage: string;
  closingDate: string | null;
  closingStatus: string;
  dealValue: string;
  summary: string;
  workbookKpis: string;
  openChecklistItems: string[];
  pendingApprovalGates: string[];
  documentTitles: string[];
  importHint?: string;
  cimSectionTitle?: string;
  workbookLines?: string;
  checklistItems?: string[];
  documents?: string[];
  cimSections?: string[];
  haloSkills?: string[];
};

export type ElevationHaloRunInput = {
  skillId?: ElevationHaloSkillId;
  customPrompt?: string;
  context: ElevationHaloEngagementContext;
};

export type ElevationHaloPromptBundle = {
  system: string;
  user: string;
  draftOnlyEmail: boolean;
  skillId: ElevationHaloSkillId | "custom";
};

const BUILTIN_HALO_SKILLS: ElevationHaloSkill[] = [
  {
    id: "financial-extraction",
    name: "Financial Extraction & Normalization",
    description: "Map extracted PDF, CSV, Excel, scan, or photo text into P&L, balance sheet, and add-back suggestions. Hold uncertain OCR or handwritten figures.",
    enabled: true,
    draftOnlyEmail: false,
    systemPrompt:
      "You are Halo, Elevation HFC's advisor for sell-side M&A. Normalize messy financial extracts into structured line items. Never invent numbers; label uncertain mappings and suggest review steps. When spreading a financial document, return a fenced halo-spread JSON block with rows that include statement, lineKey, label, period, value, confidence (high|medium|low), and optional note. When the file is an appraisal or other non-financial document, do not write workbook figures; return empty rows, documentKind non-financial, a useful summary, facts, and issues to review. If a financial or unknown document cannot be mapped, return empty rows with documentKind financial or unknown and say what needs review. Do not mark that unread file as non-financial.",
    userPromptTemplate:
      "Using the engagement context below, map imported labels into income, balance, cashflow, debt, and sde/add-back lines. Preserve detected periods. Return a fenced halo-spread JSON payload. If the document is non-financial, summarize the key facts and issues instead of mapping workbook rows. If a financial or unknown document cannot be mapped, return empty rows with documentKind financial or unknown and explain the review needed. Do not treat that unread file as non-financial. If the extract came from OCR or handwriting, keep uncertain figures at low confidence and do not invent amounts.\n\nContext:\n{{context}}",
  },
  {
    id: "sde-ebitda-review",
    name: "SDE & Adjusted EBITDA Review",
    description: "Review margins, add-backs, DSCR, leverage, and flag anomalies across workbook periods.",
    enabled: true,
    draftOnlyEmail: false,
    systemPrompt:
      "You are Halo, Elevation HFC's financial advisor. Review SDE, adjusted EBITDA, coverage, and leverage. Flag anomalies with concise bullets and suggested follow-up questions.",
    userPromptTemplate:
      "Review the workbook KPIs and engagement context. Comment on margin trends, add-backs, DSCR, debt/EBITDA, and valuation range if present. Flag anything that looks inconsistent or incomplete.\n\nContext:\n{{context}}",
  },
  {
    id: "cim-section-draft",
    name: "CIM Section Drafting",
    description: "Draft or polish a CIM section using live workbook metrics and deal metadata.",
    enabled: true,
    draftOnlyEmail: false,
    systemPrompt:
      "You are Halo, Elevation HFC's CIM writer. Produce polished Markdown suitable for a Confidential Information Memorandum section. Use only facts from context; mark placeholders where data is missing.",
    userPromptTemplate:
      "Draft or improve the CIM section named in context (cimSectionTitle). Tie in workbook KPIs where relevant. Output Markdown only.\n\nContext:\n{{context}}",
  },
  {
    id: "client-checklist-followup",
    name: "Client Checklist Follow-Up Draft",
    description: "Draft a polite client email listing missing or requested checklist items. Draft only — never send.",
    enabled: true,
    draftOnlyEmail: true,
    systemPrompt:
      "You are Halo, Elevation HFC's client communications advisor. Output email drafts only. Never instruct the user to auto-send; never include SMTP, API send, or mailto execution steps.",
    userPromptTemplate:
      "Draft a short, professional follow-up email to the client listing open checklist items from context. Use bullet lists for missing items. End with a courteous sign-off placeholder. Label the output as a draft for review.\n\nContext:\n{{context}}",
  },
  {
    id: "deal-readiness-red-flags",
    name: "Deal Readiness & Red Flags",
    description: "Audit checklist gaps, pending approval gates, closing dates, and missing documents.",
    enabled: true,
    draftOnlyEmail: false,
    systemPrompt:
      "You are Halo, Elevation HFC's deal readiness auditor. Summarize blockers, red flags, and near-term priorities without deleting or changing any engagement data.",
    userPromptTemplate:
      "Assess deal readiness from context: checklist gaps, approval gates, closing timeline, and document coverage. Return a prioritized Markdown checklist for the advisor.\n\nContext:\n{{context}}",
  },
];

export function builtInHaloSkills(): ElevationHaloSkill[] {
  return BUILTIN_HALO_SKILLS.map((row) => ({ ...row }));
}

function customHaloSkill(row: ElevationHaloSkillRow): ElevationHaloSkill {
  const name = row.id.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
  return {
    id: row.id,
    name,
    description: "Custom Halo skill saved in this workspace.",
    enabled: row.enabled !== false,
    draftOnlyEmail: false,
    systemPrompt: row.systemPrompt?.trim() || "You are Halo, Elevation HFC's sell-side M&A advisor. Follow the custom skill instructions and use only the structured engagement context.",
    userPromptTemplate: row.userPromptTemplate?.trim() || "Follow this custom skill using the engagement context.\n\nContext:\n{{context}}",
  };
}

function applySkillRow(current: ElevationHaloSkill, row: ElevationHaloSkillRow): ElevationHaloSkill {
  return {
    ...current,
    enabled: row.enabled,
    systemPrompt: row.systemPrompt?.trim() || current.systemPrompt,
    userPromptTemplate: row.userPromptTemplate?.trim() || current.userPromptTemplate,
  };
}

export function mergeHaloSkills(
  overrides: ElevationHaloSkillRow[] | null | undefined,
  remoteRows: ElevationHaloSkillRow[] | null | undefined,
): ElevationHaloSkill[] {
  const byId = new Map<string, ElevationHaloSkill>();
  for (const base of builtInHaloSkills()) byId.set(base.id, { ...base });
  for (const row of remoteRows ?? []) {
    if (!row.id?.trim()) continue;
    const current = byId.get(row.id);
    byId.set(row.id, current ? applySkillRow(current, row) : customHaloSkill(row));
  }
  for (const row of overrides ?? []) {
    if (!row.id?.trim()) continue;
    const current = byId.get(row.id);
    byId.set(row.id, current ? applySkillRow(current, row) : customHaloSkill(row));
  }
  return [...byId.values()];
}

export function formatEngagementContext(context: ElevationHaloEngagementContext): string {
  const lines = [
    `Business: ${context.businessName}`,
    `Client: ${context.clientName || "—"}`,
    `Stage: ${context.stage}`,
    `Closing: ${context.closingDate ?? "Not set"} (${context.closingStatus})`,
    `Deal value: ${context.dealValue}`,
    `Summary: ${context.summary || "—"}`,
    `Workbook KPIs:\n${context.workbookKpis || "No workbook metrics loaded."}`,
    `Open checklist items: ${context.openChecklistItems.length ? context.openChecklistItems.join("; ") : "None"}`,
    `Pending approval gates: ${context.pendingApprovalGates.length ? context.pendingApprovalGates.join("; ") : "None"}`,
    `Documents: ${context.documentTitles.length ? context.documentTitles.join("; ") : "None listed"}`,
  ];
  if (context.importHint) lines.push(`Import hint: ${context.importHint}`);
  if (context.cimSectionTitle) lines.push(`CIM section focus: ${context.cimSectionTitle}`);
  if (context.workbookLines) lines.push(`Workbook lines and values:\n${context.workbookLines}`);
  if (context.checklistItems?.length) lines.push(`Checklist: ${context.checklistItems.join("; ")}`);
  if (context.documents?.length) lines.push(`Document list: ${context.documents.join("; ")}`);
  if (context.cimSections?.length) lines.push(`CIM sections: ${context.cimSections.join("; ")}`);
  if (context.haloSkills?.length) lines.push(`Halo skills: ${context.haloSkills.join("; ")}`);
  return lines.join("\n");
}

export function buildHaloPromptBundle(
  skills: ElevationHaloSkill[],
  input: ElevationHaloRunInput,
): ElevationHaloPromptBundle | { ok: false; message: string } {
  const contextText = formatEngagementContext(input.context);
  if (input.skillId) {
    const skill = skills.find((row) => row.id === input.skillId);
    if (!skill) return { ok: false, message: "That Halo skill is not available." };
    if (!skill.enabled) return { ok: false, message: `Enable "${skill.name}" in Settings → Workspaces → Elevation HFC.` };
    const user = skill.userPromptTemplate.replaceAll("{{context}}", contextText);
    const extra = input.customPrompt?.trim();
    return {
      system: skill.systemPrompt,
      user: extra ? `${user}\n\nAdditional advisor instruction:\n${extra}` : user,
      draftOnlyEmail: skill.draftOnlyEmail,
      skillId: skill.id,
    };
  }
  const custom = input.customPrompt?.trim();
  if (!custom) return { ok: false, message: "Pick a Halo skill or enter an advisor prompt." };
  return {
    system: "You are Halo, Elevation HFC's sell-side M&A advisor inside Elevate OS. Use only the structured engagement context provided. Never request or use external paid API keys.",
    user: `${custom}\n\nContext:\n${contextText}`,
    draftOnlyEmail: false,
    skillId: "custom",
  };
}

export function assembleHaloPrompt(bundle: ElevationHaloPromptBundle): string {
  return `System:\n${bundle.system}\n\nUser:\n${bundle.user}`;
}

export const HALO_EMAIL_SEND_PATTERNS = [
  /\bsend\s+(the\s+)?email\b/i,
  /\bmailto:/i,
  /\bsmtp\b/i,
  /\bauto[- ]?send\b/i,
  /\bposted\s+to\s+outlook\b/i,
];

export function haloDraftEmailGuardrail(skillId: ElevationHaloSkillId | "custom", text: string): { ok: true } | { ok: false; message: string } {
  if (skillId !== "client-checklist-followup") return { ok: true };
  for (const pattern of HALO_EMAIL_SEND_PATTERNS) {
    if (pattern.test(text)) {
      return {
        ok: false,
        message: "Halo blocked language that looks like an automatic email send. This skill is draft-only — copy the draft and send from your mail client after review.",
      };
    }
  }
  return { ok: true };
}

/** Halo advisor runs are prompt-only; no mail connector is invoked (draft emails stay in the UI). */
export function haloRunTriggersEmailSend(): boolean {
  return false;
}

export function resolveHaloBrain(engine: ElevationHaloEngine, deskBrain: string): BrainId {
  if (engine === "claude-code") return "claude";
  if (engine === "codex") return "chatgpt";
  if (engine === "ollama") return "ollama";
  if (deskBrain === "chatgpt") return "chatgpt";
  if (deskBrain === "ollama") return "ollama";
  return "claude";
}

export function haloEngineLabel(engine: ElevationHaloEngine): string {
  if (engine === "default") return "Follow Elevate OS default";
  if (engine === "claude-code") return "Claude Code";
  if (engine === "codex") return "Codex";
  return "Ollama";
}

export function haloProviderUnavailableMessage(engine: ElevationHaloEngine, brain: BrainId): string {
  const setting = engine === "default"
    ? "Settings → Elevate OS → choose Claude Code, Codex, or Ollama as your default brain, and sign in or start Ollama."
    : `Settings → Workspaces → Elevation HFC → Halo engine (${haloEngineLabel(engine)}), then Elevate OS settings to sign in to ${brain === "chatgpt" ? "Codex" : brain === "ollama" ? "Ollama" : "Claude Code"}.`;
  if (brain === "ollama") return `Ollama is not running or has no models. Open ${setting}`;
  if (brain === "chatgpt") return `Codex is not available on this laptop. Open ${setting}`;
  return `Claude Code is not available on this laptop. Open ${setting}`;
}

export type BuildHaloContextInput = {
  detail: ElevationEngagementDetail;
  checklist?: ElevationChecklistItem[];
  documents?: ElevationDocument[];
  gates?: ElevationApprovalGate[];
  metrics?: ElevationPeriodMetrics[];
  importPreview?: ElevationImportPreview | null;
  cimSection?: ElevationCimSection | null;
  workbook?: { periods: Array<{ id: string; label: string }>; cells: unknown; addBacks: unknown } | null;
  cimSections?: ElevationCimSection[];
  haloSkills?: Array<{ id: string; name: string; enabled: boolean }>;
};

export function buildHaloEngagementContext(input: BuildHaloContextInput): ElevationHaloEngagementContext {
  const { detail, checklist = [], documents = [], gates = [], metrics = [], importPreview, cimSection, workbook, cimSections = [], haloSkills = [] } = input;
  const openChecklist = checklist
    .filter((row) => row.status === "requested" || row.status === "uploaded")
    .map((row) => `${row.title} (${row.status})`);
  const pendingGates = gates
    .filter((row) => !row.status || /pending|await/i.test(row.status))
    .map((row) => `${row.workflowName}: ${row.gateName}`);
  const kpiLines = metrics.slice(0, 6).map((row) => {
    const parts = [
      row.revenue !== null ? `Rev ${row.revenue}` : null,
      row.adjustedEbitda !== null ? `Adj. EBITDA ${row.adjustedEbitda}` : null,
      row.sde !== null ? `SDE ${row.sde}` : null,
      row.dscr !== null ? `DSCR ${row.dscr?.toFixed(2)}` : null,
    ].filter(Boolean);
    return `${row.periodId}: ${parts.join(", ") || "metrics pending"}`;
  });
  let importHint: string | undefined;
  if (importPreview) {
    importHint = importPreview.pdfStatus === "ocr"
      ? `Scanned file "${importPreview.sourceName}" was read with OCR${importPreview.ocrConfidence != null ? ` at ${Math.round(importPreview.ocrConfidence * 100)}% confidence` : ""}. ${importPreview.reviewNote ?? ""}`.trim()
      : importPreview.pdfStatus === "needs_ocr"
        ? `File "${importPreview.sourceName}" is still unclear after OCR. Hold uncertain figures.`
        : `Import preview from ${importPreview.sourceName} (${importPreview.sourceKind}).`;
  }
  return {
    businessName: detail.name,
    clientName: detail.clientName,
    stage: detail.stage,
    closingDate: detail.closingDate,
    closingStatus: detail.closingStatus,
    dealValue: detail.value !== null && Number.isFinite(detail.value) ? String(detail.value) : "—",
    summary: detail.summary,
    workbookKpis: kpiLines.join("\n"),
    openChecklistItems: openChecklist,
    pendingApprovalGates: pendingGates,
    documentTitles: documents.map((row) => row.name).slice(0, 40),
    importHint,
    cimSectionTitle: cimSection?.title,
    workbookLines: workbook
      ? JSON.stringify({ periods: workbook.periods, cells: workbook.cells, addBacks: workbook.addBacks }).slice(0, 12_000)
      : metrics.length
        ? kpiLines.join("\n")
        : "",
    checklistItems: checklist.map((row) => `${row.title} (${row.status})`),
    documents: documents.map((row) => row.name),
    cimSections: cimSections.map((row) => `${row.title} (${row.status})`),
    haloSkills: haloSkills.filter((row) => row.enabled).map((row) => row.name),
  };
}

export function haloBrainDisplayName(brain: string): string {
  if (brain === "chatgpt" || /codex|chatgpt/i.test(brain)) return "Codex";
  if (brain === "ollama" || /ollama/i.test(brain)) return "Ollama";
  if (brain === "claude" || /claude/i.test(brain)) return "Claude Code";
  return brain.trim() || "Elevate OS default";
}

export function haloFallbackUsed(requestedBrain: string, provider: string): boolean {
  const requested = haloBrainDisplayName(requestedBrain).toLowerCase();
  const actual = provider.toLowerCase();
  if (!actual) return false;
  if (requested.includes("claude") && /claude/.test(actual)) return false;
  if (requested.includes("codex") && /(codex|chatgpt|gpt)/.test(actual)) return false;
  if (requested.includes("ollama") && /ollama/.test(actual)) return false;
  return haloBrainDisplayName(provider).toLowerCase() !== requested;
}

/** Advisor question plus deal labels used to query Elevate Web OS SOP, industry, and library titles. */
export function haloWebOsKnowledgeQuery(input: {
  customPrompt?: string;
  skillId?: string;
  businessName?: string;
  summary?: string;
}): string {
  return [input.customPrompt, input.skillId, input.businessName, input.summary].filter(Boolean).join(" ").trim();
}