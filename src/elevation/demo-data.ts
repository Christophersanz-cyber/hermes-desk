import type {
  ElevationApprovalGate,
  ElevationAuthStatus,
  ElevationChecklistItem,
  ElevationCimSection,
  ElevationCommandCenter,
  ElevationDataResult,
  ElevationDocument,
  ElevationEngagement,
  ElevationEngagementDetail,
  ElevationHaloRunRequest,
  ElevationHaloRunResult,
  ElevationHaloSkillsSnapshot,
  ElevationKpis,
  ElevationPipelineStage,
  ElevationWorkbookBundle,
} from "../shared/elevation";
import { ELEVATION_SUPABASE_URL_DEFAULT, supabaseProjectRef } from "../shared/elevation";
import { mergeHaloSkills } from "./halo";
import { defaultCimSections } from "./cim";
import { computeAllMetrics, emptyWorkbook, setCellValue } from "./workbook";

export const DEMO_ENGAGEMENT_ID = "demo-acme-hvac";
export const DEMO_WORKSPACE_ID = "demo-ws-1";

export function elevationDemoActive(): boolean {
  return process.env.HERMES_DESK_ELEVATION_DEMO === "1";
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
    ],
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
    { id: "doc-1", name: "T12 Profit and Loss.pdf", folder: "Financial", mimeType: "application/pdf", byteSize: 842_112, version: 1, createdAt: "2026-12-18T19:00:00.000Z", storagePath: "demo/t12.pdf" },
    { id: "doc-2", name: "2024 Tax Return.pdf", folder: "Financial", mimeType: "application/pdf", byteSize: 1_204_880, version: 1, createdAt: "2026-12-17T15:40:00.000Z", storagePath: "demo/tax.pdf" },
    { id: "doc-3", name: "Service contract summary.docx", folder: "Commercial", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", byteSize: 88_040, version: 2, createdAt: "2026-12-16T10:12:00.000Z", storagePath: "demo/contracts.docx" },
  ];
}

export function demoChecklist(): ElevationChecklistItem[] {
  return [
    { id: "c1", title: "Trailing twelve P&L", group: "Financial", status: "uploaded", notes: "Received via client portal" },
    { id: "c2", title: "Federal tax returns (3 years)", group: "Financial", status: "requested", notes: "Waiting on CPA packet" },
    { id: "c3", title: "Equipment fleet list", group: "Operations", status: "approved", notes: "" },
    { id: "c4", title: "Quality of earnings advisor selection", group: "Diligence", status: "waived", notes: "Using prior advisor" },
  ];
}

export function demoApprovalGates(): ElevationApprovalGate[] {
  return [
    { id: "g1", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Diligence", gateName: "QoE scope approval", status: "pending", decidedBy: "", note: "", createdAt: "2026-12-19T12:00:00.000Z" },
    { id: "g2", workflowId: "wf-sell", workflowName: "Sell-side M&A", stageName: "Marketing", gateName: "Teaser release", status: "approved", decidedBy: "advisor@elevationhfc.com", note: "Approved for outreach list A", createdAt: "2026-12-10T09:30:00.000Z" },
  ];
}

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
  if (!cachedCim) cachedCim = defaultCimSections();
  return cachedCim.map((row) => ({ ...row }));
}

export function demoHaloSkills(): ElevationHaloSkillsSnapshot {
  const skills = mergeHaloSkills(null, null);
  return { skills, source: "merged" };
}

export function demoHaloRun(request: ElevationHaloRunRequest): ElevationHaloRunResult {
  void request;
  return {
    ok: true,
    text: `### SDE / EBITDA review (draft)\n\n**Revenue trend:** FY22–FY24 revenue grew from **$4.82M** to **$5.74M** (~9% CAGR).\n\n**Adjusted EBITDA (illustrative):** Reported EBITDA near **$870K** on FY24 revenue; add-backs for normalized owner comp suggest **adjusted EBITDA ~$945K**.\n\n**SDE view:** With owner comp and discretionary add-backs, **SDE is approximately $1.05M**.\n\n**Red flags to confirm:** verify maintenance capex vs growth capex in the fleet schedule; reconcile intercompany rent if any.\n\n*Draft for advisor review only — do not send to buyers without edits.*`,
    provider: "Demo advisor (capture)",
    skillId: request.skillId ?? "sde-ebitda-review",
    draftOnlyEmail: true,
  };
}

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
  documents: () => ok(demoDocuments()),
  checklist: () => ok(demoChecklist()),
  approvalGates: () => ok(demoApprovalGates()),
  workbookLoad: () => ok(buildDemoWorkbook()),
  cimLoad: () => ok(demoCimSections()),
  haloSkills: () => ok(demoHaloSkills()),
  haloRun: demoHaloRun,
};