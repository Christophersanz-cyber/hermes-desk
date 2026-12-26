import type {
  ElevationApprovalGate,
  ElevationAuthStatus,
  ElevationBuyerFaq,
  ElevationChecklistItem,
  ElevationCimSection,
  ElevationClient,
  ElevationClientDashboard,
  ElevationCommandCenter,
  ElevationDataResult,
  ElevationDealPackage,
  ElevationDocument,
  ElevationDocumentReview,
  ElevationEngagement,
  ElevationEngagementDetail,
  ElevationHaloActionResult,
  ElevationHaloRunRequest,
  ElevationHaloRunResult,
  ElevationHaloSkillsSnapshot,
  ElevationInboxItem,
  ElevationKpis,
  ElevationLibraryItem,
  ElevationListingDraft,
  ElevationPipelineStage,
  ElevationPortalAccess,
  ElevationPortalInvitation,
  ElevationPortalState,
  ElevationTemplateUpload,
  ElevationWorkbookBundle,
} from "../shared/elevation";
import {
  CLIENT_LINK_COPY,
  CLIENT_LINK_ORIGIN,
  allowedClientLinkUrl,
  looksLikeEmail,
  type ClientLinkDataResult,
  type ClientLinkRequest,
  type ClientLinkSnapshot,
  type SendPortalEmailRequest,
  type SendPortalEmailResult,
} from "../shared/client-link";
import { REQUEST_FROM_CLIENT_COPY } from "../shared/elevation-portal-copy";
import { generateBuyerFaqAnswers, faqStatus } from "./buyer-faq";
import { dealPackageStatus } from "./deal-package";
import { listingStatus, normalizeListingDraft } from "./listing";
import { parseTemplateCategory } from "./templates";
import { ELEVATION_SUPABASE_URL_DEFAULT, supabaseProjectRef } from "../shared/elevation";
import { mergeHaloSkills } from "./halo";
import { defaultCimSections } from "./cim";
import { applyHaloSpreadToWorkbook, applyImportToWorkbook, computeAllMetrics, emptyWorkbook, setCellValue } from "./workbook";
import { applyImportMapping } from "./workbook-parse";
import { applyWorkbookCells } from "./halo-actions";
import { parseHaloSpreadJson, summarizeHaloSpread, type HaloSpreadPayload } from "../shared/halo-spread";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { MemoryWorkbookPages } from "./web-workbook/memory";
import type { WorkbookLineStatus } from "./web-workbook/types";
import type { ElevationHaloSpreadApplyResult, ElevationImportPreview, ElevationWorkbookCoverExportKind, ElevationWorkbookSourceDocument } from "../shared/elevation";
import { coverExportFileName, writeCoverExport } from "./web-workbook/export";
import { demoSourceDocument } from "./web-workbook/demo-source";
import type {
  WebOsDesktopResult,
  WebOsEnvelope,
  WebOsEnvelopePanel,
  WebOsEnvelopeSend,
  WebOsEnvelopeSendResult,
  WebOsIndustryRow,
  WebOsLibraryItem,
  WebOsQuestionReplyResult,
  WebOsQuestionThread,
  WebOsSopSearch,
} from "../shared/web-os-desktop";
import { WEB_OS_DESKTOP_COPY } from "../shared/web-os-desktop";

export const DEMO_ENGAGEMENT_ID = "demo-acme-hvac";
export const DEMO_WORKSPACE_ID = "demo-ws-1";

export function elevationDemoActive(): boolean {
  return process.env.HERMES_DESK_ELEVATION_DEMO === "1";
}

export function elevationDemoMissingLibrary(): boolean {
  return process.env.HERMES_DESK_ELEVATION_MISSING_LIBRARY === "1";
}

function ok<T>(data: T): ElevationDataResult<T> {
  return { ok: true, data };
}

export function demoAuthStatus(): ElevationAuthStatus {
  return {
    signedIn: true,
    email: "advisor@elevationhfc.com",
    userId: "demo-user",
    mfaRequired: false,
    factorId: null,
    detail: "Connected as Advisor · Row-Level Security Active",
    projectRef: supabaseProjectRef(ELEVATION_SUPABASE_URL_DEFAULT),
    demo: true,
  };
}

function demoEngagements(): ElevationEngagement[] {
  return [
    {
      id: DEMO_ENGAGEMENT_ID,
      name: "Acme HVAC Services",
      stage: "Diligence",
      value: 2_850_000,
      nextStep: "Collect trailing-12 P&L and tax returns",
      side: "sell",
    },
    {
      id: "demo-summit-plumbing",
      name: "Summit Plumbing Group",
      stage: "Marketing",
      value: 1_420_000,
      nextStep: "Finalize buyer teaser",
      side: "sell",
    },
    {
      id: "demo-river-retail",
      name: "River Retail Partners",
      stage: "LOI",
      value: 980_000,
      nextStep: "Negotiate exclusivity window",
      side: "buy",
    },
  ];
}

export function demoEngagementDetail(id = DEMO_ENGAGEMENT_ID): ElevationEngagementDetail | null {
  const row = demoEngagements().find((item) => item.id === id);
  if (!row) return null;
  return {
    ...row,
    summary: "Regional HVAC platform with recurring service contracts, strong technician bench, and room to expand into adjacent counties.",
    clientName: "Acme Owner LLC",
    updatedAt: "2026-12-18T16:20:00.000Z",
    workspaceId: DEMO_WORKSPACE_ID,
    contactPhone: "(555) 214-8820",
    contactEmail: "owner@acmehvac.example",
    closingDate: "2026-04-15",
    closingStatus: "On track",
    milestones: "LOI signed · QoE advisor engaged · Data room open",
  };
}

const demoKpis: ElevationKpis = {
  activeEngagements: 7,
  activeEngagementsNote: "3 in diligence",
  pipelineValue: 8_400_000,
  pipelineOpportunities: 11,
  newPortalUploads: 4,
  awaitingApproval: 2,
};

export function demoCommandCenter(): ElevationCommandCenter {
  return {
    kpis: demoKpis,
    engagements: demoEngagements(),
    uploads: [
      { id: "u1", fileName: "T12_P_and_L.pdf", clientName: "Acme Owner LLC", kind: "Financial", createdAt: "2026-12-20T14:10:00.000Z" },
      { id: "u2", fileName: "Fleet_schedule.xlsx", clientName: "Summit Plumbing Group", kind: "Operations", createdAt: "2026-12-19T11:05:00.000Z" },
      { id: "u3", fileName: "Example_Tax_Return.pdf", clientName: "Acme Owner LLC", kind: "PDF", createdAt: "2026-12-18T09:20:00.000Z" },
    ],
  };
}

function demoClients(): ElevationClient[] {
  return [
    {
      id: "demo-entity-acme",
      name: "Acme HVAC Services",
      company: "Acme HVAC Services",
      email: "owner@acmehvac.example",
      phone: "(555) 214-8820",
      kind: "business",
      businessName: "Acme HVAC Services",
    },
    {
      id: "demo-entity-1",
      name: "Acme Owner LLC",
      company: "Acme HVAC Services",
      email: "owner@acmehvac.example",
      phone: "(555) 214-8820",
      kind: "owner",
      businessName: "Acme HVAC Services",
    },
    {
      id: "demo-entity-summit",
      name: "Summit Plumbing Group",
      company: "Summit Plumbing Group",
      email: "hello@summitplumbing.example",
      phone: "(555) 310-4410",
      kind: "business",
      businessName: "Summit Plumbing Group",
    },
  ];
}

