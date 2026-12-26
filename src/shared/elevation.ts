export const ELEVATION_SUPABASE_URL_DEFAULT = "https://rqlvfntrijwxxhufzffi.supabase.co";
export const ELEVATION_CLIENT_PORTAL_URL = "https://elevate-os-rose.vercel.app";
export const ELEVATION_LOCAL_FOLDER_DEFAULT = "C:\\Elevation HFC\\Deals";

export type ElevationHaloEngine = "default" | "claude-code" | "codex" | "ollama";

export type ElevationHaloBuiltinSkillId =
  | "financial-extraction"
  | "sde-ebitda-review"
  | "cim-section-draft"
  | "client-checklist-followup"
  | "deal-readiness-red-flags";

export type ElevationHaloSkillId = ElevationHaloBuiltinSkillId | (string & {});

export type ElevationHaloSkillView = {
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

export type ElevationHaloAttachment = {
  name: string;
  path: string;
  bytes?: number;
};

export type ElevationHaloStep = {
  id: string;
  label: string;
  detail?: string;
  at: string;
};

export type ElevationHaloStreamPayload = {
  requestId: string;
  text: string;
  thinking?: string;
  steps?: ElevationHaloStep[];
  startedAt?: string;
  finishedAt?: string;
};

export type ElevationHaloRunProgress = {
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
  onStep?: (label: string, detail?: string) => void;
  onStarted?: (startedAt: string) => void;
  onFinished?: (finishedAt: string) => void;
};

export type ElevationHaloConversationTurn = {
  role: "user" | "assistant";
  text: string;
};

export type ElevationHaloRunRequest = {
  requestId: string;
  skillId?: ElevationHaloSkillId;
  customPrompt?: string;
  cimSectionId?: string;
  importPreview?: ElevationImportPreview;
  attachments?: ElevationHaloAttachment[];
  conversationHistory?: ElevationHaloConversationTurn[];
  workspaceSnapshot?: unknown;
};

export type ElevationHaloRunResult =
  | {
    ok: true;
    text: string;
    provider: string;
    skillId: ElevationHaloSkillId | "custom";
    draftOnlyEmail: boolean;
    brainLabel?: string;
    fallbackUsed?: boolean;
    requestedBrain?: string;
  }
  | { ok: false; message: string };

export type ElevationHaloSkillsSnapshot = {
  skills: ElevationHaloSkillView[];
  source: "merged" | "local" | "remote";
};

export type ElevationWorkspaceConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  localWorkingFolder: string;
  haloEngine: ElevationHaloEngine;
};

export type ElevationAuthStatus = {
  signedIn: boolean;
  email: string | null;
  userId: string | null;
  mfaRequired: boolean;
  factorId: string | null;
  detail: string;
  projectRef: string;
  workspaceError?: string | null;
  demo?: boolean;
};

export type ElevationDataOk<T> = { ok: true; data: T };
export type ElevationDataErr = {
  ok: false;
  code: "signed-out" | "offline" | "missing-table" | "error";
  message: string;
  retryable: boolean;
};
export type ElevationDataResult<T> = ElevationDataOk<T> | ElevationDataErr;

export type ElevationKpis = {
  activeEngagements: number;
  activeEngagementsNote: string;
  pipelineValue: number;
  pipelineOpportunities: number;
  newPortalUploads: number;
  awaitingApproval: number;
};

export type ElevationEngagement = {
  id: string;
  name: string;
  stage: string;
  value: number | null;
  nextStep: string;
  side: string;
  archived?: boolean;
  archivedAt?: string | null;
};

export type ElevationEngagementDetail = ElevationEngagement & {
  summary: string;
  clientName: string;
  updatedAt: string | null;
  workspaceId: string;
  contactPhone: string;
  contactEmail: string;
  closingDate: string | null;
  closingStatus: string;
  milestones: string;
};

export type ElevationEngagementListView = "active" | "archived" | "all";

export type ElevationChecklistStatus = "requested" | "uploaded" | "approved" | "waived";

export type ElevationDocument = {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  byteSize: number;
  version: number;
  createdAt: string | null;
  storagePath: string;
};

export type ElevationDocumentReviewFact = {
  label: string;
  value: string;
};

