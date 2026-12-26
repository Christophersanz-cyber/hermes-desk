import type { BrainId } from "./brain";
import type { FallbackSettings } from "./fallback";
import type { MeterSnapshot } from "./usage-meter";

export type UsageMeterView = { brain: BrainId; snapshot: MeterSnapshot; cooldownUntil: number | null };
export type FallbackSync = { at: string; rows: { slug: string; written: boolean; entries: { provider: string; model: string; base_url?: string }[]; skipped?: string }[]; error?: string };
export type FallbackStatus = { settings: FallbackSettings; cooldowns: Record<string, number>; lastSync: FallbackSync | null };

import type {
  BackupEntry,
  BotSummary,
  ChatEvent,
  CronSnapshot,
  DeskMessage,
  DeskSettings,
  GatewaySnapshot,
  NewBotInput,
  SaveResult,
  ComputerConfig,
  ComputerStatus,
  ScreenStatus,
  MemorySnapshot,
  SkillSummary,
  UsageReport,
  DeskGroup,
  DeskRoutine,
  VaultStatus,
  ChannelView,
  SharedFact,
  LibraryEntry,
  DeskPage,
} from "./types";
import type { AccountProfile } from "./profile";
import type { ToolDraft, ToolSpec } from "./tools";
import type { UpdateView } from "./updates";
import type { ConnectorView } from "./connectors";
import type { ModelGroupView } from "./models";
import type { CursorAgentView, CursorWatch } from "./cursor";
import type { Connection, RegistryTool, Risk, ToolKind } from "./registry";
import type { MicPrivacy } from "./voice";
import type { ImaginationStatus } from "./imagination";
import type { DrivesStatus, LaptopDrive } from "./drives";
import type { DesktopLaunch } from "./desktop-app";
import type { T3Status } from "./t3";
import type { PhoneTextsApi } from "./phone-texts";
import type { WslMemoryReport } from "./wsl-memory";
import type { DeskCalendarWindow } from "./desk-calendar-window";
import type { DeskBriefSnapshot } from "./desk-brief";
import type { DeskCalendarRailSnapshot } from "./desk-calendar";
import type {
  ElevationApproval,
  ElevationAuthStatus,
  ElevationClient,
  ElevationClientDashboard,
  ElevationCommandCenter,
  ElevationDataResult,
  ElevationEngagement,
  ElevationEngagementDetail,
  ElevationInboxItem,
  ElevationPipelineStage,
  ElevationUpload,
  ElevationApprovalAction,
  ElevationApprovalGate,
  ElevationAuditEntry,
  ElevationChecklistItem,
  ElevationChecklistStatus,
  ElevationClosingPatch,
  ElevationContact,
  ElevationDocument,
  ElevationDocumentReview,
  ElevationFilePickResult,
  ElevationLocalImportResult,
  ElevationGdriveStatus,
  ElevationLibraryItem,
  ElevationTemplateUpload,
  ElevationListingDraft,
  ElevationBuyerFaq,
  ElevationDealPackage,
  ElevationHaloActionResult,
  ElevationPortalAccess,
  ElevationPortalState,
  ElevationWorkbookBundle,
  ElevationImportPreview,
  ElevationFinancialWorkbook,
  ElevationCimSection,
  ElevationStatementType,
  ElevationExportFileResult,
  ElevationWorkbookExportOptions,
  ElevationCimExportOptions,
  ElevationHaloSkillsSnapshot,
  ElevationHaloRunRequest,
  ElevationHaloRunResult,
  ElevationHaloSkillRow,
  ElevationHaloStreamPayload,
} from "./elevation";
import type { ClientLinkDataResult, ClientLinkDraft, ClientLinkRequest, SendPortalEmailRequest, SendPortalEmailResult } from "./client-link";
import type {
  WebOsDesktopResult,
  WebOsEnvelopePanel,
  WebOsEnvelopeSend,
  WebOsEnvelopeSendResult,
  WebOsIndustryRow,
  WebOsLibraryItem,
  WebOsQuestionReplyResult,
  WebOsQuestionThread,
  WebOsSopSearch,
} from "./web-os-desktop";
import type { SubscriptionLoginResult } from "./subscription-login";