function demoPortalInvitations(): ElevationPortalInvitation[] {
  return [
    {
      id: "demo-invite-client",
      dealId: DEMO_ENGAGEMENT_ID,
      email: "owner@acmehvac.example",
      organization: "Acme Owner LLC",
      contactName: "Acme Owner LLC",
      role: "client",
      tier: "teaser",
      status: "pending",
      expiresAt: "2027-01-21T17:00:00.000Z",
      createdAt: "2026-12-22T11:00:00.000Z",
      consumedAt: null,
    },
    {
      id: "demo-invite-buyer",
      dealId: DEMO_ENGAGEMENT_ID,
      email: "buyer@examplehvac.test",
      organization: "Example Buyer LLC",
      contactName: "Example Buyer LLC",
      role: "buyer",
      tier: "nda",
      status: "pending",
      expiresAt: "2027-01-21T17:00:00.000Z",
      createdAt: "2026-12-22T11:05:00.000Z",
      consumedAt: null,
    },
  ];
}

function demoClientDashboard(clientId: string): ElevationClientDashboard | null {
  const client = demoClients().find((row) => row.id === clientId);
  if (!client) return null;
  const engagementId = client.id === "demo-entity-summit" ? "demo-summit-plumbing" : DEMO_ENGAGEMENT_ID;
  const engagement = demoEngagements().find((row) => row.id === engagementId);
  const questions = demoQuestionThreads
    .filter((row) => row.dealId === engagementId)
    .map((row) => ({
      id: row.id,
      dealId: row.dealId,
      businessName: row.businessName,
      contactName: row.contactName,
      needsReply: row.needsReply,
      updatedAt: row.updatedAt,
      preview: row.messages.at(-1)?.body ?? "",
    }));
  return {
    client,
    engagements: engagement ? [engagement] : [],
    documents: engagementId === DEMO_ENGAGEMENT_ID
      ? demoDocuments().map((row) => ({ ...row, engagementId, engagementName: engagement?.name ?? "Acme HVAC Services" }))
      : [],
    invitations: engagementId === DEMO_ENGAGEMENT_ID ? demoPortalInvitations() : [],
    access: engagementId === DEMO_ENGAGEMENT_ID
      ? demoPortalAccess.map((row) => ({ ...row, engagementId, engagementName: engagement?.name ?? "Acme HVAC Services" }))
      : [],
    questions,
    activity: engagement ? [{
      id: "demo-activity-1",
      kind: "Portal",
      title: "Portal invitation",
      detail: `${client.name} is linked to ${engagement.name}.`,
      createdAt: "2026-12-22T11:00:00.000Z",
      engagementId: engagement.id,
      engagementName: engagement.name,
      source: "activity",
    }] : [],
  };
}

export function demoPipeline(): ElevationPipelineStage[] {
  return [
    { stage: "Marketing", count: 3, value: 3_200_000 },
    { stage: "LOI", count: 2, value: 1_800_000 },
    { stage: "Diligence", count: 2, value: 3_400_000 },
  ];
}