export type ElevationDocumentReviewIssue = {
  label: string;
  detail: string;
};

export type ElevationDocumentReview = {
  id: string;
  engagementId: string;
  documentId: string | null;
  documentName: string;
  folder: string;
  documentType: string;
  summary: string;
  facts: ElevationDocumentReviewFact[];
  issues: ElevationDocumentReviewIssue[];
  brain: string;
  createdAt: string;
};

export type ElevationImportFileResult = {
  sourceName: string;
  kind: "financial" | "non-financial" | "needs-review";
  review?: ElevationDocumentReview;
  appliedCount?: number;
  periods?: string[];
  brain?: string;
};

export type ElevationContact = {
  id: string;
  entityId: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  notes: string;
};

export type ElevationChecklistItem = {
  id: string;
  title: string;
  group: string;
  status: ElevationChecklistStatus;
  notes: string;
};

export type ElevationClosingPatch = {
  closingDate?: string | null;
  closingStatus?: string;
  milestones?: string;
};

export type ElevationLibraryItem = {
  id: string;
  kind: string;
  category: string;
  title: string;
  description: string;
  fileName: string;
  updatedAt: string | null;
  source?: "builtin" | "workspace" | "supabase";
};

export type ElevationListingDraft = {
  listing_headline: string;
  business_description: string;
  reason_for_selling: string;
  facilities_copy: string;
  support_training: string;
  asking_price: string;
};

export type ElevationBuyerFaq = {
  businessName: string;
  revenue: string;
  netIncome: string;
  grossSde: string;
  answers: Record<string, string>;
};

export type ElevationDealPackage = {
  listing: ElevationListingDraft;
  faq: ElevationBuyerFaq;
  listingStatus: "empty" | "started" | "complete";
  cimStatus: "empty" | "started" | "complete";
  faqStatus: "empty" | "started" | "complete";
};

export type ElevationTemplateUpload = {
  title: string;
  description: string;
  category: string;
};

export type ElevationHaloActionResult = {
  saved: boolean;
  message: string;
};

export type ElevationAuditAdminState = {
  admin: boolean;
  locked: boolean;
};

export type ElevationAuditEntry = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  createdAt: string | null;
  engagementId: string | null;
  engagementName: string;
  source: "activity" | "portal" | "workbook" | "agent";
  steps?: Array<{ id: string; title: string; detail: string }>;
};

export type ElevationSellerIntakeAnswer = {
  label: string;
  value: string;
};

export type ElevationSellerIntake = {
  submittedAt: string | null;
  source: "client-intake" | "seller-intake" | "intake-draft" | "none";
  answers: ElevationSellerIntakeAnswer[];
  detail: string;
};

export type ElevationApprovalAction = "approved" | "rejected";

export type ElevationApprovalGate = {
  id: string;
  workflowId: string;
  workflowName: string;
  stageName: string;
  gateName: string;
  status: string;
  decidedBy: string;
  note: string;
  createdAt: string | null;
};

export type ElevationPortalAccess = {
  id: string;
  email: string;
  organization: string;
  contactName: string;
  tier: string;
  role: string;
  revoked: boolean;
  ndaSignedAt: string | null;
};

export type ElevationPortalInvitation = {
  id: string;
  dealId: string;
  email: string;
  organization: string;
  contactName: string;
  role: string;
  tier: string;
  status: "pending" | "expired" | "consumed";
  expiresAt: string | null;
  createdAt: string | null;
  consumedAt: string | null;
};

export type ElevationPortalState = {
  liveUrl: string;
  access: ElevationPortalAccess[];
  invitationsPending: number;
  invitations?: ElevationPortalInvitation[];
};

export type ElevationGdriveStatus = {
  connected: boolean;
  detail: string;
  oauthConnected?: boolean;
  account?: string | null;
  reason?: string;
  driveFolder?: {
    path: string;
    connected: boolean;
    reason: string;
  };
};

export type ElevationFilePickResult =
  | { ok: true; paths: string[] }
  | { ok: false; message: string };

export type ElevationClient = {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  kind?: string;
  businessName?: string;
};

export type ElevationClientQuestion = {
  id: string;
  dealId: string;
  businessName: string;
  contactName: string;
  needsReply: boolean;
  updatedAt: string | null;
  preview: string;
};