export type ElevationDeskApi = {
  authStatus: () => Promise<ElevationAuthStatus>;
  onAuthChanged?: (listener: (status: ElevationAuthStatus) => void) => () => void;
  signIn: (email: string, password: string) => Promise<{ ok: true; mfaRequired: false } | { ok: true; mfaRequired: true; factorId: string; email?: string } | { ok: false; message: string }>;
  signInMfa: (code: string, factorId?: string) => Promise<{ ok: true; mfaRequired: false } | { ok: false; message: string }>;
  signOut: () => Promise<void>;
  commandCenter: () => Promise<ElevationDataResult<ElevationCommandCenter>>;
  engagements: (search?: string, view?: "active" | "archived" | "all") => Promise<ElevationDataResult<ElevationEngagement[]>>;
  engagement: (id: string) => Promise<ElevationDataResult<ElevationEngagementDetail | null>>;
  createEngagement: (name: string) => Promise<ElevationDataResult<ElevationEngagementDetail>>;
  archiveEngagement: (id: string) => Promise<ElevationDataResult<ElevationEngagementDetail>>;
  restoreEngagement: (id: string) => Promise<ElevationDataResult<ElevationEngagementDetail>>;
  deleteEngagement: (id: string, confirmName: string) => Promise<ElevationDataResult<true>>;
  setEngagementStage: (id: string, stage: string) => Promise<ElevationDataResult<true>>;
  clients: () => Promise<ElevationDataResult<ElevationClient[]>>;
  clientDashboard: (clientId: string) => Promise<ElevationDataResult<ElevationClientDashboard | null>>;
  pipeline: () => Promise<ElevationDataResult<ElevationPipelineStage[]>>;
  inbox: () => Promise<ElevationDataResult<ElevationInboxItem[]>>;
  approvals: () => Promise<ElevationDataResult<ElevationApproval[]>>;
  uploads: () => Promise<ElevationDataResult<ElevationUpload[]>>;
  openFolder: (folder: string) => Promise<void>;
  openPortal: () => Promise<void>;
  pickLocalFiles: () => Promise<ElevationFilePickResult>;
  importLocalFilesToDataRoom: (engagementId?: string) => Promise<ElevationLocalImportResult>;
  gdriveStatus: () => Promise<ElevationGdriveStatus>;
  listGdriveFiles: (query?: string) => Promise<ElevationDataResult<Array<{ id: string; name: string; mimeType?: string }>>>;
  dataRoom: () => Promise<ElevationDataResult<import("./data-room").ElevationDataRoomDocument[]>>;
  documents: (engagementId: string) => Promise<ElevationDataResult<ElevationDocument[]>>;
  documentReviews: (engagementId: string) => Promise<ElevationDataResult<ElevationDocumentReview[]>>;
  saveDocumentReview: (engagementId: string, review: ElevationDocumentReview) => Promise<ElevationDataResult<ElevationDocumentReview>>;
  uploadDocumentsFromLocal: (engagementId: string, folder: string) => Promise<ElevationDataResult<ElevationDocument[]>>;
  saveDocumentToLocal: (engagementId: string, documentId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  importDocumentFromGdrive: (engagementId: string, folder: string, fileId?: string) => Promise<ElevationDataResult<ElevationDocument>>;
  renameDocument: (documentId: string, name: string) => Promise<ElevationDataResult<ElevationDocument>>;
  moveDocument: (documentId: string, folder: string) => Promise<ElevationDataResult<ElevationDocument>>;
  deleteDocument: (documentId: string, confirmName: string) => Promise<ElevationDataResult<true>>;
  removeWorkspaceTemplate: (itemId: string, confirmTitle: string) => Promise<ElevationDataResult<true>>;
  contacts: (engagementId: string) => Promise<ElevationDataResult<ElevationContact[]>>;
  dealOwnership: (engagementId: string) => Promise<ElevationDataResult<{ name: string; percent: number | null; guarantor: boolean }[]>>;
  saveDealOwnership: (engagementId: string, rows: { name: string; percent: number | null; guarantor: boolean }[]) => Promise<ElevationDataResult<{ name: string; percent: number | null; guarantor: boolean }[]>>;
  relationships: () => Promise<ElevationDataResult<{ dealId: string; businessName: string; people: { id: string; name: string; role: string; kind: string; email: string }[] }[]>>;
  clientPipeline: () => Promise<ElevationDataResult<{ groups: { key: string; email: string; deals: { id: string; businessName: string; contactName: string; stage: string }[] }[]; stillNeeded: { dealId: string; businessName: string; stage: string; stillNeeded: number }[] }>>;
  limitedPartners: () => Promise<ElevationDataResult<import("./remaining-workflow").DeskLimitedPartner[]>>;
  limitedPartnerAction: (body: Record<string, unknown>) => Promise<ElevationDataResult<import("./remaining-workflow").DeskLimitedPartner[]>>;
  dealCollaborators: (engagementId: string) => Promise<ElevationDataResult<import("./remaining-workflow").DeskCollaboratorBoard>>;
  collaboratorAction: (engagementId: string, body: Record<string, unknown>) => Promise<ElevationDataResult<import("./remaining-workflow").DeskCollaboratorBoard>>;
  buyersBoard: (engagementId: string) => Promise<ElevationDataResult<import("./buyers-portal").DeskBuyersBoard>>;
  buyersAction: (engagementId: string, body: Record<string, unknown>) => Promise<ElevationDataResult<import("./buyers-portal").DeskBuyersBoard | { url: string; expiresAt: string }>>;
  workspaceSettings: () => Promise<ElevationDataResult<import("./workspace-settings").DeskWorkspaceSettings>>;
  saveWorkspaceSettings: (body: Record<string, unknown>) => Promise<ElevationDataResult<import("./workspace-settings").DeskWorkspaceSettings>>;
  listMfaFactors: () => Promise<ElevationDataResult<{ id: string; name: string; status: string }[]>>;
  startMfaEnrollment: () => Promise<ElevationDataResult<{ factorId: string; secret: string }>>;
  verifyMfaEnrollment: (factorId: string, code: string) => Promise<ElevationDataResult<true>>;
  removeMfaFactor: (factorId: string) => Promise<ElevationDataResult<true>>;
  changeAdvisorPassword: (current: string, nextPassword: string, code: string) => Promise<ElevationDataResult<true>>;
  requestPasswordReset: (email: string) => Promise<ElevationDataResult<string>>;
  saveContact: (engagementId: string, contact: ElevationContact) => Promise<ElevationDataResult<ElevationContact>>;
  deleteContact: (participantId: string) => Promise<ElevationDataResult<true>>;
  updateClosing: (engagementId: string, patch: ElevationClosingPatch) => Promise<ElevationDataResult<true>>;
  checklist: (engagementId: string) => Promise<ElevationDataResult<ElevationChecklistItem[]>>;
  saveChecklistItem: (engagementId: string, itemId: string, status: ElevationChecklistStatus, notes: string) => Promise<ElevationDataResult<ElevationChecklistItem[]>>;
  addChecklistItem: (engagementId: string, title: string, group: string) => Promise<ElevationDataResult<ElevationChecklistItem[]>>;
  library: (search?: string, category?: string) => Promise<ElevationDataResult<ElevationLibraryItem[]>>;
  uploadLibraryFromLocal: (category: string, title: string) => Promise<ElevationDataResult<ElevationLibraryItem>>;
  saveLibraryToLocal: (itemId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  templates: (search?: string, category?: string) => Promise<ElevationDataResult<ElevationLibraryItem[]>>;
  uploadTemplatesFromLocal: (input: ElevationTemplateUpload) => Promise<ElevationDataResult<ElevationLibraryItem[]>>;
  openTemplate: (itemId: string) => Promise<ElevationDataResult<{ file: string }>>;
  downloadTemplate: (itemId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  addTemplateToDeal: (itemId: string, dealId: string) => Promise<ElevationDataResult<ElevationDocument>>;
  requestTemplateFromClient: (itemId: string, dealId: string, note: string) => Promise<ElevationDataResult<{ checklistTitle: string; document: ElevationDocument; portalNote: string }>>;
  dealPackage: (engagementId: string) => Promise<ElevationDataResult<ElevationDealPackage>>;
  saveListingDraft: (engagementId: string, draft: ElevationListingDraft) => Promise<ElevationDataResult<ElevationListingDraft>>;
  generateBuyerFaq: (engagementId: string) => Promise<ElevationDataResult<ElevationBuyerFaq>>;
  saveBuyerFaq: (engagementId: string, answers: Record<string, string>) => Promise<ElevationDataResult<ElevationBuyerFaq>>;
  exportBuyerFaq: (engagementId: string) => Promise<ElevationDataResult<ElevationExportFileResult>>;
  applyHaloAction: (action: unknown) => Promise<ElevationDataResult<ElevationHaloActionResult>>;
  auditLog: (engagementId?: string) => Promise<ElevationDataResult<ElevationAuditEntry[]>>;
  auditAdminState: () => Promise<ElevationDataResult<import("./elevation").ElevationAuditAdminState>>;
  clearAuditLog: (confirm: string) => Promise<ElevationDataResult<true>>;
  setAuditLock: (locked: boolean) => Promise<ElevationDataResult<import("./elevation").ElevationAuditAdminState>>;
  approvalGates: () => Promise<ElevationDataResult<ElevationApprovalGate[]>>;
  decideApprovalGate: (workflowId: string, gateId: string, decision: ElevationApprovalAction, note: string) => Promise<ElevationDataResult<ElevationApprovalGate[]>>;
  portalState: (engagementId: string) => Promise<ElevationDataResult<ElevationPortalState>>;
  setPortalAccess: (accessId: string, revoked: boolean) => Promise<ElevationDataResult<ElevationPortalAccess[]>>;
  clientLink: (input: ClientLinkRequest) => Promise<ClientLinkDataResult>;
  openClientLink: (url: string) => Promise<ElevationDataResult<true>>;
  copyClientLink: (url: string) => Promise<ElevationDataResult<true>>;
  copyClientLinkDraft: (draft: ClientLinkDraft) => Promise<ElevationDataResult<true>>;
  sendPortalEmail: (input: SendPortalEmailRequest) => Promise<SendPortalEmailResult>;
  webOsLibrary: (search?: string, category?: string) => Promise<ElevationDataResult<WebOsLibraryItem[]>>;
  downloadWebOsLibraryFile: (input: { id?: string; name?: string }) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  openWebOs: (path?: string) => Promise<ElevationDataResult<true>>;
  searchSop: (query: string) => Promise<ElevationDataResult<WebOsSopSearch>>;
  searchIndustry: (query: string) => Promise<ElevationDataResult<WebOsIndustryRow[]>>;
  listNdaEnvelopes: (dealId: string) => Promise<ElevationDataResult<WebOsEnvelopePanel>>;
  sellerIntake: (engagementId: string) => Promise<ElevationDataResult<import("./elevation").ElevationSellerIntake>>;
  sendNdaEnvelope: (input: WebOsEnvelopeSend) => Promise<WebOsDesktopResult<WebOsEnvelopeSendResult>>;
  downloadEnvelopePdf: (dealId: string, envelopeId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  downloadBlankNda: (dealId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  downloadSignedNda: (dealId: string, accessId: string) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  copyNdaSigningLink: (url: string) => Promise<ElevationDataResult<true>>;
  listQuestions: (dealId?: string) => Promise<ElevationDataResult<WebOsQuestionThread[]>>;
  replyQuestion: (dealId: string, reply: string) => Promise<ElevationDataResult<WebOsQuestionReplyResult>>;
  loanBoard: (q?: string, sort?: string) => Promise<ElevationDataResult<import("./loan-suite").LoanBoard>>;
  saveLenderSubmission: (input: { dealId: string; lender: string; status: string; submittedOn: string }) => Promise<ElevationDataResult<true>>;
  useOfFunds: (input: { description?: string; amount?: string; product?: string; useId?: string }) => Promise<ElevationDataResult<import("./loan-suite").UseOfFundsStudio>>;
  losMath: (input: { principal: string; ratePct: string; termMonths: string; grossSde: number | null }) => Promise<ElevationDataResult<import("./loan-suite").LosMath>>;
  reviewQueue: () => Promise<ElevationDataResult<import("./loan-suite").ReviewQueue>>;
  creditPolicy: () => Promise<ElevationDataResult<import("./loan-suite").CreditPolicy>>;
  saveCreditPolicy: (enabled: string[]) => Promise<ElevationDataResult<true>>;
  dealLoanSuite: (dealId: string) => Promise<ElevationDataResult<import("./loan-suite").DealLoanSuite>>;
  saveDealLoanAction: (dealId: string, action: Record<string, unknown>) => Promise<ElevationDataResult<{ suite: import("./loan-suite").DealLoanSuite; draft: string | null }>>;
  downloadDealLoanReport: (dealId: string, input: { report: string; format: string; sections?: string; scenario?: string; preset?: string }) => Promise<ElevationDataResult<{ folder: string; file: string }>>;
  haloAnalysis: (dealId: string) => Promise<ElevationDataResult<import("./halo-analysis").HaloDeskAnalysis>>;
  haloAnalysisAction: (dealId: string, action: "record" | "add-skill" | "remove-skill", skillId?: string) => Promise<ElevationDataResult<import("./halo-analysis").HaloDeskAnalysis>>;
  haloFacts: (dealId?: string) => Promise<ElevationDataResult<import("./halo-analysis").HaloDeskFact[]>>;
  haloSpreads: () => Promise<ElevationDataResult<import("./halo-analysis").HaloSpreadDeal[]>>;
  haloDealSpread: (dealId: string) => Promise<ElevationDataResult<import("./halo-analysis").HaloDealSpread>>;
  haloSpreadAction: (dealId: string, action: "save" | "layout", layoutId?: string) => Promise<ElevationDataResult<import("./halo-analysis").HaloDealSpread>>;
  workbookLoad: (engagementId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookSaveCell: (
    engagementId: string,
    statement: ElevationStatementType,
    lineKey: string,
    periodId: string,
    value: number | null,
  ) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookSaveAssumptions: (
    engagementId: string,
    assumptions: ElevationFinancialWorkbook["assumptions"],
  ) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookImportFromLocal: (engagementId: string) => Promise<ElevationDataResult<ElevationImportPreview>>;
  workbookImportLocalFiles: (engagementId: string) => Promise<ElevationDataResult<ElevationImportPreview[]>>;
  workbookImportFromGdrive: (engagementId: string, fileId?: string) => Promise<ElevationDataResult<ElevationImportPreview>>;
  workbookImportGdriveFolderFiles: (engagementId: string) => Promise<ElevationDataResult<ElevationImportPreview[]>>;
  fileImportedDocument: (engagementId: string, preview: ElevationImportPreview, folder?: string) => Promise<ElevationDataResult<ElevationDocument>>;
  workbookApplyImport: (
    engagementId: string,
    preview: ElevationImportPreview,
  ) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookApplyHaloSpread: (
    engagementId: string,
    payload: { rows: Array<{ statement: string; lineKey: string; label: string; period: string; value: number; confidence: string; note?: string }>; skipped?: Array<{ label: string; reason?: string }> },
    brain?: string,
    sourceName?: string,
  ) => Promise<ElevationDataResult<import("./elevation").ElevationHaloSpreadApplyResult>>;
  workbookUndoImport: (engagementId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookChooseImportCompany: (engagementId: string, companyId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookSetLock: (engagementId: string, locked: boolean) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookUpdateLine: (
    engagementId: string,
    lineId: string,
    patch: { amountCents?: number | null; textValue?: string | null; status?: "accepted" | "rejected" | "suggested" | null },
  ) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookSetCompanyIncluded: (engagementId: string, companyId: string, included: boolean) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookAssignFile: (engagementId: string, fileId: string, companyId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookCreateCompany: (engagementId: string, name: string, code: string, kind: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookKeepDeskFigures: (engagementId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookUseWebFigures: (engagementId: string) => Promise<ElevationDataResult<ElevationWorkbookBundle>>;
  workbookExport: (engagementId: string, options: ElevationWorkbookExportOptions) => Promise<ElevationDataResult<ElevationExportFileResult>>;
  workbookCoverExport: (engagementId: string, kind: import("./elevation").ElevationWorkbookCoverExportKind) => Promise<ElevationDataResult<ElevationExportFileResult>>;
  workbookSourceDocument: (engagementId: string, documentId: string) => Promise<ElevationDataResult<import("./elevation").ElevationWorkbookSourceDocument>>;
  cimLoad: (engagementId: string) => Promise<ElevationDataResult<ElevationCimSection[]>>;
  cimSaveSection: (engagementId: string, section: ElevationCimSection) => Promise<ElevationDataResult<ElevationCimSection[]>>;
  cimReorder: (engagementId: string, orderedIds: string[]) => Promise<ElevationDataResult<ElevationCimSection[]>>;
  cimInsertFinancialSummary: (engagementId: string, sectionId: string) => Promise<ElevationDataResult<ElevationCimSection[]>>;
  cimExport: (engagementId: string, options: ElevationCimExportOptions) => Promise<ElevationDataResult<ElevationExportFileResult>>;
  openLocalFile: (filePath: string) => Promise<void>;
  haloSkills: () => Promise<ElevationDataResult<ElevationHaloSkillsSnapshot>>;
  haloSaveSkills: (rows: ElevationHaloSkillRow[]) => Promise<ElevationDataResult<ElevationHaloSkillsSnapshot>>;
  haloRun: (engagementId: string, request: ElevationHaloRunRequest) => Promise<ElevationHaloRunResult>;
  onHaloStream: (listener: (payload: ElevationHaloStreamPayload) => void) => () => void;
  dealBuild: (request: import("./deal-builder").ElevationDealBuilderRequest) => Promise<import("./deal-builder").ElevationDealBuildResult>;
  onDealBuildStream: (listener: (payload: import("./deal-builder").ElevationDealBuildStreamPayload) => void) => () => void;
};

export type BootInfo = {
  version: string;
  platform: string;
  hardwareAcceleration: boolean;
  capture: boolean;
  accountName: string;
  hostname: string;
  execPath?: string;
  packaged?: boolean;
};

export type MobileDevice = {
  id: string;
  name: string;
  createdAt: string;
  lastSeen: string | null;
};

export type MobileStatus = {
  enabled: boolean;
  listening: boolean;
  port: number | null;
  tailscaleUrl: string | null;
  note: string | null;
  pairingUrl: string | null;
  pairingCode: string | null;
  qrDataUrl: string | null;
  pairingExpiresAt: string | null;
  devices: MobileDevice[];
};

export type BackupSyncStatus = {
  configured: boolean;
  enabled: boolean;
  url: string;
  syncing: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  lastSummary: { messagesAdded: number; messagesUpdated: number; threadsChanged: number; groupsAdded: number; botsCreated: number } | null;
};

export type ConnectionReport = {
  reachable: boolean;
  hermesVersion: string | null;
  nousAuth: "signed-in" | "not-found" | "not-reported";
  chatgptAuth: "signed-in" | "not-found" | "not-reported";
  bots: { slug: string; displayName: string; provider: string | null; model: string | null; protected: boolean }[];
};

export type OllamaStatus = {
  installed: boolean;
  models: { name: string; size: number | null }[];
};

export type OrchestratorTool = RegistryTool & { connection: Connection };

export type OrchestratorStatus = {
  brain: string;
  model: string;
  label: string;
  substituted: boolean;
  preferred: string;
  keySaved: boolean;
  openaiKeySaved?: boolean;
  tools: OrchestratorTool[];
};

export type TaskView = {
  id: string;
  title: string;
  tool: string;
  status: "running" | "done" | "failed" | "cancelled";
  logs: string[];
  createdAt: string;
  finishedAt: string | null;
};

export type CursorStatus = {
  keySaved: boolean;
  localCli: boolean;
  connected: boolean;
  account: string;
};

export type CursorList = {
  agents: CursorAgentView[];
  note: string;
};

export type CursorResult = {
  ok: boolean;
  message: string;
  agent?: CursorAgentView;
};

export type CapabilityDraft = {
  name: string;
  kind: ToolKind;
  invoke: "cli" | "http" | "mcp";
  target: string;
  risks: Risk[];
};

export type DeskApi = {
  boot: () => Promise<BootInfo>;
  getSettings: () => Promise<DeskSettings>;
  updateSettings: (patch: Partial<DeskSettings>) => Promise<DeskSettings>;
  onSettings: (listener: (settings: DeskSettings) => void) => () => void;
  listBots: () => Promise<BotSummary[]>;
  createBot: (input: NewBotInput) => Promise<string>;
  setAppearance: (slug: string, appearance: { displayName?: string; title?: string; avatar?: string; notifications?: boolean; connectorAccounts?: string[]; color?: string | null }) => Promise<void>;
  setDescription: (slug: string, description: string) => Promise<void>;
  setModel: (slug: string, provider: "nous" | "openai-codex" | "ollama", model: string | null) => Promise<void>;
  getAccount: () => Promise<AccountProfile>;
  saveAccount: (profile: { displayName: string; avatar: string }) => Promise<AccountProfile>;
  onAccount: (listener: (profile: AccountProfile) => void) => () => void;
  connections: () => Promise<ConnectionReport>;
  ollamaStatus: () => Promise<OllamaStatus>;
  ollamaPull: (name: string) => Promise<{ ok: boolean; detail: string }>;
  ollamaChat: (model: string, text: string) => Promise<{ ok: boolean; text: string }>;
  orchestratorStatus: () => Promise<OrchestratorStatus>;
  saveAnthropicKey: (secret: string) => Promise<boolean>;
  clearAnthropicKey: () => Promise<boolean>;
  saveOpenAIKey: (secret: string) => Promise<boolean>;
  clearOpenAIKey: () => Promise<boolean>;
  modelCatalog: () => Promise<ModelGroupView[]>;
  cursorStatus: () => Promise<CursorStatus>;
  saveCursorKey: (secret: string) => Promise<boolean>;
  clearCursorKey: () => Promise<boolean>;
  cursorList: () => Promise<CursorList>;
  cursorLaunch: (repo: string, prompt: string, ref?: string) => Promise<CursorResult>;
  cursorFollow: (id: string, prompt: string) => Promise<CursorResult>;
  cursorStop: (id: string) => Promise<CursorResult>;
  cursorWatch: (id: string) => Promise<CursorWatch>;
  cursorLocal: (prompt: string) => Promise<string>;
  cursorMerge: (prUrl: string) => Promise<CursorResult>;
  onCursor: (listener: (watch: CursorWatch) => void) => () => void;
  onInbox: (listener: (payload: { slug: string }) => void) => () => void;
  onChatChanged: (listener: (payload: { slug: string }) => void) => () => void;
  addCapability: (input: CapabilityDraft) => Promise<RegistryTool>;
  removeCapability: (id: string) => Promise<void>;
  tasks: () => Promise<TaskView[]>;
  deskBrief: () => Promise<DeskBriefSnapshot>;
  deskBriefCalendar: (window?: DeskCalendarWindow) => Promise<DeskCalendarRailSnapshot>;
  cancelTask: (id: string) => Promise<TaskView[]>;
  connectors: () => Promise<ConnectorView[]>;
  saveConnectorKey: (id: string, secret: string) => Promise<boolean>;
  disconnectConnector: (id: string) => Promise<boolean>;
  addConnectorAccount: (connectorId: string, label: string) => Promise<{ id: string; label: string }>;
  connectConnector: (id: string) => Promise<boolean>;
  testConnector: (id: string) => Promise<string>;
  patchConnector: (id: string, patch: { label?: string; preferred?: boolean }) => Promise<boolean>;
  connectClaudeDesktop: () => Promise<{ ok: boolean; backup: string }>;
  onApproval: (listener: (pending: { id: string; title: string; detail: string }) => void) => () => void;
  persona: (slug: string) => Promise<string>;
  savePersona: (slug: string, content: string) => Promise<SaveResult>;
  computer: (slug: string) => Promise<ComputerConfig>;
  saveComputer: (slug: string, draft: { mode: "laptop" | "container"; image: string; cpus: number; memoryMb: number; sharedFolder: string }) => Promise<ComputerConfig>;
  computerStatus: (slug: string) => Promise<ComputerStatus>;
  screenStatus: (slug: string) => Promise<ScreenStatus>;
  openScreen: (slug: string) => Promise<ScreenStatus>;
  closeScreen: (slug: string) => Promise<void>;
  startComputer: (slug: string) => Promise<ComputerStatus>;
  stopComputer: (slug: string) => Promise<ComputerStatus>;
  resetComputer: (slug: string, confirmation: string) => Promise<ComputerStatus>;
  openComputerTerminal: (slug: string) => Promise<boolean>;
  pickFolder: () => Promise<string | null>;
  drivesList: () => Promise<LaptopDrive[]>;
  drivesStatus: () => Promise<DrivesStatus>;
  drivesOpen: (targetPath: string) => Promise<void>;
  pickFile: () => Promise<string | null>;
  pickBackdrop: () => Promise<DeskSettings | null>;
  saveBackdrop: (dataUrl: string) => Promise<DeskSettings>;
  readBackdrop: () => Promise<string | null>;
  clearBackdrop: () => Promise<DeskSettings>;
  memories: (slug: string) => Promise<MemorySnapshot>;
  addMemory: (slug: string, kind: "memory" | "user", text: string) => Promise<void>;
  editMemory: (slug: string, id: string, text: string) => Promise<void>;
  removeMemory: (slug: string, id: string) => Promise<void>;
  skills: (slug: string) => Promise<{ skills: SkillSummary[]; configError: string | null; protected: boolean }>;
  readSkill: (slug: string, folder: string, relativePath: string) => Promise<{ text: string; binary: boolean }>;
  saveSkill: (slug: string, folder: string, content: string) => Promise<SaveResult>;
  saveHelper: (slug: string, folder: string, relativePath: string, content: string) => Promise<SaveResult>;
  restoreFile: (slug: string, relativePath: string, backupId: string) => Promise<SaveResult>;
  backups: (slug: string, relativePath: string) => Promise<BackupEntry[]>;
  createSkill: (slug: string, folder: string, description: string) => Promise<void>;
  renameSkill: (slug: string, folder: string, nextFolder: string) => Promise<void>;
  setSkillEnabled: (slug: string, skillName: string, enabled: boolean) => Promise<void>;
  removeSkill: (slug: string, folder: string) => Promise<string>;
  createHelper: (slug: string, folder: string, relativePath: string, content: string) => Promise<void>;
  removeHelper: (slug: string, folder: string, relativePath: string) => Promise<string>;
  cron: (slug: string) => Promise<CronSnapshot>;
  createCron: (slug: string, input: { name: string; schedule: string; prompt: string }) => Promise<void>;
  setCronPaused: (slug: string, jobId: string, paused: boolean) => Promise<void>;
  routines: (slug: string) => Promise<DeskRoutine[]>;
  saveRoutine: (slug: string, input: { id?: string; name: string; match: string; prompt: string; enabled?: boolean }) => Promise<DeskRoutine>;
  deleteRoutine: (slug: string, id: string) => Promise<void>;
  vaultStatus: () => Promise<VaultStatus>;
  saveVault: (name: string, secret: string) => Promise<VaultStatus>;
  removeVault: (id: string) => Promise<VaultStatus>;
  submitVault: (slug: string, messageId: string, secret: string) => Promise<void>;
  channels: () => Promise<ChannelView[]>;
  saveChannel: (id: string, token: string) => Promise<ChannelView[]>;
  clearChannel: (id: string) => Promise<ChannelView[]>;
  messages: (slug: string) => Promise<DeskMessage[]>;
  markRead: (slug: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  setDraft: (slug: string, draft: string) => Promise<void>;
  sendOutgoing: (slug: string, messageId: string, fields: { recipients: string; subject: string; body: string; from?: string }) => Promise<{ ok: boolean; message: string }>;
  discardOutgoing: (slug: string, messageId: string) => Promise<void>;
  pickQuestion: (slug: string, messageId: string, option: string) => Promise<void>;
  setReaction: (slug: string, messageId: string, emoji: string) => Promise<DeskMessage[]>;
  startChat: (payload: { requestId: string; slug: string; text: string; parentId: string | null; attachments: { name: string; path: string }[] }) => Promise<boolean>;
  onChat: (listener: (payload: { requestId: string; event: ChatEvent }) => void) => () => void;
  stopChat: (slug: string) => Promise<void>;
  clearChat: (slug: string) => Promise<DeskMessage[]>;
  answerApproval: (id: string, choice: "once" | "deny") => Promise<boolean>;
  answerClarify: (id: string, answers: Record<string, string>) => Promise<boolean>;
  gateway: () => Promise<GatewaySnapshot>;
  usage: () => Promise<UsageReport>;
  usageMeter: (slug: string, refresh?: boolean) => Promise<UsageMeterView>;
  /** Whether the phone's text tools can reach this chat's brain right now. `reason` says why not. */
  phoneTools: (slug: string) => Promise<{ available: boolean; reason: string }>;
  /** Texts panel (0.15.0): approve, edit or cancel the texts the phone is holding. Optional so older builds and test doubles keep working. */
  phoneTexts?: PhoneTextsApi;
  onUsageMeter: (listener: (snapshot: MeterSnapshot) => void) => () => void;
  fallbackStatus: () => Promise<FallbackStatus>;
  syncFallback: () => Promise<FallbackSync>;
  sharedMemories: () => Promise<SharedFact[]>;
  addSharedMemory: (text: string) => Promise<SharedFact>;
  editSharedMemory: (id: string, text: string) => Promise<void>;
  removeSharedMemory: (id: string) => Promise<void>;
  library: (slug: string) => Promise<LibraryEntry[]>;
  page: (id: string) => Promise<DeskPage>;
  checkPageItem: (id: string, itemId: string, done: boolean) => Promise<DeskPage>;
  clearPage: (id: string) => Promise<DeskPage>;
  groups: () => Promise<DeskGroup[]>;
  addGroup: (name: string, members: string[]) => Promise<DeskGroup>;
  deleteGroup: (id: string) => Promise<void>;
  shareChat: (text: string) => Promise<{ ok: boolean; message: string }>;
  exportTemplate: (slug: string) => Promise<{ ok: boolean; message: string }>;
  importTemplate: () => Promise<{ ok: boolean; message: string; slug: string }>;
  pickFiles: () => Promise<{ files: { name: string; path: string; bytes: number }[]; error: string }>;
  /** Validate dropped or pasted local paths with the same size and type rules as the picker. */
  acceptLocalFiles?: (paths: string[]) => Promise<{ files: { name: string; path: string; bytes: number }[]; error: string }>;
  /** Save a pasted image or file that has no filesystem path (clipboard screenshot). */
  savePastedFile?: (file: { name: string; base64: string }) => Promise<{ file: { name: string; path: string; bytes: number } | null; error: string }>;
  pathForFile?: (file: File) => string;
  openFile: (slug: string, target: string) => Promise<boolean>;
  openSettings: (tab?: string) => Promise<void>;
  openExternal: (url: string) => Promise<boolean>;
  updateState: () => Promise<UpdateView>;
  onUpdate: (listener: (view: UpdateView) => void) => () => void;
  checkUpdates: () => Promise<UpdateView>;
  installUpdate: () => Promise<boolean>;
  saveUpdateToken: (secret: string) => Promise<UpdateView>;
  saveAvatar: (owner: string, picture: { mime: "image/png" | "image/webp"; base64: string }) => Promise<string>;
  readAvatar: (relative: string) => Promise<string>;
  minimize: () => Promise<void>;
  maximize: () => Promise<void>;
  closeWindow: () => Promise<void>;
  imaginationStatus: () => Promise<ImaginationStatus>;
  imaginationStart: () => Promise<ImaginationStatus>;
  imaginationStop: (force?: boolean) => Promise<ImaginationStatus>;
  imaginationPreview: (file: string) => Promise<string>;
  wslMemory: () => Promise<WslMemoryReport>;
  fixWslMemory: () => Promise<{ report: WslMemoryReport; backup: string; detail: string }>;
  openDesktopApp: (id: string) => Promise<DesktopLaunch>;
  t3Status: () => Promise<T3Status>;
  t3Connect: () => Promise<T3Status>;
  t3Disconnect: () => Promise<T3Status>;
  t3Open: () => Promise<DesktopLaunch>;
  subscriptionStatus: () => Promise<{ claude: "signed-in" | "signed-out" | "missing"; chatgpt: "signed-in" | "signed-out" | "missing"; grok: "signed-in" | "signed-out" | "missing" }>;
  subscriptionLogin: (provider: "claude" | "chatgpt" | "grok") => Promise<boolean | SubscriptionLoginResult>;
  onSubscriptionLoginStatus?: (listener: (message: string) => void) => () => void;
  showTool: (id: string, bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
  hideTool: () => Promise<void>;
  commandTool: (id: string, command: "back" | "forward" | "reload" | "external" | "home") => Promise<boolean>;
  saveTool: (input: ToolDraft) => Promise<ToolSpec>;
  removeTool: (id: string) => Promise<boolean>;
  restoreTool: (id: string) => Promise<boolean>;
  moveTool: (id: string, direction: "up" | "down") => Promise<ToolSpec[]>;
  reorderTools: (ids: string[]) => Promise<ToolSpec[]>;
  resetToolSession: (id: string) => Promise<boolean>;
  restoreDefaultTools: () => Promise<ToolSpec[]>;
  fetchToolIcon: (url: string) => Promise<string | null>;
  pickToolIcon: () => Promise<string | null>;
  previewFile: (filePath: string) => Promise<string | null>;
  voicePrivacy: () => Promise<MicPrivacy>;
  transcribe: (wav: Uint8Array) => Promise<string>;
  onVoiceProgress: (listener: (progress: { label: string; ratio: number }) => void) => () => void;
  speak: (text: string) => Promise<{ mime: string; audio: Uint8Array }>;
  mobileStatus: () => Promise<MobileStatus>;
  setMobileEnabled: (enabled: boolean) => Promise<MobileStatus>;
  refreshMobilePairing: () => Promise<MobileStatus>;
  revokeMobileDevice: (id: string) => Promise<MobileStatus>;
  backupSyncStatus: () => Promise<BackupSyncStatus>;
  backupSyncPair: (url: string, code: string) => Promise<BackupSyncStatus>;
  backupSyncNow: () => Promise<BackupSyncStatus>;
  backupSyncEnable: (enabled: boolean) => Promise<BackupSyncStatus>;
  elevation?: ElevationDeskApi;
};