export function demoDocuments(): ElevationDocument[] {
  return [
    { id: "doc-1", name: "T12 Profit and Loss.pdf", folder: "Financials", mimeType: "application/pdf", byteSize: 842_112, version: 1, createdAt: "2026-12-18T19:00:00.000Z", storagePath: "demo/t12.pdf" },
    { id: "doc-2", name: "2024 Tax Return.pdf", folder: "Tax", mimeType: "application/pdf", byteSize: 1_204_880, version: 1, createdAt: "2026-12-17T15:40:00.000Z", storagePath: "demo/tax.pdf" },
    { id: "doc-3", name: "Service contract summary.docx", folder: "Legal", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", byteSize: 88_040, version: 2, createdAt: "2026-12-16T10:12:00.000Z", storagePath: "demo/contracts.docx" },
    { id: "nda-envelope-demo-env-1", name: "Signed NDA demo-env-1.pdf", folder: "NDA", mimeType: "application/pdf", byteSize: 48_120, version: 1, createdAt: "2026-12-21T16:10:00.000Z", storagePath: "webos-envelope:demo-env-1" },
  ];
}

export function demoChecklist(): ElevationChecklistItem[] {
  return [
    { id: "c1", title: "Trailing twelve P&L", group: "Financial", status: "uploaded", notes: "Received via Elevate Web OS" },
    { id: "c2", title: "Federal tax returns (3 years)", group: "Financial", status: "requested", notes: "Waiting on CPA packet" },
    { id: "c3", title: "Equipment fleet list", group: "Operations", status: "approved", notes: "" },
    { id: "c4", title: "Quality of earnings advisor selection", group: "Diligence", status: "waived", notes: "Using prior advisor" },
    { id: "custom-a1b2c3d4", title: "Example buyer NDA", group: "Requested forms", status: "uploaded", notes: `${EXAMPLE_NOTE} · Client returned Example_Buyer_NDA_signed.pdf` },
  ];
}

export function demoApprovalGates(): ElevationApprovalGate[] {
  return [
    { id: "g1", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Diligence", gateName: "QoE scope approval", status: "pending", decidedBy: "", note: "", createdAt: "2026-12-19T12:00:00.000Z" },
    { id: "g2", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Marketing", gateName: "Teaser release", status: "approved", decidedBy: "advisor@elevationhfc.com", note: "Approved for outreach list A", createdAt: "2026-12-10T09:30:00.000Z" },
  ];
}

let demoLiveGates: ElevationApprovalGate[] = demoApprovalGates();

function buildDemoWorkbook(): ElevationWorkbookBundle {
  let wb = emptyWorkbook(DEMO_ENGAGEMENT_ID);
  const [fy22, fy23, fy24] = wb.periods;
  wb = setCellValue(wb, "income", "revenue", fy22!.id, 4_820_000);
  wb = setCellValue(wb, "income", "cogs", fy22!.id, 2_410_000);
  wb = setCellValue(wb, "income", "operating_expenses", fy22!.id, 1_540_000);
  wb = setCellValue(wb, "income", "owner_compensation", fy22!.id, 285_000);
  wb = setCellValue(wb, "income", "revenue", fy23!.id, 5_260_000);
  wb = setCellValue(wb, "income", "cogs", fy23!.id, 2_630_000);
  wb = setCellValue(wb, "income", "operating_expenses", fy23!.id, 1_620_000);
  wb = setCellValue(wb, "income", "owner_compensation", fy23!.id, 310_000);
  wb = setCellValue(wb, "income", "revenue", fy24!.id, 5_740_000);
  wb = setCellValue(wb, "income", "cogs", fy24!.id, 2_870_000);
  wb = setCellValue(wb, "income", "operating_expenses", fy24!.id, 1_690_000);
  wb = setCellValue(wb, "income", "owner_compensation", fy24!.id, 325_000);
  wb = setCellValue(wb, "balance", "total_debt", fy24!.id, 980_000);
  wb = {
    ...wb,
    assumptions: { annualDebtService: 165_000, valuationMultipleLow: 4.5, valuationMultipleHigh: 5.5 },
    syncPending: false,
    updatedAt: "2026-12-20T18:00:00.000Z",
  };
  const metrics = computeAllMetrics(wb).map((row) => ({
    periodId: row.periodId,
    revenue: row.revenue,
    revenueGrowthPct: row.revenueGrowthPct,
    grossProfit: row.grossProfit,
    grossMarginPct: row.grossMarginPct,
    ebitda: row.ebitda,
    adjustedEbitda: row.adjustedEbitda,
    sde: row.sde,
    netIncome: row.netIncome,
    dscr: row.dscr,
    debtToEbitda: row.debtToEbitda,
    valuationLow: row.valuationLow,
    valuationHigh: row.valuationHigh,
  }));
  return {
    workbook: { ...wb, source: "default" as const },
    metrics,
  };
}

let cachedCim: ElevationCimSection[] | null = null;

export function demoCimSections(): ElevationCimSection[] {
  if (!cachedCim) {
    cachedCim = defaultCimSections().map((row, index) => (
      index === 0
        ? { ...row, bodyMarkdown: "Example data. Acme HVAC Services CIM cover for UI capture only." }
        : row
    ));
  }
  return cachedCim.map((row) => ({ ...row }));
}

export function demoHaloSkills(): ElevationHaloSkillsSnapshot {
  const skills = mergeHaloSkills(null, null);
  return { skills, source: "merged" };
}

export function demoHaloRun(request: ElevationHaloRunRequest): ElevationHaloRunResult {
  if (request.skillId === "financial-extraction") {
    const sourceName = request.importPreview?.sourceName ?? "";
    if (/appraisal/i.test(sourceName)) {
      return {
        ok: true,
        text: [
          "This file is an appraisal, not a financial statement. No workbook figures were written.",
          "```halo-spread",
          JSON.stringify({
            rows: [],
            skipped: [],
            documentKind: "non-financial",
            documentType: "Appraisal",
            summary: "Example commercial appraisal for 100 Example Street. Halo recorded the key facts for review and did not write them into the financial workbook.",
            facts: [
              { label: "Property", value: "Example commercial building, 100 Example Street" },
              { label: "Appraised value", value: "$1,250,000" },
              { label: "Effective date", value: "15 November 2026" },
              { label: "Notable findings", value: "Roof replacement noted in 2024. No environmental report was attached." },
            ],
            issues: [
              { label: "Missing environmental report", detail: "The appraisal mentions site conditions but does not attach an environmental assessment." },
              { label: "Workbook", detail: "Keep the appraised value in this review. Do not copy it into the financial workbook." },
            ],
            message: "This document is an appraisal. Halo did not write workbook figures.",
          }),
          "```",
        ].join("\n"),
        provider: "Demo advisor (capture)",
        skillId: "financial-extraction",
        draftOnlyEmail: false,
        brainLabel: "Demo advisor",
        fallbackUsed: false,
        requestedBrain: "Demo advisor",
      };
    }
    return {
      ok: true,
      text: [
        "Halo spread the example document. Review the figures before relying on them.",
        "```halo-spread",
        JSON.stringify({
          rows: [
            { statement: "income", lineKey: "revenue", label: "Revenue", period: "FY2024", value: 5740000, confidence: "high" },
            { statement: "income", lineKey: "cogs", label: "COGS", period: "FY2024", value: 3120000, confidence: "medium", note: "Confirm classification of subcontract labor." },
            { statement: "balance", lineKey: "cash", label: "Cash", period: "FY2024", value: 410000, confidence: "high" },
          ],
          skipped: [{ label: "Miscellaneous other", reason: "No matching workbook line." }],
          documentKind: "financial",
        }),
        "```",
      ].join("\n"),
      provider: "Demo advisor (capture)",
      skillId: "financial-extraction",
      draftOnlyEmail: false,
      brainLabel: "Demo advisor",
      fallbackUsed: false,
      requestedBrain: "Demo advisor",
    };
  }
  return {
    ok: true,
    text: `### SDE / EBITDA review (draft)\n\n**Revenue trend:** FY22–FY24 revenue grew from **$4.82M** to **$5.74M** (~9% CAGR).\n\n**Adjusted EBITDA (illustrative):** Reported EBITDA near **$870K** on FY24 revenue; add-backs for normalized owner comp suggest **adjusted EBITDA ~$945K**.\n\n**SDE view:** With owner comp and discretionary add-backs, **SDE is approximately $1.05M**.\n\n**Red flags to confirm:** verify maintenance capex vs growth capex in the fleet schedule; reconcile intercompany rent if any.\n\n*Draft for advisor review only — do not send to buyers without edits.*`,
    provider: "Demo advisor (capture)",
    skillId: request.skillId ?? "sde-ebitda-review",
    draftOnlyEmail: true,
    brainLabel: "Demo advisor",
    fallbackUsed: false,
    requestedBrain: "Demo advisor",
  };
}

const EXAMPLE_NOTE = "Example data";

const demoBuiltinTemplates: ElevationLibraryItem[] = [
  { id: "builtin:florida-nda", kind: "template", category: "form", title: "Example Florida NDA Blank Form", description: `${EXAMPLE_NOTE} · shipped Web OS blank NDA`, fileName: "Example_Florida_NDA_Blank.pdf", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:deal-workbook", kind: "template", category: "workbook", title: "Example Deal workbook", description: `${EXAMPLE_NOTE} · shipped Web OS workbook`, fileName: "Example_Deal_Workbook.xlsx", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:sde-bridge-blank", kind: "template", category: "workbook", title: "Example SDE/EBITDA bridge blank", description: `${EXAMPLE_NOTE} · shipped Web OS bridge`, fileName: "Example_SDE_EBITDA_Bridge_Blank.xlsx", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:sde-bridge-example", kind: "template", category: "workbook", title: "Example SDE/EBITDA bridge example", description: `${EXAMPLE_NOTE} · shipped Web OS bridge example`, fileName: "Example_SDE_EBITDA_Bridge.xlsx", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:cim-agent", kind: "template", category: "guide", title: "Example CIM agent template", description: `${EXAMPLE_NOTE} · shipped Web OS CIM agent`, fileName: "Example_CIM_Agent.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:buyer-faq-agent", kind: "template", category: "guide", title: "Example Buyer FAQ agent template", description: `${EXAMPLE_NOTE} · shipped Web OS buyer FAQ agent`, fileName: "Example_Buyer_FAQ_Agent.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "builtin:cim-sections", kind: "template", category: "guide", title: "Example CIM template sections 1–8", description: `${EXAMPLE_NOTE} · shipped Web OS CIM sections`, fileName: "Example_CIM_Sections.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
];

let demoTemplates: ElevationLibraryItem[] = [
  { id: "tpl-1", kind: "template", category: "form", title: "Example buyer NDA", description: `${EXAMPLE_NOTE} · blank NDA for a sell-side deal`, fileName: "Example_Buyer_NDA.pdf", updatedAt: "2026-12-20T12:00:00.000Z", source: "workspace" },
  { id: "tpl-2", kind: "template", category: "checklist", title: "Example document checklist", description: `${EXAMPLE_NOTE} · seller document request list`, fileName: "Example_Document_Checklist.md", updatedAt: "2026-12-19T12:00:00.000Z", source: "workspace" },
  { id: "tpl-3", kind: "template", category: "workbook", title: "Example deal workbook", description: `${EXAMPLE_NOTE} · blank P&L and SDE bridge`, fileName: "Example_Deal_Workbook.xlsx", updatedAt: "2026-12-18T12:00:00.000Z", source: "workspace" },
  { id: "tpl-4", kind: "template", category: "guide", title: "Example CIM guide", description: `${EXAMPLE_NOTE} · CIM section spec, not a filled CIM`, fileName: "Example_CIM_Guide.md", updatedAt: "2026-12-17T12:00:00.000Z", source: "workspace" },
  { id: "tpl-5", kind: "template", category: "form", title: "Example seller questionnaire", description: `${EXAMPLE_NOTE} · blank seller intake form`, fileName: "Example_Seller_Questionnaire.pdf", updatedAt: "2026-12-16T12:00:00.000Z", source: "workspace" },
  { id: "tpl-6", kind: "template", category: "checklist", title: "Example closing checklist", description: `${EXAMPLE_NOTE} · closing document list`, fileName: "Example_Closing_Checklist.md", updatedAt: "2026-12-15T12:00:00.000Z", source: "workspace" },
];

const demoSopHits = [
  { citation: "Example SOP 50 10 8.1 · Section A", sectionId: "A", heading: "Example eligibility", excerpt: `${EXAMPLE_NOTE} · invented SOP excerpt for capture. Live SOP text is loaded from Elevate Web OS at runtime.` },
  { citation: "Example SOP 50 10 8.1 · Section B", sectionId: "B", heading: "Example equity injection", excerpt: `${EXAMPLE_NOTE} · invented equity-injection excerpt. No live SOP language is stored in this repository.` },
];

const demoResources: WebOsLibraryItem[] = [
  { id: "demo-resource-sop", kind: "resource", category: "sop", title: "Example SOP resource", description: `${EXAMPLE_NOTE} · shipped SOP excerpts`, fileName: "Example_SOP.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "demo-resource-valuation", kind: "resource", category: "valuation", title: "Example valuation notes", description: `${EXAMPLE_NOTE} · shipped valuation notes`, fileName: "Example_Valuation.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "demo-resource-industry", kind: "resource", category: "industry", title: "Example industry notes", description: `${EXAMPLE_NOTE} · shipped industry notes`, fileName: "Example_Industry.md", updatedAt: "2026-12-20T12:00:00.000Z", source: "builtin" },
  { id: "demo-resource-workspace", kind: "resource", category: "note", title: "Example workspace note", description: `${EXAMPLE_NOTE} · advisor resource`, fileName: "Example_Workspace_Note.md", updatedAt: "2026-12-19T12:00:00.000Z", source: "workspace" },
];

const demoIndustryRows: WebOsIndustryRow[] = [
  { industry: "Example HVAC services", naics: "000001", sdeMultipleLow: 2.1, sdeMultipleHigh: 3.4, sdeCostPct: 42, ebitdaPct: 30, netIncomePct: 18, costStructure: "SDE 42% of sales · EBITDA 30% · Net income 18%", notes: `${EXAMPLE_NOTE} · invented benchmark notes`, edition: EXAMPLE_NOTE },
  { industry: "Example plumbing contractors", naics: "000002", sdeMultipleLow: 2.0, sdeMultipleHigh: 3.2, sdeCostPct: 45, ebitdaPct: 28, netIncomePct: 16, costStructure: "SDE 45% of sales · EBITDA 28% · Net income 16%", notes: `${EXAMPLE_NOTE} · invented benchmark notes`, edition: EXAMPLE_NOTE },
  { industry: "Example specialty retail", naics: "000003", sdeMultipleLow: 1.8, sdeMultipleHigh: 2.9, sdeCostPct: 38, ebitdaPct: 22, netIncomePct: 12, costStructure: "SDE 38% of sales · EBITDA 22% · Net income 12%", notes: `${EXAMPLE_NOTE} · invented benchmark notes`, edition: EXAMPLE_NOTE },
];

let demoEnvelopes: WebOsEnvelope[] = [
  {
    envelopeId: "demo-env-1",
    status: "partial",
    dealId: "demo-acme-hvac",
    sendBlank: false,
    modeKnown: true,
    prefillFields: { effectiveDate: "2026-12-21", partyName: "Example Buyer LLC", partyLocation: "Example City, FL", title: "Managing Member" },
    signers: [
      { signerId: "s1", slot: 1, name: "Example Buyer LLC", email: "buyer@examplehvac.test", title: "Managing Member", role: "Buyer", status: "signed", signedAt: "2026-12-21T16:10:00.000Z", sentAt: "2026-12-21T15:00:00.000Z", viewedAt: "2026-12-21T15:40:00.000Z", accessId: "demo-access-nda-1", portalUrl: "https://elevate-web-os.vercel.app/portal/example-demo-token?nda=1" },
      { signerId: "s2", slot: 2, name: "Acme Owner LLC", email: "owner@acmehvac.example", title: "", role: "Client", status: "viewed", signedAt: null, sentAt: "2026-12-21T16:12:00.000Z", viewedAt: "2026-12-21T16:20:00.000Z", accessId: null, portalUrl: "https://elevate-web-os.vercel.app/portal/example-demo-token-2?nda=1" },
    ],
    createdAt: "2026-12-21T15:00:00.000Z",
    updatedAt: "2026-12-21T16:20:00.000Z",
  },
];

let demoListing: ElevationListingDraft = {
  listing_headline: "Example HVAC platform with recurring service contracts",
  business_description: "Example data only. Regional HVAC company used to show listing field counts. Figures here are labels, not a live deal.",
  reason_for_selling: "Owner retirement",
  facilities_copy: "",
  support_training: "",
  asking_price: "$2,850,000",
};

let demoFaqAnswers: Record<string, string> = {};
let demoDealDocs: ElevationDocument[] = demoDocuments();
let demoDocumentReviews: ElevationDocumentReview[] = [];
let demoDealChecklist: ElevationChecklistItem[] = demoChecklist();
let demoNote = "";
let demoWorkbookCache: ElevationWorkbookBundle | null = null;
let demoWorkbookUndo: ElevationWorkbookBundle | null = null;
let demoWorkbookPages: MemoryWorkbookPages | null = null;

function demoPages(): MemoryWorkbookPages {
  if (!demoWorkbookPages) {
    demoWorkbookPages = MemoryWorkbookPages.invented(DEMO_ENGAGEMENT_ID, "Acme HVAC Services", "Acme Owner LLC", DEMO_WORKSPACE_ID);
  }
  return demoWorkbookPages;
}

function withDemoPages(bundle: ElevationWorkbookBundle): ElevationWorkbookBundle {
  const pages = demoPages().load();
  return {
    ...bundle,
    pages,
    workbook: { ...bundle.workbook, locked: pages.lock.locked },
  };
}

const DEMO_CLIENT_LINK_URL = `${CLIENT_LINK_ORIGIN}/portal/demo-acme-hvac-upload`;

let demoPortalAccess: ElevationPortalAccess[] = [
  {
    id: "demo-access-1",
    email: "owner@acmehvac.example",
    organization: "Acme Owner LLC",
    contactName: "Acme Owner LLC",
    tier: "client",
    role: "owner",
    revoked: false,
    ndaSignedAt: "2026-12-01T00:00:00.000Z",
  },
];

function demoClientLinkMode(): string {
  return (process.env.HERMES_DESK_CLIENT_LINK_DEMO ?? "none").trim().toLowerCase();
}

function demoDraft(email: string, url: string) {
  return {
    to: email,
    subject: "Acme HVAC Services document upload",
    body: `Please use this link to upload documents for Acme HVAC Services:\n${url}\n\nAnyone with this link can open the documents on this deal.`,
  };
}

function demoLinkSnapshot(email = "owner@acmehvac.example"): ClientLinkSnapshot {
  if (!demoClientLinkState) return { link: null, draft: null };
  const status = demoClientLinkState.status;
  return {
    link: { url: DEMO_CLIENT_LINK_URL, email: demoClientLinkState.email || email, expiresAt: demoClientLinkState.expiresAt, status },
    draft: demoDraft(demoClientLinkState.email || email, DEMO_CLIENT_LINK_URL),
  };
}

let demoClientLinkReady = false;
let demoHiddenUnshownLink = false;
let demoClientLinkState: { email: string; expiresAt: string; status: "active" | "expired" | "revoked" } | null = null;

function ensureDemoClientLinkState(): void {
  if (demoClientLinkReady) return;
  demoClientLinkReady = true;
  const mode = demoClientLinkMode();
  demoHiddenUnshownLink = mode === "exists";
  if (mode === "active") demoClientLinkState = { email: "owner@acmehvac.example", expiresAt: "2027-01-21T17:00:00.000Z", status: "active" };
  else if (mode === "expired") demoClientLinkState = { email: "owner@acmehvac.example", expiresAt: "2026-12-01T17:00:00.000Z", status: "expired" };
  else if (mode === "revoked") demoClientLinkState = { email: "owner@acmehvac.example", expiresAt: "2026-12-15T17:00:00.000Z", status: "revoked" };
  else demoClientLinkState = null;
}

export function resetDemoClientLinkForTests(): void {
  demoClientLinkReady = false;
  demoHiddenUnshownLink = false;
  demoClientLinkState = null;
}

function missingLibrary<T>(): ElevationDataResult<T> {
  return {
    ok: false,
    code: "missing-table",
    message: "Supabase table \"library_items\" is missing or not in the API schema yet. Your session is still valid; check the project schema or try again after a deploy.",
    retryable: true,
  };
}

function demoFigures(): ElevationBuyerFaq {
  return {
    businessName: "Acme HVAC Services",
    revenue: "$5,740,000",
    netIncome: "",
    grossSde: "$1,050,000",
    answers: { ...demoFaqAnswers },
  };
}

const demoQuestionThreads: WebOsQuestionThread[] = [
  {
    id: "demo-q-acme",
    dealId: DEMO_ENGAGEMENT_ID,
    businessName: "Acme HVAC Services",
    contactName: "Acme Owner LLC",
    clientEmail: "owner@acmehvac.example",
    needsReply: true,
    updatedAt: "2026-12-21T16:40:00.000Z",
    messages: [
      {
        id: "demo-q-acme-1",
        role: "client",
        body: "Can you confirm the working-capital peg before we send the LOI?",
        createdAt: "2026-12-21T16:40:00.000Z",
        authorName: "Acme Owner LLC",
      },
    ],
  },
];

export const elevationDemo = {
  authStatus: demoAuthStatus,
  commandCenter: () => ok(demoCommandCenter()),
  engagements: (search = "") => {
    const q = search.trim().toLowerCase();
    const rows = demoEngagements().filter((row) => !q || `${row.name} ${row.stage}`.toLowerCase().includes(q));
    return ok(rows);
  },
  engagement: (id: string) => ok(demoEngagementDetail(id)),
  pipeline: () => ok(demoPipeline()),
  inbox: (): ElevationDataResult<ElevationInboxItem[]> => ok([
    {
      id: "demo-inbox-upload",
      title: "Trailing-12 P&L uploaded",
      subtitle: "Acme HVAC Services · Elevate Web OS",
      createdAt: "2026-12-21T15:10:00.000Z",
      status: "New",
      source: "client_upload",
      engagementId: DEMO_ENGAGEMENT_ID,
      engagementName: "Acme HVAC Services",
    },
    {
      id: "invite:demo-invite-client",
      title: "Elevate Web OS client invitation pending",
      subtitle: "Acme HVAC Services · Acme Owner LLC · owner@acmehvac.example · client",
      createdAt: "2026-12-22T11:00:00.000Z",
      status: "pending",
      source: "invitation",
      engagementId: DEMO_ENGAGEMENT_ID,
      engagementName: "Acme HVAC Services",
    },
    {
      id: "invite:demo-invite-buyer",
      title: "Elevate Web OS buyer invitation pending",
      subtitle: "Acme HVAC Services · Example Buyer LLC · buyer@examplehvac.test · buyer",
      createdAt: "2026-12-22T11:05:00.000Z",
      status: "pending",
      source: "invitation",
      engagementId: DEMO_ENGAGEMENT_ID,
      engagementName: "Acme HVAC Services",
    },
  ]),
  clients: () => ok(demoClients()),
  clientDashboard: (clientId: string) => {
    const dashboard = demoClientDashboard(clientId);
    return dashboard ? ok(dashboard) : ok(null);
  },
  listQuestions: (dealId?: string): ElevationDataResult<WebOsQuestionThread[]> => {
    const rows = demoQuestionThreads
      .filter((row) => !dealId || row.dealId === dealId)
      .map((row) => ({ ...row, messages: row.messages.map((message) => ({ ...message })) }));
    return ok(rows);
  },
  replyQuestion: (dealId: string, reply: string): ElevationDataResult<WebOsQuestionReplyResult> => {
    const text = reply.trim();
    if (!text) return { ok: false, code: "error", message: "Write a reply before sending.", retryable: false };
    const thread = demoQuestionThreads.find((row) => row.dealId === dealId);
    if (!thread) return { ok: false, code: "error", message: "No client question thread for this deal.", retryable: false };
    thread.messages = [
      ...thread.messages,
      {
        id: `demo-q-reply-${Date.now().toString(16).slice(-6)}`,
        role: "advisor",
        body: text,
        createdAt: new Date().toISOString(),
        authorName: "Advisor",
      },
    ];
    thread.needsReply = false;
    thread.updatedAt = new Date().toISOString();
    return ok({ thread: { ...thread, messages: thread.messages.map((message) => ({ ...message })) }, emailed: true });
  },
  documents: () => ok(demoDealDocs.map((row) => ({ ...row }))),
  documentReviews: (engagementId: string) => ok(demoDocumentReviews.filter((row) => row.engagementId === engagementId).map((row) => ({ ...row, facts: [...row.facts], issues: [...row.issues] }))),
  saveDocumentReview: (review: ElevationDocumentReview) => {
    demoDocumentReviews = [review, ...demoDocumentReviews.filter((row) => row.id !== review.id && !(row.engagementId === review.engagementId && row.documentName === review.documentName))];
    return ok(review);
  },
  portalState: (): ElevationDataResult<ElevationPortalState> => ok({
    liveUrl: CLIENT_LINK_ORIGIN,
    access: demoPortalAccess.map((row) => ({ ...row })),
    invitationsPending: 2,
    invitations: demoPortalInvitations(),
  }),
  setPortalAccess: (accessId: string, revoked: boolean): ElevationDataResult<ElevationPortalAccess[]> => {
    demoPortalAccess = demoPortalAccess.map((row) => row.id === accessId ? { ...row, revoked } : row);
    return ok(demoPortalAccess.map((row) => ({ ...row })));
  },
  clientLink: (input: ClientLinkRequest): ClientLinkDataResult => {
    ensureDemoClientLinkState();
    const mode = demoClientLinkMode();
    if (mode === "error") {
      return { ok: false, code: "error", websiteCode: "error", message: CLIENT_LINK_COPY.generic, retryable: true };
    }
    if (mode === "missing") {
      return { ok: false, code: "error", websiteCode: null, message: CLIENT_LINK_COPY.missing, retryable: true };
    }
    if (demoHiddenUnshownLink && input.action !== "replace") {
      return { ok: false, code: "error", websiteCode: "exists", message: CLIENT_LINK_COPY.exists, retryable: false };
    }
    if (input.action === "get") return { ok: true, data: demoLinkSnapshot() };
    const email = (input.email ?? "").trim();
    if (!looksLikeEmail(email)) return { ok: false, code: "error", websiteCode: "invalid", message: CLIENT_LINK_COPY.badEmail, retryable: false };
    if (input.action === "create" && demoClientLinkState?.status === "active") {
      return { ok: false, code: "error", websiteCode: "exists", message: CLIENT_LINK_COPY.exists, retryable: false };
    }
    demoHiddenUnshownLink = false;
    demoClientLinkState = { email, expiresAt: "2027-01-21T17:00:00.000Z", status: "active" };
    if (!allowedClientLinkUrl(DEMO_CLIENT_LINK_URL)) {
      return { ok: false, code: "error", websiteCode: null, message: CLIENT_LINK_COPY.unsafeUrl, retryable: false };
    }
    return { ok: true, data: demoLinkSnapshot(email) };
  },
  sendPortalEmail: (input: SendPortalEmailRequest): SendPortalEmailResult => {
    ensureDemoClientLinkState();
    const email = (input.email ?? "").trim();
    if (!looksLikeEmail(email)) {
      return { ok: false, code: "error", websiteCode: "invalid", message: CLIENT_LINK_COPY.badRecipient, retryable: false };
    }
    if (!demoClientLinkState || demoClientLinkState.status !== "active") {
      demoHiddenUnshownLink = false;
      demoClientLinkState = { email, expiresAt: "2027-01-21T17:00:00.000Z", status: "active" };
    }
    return {
      ok: true,
      to: email,
      url: DEMO_CLIENT_LINK_URL,
      messageId: `demo-${input.kind}-${Date.now()}`,
    };
  },
  checklist: () => ok(demoDealChecklist.map((row) => ({ ...row }))),
  approvalGates: () => ok(demoLiveGates.map((row) => ({ ...row }))),
  decideGate: (workflowId: string, gateId: string, decision: "approved" | "rejected", note: string): ElevationDataResult<ElevationApprovalGate[]> => {
    demoLiveGates = demoLiveGates.map((row) => row.workflowId === workflowId && row.id === gateId
      ? { ...row, status: decision, decidedBy: "advisor@elevationhfc.com", note: note.trim() }
      : row);
    return ok(demoLiveGates.map((row) => ({ ...row })));
  },
  sellerIntake: (engagementId: string) => ok(engagementId === DEMO_ENGAGEMENT_ID || engagementId === "demo-acme-hvac"
    ? {
      submittedAt: "2026-12-22T14:00:00.000Z",
      source: "client-intake" as const,
      answers: [
        { label: "Company", value: "Acme HVAC Services" },
        { label: "Contact", value: "Acme Owner LLC" },
        { label: "Industry", value: "HVAC services" },
        { label: "Location", value: "Example City, FL" },
        { label: "Looking for", value: "Sell the business" },
        { label: "Revenue", value: "$5.74M" },
      ],
      detail: "Company: Acme HVAC Services. Contact: Acme Owner LLC. Industry: HVAC services. Location: Example City, FL. Looking for: Sell the business. Revenue: $5.74M. Client intake interview.",
    }
    : { submittedAt: null, source: "none" as const, answers: [], detail: "" }),
  workbookLoad: () => {
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookSetLock: (locked: boolean): ElevationDataResult<ElevationWorkbookBundle> => {
    demoPages().setLock(locked, "Avery Lang", "demo-user");
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookUpdateLine: (
    lineId: string,
    patch: { amountCents?: number | null; textValue?: string | null; status?: WorkbookLineStatus | null },
  ): ElevationDataResult<ElevationWorkbookBundle> => {
    try {
      demoPages().updateLine(lineId, patch, "Avery Lang", "demo-user");
    } catch (error) {
      return { ok: false, code: "error", message: error instanceof Error ? error.message : "Could not save the workbook line.", retryable: false };
    }
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookSetCompanyIncluded: (companyId: string, included: boolean): ElevationDataResult<ElevationWorkbookBundle> => {
    try {
      demoPages().setIncluded(companyId, included, "Avery Lang", "demo-user");
    } catch (error) {
      return { ok: false, code: "error", message: error instanceof Error ? error.message : "Could not update the company.", retryable: false };
    }
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookAssignFile: (fileId: string, companyId: string): ElevationDataResult<ElevationWorkbookBundle> => {
    try {
      demoPages().assignFile(fileId, companyId, "Avery Lang", "demo-user");
    } catch (error) {
      return { ok: false, code: "error", message: error instanceof Error ? error.message : "Could not assign the file.", retryable: false };
    }
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookCreateCompany: (name: string, code: string, kind: string): ElevationDataResult<ElevationWorkbookBundle> => {
    try {
      demoPages().createCompany(name, code, kind, "Avery Lang", "demo-user");
    } catch (error) {
      return { ok: false, code: "error", message: error instanceof Error ? error.message : "Could not create the company.", retryable: false };
    }
    if (!demoWorkbookCache) demoWorkbookCache = buildDemoWorkbook();
    demoWorkbookCache = withDemoPages(demoWorkbookCache);
    return ok(demoWorkbookCache);
  },
  workbookApplyImport: (preview: ElevationImportPreview): ElevationDataResult<ElevationWorkbookBundle> => {
    if (demoPages().load().lock.locked) return { ok: false, code: "error", message: "This page is locked. Turn on editing to change amounts, statuses, file assignments, or company switches.", retryable: false };
    const bundle = demoWorkbookCache ?? buildDemoWorkbook();
    demoWorkbookUndo = bundle;
    const mapped = applyImportMapping(preview, preview.mappings);
    const workbook = applyImportToWorkbook(bundle.workbook, preview.periodLabels, mapped);
    demoPages().applyImportedWorkbook(workbook, "Avery Lang", "demo-user");
    demoWorkbookCache = withDemoPages({ workbook: { ...workbook, source: "cache", syncPending: false }, metrics: computeAllMetrics(workbook) });
    return ok(demoWorkbookCache);
  },
  workbookApplyHaloSpread: (payload: HaloSpreadPayload, brain = "Demo advisor"): ElevationDataResult<ElevationHaloSpreadApplyResult> => {
    const parsed = parseHaloSpreadJson(JSON.stringify(payload));
    if (!parsed.ok) return { ok: false, code: "error", message: parsed.message, retryable: false };
    const bundle = demoWorkbookCache ?? buildDemoWorkbook();
    if (!parsed.payload.rows.length || parsed.payload.documentKind === "non-financial") {
      return ok({ bundle: withDemoPages(bundle), summary: { ...summarizeHaloSpread(parsed.payload, brain), appliedCount: 0 } });
    }
    if (demoPages().load().lock.locked) return { ok: false, code: "error", message: "This page is locked. Turn on editing to change amounts, statuses, file assignments, or company switches.", retryable: false };
    demoWorkbookUndo = bundle;
    const workbook = applyHaloSpreadToWorkbook(bundle.workbook, parsed.payload.rows.filter((row) => row.confidence !== "low"));
    demoPages().applyImportedWorkbook(workbook, "Avery Lang", "demo-user");
    demoWorkbookCache = withDemoPages({ workbook: { ...workbook, source: "cache", syncPending: false }, metrics: computeAllMetrics(workbook) });
    return ok({ bundle: demoWorkbookCache, summary: summarizeHaloSpread(parsed.payload, brain) });
  },
  workbookUndoImport: (): ElevationDataResult<ElevationWorkbookBundle> => {
    if (!demoWorkbookUndo) return { ok: false, code: "error", message: "There is no workbook import to undo.", retryable: false };
    if (demoWorkbookUndo.pages) demoPages().replace(demoWorkbookUndo.pages);
    demoWorkbookCache = withDemoPages(demoWorkbookUndo);
    demoWorkbookUndo = null;
    return ok(demoWorkbookCache);
  },
  workbookChooseImportCompany: (): ElevationDataResult<ElevationWorkbookBundle> => {
    const bundle = demoWorkbookCache ?? buildDemoWorkbook();
    return ok(bundle);
  },
  workbookCoverExport: async (kind: ElevationWorkbookCoverExportKind): Promise<ElevationDataResult<{ folder: string; filePath: string }>> => {
    const pages = demoPages().load();
    const folder = path.join("/tmp", "elevation-demo-exports");
    await mkdir(folder, { recursive: true });
    const filePath = path.join(folder, coverExportFileName(kind, pages.businessName));
    await writeCoverExport(pages, kind, filePath);
    return ok({ folder, filePath });
  },
  workbookSourceDocument: (documentId: string): ElevationDataResult<ElevationWorkbookSourceDocument> => {
    const stored = demoSourceDocument();
    if (documentId !== stored.id) return { ok: false, code: "error", message: "The original document could not be opened.", retryable: false };
    return ok({
      documentId: stored.id,
      name: stored.name,
      mimeType: stored.mimeType,
      bytesBase64: stored.bytes.toString("base64"),
    });
  },
  cimLoad: () => ok(demoCimSections()),
  haloSkills: () => ok(demoHaloSkills()),
  haloRun: demoHaloRun,
  templates: (search = "", category = "all") => {
    if (elevationDemoMissingLibrary()) return missingLibrary<ElevationLibraryItem[]>();
    const q = search.trim().toLowerCase();
    const rows = [...demoBuiltinTemplates, ...demoTemplates].filter((row) => {
      if (category && category !== "all" && row.category !== category) return false;
      if (!q) return true;
      return `${row.title} ${row.description} ${row.fileName}`.toLowerCase().includes(q);
    });
    return ok(rows);
  },
  webOsLibrary: (search = "", category = "all"): ElevationDataResult<WebOsLibraryItem[]> => {
    if (elevationDemoMissingLibrary()) return missingLibrary<WebOsLibraryItem[]>();
    const q = search.trim().toLowerCase();
    const rows = demoResources.filter((row) => {
      if (category && category !== "all" && row.category !== category) return false;
      if (!q) return true;
      return `${row.title} ${row.description} ${row.fileName}`.toLowerCase().includes(q);
    });
    return ok(rows);
  },
  downloadWebOsLibraryFile: (input: { id?: string; name?: string }): ElevationDataResult<{ folder: string; file: string }> => {
    const fileName = input.name || `${input.id || "template"}.pdf`;
    return ok({ folder: "C:\\Elevation HFC\\Deals\\Forms and Templates", file: `C:\\Elevation HFC\\Deals\\Forms and Templates\\${fileName}` });
  },
  searchSop: (query: string): ElevationDataResult<WebOsSopSearch> => {
    const q = query.trim().toLowerCase();
    const hits = demoSopHits.filter((hit) => !q || `${hit.citation} ${hit.heading} ${hit.excerpt}`.toLowerCase().includes(q));
    return ok({
      query,
      summary: q ? (hits[0]?.excerpt || `${EXAMPLE_NOTE} · no matching invented SOP excerpt.`) : `${EXAMPLE_NOTE} · SOP excerpts load when Knowledge opens.`,
      hits,
    });
  },
  searchIndustry: (query: string): ElevationDataResult<WebOsIndustryRow[]> => {
    const q = query.trim().toLowerCase();
    return ok(demoIndustryRows.filter((row) => !q || `${row.industry} ${row.naics}`.toLowerCase().includes(q)));
  },
  listNdaEnvelopes: (dealId: string): ElevationDataResult<WebOsEnvelopePanel> => {
    return ok({
      envelopes: demoEnvelopes.filter((row) => row.dealId === dealId || dealId === "demo-acme-hvac").map((row) => ({ ...row, signers: row.signers.map((signer) => ({ ...signer })) })),
      legacySignedAccesses: dealId === "demo-acme-hvac" || dealId === DEMO_ENGAGEMENT_ID
        ? [{ accessId: "demo-legacy-nda-1", signerName: "Example Prior Signer", signerEmail: "prior@examplehvac.test", signedAt: "2026-11-02T12:00:00.000Z" }]
        : [],
    });
  },
  sendNdaEnvelope: (input: WebOsEnvelopeSend): WebOsDesktopResult<WebOsEnvelopeSendResult> => {
    if (!looksLikeEmail(input.signer.email) || !input.signer.name.trim()) {
      return { ok: false, code: "error", message: "Enter a signer name and email.", retryable: false };
    }
    const envelopeId = input.envelopeId || `demo-env-${Date.now().toString(16).slice(-6)}`;
    const existing = demoEnvelopes.find((row) => row.envelopeId === envelopeId);
    const signer = {
      signerId: `s-${Date.now().toString(16).slice(-6)}`,
      slot: (existing?.signers.length ?? 0) + 1,
      name: input.signer.name.trim(),
      email: input.signer.email.trim(),
      title: input.signer.title?.trim() || "",
      role: input.signer.role?.trim() || "Counterparty",
      status: "sent" as const,
      signedAt: null,
      sentAt: new Date().toISOString(),
      viewedAt: null,
      accessId: null,
      portalUrl: "https://elevate-web-os.vercel.app/portal/example-demo-token?nda=1",
    };
    if (existing) {
      existing.signers = [...existing.signers, signer];
      existing.updatedAt = new Date().toISOString();
    } else {
      demoEnvelopes = [{
        envelopeId,
        status: "sent",
        dealId: input.dealId,
        sendBlank: input.sendBlank,
        modeKnown: true,
        prefillFields: {
          effectiveDate: input.prefillFields?.effectiveDate ?? "",
          partyName: input.prefillFields?.partyName ?? "",
          partyLocation: input.prefillFields?.partyLocation ?? "",
          title: input.prefillFields?.title ?? "",
        },
        signers: [signer],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }, ...demoEnvelopes];
    }
    return {
      ok: true,
      data: {
        to: input.signer.email.trim(),
        url: `https://elevate-web-os.vercel.app/nda/${encodeURIComponent(envelopeId)}`,
        sent: input.intent === "send",
        envelope: demoEnvelopes.find((row) => row.envelopeId === envelopeId) ?? null,
      },
    };
  },
  downloadNdaFile: (fileName: string): ElevationDataResult<{ folder: string; file: string }> => {
    void WEB_OS_DESKTOP_COPY;
    return ok({ folder: "C:\\Elevation HFC\\Deals\\NDA", file: `C:\\Elevation HFC\\Deals\\NDA\\${fileName}` });
  },
  removeTemplate: (itemId: string, confirmTitle: string) => {
    if (elevationDemoMissingLibrary()) return missingLibrary<true>();
    if (itemId.startsWith("builtin:") || itemId.startsWith("shipped:")) {
      return { ok: false as const, code: "error" as const, message: "Built-in templates stay in the library.", retryable: false };
    }
    const item = demoTemplates.find((row) => row.id === itemId);
    if (!item) return { ok: false as const, code: "error" as const, message: "Template not found.", retryable: false };
    if (confirmTitle.trim() !== item.title.trim()) {
      return { ok: false as const, code: "error" as const, message: "Type the exact template title to confirm removal.", retryable: false };
    }
    demoTemplates = demoTemplates.filter((row) => row.id !== itemId);
    return ok(true as const);
  },
  uploadTemplates: (input: ElevationTemplateUpload) => {
    if (elevationDemoMissingLibrary()) return missingLibrary<ElevationLibraryItem[]>();
    const item: ElevationLibraryItem = {
      id: `tpl-${Date.now()}`,
      kind: "template",
      category: parseTemplateCategory(input.category),
      title: input.title.trim() || "Example uploaded template",
      description: `${EXAMPLE_NOTE} · ${input.description.trim() || "Uploaded from this laptop"}`,
      fileName: `${(input.title.trim() || "example-template").replace(/\s+/g, "_")}.pdf`,
      updatedAt: new Date().toISOString(),
    };
    demoTemplates = [item, ...demoTemplates];
    return ok([item]);
  },
  addTemplateToDeal: (itemId: string, dealId: string) => {
    if (elevationDemoMissingLibrary()) return missingLibrary<ElevationDocument>();
    const item = [...demoBuiltinTemplates, ...demoTemplates].find((row) => row.id === itemId);
    if (!item) return { ok: false as const, code: "error" as const, message: "Template not found.", retryable: false };
    const document: ElevationDocument = {
      id: `doc-${Date.now()}`,
      name: item.fileName,
      folder: "Templates",
      mimeType: "application/pdf",
      byteSize: 12_000,
      version: 1,
      createdAt: new Date().toISOString(),
      storagePath: `demo/${dealId}/${item.fileName}`,
    };
    demoDealDocs = [document, ...demoDealDocs];
    return ok(document);
  },
  requestTemplate: (itemId: string, dealId: string, note: string) => {
    if (elevationDemoMissingLibrary()) return missingLibrary<{ checklistTitle: string; document: ElevationDocument; portalNote: string }>();
    const copied = elevationDemo.addTemplateToDeal(itemId, dealId);
    if (!copied.ok) return copied;
    const item = [...demoBuiltinTemplates, ...demoTemplates].find((row) => row.id === itemId);
    const title = item?.title ?? "Requested form";
    const open = demoDealChecklist.find((row) => row.title === title && row.group === "Requested forms" && row.status === "requested");
    if (open) return { ok: false as const, code: "error" as const, message: "This form is already requested on that deal.", retryable: false };
    demoDealChecklist = [...demoDealChecklist, {
      id: `custom-${Date.now().toString(16).slice(-8)}`,
      title,
      group: "Requested forms",
      status: "requested",
      notes: [note, `Blank form: ${copied.data.name}`, EXAMPLE_NOTE].filter(Boolean).join(" · "),
    }];
    return ok({
      checklistTitle: title,
      document: copied.data,
      portalNote: REQUEST_FROM_CLIENT_COPY,
      requestId: demoDealChecklist[demoDealChecklist.length - 1]!.id,
    });
  },
  dealPackage: (): ElevationDataResult<ElevationDealPackage> => {
    const faq = demoFigures();
    const status = dealPackageStatus({ listing: demoListing, cim: demoCimSections(), faq: demoFaqAnswers });
    return ok({
      listing: { ...demoListing },
      faq,
      listingStatus: listingStatus(demoListing),
      cimStatus: status.cim,
      faqStatus: faqStatus(demoFaqAnswers),
    });
  },
  saveListing: (draft: ElevationListingDraft) => {
    demoListing = normalizeListingDraft(draft);
    return ok({ ...demoListing });
  },
  generateFaq: () => {
    const figures = demoFigures();
    demoFaqAnswers = generateBuyerFaqAnswers(figures);
    return ok({ ...figures, answers: { ...demoFaqAnswers } });
  },
  saveFaq: (answers: Record<string, string>) => {
    demoFaqAnswers = { ...answers };
    const figures = demoFigures();
    return ok({ ...figures, answers: { ...demoFaqAnswers } });
  },
  applyHaloAction: (action: { type?: string; note?: string; label?: string; amount?: number; periodId?: string; engagementId?: string; cells?: unknown }): ElevationDataResult<ElevationHaloActionResult> => {
    if (action.type === "add_deal_note") {
      demoNote = String(action.note ?? "").trim();
      if (!demoNote) return { ok: false, code: "error", message: "Deal note was empty, so nothing was saved.", retryable: false };
      return ok({ saved: true, message: `Deal note saved only in this demo session on this laptop. ${EXAMPLE_NOTE}.` });
    }
    if (action.type === "update_workbook_note") {
      const bundle = demoWorkbookCache ?? buildDemoWorkbook();
      demoWorkbookCache = { ...bundle, workbook: { ...bundle.workbook, advisorNote: String(action.note ?? "") } };
      return ok({ saved: true, message: `Workbook note saved only in this demo session on this laptop. ${EXAMPLE_NOTE}.` });
    }
    if (action.type === "add_workbook_adjustment") {
      const bundle = demoWorkbookCache ?? buildDemoWorkbook();
      const periodId = action.periodId || bundle.workbook.periods[0]?.id || "fy";
      const addBacks = [...bundle.workbook.addBacks, { id: `adj-${Date.now()}`, label: String(action.label ?? "Adjustment"), values: { [periodId]: Number(action.amount ?? 0) } }];
      demoWorkbookCache = { ...bundle, workbook: { ...bundle.workbook, addBacks } };
      return ok({ saved: true, message: `Workbook adjustment saved only in this demo session on this laptop. ${EXAMPLE_NOTE}.` });
    }
    if (action.type === "set_workbook_cells") {
      const bundle = demoWorkbookCache ?? buildDemoWorkbook();
      const cells = Array.isArray((action as { cells?: unknown }).cells)
        ? (action as { cells: Array<{ statement: string; lineKey: string; periodId: string; value: number | null; label?: string }> }).cells
        : [];
      const workbook = applyWorkbookCells(bundle.workbook, cells);
      demoWorkbookCache = { workbook: { ...workbook, source: "cache" }, metrics: computeAllMetrics(workbook) };
      return ok({ saved: true, message: `Workbook cells saved only in this demo session on this laptop. ${EXAMPLE_NOTE}.` });
    }
    return { ok: false, code: "error", message: "That Halo action is not saved by this demo.", retryable: false };
  },
};