export type ElevationClientDashboard = {
  client: ElevationClient;
  engagements: ElevationEngagement[];
  documents: Array<ElevationDocument & { engagementId: string; engagementName: string }>;
  invitations: ElevationPortalInvitation[];
  access: Array<ElevationPortalAccess & { engagementId: string; engagementName: string }>;
  questions: ElevationClientQuestion[];
  activity: ElevationAuditEntry[];
};

export type ElevationPipelineStage = {
  stage: string;
  count: number;
  value: number;
};

export type ElevationUpload = {
  id: string;
  fileName: string;
  clientName: string;
  createdAt: string | null;
  kind: string;
};

export type ElevationInboxSource = "client_upload" | "approval" | "invitation" | "inbound";

export type ElevationInboxItem = {
  id: string;
  title: string;
  subtitle: string;
  createdAt: string | null;
  status: string;
  source: ElevationInboxSource;
  engagementId: string | null;
  engagementName: string;
};

export type ElevationLocalImportResult =
  | { ok: true; imported: number; cancelled: false }
  | { ok: true; imported: 0; cancelled: true }
  | { ok: false; message: string };

export type ElevationApproval = {
  id: string;
  title: string;
  clientName: string;
  status: string;
  createdAt: string | null;
};

export type ElevationCommandCenter = {
  kpis: ElevationKpis;
  engagements: ElevationEngagement[];
  uploads: ElevationUpload[];
};

const HALO_ENGINES = new Set<ElevationHaloEngine>(["default", "claude-code", "codex", "ollama"]);

export function cleanHaloEngine(value: unknown): ElevationHaloEngine {
  return typeof value === "string" && HALO_ENGINES.has(value as ElevationHaloEngine) ? (value as ElevationHaloEngine) : "default";
}

export function cleanLocalFolder(value: unknown, strict = false): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return ELEVATION_LOCAL_FOLDER_DEFAULT;
  if (/^j:/i.test(raw.replace(/\//g, "\\"))) {
    if (strict) {
      throw new Error("J:\\ is not used for Elevation HFC. Pick a folder on C:\\ or use Elevation Google Drive.");
    }
    return ELEVATION_LOCAL_FOLDER_DEFAULT;
  }
  return raw.slice(0, 400);
}

export function cleanSupabaseUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return ELEVATION_SUPABASE_URL_DEFAULT;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") throw new Error("Use https for the Supabase URL.");
    return url.origin;
  } catch {
    return ELEVATION_SUPABASE_URL_DEFAULT;
  }
}

export function cleanSupabaseAnonKey(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 512) : "";
}

export function defaultElevationWorkspaceConfig(): ElevationWorkspaceConfig {
  return {
    supabaseUrl: ELEVATION_SUPABASE_URL_DEFAULT,
    supabaseAnonKey: "",
    localWorkingFolder: ELEVATION_LOCAL_FOLDER_DEFAULT,
    haloEngine: "default",
  };
}

export function cleanElevationWorkspaceConfig(value: unknown): ElevationWorkspaceConfig {
  const base = defaultElevationWorkspaceConfig();
  if (!value || typeof value !== "object") return base;
  const row = value as Partial<ElevationWorkspaceConfig>;
  return {
    supabaseUrl: cleanSupabaseUrl(row.supabaseUrl),
    supabaseAnonKey: cleanSupabaseAnonKey(row.supabaseAnonKey),
    localWorkingFolder: cleanLocalFolder(row.localWorkingFolder),
    haloEngine: cleanHaloEngine(row.haloEngine),
  };
}

export function supabaseProjectRef(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host.split(".")[0] ?? "";
  } catch {
    return "";
  }
}

/** Validates a folder path before opening it in the shell. Rejects J:\\ when strict. */
export function elevationOpenFolderPath(folder: string): string | null {
  const trimmed = folder.trim();
  if (!trimmed) return null;
  return cleanLocalFolder(trimmed, true);
}

export function formatMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}

export type FinancialPeriodKind = "historical" | "ytd" | "ltm";

export type ElevationFinancialPeriod = {
  id: string;
  label: string;
  kind: FinancialPeriodKind;
  sortOrder: number;
};

export type ElevationStatementType = "income" | "balance" | "cashflow" | "debt" | "addbacks";

export type ElevationFinancialWorkbook = {
  engagementId: string;
  workbookId: string | null;
  updatedAt: string | null;
  periods: ElevationFinancialPeriod[];
  cells: Partial<Record<ElevationStatementType, Record<string, Record<string, number | null>>>>;
  addBacks: Array<{ id: string; label: string; values: Record<string, number | null> }>;
  assumptions: {
    annualDebtService: number | null;
    valuationMultipleLow: number | null;
    valuationMultipleHigh: number | null;
  };
  advisorNote?: string;
  syncPending: boolean;
  /** False when this desk save did not update the shared web workbook. */
  sharedWorkbookSynced?: boolean;
  lineBaselines?: Record<string, number | null>;
  syncMessage?: string;
  syncConflict?: boolean;
  locked?: boolean;
  textBaselines?: Record<string, string | null>;
  companies?: Array<{ id: string; code: string; name: string; kind: string; included: boolean }>;
  importCompanyId?: string | null;
  needsCompanyChoice?: boolean;
  importSourceName?: string;
  source: "supabase" | "cache" | "default";
};

export type ElevationPeriodMetrics = {
  periodId: string;
  revenue: number | null;
  revenueGrowthPct: number | null;
  grossProfit: number | null;
  grossMarginPct: number | null;
  ebitda: number | null;
  adjustedEbitda: number | null;
  sde: number | null;
  netIncome: number | null;
  dscr: number | null;
  debtToEbitda: number | null;
  valuationLow: number | null;
  valuationHigh: number | null;
};

export type ElevationWorkbookBundle = {
  workbook: ElevationFinancialWorkbook;
  metrics: ElevationPeriodMetrics[];
  /** Full Elevate Web OS workbook pages, loaded from the same shared tables. */
  pages?: import("../elevation/web-workbook/types").WorkbookPagesSnapshot;
  /** Set when the shared pages could not be loaded. The old desk grid is not a substitute. */
  pagesError?: string;
};

export type ElevationWorkbookSourceDocument = {
  documentId: string;
  name: string;
  mimeType: string;
  bytesBase64: string;
};

export type ElevationWorkbookCoverExportKind = "xlsx" | "cim" | "audit-csv" | "audit-json";

export type ElevationImportStagingRow = {
  rowIndex: number;
  label: string;
  values: number[];
};

export type ElevationImportPreview = {
  sourceName: string;
  sourceKind: "csv" | "xlsx" | "xls" | "pdf" | "unknown";
  periodLabels: string[];
  rows: ElevationImportStagingRow[];
  mappings: Array<{ rowIndex: number; lineKey: string; enabled: boolean; statement?: ElevationStatementType }>;
  pdfStatus?: "text" | "ocr" | "needs_ocr";
  pdfTextSample?: string;
  rawText?: string;
  sourcePath?: string;
  driveFileId?: string;
  ocrConfidence?: number | null;
  ocrPages?: number[];
  handwritten?: boolean;
  heldFigures?: Array<{ label: string; amount: number; reason: string; confidence: "low" | "medium" }>;
  reviewNote?: string;
};

export type ElevationHaloSpreadApplyResult = {
  bundle: ElevationWorkbookBundle;
  summary: {
    countsByStatement: Record<string, number>;
    periods: string[];
    flagged: Array<{ statement: string; lineKey: string; label: string; period: string; value: number; confidence: string; note?: string }>;
    skipped: Array<{ label: string; reason?: string }>;
    brain: string;
    appliedCount: number;
  };
};

export type CimSectionStatus = "draft" | "review" | "approved";

export type ElevationCimSection = {
  id: string;
  slug: string;
  title: string;
  sortOrder: number;
  status: CimSectionStatus;
  bodyMarkdown: string;
};

export type ElevationExportFileResult = {
  folder: string;
  filePath: string;
};

export type ElevationWorkbookExportOptions = {
  format: "xlsx" | "csv";
  uploadToDocuments?: boolean;
};

export type ElevationCimExportOptions = {
  format: "docx" | "pdf";
  uploadToDocuments?: boolean;
};