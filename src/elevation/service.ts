import { mkdir, writeFile } from "node:fs/promises";

import path from "node:path";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { clipboard, shell } from "electron";
import {
  cleanElevationWorkspaceConfig,
  elevationOpenFolderPath,
  ELEVATION_CLIENT_PORTAL_URL,
  type ElevationApprovalAction,
  type ElevationApprovalGate,
  type ElevationAuthStatus,
  type ElevationChecklistItem,
  type ElevationChecklistStatus,
  type ElevationClosingPatch,
  type ElevationCommandCenter,
  type ElevationContact,
  type ElevationDataResult,
  type ElevationBuyerFaq,
  type ElevationDealPackage,
  type ElevationDocument,
  type ElevationDocumentReview,
  type ElevationEngagementDetail,
  type ElevationHaloActionResult,
  type ElevationLibraryItem,
  type ElevationListingDraft,
  type ElevationTemplateUpload,
  type ElevationFilePickResult,
  type ElevationGdriveStatus,
  type ElevationLocalImportResult,
  type ElevationClientDashboard,
  type ElevationPortalAccess,
  type ElevationPortalState,
  type ElevationWorkspaceConfig,
  type ElevationEngagementListView,
  supabaseProjectRef,
} from "../shared/elevation";
import {
  CLIENT_LINK_COPY,
  allowedClientLinkUrl,
  draftUrlsAllowed,
  formatClientLinkDraft,
  type ClientLinkDataResult,
  type ClientLinkDraft,
  type ClientLinkRequest,
  type SendPortalEmailRequest,
  type SendPortalEmailResult,
} from "../shared/client-link";
import { requestClientLink, sendPortalEmail } from "./client-link";
import {
  fetchWebOsBlankNda,
  fetchWebOsEnvelopePdf,
  fetchWebOsEnvelopes,
  fetchWebOsIndustry,
  fetchWebOsLibrary,
  fetchWebOsLibraryFile,
  fetchWebOsQuestions,
  fetchWebOsSignedNda,
  fetchWebOsSop,
  loadHaloWebOsKnowledge,
  replyWebOsQuestion,
  sendWebOsEnvelope,
} from "./web-os-desktop";
import {
  downloadDealLoanReport,
  fetchCreditPolicy,
  fetchDealLoanSuite,
  fetchLoanBoard,
  fetchLosMath,
  fetchReviewQueue,
  fetchUseOfFunds,
  saveCreditPolicy as saveCreditPolicyRemote,
  saveDealLoanAction,
  saveLoanBoardSubmission,
} from "./loan-suite";
import { loanSuiteDemo } from "./loan-suite-demo";
import {
  fetchHaloAnalysis,
  fetchHaloDealSpread,
  fetchHaloFacts,
  fetchHaloSpreads,
  postHaloAnalysis,
  postHaloSpread,
} from "./halo-analysis";
import { haloAnalysisDemo } from "./halo-analysis-demo";
import {
  fetchClientGroups,
  fetchDealOwnership,
  fetchRelationships,
  saveDealOwnershipRemote,
} from "./clients-pipeline";
import { fetchBuyersBoard, postBuyersAction } from "./buyers-portal";
import { fetchWorkspaceSettings, postWorkspaceSettings } from "./workspace-settings";
import { fetchCollaborators, fetchLimitedPartners, postCollaborator, postLimitedPartner } from "./remaining-workflow";
import type { DeskCollaboratorBoard, DeskLimitedPartner } from "../shared/remaining-workflow";
import type { DeskWorkspaceSettings } from "../shared/workspace-settings";
import type { DeskBuyersBoard } from "../shared/buyers-portal";
import type { HaloDeskAnalysis } from "../shared/halo-analysis";
import {
  allowedWebOsDesktopUrl,
  allowedWebOsSigningUrl,
  formatHaloKnowledgeBlock,
  mergeLibraryItems,
  webOsDealPortalsUrl,
  webOsTemplatesPageUrl,
  type WebOsEnvelopeSend,
} from "../shared/web-os-desktop";
import type { Cipher } from "../hermes/secret-box";
import {
  addChecklistItem,
  decideApprovalGate,
  deleteEngagementContact,
  downloadDocumentBytes,
  downloadLibraryPayload,
  listApprovalGates,
  listAuditLog,
  listEngagementContacts,
  type ElevationOwnerRow,
  listEngagementDocuments,
  listWorkspaceDocuments,
  listLibrary,
  loadChecklist,
  loadPortalState,
  loadSellerIntake,
  saveChecklistItem,
  saveEngagementContact,
  setPortalRevoked,
  updateClosingDetails,
  uploadDocument,
  uploadLibraryItem,
  appendDealActivity,
} from "./data-deal-room";
import {
  addTemplateToDeal,
  downloadTemplatePayload,
  listTemplates,
  requestTemplateFromClient,
  uploadTemplateItem,
} from "./data-templates";
import {
  exportFaqMarkdown,
  generateFaqFromFigures,
  loadBuyerFaq,
  loadListingDraft,
  saveBuyerFaq,
  saveListingDraft,
} from "./data-package";
import { dealPackageStatus } from "./deal-package";
import { formatMoneyFigure } from "./buyer-faq";
import { type ListingDraft } from "./listing";
import { applyDealNote, applyWorkbookAdjustment, applyWorkbookCells, applyWorkbookNote } from "./halo-actions";
import {
  createEngagement,
  loadApprovals,
  loadCommandCenter,
  loadEngagementDetail,
  loadEngagements,
  loadInbox,
  loadPipeline,
  loadUploads,
  updateEngagementRecord,
  updateEngagementStage,
  wrapElevation,
} from "./data";
import { attachClientQuestions, loadClientDashboard, loadWorkspaceClients } from "./data-clients";
import { runDealBuild, type DealBuilderHost } from "./deal-builder";
import {
  archiveEngagementRecord,
  deleteEngagementRecord,
  restoreEngagementRecord,
} from "./engagement-lifecycle";
import { dataRoomShareLabels, type ElevationDataRoomDocument } from "../shared/data-room";
import { postManagedDocument } from "./document-manage";
import type { ElevationAuditAdminState } from "../shared/elevation";
import {
  demoAddDocument,
  demoClassifyName,
  demoDeleteDocument,
  demoMoveDocument,
  demoRenameDocument,
  demoArchiveEngagement,
  demoCommandEngagements,
  demoCreateEngagement,
  demoDealChecklist,
  demoDealContacts,
  demoOwnership,
  demoRelationships,
  saveDemoOwnership,
  demoAllDealDocuments,
  demoDealDocuments,
  demoDeleteEngagement,
  demoGetEngagement,
  demoListEngagements,
  demoRestoreEngagement,
  demoSaveContact,
  demoSetChecklist,
} from "./demo-store";
import type {
  ElevationDealBuildResult,
  ElevationDealBuilderRequest,
} from "../shared/deal-builder";
import { emptyListingDraft } from "./listing";
import { elevationLocalFilePath, engagementDealFolder, rejectJDrive } from "./paths";
import type { StoredElevationSession } from "./session-store";
import { ElevationSessionStore } from "./session-store";
import { classifyElevationRestoreError } from "./auth-errors";
import { ENGAGEMENT_TABLES } from "./tables";
import { resolveWorkspaceId } from "./workspace";
import { loadFinancialWorkbook, loadCimSections, saveCimSections, saveFinancialWorkbook, setWorkbookLock } from "./data-workbook";
import {
  assignWorkbookPageFile,
  createWorkbookPageCompany,
  loadWorkbookPages,
  setWorkbookCompanyIncluded,
  updateWorkbookPageLine,
} from "./data-shared-workbook";
import type { WorkbookLineStatus } from "./web-workbook/types";
import { WorkbookCacheStore, mergeCachedWorkbook } from "./workbook-cache";
import { DocumentReviewCacheStore } from "./document-review-cache";
import { CimCacheStore, mergeCimSections } from "./cim-cache";
import {
  applyHaloSpreadToWorkbook,
  applyImportToWorkbook,
  computeAllMetrics,
  emptyWorkbook,
  setCellValue,
  statementLineDefs,
  type FinancialWorkbook,
  type StatementType,
} from "./workbook";
import { applyImportMapping, suggestImportMappings, type ImportStagingPreview } from "./workbook-parse";
import { readFinancialFileBytes } from "./spreadsheet-read";
import { extractImageFinancialPreview, extractPdfFinancialPreview } from "./pdf-extract";
import {
  buildCimPrintHtml,
  defaultExportFileName,
  exportsFolder,
  writeCimDocx,
  writeWorkbookCsv,
  writeWorkbookXlsx,
} from "./export";
import { coverExportFileName, writeCoverExport, type CoverExportKind } from "./web-workbook/export";
import type { ElevationWorkbookCoverExportKind, ElevationWorkbookSourceDocument } from "../shared/elevation";
import { financialSummaryMarkdown, injectFinancialSummary, reorderCimSections, type CimSection } from "./cim";
import type {
  ElevationCimExportOptions,
  ElevationCimSection,
  ElevationHaloRunRequest,
  ElevationHaloRunResult,
  ElevationHaloSkillsSnapshot,
  ElevationHaloSkillView,
  ElevationHaloSpreadApplyResult,
  ElevationImportPreview,
  ElevationPeriodMetrics,
  ElevationStatementType,
  ElevationWorkbookBundle,
  ElevationWorkbookExportOptions,
} from "../shared/elevation";
import {
  buildHaloEngagementContext,
  buildHaloPromptBundle,
  haloBrainDisplayName,
  haloWebOsKnowledgeQuery,
  mergeHaloSkills,
  resolveHaloBrain,
  type ElevationHaloPromptBundle,
} from "./halo";
import {
  buildUnifiedHaloContext,
  formatHaloMemoryBlock,
  loadEnabledHermesSkills,
} from "./halo-context";
import type { ElevationWorkspaceSnapshot } from "./halo-workspace-context";
import { parseHaloSpreadJson, summarizeHaloSpread, type HaloSpreadPayload } from "../shared/halo-spread";
import type { ElevationHaloSkillRow } from "../shared/elevation";
import {
  defaultHaloSkillRows,
  loadRemoteActiveSkills,
  readLocalHaloSkills,
  saveRemoteActiveSkills,
  writeLocalHaloSkills,
} from "./data-halo";
import { runHaloPrompt, type HaloLocalRun } from "./halo-runner";
import { attachmentNote, prepareAttachments } from "../hermes/attachments";
import type { ElevationHaloRunProgress } from "../shared/elevation";
import type { ModelAvailability } from "../shared/models";
import { DEMO_WORKSPACE_ID, demoEngagementDetail, elevationDemo, elevationDemoActive } from "./demo-data";

function demoEngagementDetailSafe(id: string) {
  return demoEngagementDetail(id);
}

let demoAuditCleared = false;
let demoAuditLocked = false;
import { inspectElevationDriveFolder } from "./drive-folder";
import { verifyElevationGdriveToken } from "./gdrive";

export type ElevationFileHost = {
  pickFiles: (defaultPath?: string) => Promise<string[]>;
  pickFinancialFiles: (defaultPath?: string) => Promise<string[]>;
  readFile: (filePath: string) => Promise<Buffer>;
  gdriveToken: () => Promise<string | null>;
  gdriveSearch: (query: string) => Promise<{ id: string; name: string; mimeType?: string }[]>;
  gdriveDownload: (id: string) => Promise<{ name: string; bytes: Buffer; mimeType: string } | null>;
  printHtmlToPdf: (html: string, filePath: string) => Promise<void>;
  elevationDriveFolder?: () => string;
  gdriveFetch?: typeof fetch;
};

export type ElevationHaloHost = {
  deskBrain: () => string;
  haloEngine: () => import("../shared/elevation").ElevationHaloEngine;
  modelAvailability: () => Promise<ModelAvailability>;
  runLocal: HaloLocalRun;
  hermesHome?: () => string;
};

export type ElevationSignInResult =
  | { ok: true; mfaRequired: false }
  | { ok: true; mfaRequired: true; factorId: string; email?: string; status?: "mfa_required" }
  | { ok: false; message: string };

export type ElevationAuthChangedListener = (status: ElevationAuthStatus) => void;

export class ElevationService {
  private client: SupabaseClient | null = null;
  private clientKey = "";
  private pendingFactorId: string | null = null;
  private pendingEmail: string | null = null;
  private workspaceId: string | null = null;
  private restoreInFlight: Promise<void> = Promise.resolve();
  private restoreQueued = false;
  private authHookClient: SupabaseClient | null = null;
  private lastRestoreFailure: "transient" | "rejected" | null = null;
  private readonly tableCache: Record<string, string> = {};
  private readonly sessions: ElevationSessionStore;
  private readonly workbookCache: WorkbookCacheStore;
  private readonly documentReviewCache: DocumentReviewCacheStore;
  private readonly cimCache: CimCacheStore;
  private readonly importUndo = new Map<string, { snapshot: FinancialWorkbook; createdLineIds: string[] }>();

  constructor(
    private readonly dataDir: string,
    cipher: Cipher | undefined,
    private readonly getConfig: () => ElevationWorkspaceConfig,
    private readonly files: ElevationFileHost,
    private readonly haloHost?: ElevationHaloHost,
    private readonly onAuthChanged?: ElevationAuthChangedListener,
  ) {
    this.sessions = new ElevationSessionStore(dataDir, cipher);
    this.workbookCache = new WorkbookCacheStore(dataDir, cipher);
    this.documentReviewCache = new DocumentReviewCacheStore(dataDir, cipher);
    this.cimCache = new CimCacheStore(dataDir, cipher);
    this.scheduleRestore();
  }

  private config(): ElevationWorkspaceConfig {
    return cleanElevationWorkspaceConfig(this.getConfig());
  }

  private buildClient(): SupabaseClient | null {
    const cfg = this.config();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      this.client = null;
      this.clientKey = "";
      return null;
    }
    const key = `${cfg.supabaseUrl}\n${cfg.supabaseAnonKey}`;
    if (this.client && this.clientKey === key) return this.client;
    this.clientKey = key;
    this.client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    this.bindAuthPersistence(this.client);
    this.scheduleRestore();
    return this.client;
  }

  private bindAuthPersistence(client: SupabaseClient): void {
    if (this.authHookClient === client) return;
    this.authHookClient = client;
    const auth = client.auth as SupabaseClient["auth"] & {
      onAuthStateChange?: (callback: (event: string, session: Session | null) => void) => unknown;
    };
    auth.onAuthStateChange?.((event, session) => {
      if (!session || this.pendingFactorId) return;
      if (event !== "TOKEN_REFRESHED" && event !== "USER_UPDATED") return;
      if (!this.sessions.read()) return;
      this.persistSession(session);
    });
  }

  private scheduleRestore(): void {
    if (this.restoreQueued) return;
    this.restoreQueued = true;
    this.restoreInFlight = this.restoreSession()
      .catch(() => undefined)
      .finally(() => {
        this.restoreQueued = false;
      });
  }

  private async restoreSession(): Promise<void> {
    const stored = this.sessions.read();
    const client = this.client ?? this.buildClient();
    if (!stored || !client) return;
    this.bindAuthPersistence(client);
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const { data, error } = await client.auth.setSession({
          access_token: stored.access_token,
          refresh_token: stored.refresh_token,
        });
        if (!error) {
          const session = data.session ?? (await client.auth.getSession()).data.session;
          if (session) this.persistSession(session, stored.aal);
          this.lastRestoreFailure = null;
          return;
        }
        lastError = error;
      } catch (error) {
        lastError = error;
      }
      if (classifyElevationRestoreError(lastError) === "rejected") {
        this.sessions.clear();
        this.lastRestoreFailure = "rejected";
        return;
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
      const latest = this.sessions.read();
      if (latest) {
        stored.access_token = latest.access_token;
        stored.refresh_token = latest.refresh_token;
      }
    }
    this.lastRestoreFailure = "transient";
  }

  private async ensureSessionReady(): Promise<void> {
    await this.restoreInFlight;
    const stored = this.sessions.read();
    const client = this.client ?? this.buildClient();
    if (!stored || !client) return;
    this.bindAuthPersistence(client);
    const { data } = await client.auth.getSession();
    if (data.session?.user) return;
    await this.restoreSession();
  }

  private async notifyAuthChanged(): Promise<void> {
    if (!this.onAuthChanged) return;
    const status = await this.authStatus();
    this.onAuthChanged(status);
  }

  private async syncSessionAfterAuth(session: Session | null): Promise<Session | null> {
    if (!session?.access_token || !session.refresh_token) return null;
    const client = this.client ?? this.buildClient();
    if (!client) return session;
    const { data: current } = await client.auth.getSession();
    if (!current.session?.user || current.session.access_token !== session.access_token) {
      const { error } = await client.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      if (error) return null;
    }
    const { data } = await client.auth.getSession();
    return data.session ?? session;
  }

  private persistSession(session: Session | null, aal?: "aal1" | "aal2"): void {
    if (!session?.access_token || !session.refresh_token || !session.user?.id) {
      this.sessions.clear();
      return;
    }
    const previous = this.sessions.read();
    const payload: StoredElevationSession = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? undefined,
      user: { id: session.user.id, email: session.user.email ?? undefined },
      aal: aal ?? previous?.aal,
    };
    this.sessions.write(payload);
  }

  async authStatus(): Promise<ElevationAuthStatus> {
    if (elevationDemoActive()) return elevationDemo.authStatus();
    const cfg = this.config();
    const ref = supabaseProjectRef(cfg.supabaseUrl);
    const client = this.buildClient();
    if (!client) {
      return {
        signedIn: false,
        email: null,
        userId: null,
        mfaRequired: false,
        factorId: null,
        detail: cfg.supabaseAnonKey ? "Sign in with your advisor email." : "Add the Supabase anon key in Settings → Elevation HFC.",
        projectRef: ref,
        workspaceError: null,
      };
    }
    await this.ensureSessionReady();
    const { data } = await client.auth.getSession();
    const session = data.session;
    if (!session?.user) {
      const pending = Boolean(this.pendingFactorId);
      const stored = this.sessions.read();
      if (!pending && stored && this.lastRestoreFailure === "transient") {
        const fullySignedIn = stored.aal !== "aal1";
        return {
          signedIn: fullySignedIn,
          email: stored.user.email ?? null,
          userId: stored.user.id,
          mfaRequired: !fullySignedIn,
          factorId: fullySignedIn ? null : this.pendingFactorId,
          detail: fullySignedIn
            ? "Signed in. Waiting for the network to refresh this advisor session."
            : "Complete two-factor sign-in when the network is available.",
          projectRef: ref,
          workspaceError: null,
        };
      }
      return {
        signedIn: false,
        email: this.pendingEmail,
        userId: null,
        mfaRequired: pending,
        factorId: this.pendingFactorId,
        detail: pending && this.pendingEmail
          ? `Complete two-factor sign-in for ${this.pendingEmail}.`
          : stored
            ? "Restoring your saved advisor session…"
            : "Signed out",
        projectRef: ref,
        workspaceError: null,
      };
    }
    const mfa = await this.needsTotpStep(client);
    if (mfa.needed && mfa.factorId) {
      this.pendingFactorId = mfa.factorId;
      this.pendingEmail = session.user.email ?? this.pendingEmail;
      return {
        signedIn: false,
        email: session.user.email ?? null,
        userId: session.user.id,
        mfaRequired: true,
        factorId: mfa.factorId,
        detail: `Complete two-factor sign-in for ${session.user.email ?? "your advisor account"}.`,
        projectRef: ref,
        workspaceError: null,
      };
    }
    this.persistSession(session, "aal2");
    this.pendingFactorId = null;
    this.pendingEmail = null;
    let workspaceError: string | null = null;
    const linked = await this.resolveWorkspaceLink(session.user.id);
    if (!linked) {
      workspaceError = "No Elevation workspace is linked to this advisor account.";
      this.workspaceId = null;
    } else {
      this.workspaceId = linked;
    }
    return {
      signedIn: true,
      email: session.user.email ?? null,
      userId: session.user.id,
      mfaRequired: false,
      factorId: null,
      detail: workspaceError
        ? `Signed in as ${session.user.email ?? "Advisor"} · workspace link needs attention`
        : `Connected as ${session.user.email ?? "Advisor"} · Row-Level Security Active`,
      projectRef: ref,
      workspaceError,
    };
  }

  private async totpFactorId(client: SupabaseClient): Promise<string | null> {
    const factors = await client.auth.mfa.listFactors();
    return factors.data?.totp?.find((row) => row.status === "verified")?.id ?? null;
  }

  private async needsTotpStep(client: SupabaseClient): Promise<{ needed: boolean; factorId: string | null }> {
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    const factorId = await this.totpFactorId(client);
    const needed = Boolean(
      factorId
      && aal.data?.nextLevel === "aal2"
      && aal.data.currentLevel !== "aal2",
    );
    return { needed, factorId };
  }

  async signIn(email: string, password: string): Promise<ElevationSignInResult> {
    const client = this.buildClient();
    if (!client) return { ok: false, message: "Enter your Supabase public anon key in Settings → Elevation HFC first." };
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return { ok: false, message: "Enter your advisor email." };
    if (!password) return { ok: false, message: "Enter your password." };
    const { data, error } = await client.auth.signInWithPassword({ email: trimmedEmail, password });
    if (error) return { ok: false, message: error.message.slice(0, 240) };
    if (!data.session) return { ok: false, message: "Sign-in did not return a session." };
    const mfa = await this.needsTotpStep(client);
    if (mfa.needed && mfa.factorId) {
      this.pendingFactorId = mfa.factorId;
      this.pendingEmail = trimmedEmail;
      return {
        ok: true,
        mfaRequired: true,
        factorId: mfa.factorId,
        email: trimmedEmail,
        status: "mfa_required",
      };
    }
    const upgraded = await this.syncSessionAfterAuth(data.session);
    if (!upgraded) return { ok: false, message: "Sign-in did not persist a session on this device." };
    this.persistSession(upgraded, "aal2");
    this.pendingFactorId = null;
    this.pendingEmail = null;
    await this.notifyAuthChanged();
    return { ok: true, mfaRequired: false };
  }

  async verifyMfa(code: string, factorId?: string): Promise<ElevationSignInResult> {
    const client = this.buildClient();
    if (!client) return { ok: false, message: "Supabase is not configured." };
    const id = factorId || this.pendingFactorId;
    if (!id) return { ok: false, message: "No MFA factor is pending." };
    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) return { ok: false, message: "Enter the 6-digit code from your authenticator app." };
    const verify = await client.auth.mfa.challengeAndVerify({ factorId: id, code: trimmed });
    if (verify.error) return { ok: false, message: verify.error.message };
    const { data } = await client.auth.getSession();
    if (!data.session) return { ok: false, message: "MFA succeeded but no session was stored." };
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.data?.nextLevel === "aal2" && aal.data.currentLevel !== "aal2") {
      return { ok: false, message: "Authenticator verified, but this session is not at AAL2 yet. Try the code again." };
    }
    const upgraded = await this.syncSessionAfterAuth(data.session);
    if (!upgraded) return { ok: false, message: "MFA succeeded but the session could not be restored on this device." };
    this.persistSession(upgraded, "aal2");
    this.pendingFactorId = null;
    this.pendingEmail = null;
    await this.notifyAuthChanged();
    return { ok: true, mfaRequired: false };
  }

  cancelPendingMfa(): void {
    this.pendingFactorId = null;
    this.pendingEmail = null;
    void this.client?.auth.signOut();
    this.sessions.clear();
    void this.notifyAuthChanged();
  }

  async signOut(): Promise<void> {
    this.pendingFactorId = null;
    this.pendingEmail = null;
    this.workspaceId = null;
    for (const key of Object.keys(this.tableCache)) delete this.tableCache[key];
    if (this.client) await this.client.auth.signOut();
    this.sessions.clear();
    this.lastRestoreFailure = null;
    await this.notifyAuthChanged();
  }

  private async signedIn(): Promise<boolean> {
    const status = await this.authStatus();
    return status.signedIn;
  }

  private async actor(): Promise<{ userId: string | null; email: string }> {
    const status = await this.authStatus();
    return { userId: status.userId, email: status.email ?? "Advisor" };
  }

  private async resolveWorkspaceLink(userId: string): Promise<string | null> {
    if (!this.client) return null;
    try {
      return await resolveWorkspaceId(this.client, this.tableCache, userId);
    } catch {
      return null;
    }
  }

  private async workspace(): Promise<string> {
    if (elevationDemoActive()) return this.workspaceId ?? DEMO_WORKSPACE_ID;
    if (this.workspaceId) return this.workspaceId;
    if (!this.client) throw new Error("signed out");
    const { data } = await this.client.auth.getSession();
    const userId = data.session?.user?.id;
    if (!userId) throw new Error("signed out");
    const id = await this.resolveWorkspaceLink(userId);
    if (!id) throw new Error("No Elevation workspace is linked to this advisor account.");
    this.workspaceId = id;
    return id;
  }

  private guessMime(fileName: string): string {
    const ext = path.extname(fileName).toLowerCase();
    if (ext === ".pdf") return "application/pdf";
    if (ext === ".xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (ext === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (ext === ".png") return "image/png";
    if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
    return "application/octet-stream";
  }

  private async engagementTable(): Promise<string> {
    if (!this.client) throw new Error("signed out");
    const hit = this.tableCache.engagements;
    if (hit) return hit;
    let lastError: unknown = null;
    for (const name of ENGAGEMENT_TABLES) {
      const { error } = await this.client.from(name).select("id").limit(1);
      if (!error) {
        this.tableCache.engagements = name;
        return name;
      }
      lastError = error;
    }
    throw lastError ?? new Error("No engagement table");
  }

  commandCenter(): Promise<ElevationDataResult<ElevationCommandCenter>> {
    if (elevationDemoActive()) {
      const base = elevationDemo.commandCenter();
      if (!base.ok) return Promise.resolve(base);
      return Promise.resolve({
        ok: true,
        data: {
          ...base.data,
          engagements: demoCommandEngagements(),
          kpis: {
            ...base.data.kpis,
            activeEngagements: demoListEngagements("", "active").length,
          },
        },
      });
    }
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadCommandCenter(this.client, this.tableCache);
    });
  }

  listEngagements(search = "", view: ElevationEngagementListView = "active") {
    if (elevationDemoActive()) return Promise.resolve({ ok: true as const, data: demoListEngagements(search, view) });
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const rows = await loadEngagements(this.client, this.tableCache, 200, undefined, view);
      const q = search.trim().toLowerCase();
      if (!q) return rows;
      return rows.filter((row) => `${row.name} ${row.stage} ${row.side}`.toLowerCase().includes(q));
    });
  }

  getEngagement(id: string): Promise<ElevationDataResult<ElevationEngagementDetail | null>> {
    if (elevationDemoActive()) return Promise.resolve({ ok: true, data: demoGetEngagement(id) });
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadEngagementDetail(this.client, this.tableCache, id);
    });
  }

  createEngagement(name: string, extras?: { side?: string; summary?: string; value?: number | null; stage?: string }): Promise<ElevationDataResult<ElevationEngagementDetail>> {
    if (elevationDemoActive()) return Promise.resolve({ ok: true, data: demoCreateEngagement({ name, ...extras }) });
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return createEngagement(this.client, this.tableCache, { name, workspaceId, ...extras });
    });
  }

  archiveEngagement(id: string): Promise<ElevationDataResult<ElevationEngagementDetail>> {
    if (elevationDemoActive()) {
      try {
        return Promise.resolve({ ok: true, data: demoArchiveEngagement(id) });
      } catch (error) {
        return Promise.resolve({ ok: false, code: "error", message: error instanceof Error ? error.message : "Could not archive.", retryable: false });
      }
    }
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      await archiveEngagementRecord(this.client, this.tableCache, id);
      const detail = await loadEngagementDetail(this.client, this.tableCache, id);
      if (!detail) throw new Error("Engagement was archived but could not be reloaded.");
      return { ...detail, archived: true };
    });
  }

  restoreEngagement(id: string): Promise<ElevationDataResult<ElevationEngagementDetail>> {
    if (elevationDemoActive()) {
      try {
        return Promise.resolve({ ok: true, data: demoRestoreEngagement(id) });
      } catch (error) {
        return Promise.resolve({ ok: false, code: "error", message: error instanceof Error ? error.message : "Could not restore.", retryable: false });
      }
    }
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      await restoreEngagementRecord(this.client, this.tableCache, id);
      const detail = await loadEngagementDetail(this.client, this.tableCache, id);
      if (!detail) throw new Error("Engagement was restored but could not be reloaded.");
      return { ...detail, archived: false, archivedAt: null };
    });
  }

  deleteEngagement(id: string, confirmName: string): Promise<ElevationDataResult<true>> {
    if (elevationDemoActive()) {
      try {
        demoDeleteEngagement(id, confirmName);
        return Promise.resolve({ ok: true, data: true });
      } catch (error) {
        return Promise.resolve({ ok: false, code: "error", message: error instanceof Error ? error.message : "Could not delete.", retryable: false });
      }
    }
    return wrapElevation(async (): Promise<true> => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      await deleteEngagementRecord(this.client, this.tableCache, id, confirmName);
      return true;
    });
  }

  setEngagementStage(id: string, stage: string): Promise<ElevationDataResult<true>> {
    return wrapElevation(async (): Promise<true> => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      await updateEngagementStage(this.client, this.tableCache, id, stage);
      return true;
    });
  }

  listClients() {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.clients());
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return loadWorkspaceClients(this.client, this.tableCache, workspaceId);
    });
  }

  clientDashboard(clientId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.clientDashboard(clientId));
    return wrapElevation(async (): Promise<ElevationClientDashboard | null> => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const dashboard = await loadClientDashboard(this.client, this.tableCache, workspaceId, clientId);
      if (!dashboard) return null;
      const questions = await this.listQuestions();
      if (!questions.ok) return dashboard;
      return attachClientQuestions(dashboard, questions.data);
    });
  }

  pipeline() {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.pipeline());
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadPipeline(this.client, this.tableCache);
    });
  }

  inbox() {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.inbox());
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return loadInbox(this.client, this.tableCache, workspaceId);
    });
  }

  approvals() {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadApprovals(this.client, this.tableCache);
    });
  }

  recentUploads() {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadUploads(this.client, this.tableCache, 30);
    });
  }

  openLocalFolder(folder: string): Promise<void> {
    const target = elevationOpenFolderPath(folder);
    if (!target) return Promise.resolve();
    return mkdir(target, { recursive: true })
      .then(() => shell.openPath(target))
      .then(() => undefined);
  }

  openPortal(): Promise<void> {
    return shell.openExternal(ELEVATION_CLIENT_PORTAL_URL);
  }

  pickLocalFiles(defaultPath?: string): Promise<ElevationFilePickResult> {
    const captureFiles = (process.env.HERMES_DESK_DEAL_CAPTURE_FILES ?? "").split(path.delimiter).map((item) => item.trim()).filter(Boolean);
    if (captureFiles.length) {
      return Promise.resolve({ ok: true, paths: captureFiles });
    }
    return this.files.pickFiles(defaultPath)
      .then((paths) => {
        for (const file of paths) rejectJDrive(file);
        return { ok: true as const, paths };
      })
      .catch((error: unknown) => ({
        ok: false as const,
        message: error instanceof Error ? error.message.slice(0, 240) : "Could not open the file picker.",
      }));
  }

  async importLocalFilesToDataRoom(engagementId = ""): Promise<ElevationLocalImportResult> {
    const result = await wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const driveFolder = inspectElevationDriveFolder(this.files.elevationDriveFolder?.() ?? "");
      const base = driveFolder.connected
        ? driveFolder.path
        : elevationOpenFolderPath(this.config().localWorkingFolder);
      if (base) await mkdir(base, { recursive: true });
      const paths = await this.files.pickFiles(base ?? undefined);
      if (!paths.length) return { imported: 0, cancelled: true as const };
      const dealId = engagementId.trim();
      let imported = 0;
      if (dealId) {
        const { userId } = await this.actor();
        for (const filePath of paths) {
          const local = elevationLocalFilePath(filePath);
          const bytes = await this.files.readFile(local);
          const name = path.basename(local);
          const saved = await uploadDocument(this.client, this.tableCache, workspaceId, dealId, userId, {
            name,
            folder: "Command Center import",
            mimeType: this.guessMime(name),
            bytes,
          });
          await this.classifyUploadedDocument(saved);
          imported += 1;
        }
        await this.landHaloImport(dealId);
        return { imported, cancelled: false as const };
      }
      for (const filePath of paths) {
        const local = elevationLocalFilePath(filePath);
        const bytes = await this.files.readFile(local);
        const fileName = path.basename(local);
        await uploadLibraryItem(this.client, this.tableCache, workspaceId, {
          category: "General",
          title: fileName,
          fileName,
          bytes,
          mimeType: this.guessMime(fileName),
        });
        imported += 1;
      }
      return { imported, cancelled: false as const };
    });
    if (!result.ok) return { ok: false, message: result.message };
    if (result.data.cancelled) return { ok: true, imported: 0, cancelled: true };
    return { ok: true, imported: result.data.imported, cancelled: false };
  }

  async gdriveStatus(): Promise<ElevationGdriveStatus> {
    if (elevationDemoActive()) {
      return {
        connected: true,
        oauthConnected: true,
        account: "advisor@elevationhfc.example",
        detail: "Connected — advisor@elevationhfc.example",
        reason: "Connected",
        driveFolder: { path: "", connected: false, reason: "Not set" },
      };
    }
    const driveFolder = inspectElevationDriveFolder(this.files.elevationDriveFolder?.() ?? "");
    const folderStatus = {
      path: driveFolder.path,
      connected: driveFolder.connected,
      reason: driveFolder.reason,
    };
    let oauthConnected = false;
    let account: string | null = null;
    let oauthReason: string;
    try {
      const token = await this.files.gdriveToken();
      if (!token) {
        oauthReason = "Not connected — sign in again";
      } else {
        const live = await verifyElevationGdriveToken(token, this.files.gdriveFetch ?? fetch);
        if (live.ok) {
          oauthConnected = true;
          account = live.email;
          oauthReason = "";
        } else {
          oauthReason = live.reason;
        }
      }
    } catch {
      oauthReason = "Not connected — couldn't verify";
    }
    const connected = driveFolder.connected || oauthConnected;
    let detail: string;
    let reason: string;
    if (driveFolder.connected) {
      detail = `Connected — ${driveFolder.path}`;
      reason = "Connected";
    } else if (oauthConnected && account) {
      detail = `Connected — ${account}`;
      reason = "Connected";
    } else if (!driveFolder.path && !oauthConnected) {
      reason = oauthReason.startsWith("Not connected") ? oauthReason : "Not connected — choose a folder in Settings → Drives";
      detail = reason;
    } else {
      reason = driveFolder.path && !driveFolder.connected ? `Not connected — ${driveFolder.reason}` : oauthReason;
      detail = reason;
    }
    return { connected, detail, oauthConnected, account, reason, driveFolder: folderStatus };
  }

  listDataRoom() {
    if (elevationDemoActive()) {
      const access = [{ role: "owner", tier: "client", ndaSignedAt: "2026-12-01T00:00:00.000Z", revoked: false }];
      const rows: ElevationDataRoomDocument[] = demoAllDealDocuments().map((row) => {
        const share = dataRoomShareLabels(row, row.engagementId === "demo-acme-hvac" ? access : []);
        return { ...row, ...share };
      });
      return Promise.resolve({ ok: true as const, data: rows });
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const [documents, engagements] = await Promise.all([
        listWorkspaceDocuments(this.client, this.tableCache, workspaceId),
        this.listEngagements("", "all"),
      ]);
      const names = new Map((engagements.ok ? engagements.data : []).map((row) => [row.id, row.name]));
      const accessByDeal = new Map<string, Array<{ role: string; tier: string; ndaSignedAt: string | null; revoked: boolean }>>();
      const rows: ElevationDataRoomDocument[] = [];
      for (const document of documents) {
        const engagementId = document.dealId ?? "";
        if (engagementId && !accessByDeal.has(engagementId)) {
          const portal = await loadPortalState(this.client, this.tableCache, workspaceId, engagementId).catch(() => null);
          accessByDeal.set(engagementId, portal?.access ?? []);
        }
        const share = dataRoomShareLabels(document, accessByDeal.get(engagementId) ?? []);
        rows.push({
          id: document.id,
          engagementId,
          engagementName: names.get(engagementId) || "No linked deal",
          name: document.name,
          folder: document.folder,
          mimeType: document.mimeType,
          byteSize: document.byteSize,
          version: document.version,
          createdAt: document.createdAt,
          storagePath: document.storagePath,
          ...share,
        });
      }
      for (const [engagementId, engagementName] of names) {
        const envelopes = await this.listNdaEnvelopes(engagementId);
        if (!envelopes.ok) continue;
        for (const envelope of envelopes.data.envelopes) {
          const signed = envelope.signers.filter((row) => row.status === "signed");
          if (!signed.length) continue;
          const name = `Signed NDA ${envelope.envelopeId}.pdf`;
          if (rows.some((row) => row.engagementId === engagementId && (row.name === name || /signed nda/i.test(row.name)))) continue;
          const share = dataRoomShareLabels({ folder: "NDA", name }, accessByDeal.get(engagementId) ?? []);
          rows.push({
            id: `nda-envelope-${envelope.envelopeId}`,
            engagementId,
            engagementName,
            name,
            folder: "NDA",
            mimeType: "application/pdf",
            byteSize: 0,
            version: 1,
            createdAt: envelope.updatedAt,
            storagePath: `webos-envelope:${envelope.envelopeId}`,
            ...share,
          });
        }
      }
      return rows;
    });
  }

  listDocuments(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve({ ok: true as const, data: demoDealDocuments(engagementId) });
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const docs = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId);
      const envelopes = await this.listNdaEnvelopes(engagementId);
      if (!envelopes.ok) return docs;
      const extra = envelopes.data.envelopes.flatMap((envelope) => {
        const signed = envelope.signers.filter((row) => row.status === "signed");
        if (!signed.length) return [];
        const name = `Signed NDA ${envelope.envelopeId}.pdf`;
        if (docs.some((row) => row.name === name || /signed nda/i.test(row.name))) return [];
        return [{
          id: `nda-envelope-${envelope.envelopeId}`,
          name,
          folder: "NDA",
          mimeType: "application/pdf",
          byteSize: 0,
          version: 1,
          createdAt: envelope.updatedAt,
          storagePath: `webos-envelope:${envelope.envelopeId}`,
        }];
      });
      return [...extra, ...docs];
    });
  }

  uploadFromLocal(engagementId: string, folder: string) {
    if (elevationDemoActive()) {
      const document = {
        id: `demo-upload-${Date.now().toString(16)}`,
        name: "Uploaded example.pdf",
        folder: folder.trim() || "Financials",
        mimeType: "application/pdf",
        byteSize: 12_000,
        version: 1,
        createdAt: new Date().toISOString(),
        storagePath: "demo/upload.pdf",
      };
      const filed = demoClassifyName(document.name);
      const placed = { ...document, name: filed.folder ? filed.name : document.name, folder: filed.folder || document.folder };
      demoAddDocument(engagementId, placed);
      return Promise.resolve({ ok: true as const, data: [placed] });
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const paths = await this.files.pickFiles();
      const uploaded: ElevationDocument[] = [];
      for (const filePath of paths) {
        const local = elevationLocalFilePath(filePath);
        const bytes = await this.files.readFile(local);
        const name = path.basename(local);
        const saved = await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name,
          folder: folder.trim().slice(0, 200) || "Advisor uploads",
          mimeType: this.guessMime(name),
          bytes,
        });
        uploaded.push(await this.classifyUploadedDocument(saved));
      }
      await this.landHaloImport(engagementId);
      return uploaded;
    });
  }

  saveDocumentToLocal(engagementId: string, documentId: string) {
    if (elevationDemoActive()) {
      return Promise.resolve({ ok: true as const, data: { folder: "C:\\Elevation HFC\\Deals", file: `C:\\Elevation HFC\\Deals\\${documentId}.pdf` } });
    }
    if (documentId.startsWith("nda-envelope-")) {
      return this.downloadEnvelopePdf(engagementId, documentId.slice("nda-envelope-".length));
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const linkedId = engagementId.trim();
      const detail = linkedId ? await loadEngagementDetail(this.client, this.tableCache, linkedId) : null;
      if (linkedId && !detail) throw new Error("Engagement not found.");
      const file = await downloadDocumentBytes(this.client, this.tableCache, workspaceId, documentId);
      if (!file) throw new Error("Document could not be downloaded.");
      const folder = engagementDealFolder(this.config().localWorkingFolder, detail?.name || "Data Room");
      await mkdir(folder, { recursive: true });
      const target = path.win32.join(folder, file.name);
      rejectJDrive(target);
      await writeFile(target, file.bytes);
      return { folder, file: target };
    });
  }

  listGdriveFiles(query = "") {
    if (elevationDemoActive()) {
      const files = [
        { id: "demo-appraisal", name: "Example Appraisal Review.pdf", mimeType: "application/pdf" },
        { id: "demo-pl", name: "Example_PL_2024.pdf", mimeType: "application/pdf" },
        { id: "demo-tax", name: "Example_2024_Tax_Return.pdf", mimeType: "application/pdf" },
      ];
      const q = query.trim().toLowerCase();
      return Promise.resolve({ ok: true as const, data: files.filter((file) => !q || file.name.toLowerCase().includes(q)) });
    }
    return wrapElevation(async () => {
      const live = await this.gdriveStatus();
      if (!live.oauthConnected) throw new Error(live.reason || "Choose your Elevation Google Drive folder in Settings → Drives");
      const token = await this.files.gdriveToken();
      if (!token) throw new Error("Not connected — sign in again");
      const hits = await this.files.gdriveSearch(query);
      return hits.filter((file) => file.mimeType !== "application/vnd.google-apps.folder");
    });
  }

  importFromGdrive(engagementId: string, folder: string, fileId = "") {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const live = await this.gdriveStatus();
      if (!live.oauthConnected) throw new Error(live.reason || "Choose your Elevation Google Drive folder in Settings → Drives");
      const token = await this.files.gdriveToken();
      if (!token) throw new Error("Not connected — sign in again");
      const chosenId = fileId.trim();
      if (!chosenId) throw new Error("Choose a file from Elevation Google Drive.");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const downloaded = await this.files.gdriveDownload(chosenId);
      if (!downloaded) throw new Error("Could not download the Drive file.");
      const saved = await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
        name: downloaded.name,
        folder: folder.trim().slice(0, 200) || "Google Drive",
        mimeType: downloaded.mimeType,
        bytes: downloaded.bytes,
      });
      const filed = await this.classifyUploadedDocument(saved);
      await this.landHaloImport(engagementId);
      return filed;
    });
  }

  private async classifyUploadedDocument(document: ElevationDocument): Promise<ElevationDocument> {
    const token = await this.advisorAccessToken();
    if (!token.ok) return document;
    const classified = await postManagedDocument({
      token: token.token,
      body: { action: "classify", documentId: document.id },
    });
    if (!classified.ok || !("folder" in classified.data)) return document;
    return { ...document, name: classified.data.name, folder: classified.data.folder };
  }

  renameDocument(documentId: string, name: string) {
    if (elevationDemoActive()) {
      try {
        return Promise.resolve({ ok: true as const, data: demoRenameDocument(documentId, name) });
      } catch (error) {
        return Promise.resolve({ ok: false as const, code: "error" as const, message: error instanceof Error ? error.message : "The document could not be renamed.", retryable: false });
      }
    }
    return this.mutateDocument({ action: "rename", documentId, name });
  }

  moveDocument(documentId: string, folder: string) {
    if (elevationDemoActive()) {
      try {
        return Promise.resolve({ ok: true as const, data: demoMoveDocument(documentId, folder) });
      } catch (error) {
        return Promise.resolve({ ok: false as const, code: "error" as const, message: error instanceof Error ? error.message : "The document could not be moved.", retryable: false });
      }
    }
    return this.mutateDocument({ action: "move", documentId, folder });
  }

  deleteDocument(documentId: string, confirmName: string) {
    if (elevationDemoActive()) {
      try {
        demoDeleteDocument(documentId, confirmName);
        return Promise.resolve({ ok: true as const, data: true as const });
      } catch (error) {
        return Promise.resolve({ ok: false as const, code: "error" as const, message: error instanceof Error ? error.message : "The document could not be deleted.", retryable: false });
      }
    }
    return wrapElevation(async () => {
      const token = await this.advisorAccessToken();
      if (!token.ok) throw new Error(token.message);
      const result = await postManagedDocument({ token: token.token, body: { action: "delete", documentId, confirmName } });
      if (!result.ok) throw new Error(result.message);
      return true as const;
    });
  }

  removeWorkspaceTemplate(itemId: string, confirmTitle: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.removeTemplate(itemId, confirmTitle));
    return wrapElevation(async () => {
      if (itemId.startsWith("builtin:") || itemId.startsWith("shipped:")) throw new Error("Built-in templates stay in the library.");
      const token = await this.advisorAccessToken();
      if (!token.ok) throw new Error(token.message);
      const result = await postManagedDocument({ token: token.token, body: { action: "remove-template", itemId, confirmTitle } });
      if (!result.ok) throw new Error(result.message);
      return true as const;
    });
  }

  private mutateDocument(body: Record<string, unknown>) {
    return wrapElevation(async () => {
      const token = await this.advisorAccessToken();
      if (!token.ok) throw new Error(token.message);
      const result = await postManagedDocument({ token: token.token, body });
      if (!result.ok) throw new Error(result.message);
      if (!("folder" in result.data)) throw new Error("The document could not be updated.");
      return {
        id: result.data.id,
        name: result.data.name,
        folder: result.data.folder,
        mimeType: "application/octet-stream",
        byteSize: 0,
        version: 1,
        createdAt: null,
        storagePath: "",
      };
    });
  }

  async dealOwnership(engagementId: string) {
    if (elevationDemoActive()) return { ok: true as const, data: demoOwnership(engagementId) };
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchDealOwnership({ token: token.token, dealId: engagementId });
    return result.ok ? result : this.desktopFail(result);
  }

  async saveDealOwnership(engagementId: string, rows: ElevationOwnerRow[]) {
    if (elevationDemoActive()) return { ok: true as const, data: saveDemoOwnership(engagementId, rows) };
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await saveDealOwnershipRemote({ token: token.token, dealId: engagementId, rows });
    return result.ok ? result : this.desktopFail(result);
  }

  async relationships() {
    if (elevationDemoActive()) {
      return {
        ok: true as const,
        data: demoRelationships().map((group) => ({
          dealId: group.dealId,
          businessName: group.businessName,
          people: group.people.map((person) => ({ id: person.id, name: person.name, role: person.role, kind: "owner", email: person.email })),
        })),
      };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchRelationships({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  private demoSettings(): DeskWorkspaceSettings {
    return {
      canEdit: true,
      credit: [{ id: "for-profit", name: "Operating for-profit business", enabled: true, group: "eligibility" }],
      catalog: {
        types: [{ id: "business_acquisition", kind: "transaction", label: "Business Acquisition", enabled: true }],
        items: [{ id: "doc_tax_returns", title: "Tax return — most recent year", group: "Package documents", everyDeal: true, typeIds: [], enabled: true }],
      },
      layouts: [{ id: "shipped-sde_bridge-v1", name: "SDE / EBITDA bridge", version: 1, lines: ["Revenue", "Net income"], base: "sde_bridge" }],
      modules: [{ key: "workflows", label: "Workflows", enabled: true }],
      routing: [{ task: "halo_analysis", label: "Halo Analysis", model: "claude-sonnet-5-5" }],
      models: [{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" }],
      usage: [],
      memories: [{ id: "demo-memory", scope: "workspace", body: "Acme HVAC prefers afternoon calls.", createdAt: "2026-12-20T12:00:00.000Z" }],
      workflows: [{ id: "demo-workflow", name: "Example intake review", status: "active", description: "Invented workflow" }],
      devices: [{ id: "demo-device", name: "Example office laptop", createdAt: "2026-12-20T12:00:00.000Z" }],
    };
  }

  async workspaceSettings() {
    if (elevationDemoActive()) return { ok: true as const, data: this.demoSettings() };
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchWorkspaceSettings({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  async saveWorkspaceSettings(body: Record<string, unknown>) {
    if (elevationDemoActive()) return { ok: true as const, data: this.demoSettings() };
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postWorkspaceSettings({ token: token.token, body });
    return result.ok ? result : this.desktopFail(result);
  }

  async listMfaFactors() {
    if (elevationDemoActive()) return { ok: true as const, data: [{ id: "demo-factor", name: "Example authenticator", status: "verified" }] };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Sign in before managing authenticators.", retryable: false };
    const listed = await client.auth.mfa.listFactors();
    if (listed.error || !listed.data) return { ok: false as const, code: "error" as const, message: "Authenticators could not be loaded.", retryable: true };
    return { ok: true as const, data: (listed.data.totp ?? []).map((row) => ({ id: row.id, name: row.friendly_name || "Authenticator", status: row.status })) };
  }

  async startMfaEnrollment() {
    if (elevationDemoActive()) return { ok: true as const, data: { factorId: "demo-factor-new", secret: "EXAMPLESECRET" } };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Sign in before adding an authenticator.", retryable: false };
    const enrolled = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Elevate OS" });
    if (enrolled.error || !enrolled.data) return { ok: false as const, code: "error" as const, message: enrolled.error?.message?.slice(0, 180) || "Authenticator setup could not be started.", retryable: false };
    return { ok: true as const, data: { factorId: enrolled.data.id, secret: enrolled.data.totp.secret } };
  }

  async verifyMfaEnrollment(factorId: string, code: string) {
    if (elevationDemoActive()) return { ok: true as const, data: true as const };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Sign in before verifying an authenticator.", retryable: false };
    const verified = await client.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    if (verified.error) return { ok: false as const, code: "error" as const, message: "The authenticator code did not match.", retryable: false };
    return { ok: true as const, data: true as const };
  }

  async removeMfaFactor(factorId: string) {
    if (elevationDemoActive()) return { ok: true as const, data: true as const };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Sign in before removing an authenticator.", retryable: false };
    const removed = await client.auth.mfa.unenroll({ factorId });
    if (removed.error) return { ok: false as const, code: "error" as const, message: removed.error.message.slice(0, 180), retryable: false };
    return { ok: true as const, data: true as const };
  }

  async changeAdvisorPassword(current: string, nextPassword: string, code: string) {
    if (elevationDemoActive()) return { ok: true as const, data: true as const };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Sign in before changing the password.", retryable: false };
    const { data } = await client.auth.getUser();
    const email = data.user?.email ?? "";
    const check = await client.auth.signInWithPassword({ email, password: current });
    if (check.error) return { ok: false as const, code: "error" as const, message: "The current password did not match.", retryable: false };
    const factorId = await this.totpFactorId(client);
    if (factorId) {
      const verified = await client.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
      if (verified.error) return { ok: false as const, code: "error" as const, message: "The authenticator code did not match.", retryable: false };
    }
    if (nextPassword.length < 8) return { ok: false as const, code: "error" as const, message: "Use a longer password.", retryable: false };
    const updated = await client.auth.updateUser({ password: nextPassword });
    if (updated.error) return { ok: false as const, code: "error" as const, message: updated.error.message.slice(0, 180), retryable: false };
    return { ok: true as const, data: true as const };
  }

  async requestPasswordReset(email: string) {
    if (elevationDemoActive()) return { ok: true as const, data: "Demo mode does not send a reset email." };
    const client = this.client ?? this.buildClient();
    if (!client) return { ok: false as const, code: "signed-out" as const, message: "Enter the Supabase project before requesting a reset.", retryable: false };
    const trimmed = email.trim();
    if (!trimmed) return { ok: false as const, code: "error" as const, message: "Enter the advisor email.", retryable: false };
    const sent = await client.auth.resetPasswordForEmail(trimmed);
    if (sent.error) return { ok: false as const, code: "error" as const, message: sent.error.message.slice(0, 180), retryable: false };
    return { ok: true as const, data: "Password reset email requested." };
  }

  async limitedPartners() {
    if (elevationDemoActive()) {
      return { ok: true as const, data: [{ email: "partner@examplelp.test", access: "read-only" as const }] satisfies DeskLimitedPartner[] };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchLimitedPartners({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  async limitedPartnerAction(body: Record<string, unknown>) {
    if (elevationDemoActive()) {
      if (body.action === "remove" && body.confirmEmail !== body.email) {
        return { ok: false as const, code: "error" as const, message: "Type the limited partner email to remove it.", retryable: false };
      }
      const current = await this.limitedPartners();
      if (!current.ok) return current;
      const rows = current.data as DeskLimitedPartner[];
      const email = String(body.email ?? "").trim().toLowerCase();
      const next = body.action === "remove"
        ? rows.filter((row) => row.email !== email)
        : [...rows.filter((row) => row.email !== email), { email, access: "read-only" as const }];
      return { ok: true as const, data: next };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postLimitedPartner({ token: token.token, body });
    return result.ok ? result : this.desktopFail(result);
  }

  async dealCollaborators(dealId: string) {
    if (elevationDemoActive()) {
      return {
        ok: true as const,
        data: {
          dealId,
          collaborators: [{ id: "demo-collab-1", role: "Accountant / CPA", name: "Casey Nguyen", firm: "Example Tax LLC", email: "casey@examplecpa.test", phone: "", status: "Active", permission: "view" as const }],
          roles: ["Accountant / CPA", "Attorney", "Co-Broker", "Insurance Agent", "Bank BDO"],
          statuses: ["Active", "Invited", "Verified"],
          permissions: ["view", "edit"],
        } satisfies DeskCollaboratorBoard,
      };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchCollaborators({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async collaboratorAction(dealId: string, body: Record<string, unknown>) {
    if (elevationDemoActive()) {
      const board = await this.dealCollaborators(dealId);
      if (!board.ok) return board;
      const current = board.data as DeskCollaboratorBoard;
      if (body.action === "remove") {
        const row = current.collaborators.find((item) => item.id === body.id);
        if (!row || body.confirmName !== row.name) return { ok: false as const, code: "error" as const, message: "Type the collaborator name to remove them.", retryable: false };
        return { ok: true as const, data: { ...current, collaborators: current.collaborators.filter((item) => item.id !== row.id) } };
      }
      const name = String(body.name ?? "").trim();
      if (!name) return { ok: false as const, code: "error" as const, message: "Enter the collaborator name.", retryable: false };
      return {
        ok: true as const,
        data: {
          ...current,
          collaborators: [...current.collaborators, {
            id: "demo-collab-new",
            role: String(body.role ?? "Accountant / CPA"),
            name,
            firm: String(body.firm ?? ""),
            email: String(body.email ?? ""),
            phone: String(body.phone ?? ""),
            status: String(body.status ?? "Invited"),
            permission: body.permission === "edit" ? "edit" as const : "view" as const,
          }],
        },
      };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postCollaborator({ token: token.token, body: { ...body, dealId } });
    return result.ok ? result : this.desktopFail(result);
  }

  async buyersBoard(dealId: string) {
    if (elevationDemoActive()) {
      return {
        ok: true as const,
        data: {
          buyers: [{ id: "demo-buyer-1", organization: "Example Buyer LLC", contactName: "Riley Chen", email: "buyer@examplehvac.test", tier: "teaser", ndaSigned: false, revoked: false }],
          pendingInvites: [{ id: "demo-buyer-invite", organization: "Summit Plumbing Group", contactName: "Sam Ortiz", email: "sam@examplebuyer.test", tier: "teaser", expiresAt: "2027-01-09T12:00:00.000Z" }],
          qualifications: [{ id: "demo-buyer-qual", title: "Buyer qualification", detail: "Example Buyer LLC · funds confirmed for the asking range.", createdAt: "2026-12-20T12:00:00.000Z" }],
          questions: [{ id: "demo-buyer-q", title: "Buyer question", detail: "Is the service fleet included?", createdAt: "2026-12-20T12:00:00.000Z" }],
          tours: [],
          cpaLinks: [],
        } satisfies DeskBuyersBoard,
      };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchBuyersBoard({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async buyersAction(dealId: string, body: Record<string, unknown>) {
    if (elevationDemoActive()) {
      if (body.action === "cpa") return { ok: true as const, data: { url: "https://elevate-web-os.vercel.app/portal/cpa/example-accountant-link", expiresAt: "2027-01-02T20:00:00.000Z" } };
      if (body.action === "invite") return { ok: true as const, data: { url: "https://elevate-web-os.vercel.app/portal/example-buyer-invite", expiresAt: "2027-01-09T12:00:00.000Z" } };
      const board = await this.buyersBoard(dealId);
      return board;
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postBuyersAction({ token: token.token, body: { ...body, dealId } });
    return result.ok ? result : this.desktopFail(result);
  }

  async clientPipeline() {
    if (elevationDemoActive()) {
      const deals = demoRelationships();
      return {
        ok: true as const,
        data: {
          groups: deals.map((group) => ({
            key: group.dealId,
            email: group.people[0]?.email ?? "",
            deals: [{ id: group.dealId, businessName: group.businessName, contactName: group.people[0]?.name ?? "", stage: "Intake" }],
          })),
          stillNeeded: deals.map((group) => ({
            dealId: group.dealId,
            businessName: group.businessName,
            stage: group.dealId === "demo-summit-plumbing" ? "Marketing" : group.dealId === "demo-river-retail" ? "LOI" : "Diligence",
            stillNeeded: group.dealId === "demo-acme-hvac" ? 2 : 1,
          })),
        },
      };
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchClientGroups({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  listContacts(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve({ ok: true as const, data: demoDealContacts(engagementId) });
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listEngagementContacts(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  saveContact(engagementId: string, contact: ElevationContact) {
    if (elevationDemoActive()) {
      try {
        return Promise.resolve({ ok: true as const, data: demoSaveContact(engagementId, contact) });
      } catch (error) {
        return Promise.resolve({ ok: false as const, code: "error" as const, message: error instanceof Error ? error.message : "Could not save contact.", retryable: false });
      }
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      return saveEngagementContact(this.client, this.tableCache, workspaceId, engagementId, userId, contact);
    });
  }

  deleteContact(participantId: string) {
    return wrapElevation(async (): Promise<true> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      await deleteEngagementContact(this.client, this.tableCache, workspaceId, participantId);
      return true;
    });
  }

  updateClosing(engagementId: string, patch: ElevationClosingPatch) {
    return wrapElevation(async (): Promise<true> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const table = await this.engagementTable();
      await updateClosingDetails(this.client, this.tableCache, workspaceId, engagementId, userId, table, patch);
      return true;
    });
  }

  checklist(engagementId: string) {
    if (elevationDemoActive()) {
      const rows = demoDealChecklist(engagementId);
      if (rows.length) return Promise.resolve({ ok: true as const, data: rows });
      return Promise.resolve(elevationDemo.checklist());
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const docs = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId);
      return loadChecklist(this.client, this.tableCache, workspaceId, engagementId, docs.map((row) => row.name));
    });
  }

  saveChecklist(engagementId: string, itemId: string, status: ElevationChecklistStatus, notes: string) {
    return wrapElevation(async (): Promise<ElevationChecklistItem[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const docs = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId);
      return saveChecklistItem(this.client, this.tableCache, workspaceId, engagementId, userId, itemId, status, notes, docs.map((row) => row.name));
    });
  }

  addChecklist(engagementId: string, title: string, group: string) {
    return wrapElevation(async (): Promise<ElevationChecklistItem[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const docs = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId);
      return addChecklistItem(this.client, this.tableCache, workspaceId, engagementId, userId, title, group, docs.map((row) => row.name));
    });
  }

  library(search = "", category = "all") {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.templates(search, category === "all" ? "all" : category));
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listLibrary(this.client, this.tableCache, workspaceId, search, category);
    });
  }

  uploadLibraryFromLocal(category: string, title: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const paths = await this.files.pickFiles();
      const filePath = paths[0];
      if (!filePath) throw new Error("No file was selected.");
      const local = elevationLocalFilePath(filePath);
      const bytes = await this.files.readFile(local);
      const fileName = path.basename(local);
      return uploadLibraryItem(this.client, this.tableCache, workspaceId, {
        category,
        title: title.trim() || fileName,
        fileName,
        bytes,
        mimeType: this.guessMime(fileName),
      });
    });
  }

  saveLibraryToLocal(itemId: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const file = await downloadLibraryPayload(this.client, this.tableCache, workspaceId, itemId);
      if (!file) throw new Error("This library item has no downloadable file payload.");
      const folder = engagementDealFolder(this.config().localWorkingFolder, "Library");
      await mkdir(folder, { recursive: true });
      const target = path.win32.join(folder, file.fileName);
      rejectJDrive(target);
      await writeFile(target, file.bytes);
      return { folder, file: target };
    });
  }

  templates(search = "", category = "all") {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.templates(search, category));
    return wrapElevation(async (): Promise<ElevationLibraryItem[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      let local: ElevationLibraryItem[];
      try {
        local = await listTemplates(this.client, this.tableCache, workspaceId, search, category);
      } catch {
        local = [];
      }
      const remote = await this.webOsLibraryItems(search, category, "template");
      const web = remote.ok ? remote.data.map((row) => ({
        id: row.id,
        kind: row.kind,
        category: row.category,
        title: row.title,
        description: row.description,
        fileName: row.fileName,
        updatedAt: row.updatedAt,
        source: row.source,
      })) : [];
      const merged = mergeLibraryItems(web, local.map((row) => ({ ...row, source: row.source ?? "supabase" as const })));
      const q = search.trim().toLowerCase();
      return merged.filter((item) => {
        if (category && category !== "all" && item.category.toLowerCase() !== category.toLowerCase()) return false;
        if (!q) return true;
        return `${item.title} ${item.description} ${item.fileName} ${item.category}`.toLowerCase().includes(q);
      });
    });
  }

  uploadTemplatesFromLocal(input: ElevationTemplateUpload) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.uploadTemplates(input));
    return wrapElevation(async (): Promise<ElevationLibraryItem[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const paths = await this.files.pickFiles();
      if (!paths.length) throw new Error("No file was selected.");
      const uploaded: ElevationLibraryItem[] = [];
      for (const filePath of paths) {
        const local = elevationLocalFilePath(filePath);
        const bytes = await this.files.readFile(local);
        const fileName = path.basename(local);
        uploaded.push(await uploadTemplateItem(this.client, this.tableCache, workspaceId, {
          title: input.title.trim() || fileName.replace(/\.[^.]+$/, ""),
          description: input.description,
          category: input.category,
          fileName,
          bytes,
        }));
      }
      return uploaded;
    });
  }

  private async writeTemplateLocal(itemId: string): Promise<{ folder: string; file: string; fileName: string }> {
    const shippedName = itemId.startsWith("shipped:")
      ? itemId.slice("shipped:".length)
      : itemId.startsWith("builtin:")
        ? itemId.slice("builtin:".length)
        : "";
    const remote = await this.downloadWebOsLibraryFile(shippedName ? { name: shippedName } : { id: itemId });
    if (remote.ok) return { folder: remote.data.folder, file: remote.data.file, fileName: remote.data.file.split(/[\\/]/).pop() || "template.bin" };
    if (!this.client) throw new Error("signed out");
    const workspaceId = await this.workspace();
    const file = await downloadTemplatePayload(this.client, this.tableCache, workspaceId, itemId);
    if (!file) throw new Error(remote.ok === false ? remote.message : "This template has no downloadable file.");
    const folder = engagementDealFolder(this.config().localWorkingFolder, "Forms and Templates");
    await mkdir(folder, { recursive: true });
    const target = path.win32.join(folder, file.fileName);
    rejectJDrive(target);
    await writeFile(target, file.bytes);
    return { folder, file: target, fileName: file.fileName };
  }

  openTemplate(itemId: string) {
    if (elevationDemoActive()) {
      return Promise.resolve({ ok: true as const, data: { file: `C:\\Elevation HFC\\Deals\\Forms and Templates\\${itemId}.pdf` } });
    }
    return wrapElevation(async () => {
      const saved = await this.writeTemplateLocal(itemId);
      await this.openLocalFile(saved.file);
      return { file: saved.file };
    });
  }

  downloadTemplate(itemId: string) {
    if (elevationDemoActive()) {
      return Promise.resolve({ ok: true as const, data: { folder: "C:\\Elevation HFC\\Deals\\Forms and Templates", file: `C:\\Elevation HFC\\Deals\\Forms and Templates\\${itemId}.pdf` } });
    }
    return wrapElevation(async () => {
      const saved = await this.writeTemplateLocal(itemId);
      return { folder: saved.folder, file: saved.file };
    });
  }

  addTemplateToDeal(itemId: string, dealId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.addTemplateToDeal(itemId, dealId));
    return wrapElevation(async (): Promise<ElevationDocument> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const preloaded = await this.shippedTemplatePayload(itemId);
      const result = await addTemplateToDeal(this.client, this.tableCache, workspaceId, userId, itemId, dealId, preloaded);
      return result.document;
    });
  }

  requestTemplateFromClient(itemId: string, dealId: string, note: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.requestTemplate(itemId, dealId, note));
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const preloaded = await this.shippedTemplatePayload(itemId);
      return requestTemplateFromClient(this.client, this.tableCache, workspaceId, userId, itemId, dealId, note, preloaded);
    });
  }

  private async shippedTemplatePayload(itemId: string): Promise<import("./data-templates").TemplateFilePayload | undefined> {
    if (!itemId.startsWith("shipped:") && !itemId.startsWith("builtin:")) return undefined;
    const name = itemId.replace(/^(shipped|builtin):/, "");
    const token = await this.advisorAccessToken();
    if (!token.ok) throw new Error(token.message);
    const file = await fetchWebOsLibraryFile({ token: token.token, name });
    if (!file.ok) throw new Error(file.message);
    return {
      fileName: file.data.fileName,
      bytes: Buffer.from(file.data.bytes),
      item: {
        id: itemId,
        kind: "template",
        category: "form",
        title: file.data.fileName,
        description: "",
        fileName: file.data.fileName,
        updatedAt: null,
        source: "builtin",
      },
    };
  }

  private async faqFigures(engagementId: string): Promise<ElevationBuyerFaq> {
    const detail = elevationDemoActive() ? demoEngagementDetailSafe(engagementId) : await this.requireEngagement(engagementId);
    const { workbook } = await this.loadWorkbookMerged(engagementId);
    const metrics = computeAllMetrics(workbook);
    const latest = [...metrics].reverse().find((row) => row.revenue != null || row.sde != null || row.netIncome != null) ?? metrics[metrics.length - 1];
    return {
      businessName: detail?.name ?? "",
      revenue: formatMoneyFigure(latest?.revenue ?? null),
      netIncome: formatMoneyFigure(latest?.netIncome ?? null),
      grossSde: formatMoneyFigure(latest?.sde ?? null),
      answers: {},
    };
  }

  dealPackage(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.dealPackage());
    return wrapElevation(async (): Promise<ElevationDealPackage> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const listing = await loadListingDraft(this.client, this.tableCache, workspaceId, engagementId);
      const answers = await loadBuyerFaq(this.client, this.tableCache, workspaceId, engagementId);
      const figures = await this.faqFigures(engagementId);
      const cim = await this.loadCimList(engagementId);
      const status = dealPackageStatus({ listing, cim, faq: answers });
      return {
        listing,
        faq: { ...figures, answers },
        listingStatus: status.listing,
        cimStatus: status.cim,
        faqStatus: status.faq,
      };
    });
  }

  saveListing(engagementId: string, draft: ElevationListingDraft) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.saveListing(draft));
    return wrapElevation(async (): Promise<ElevationListingDraft> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      return saveListingDraft(this.client, this.tableCache, workspaceId, engagementId, userId, draft as ListingDraft);
    });
  }

  generateBuyerFaq(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.generateFaq());
    return wrapElevation(async (): Promise<ElevationBuyerFaq> => {
      const figures = await this.faqFigures(engagementId);
      return { ...figures, answers: generateFaqFromFigures(figures) };
    });
  }

  saveFaq(engagementId: string, answers: Record<string, string>) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.saveFaq(answers));
    return wrapElevation(async (): Promise<ElevationBuyerFaq> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const saved = await saveBuyerFaq(this.client, this.tableCache, workspaceId, engagementId, userId, answers);
      const figures = await this.faqFigures(engagementId);
      return { ...figures, answers: saved };
    });
  }

  exportBuyerFaq(engagementId: string) {
    return wrapElevation(async () => {
      const pack = await this.dealPackage(engagementId);
      if (!pack.ok) throw new Error(pack.message);
      const detail = elevationDemoActive()
        ? { name: pack.data.faq.businessName || "Engagement" }
        : await this.requireEngagement(engagementId);
      const folder = exportsFolder(this.config().localWorkingFolder, detail.name);
      rejectJDrive(folder);
      await mkdir(folder, { recursive: true });
      const fileName = `${detail.name.replace(/[^A-Za-z0-9]+/g, "-")}-Buyer-FAQ.md`;
      const filePath = path.win32.join(folder, fileName);
      const markdown = exportFaqMarkdown(pack.data.faq, pack.data.faq.answers);
      await writeFile(filePath, markdown, "utf8");
      return { folder, filePath };
    });
  }

  applyHaloAction(action: unknown) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.applyHaloAction((action ?? {}) as never));
    return wrapElevation(async (): Promise<ElevationHaloActionResult> => {
      if (!action || typeof action !== "object") throw new Error("Halo action was missing.");
      const row = action as { type?: string; engagementId?: string; note?: string; label?: string; amount?: number; periodId?: string };
      const engagementId = String(row.engagementId ?? "");
      if (!engagementId) throw new Error("Open an engagement before saving this Halo action.");
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      if (row.type === "add_deal_note") {
        const note = applyDealNote(String(row.note ?? ""));
        await appendDealActivity(this.client, this.tableCache, {
          workspaceId,
          actorId: userId,
          kind: "Deal note",
          title: "Deal note",
          detail: note,
          entityType: "deal",
          entityId: engagementId,
        });
        return { saved: true, message: "Deal note saved." };
      }
      if (row.type === "update_workbook_note") {
        const { workbook } = await this.loadWorkbookMerged(engagementId);
        const next = applyWorkbookNote(workbook, String(row.note ?? ""));
        const saved = await this.persistWorkbookStrict({ ...next, syncPending: true });
        if (saved.advisorNote !== next.advisorNote) throw new Error("Workbook note was not saved.");
        return { saved: true, message: saved.sharedWorkbookSynced === false ? "Workbook note saved on this desk. The web workbook was not updated." : "Workbook note saved to Supabase." };
      }
      if (row.type === "add_workbook_adjustment") {
        const { workbook } = await this.loadWorkbookMerged(engagementId);
        const next = applyWorkbookAdjustment(workbook, String(row.label ?? ""), Number(row.amount), row.periodId);
        const saved = await this.persistWorkbookStrict({ ...next, syncPending: true });
        if (saved.addBacks.length !== next.addBacks.length) {
          throw new Error("Workbook adjustment was not saved.");
        }
        return { saved: true, message: saved.sharedWorkbookSynced === false ? "Workbook adjustment saved on this desk. The web workbook was not updated." : "Workbook adjustment saved to Supabase." };
      }
      if (row.type === "set_workbook_cells") {
        const cells = Array.isArray((row as { cells?: unknown }).cells) ? (row as { cells: Array<{ statement: string; lineKey: string; periodId: string; value: number | null; label?: string }> }).cells : [];
        const { workbook } = await this.loadWorkbookMerged(engagementId);
        const next = applyWorkbookCells(workbook, cells);
        const saved = await this.persistWorkbookStrict({ ...next, syncPending: true });
        return { saved: true, message: saved.sharedWorkbookSynced === false ? "Workbook cells saved on this desk. The web workbook was not updated." : "Workbook cells saved to Supabase." };
      }
      throw new Error("That Halo action is not saved here.");
    });
  }

  auditLog(engagementId = "") {
    if (elevationDemoActive()) {
      if (demoAuditCleared) return Promise.resolve({ ok: true as const, data: [] });
      return Promise.resolve({
        ok: true as const,
        data: [
          { id: "demo-audit-1", kind: "Portal", title: "Portal invitation", detail: "Example client portal invitation recorded.", createdAt: "2026-12-22T11:00:00.000Z", engagementId: "demo-acme-hvac", engagementName: "Acme HVAC Services", source: "activity" as const },
          { id: "demo-audit-2", kind: "Workbook audit", title: "Revenue", detail: "Example data · Avery Lang · sde", createdAt: "2026-12-21T16:00:00.000Z", engagementId: "demo-acme-hvac", engagementName: "Acme HVAC Services", source: "workbook" as const },
          { id: "demo-audit-3", kind: "Agent session", title: "Example SDE review", detail: "Example data · 2 steps", createdAt: "2026-12-21T17:10:00.000Z", engagementId: "demo-acme-hvac", engagementName: "Acme HVAC Services", source: "agent" as const, steps: [{ id: "step-1", title: "Read workbook", detail: "Example data · opened SDE Bridge" }, { id: "step-2", title: "Draft review", detail: "Example data · wrote the SDE note" }] },
        ],
      });
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listAuditLog(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  auditAdminState() {
    if (elevationDemoActive()) return Promise.resolve({ ok: true as const, data: { admin: true, locked: demoAuditLocked } });
    return wrapElevation(async (): Promise<ElevationAuditAdminState> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const member = await this.client.from("workspace_members").select("role").eq("workspace_id", workspaceId).eq("user_id", userId ?? "").maybeSingle();
      const locked = await this.client.rpc("workspace_audit_is_locked", { target_workspace: workspaceId });
      return {
        admin: String((member.data as { role?: string } | null)?.role ?? "") === "admin",
        locked: locked.data === true,
      };
    });
  }

  clearAuditLog(confirm: string) {
    if (confirm.trim() !== "CLEAR AUDIT LOG") {
      return Promise.resolve({ ok: false as const, code: "error" as const, message: "Type CLEAR AUDIT LOG to confirm.", retryable: false });
    }
    if (elevationDemoActive()) {
      if (demoAuditLocked) return Promise.resolve({ ok: false as const, code: "error" as const, message: "The audit log is locked.", retryable: false });
      demoAuditCleared = true;
      return Promise.resolve({ ok: true as const, data: true as const });
    }
    return wrapElevation(async (): Promise<true> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { error } = await this.client.rpc("admin_clear_workspace_audit", { p_workspace_id: workspaceId });
      if (error) throw new Error(error.message);
      return true;
    });
  }

  setAuditLock(locked: boolean) {
    if (elevationDemoActive()) {
      demoAuditLocked = locked;
      return Promise.resolve({ ok: true as const, data: { admin: true, locked } });
    }
    return wrapElevation(async (): Promise<ElevationAuditAdminState> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { error } = await this.client.rpc("admin_set_audit_lock", { p_workspace_id: workspaceId, p_locked: locked });
      if (error) throw new Error(error.message);
      return { admin: true, locked };
    });
  }

  approvalGates() {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.approvalGates());
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listApprovalGates(this.client, this.tableCache, workspaceId);
    });
  }

  decideGate(workflowId: string, gateId: string, decision: ElevationApprovalAction, note: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.decideGate(workflowId, gateId, decision, note));
    return wrapElevation(async (): Promise<ElevationApprovalGate[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const actor = await this.actor();
      return decideApprovalGate(this.client, this.tableCache, workspaceId, actor.userId, actor.email, workflowId, gateId, decision, note);
    });
  }

  sellerIntake(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.sellerIntake(engagementId));
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return loadSellerIntake(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  portalState(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.portalState());
    return wrapElevation(async (): Promise<ElevationPortalState> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return loadPortalState(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  setPortalAccess(accessId: string, revoked: boolean) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.setPortalAccess(accessId, revoked));
    return wrapElevation(async (): Promise<ElevationPortalAccess[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      return setPortalRevoked(this.client, this.tableCache, workspaceId, accessId, revoked, userId);
    });
  }

  async clientLink(input: ClientLinkRequest): Promise<ClientLinkDataResult> {
    if (elevationDemoActive()) return elevationDemo.clientLink(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return { ...token, websiteCode: token.code === "signed-out" ? "signed_out" : null };
    return requestClientLink({ token: token.token, request: input });
  }

  async sendPortalEmail(input: SendPortalEmailRequest): Promise<SendPortalEmailResult> {
    if (elevationDemoActive()) {
      const delay = Number(process.env.HERMES_DESK_PORTAL_SEND_DELAY_MS || "0");
      if (Number.isFinite(delay) && delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (process.env.HERMES_DESK_PORTAL_SEND_FAIL === "1") {
        return { ok: false, code: "error", websiteCode: "error", message: CLIENT_LINK_COPY.sendFailed, retryable: true };
      }
      return elevationDemo.sendPortalEmail(input);
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return { ...token, websiteCode: token.code === "signed-out" ? "signed_out" : null };
    return sendPortalEmail({ token: token.token, request: input });
  }

  async openClientLink(url: string): Promise<ElevationDataResult<true>> {
    const allowed = allowedClientLinkUrl(url);
    if (!allowed) return { ok: false, code: "error", message: CLIENT_LINK_COPY.unsafeUrl, retryable: false };
    await shell.openExternal(allowed);
    return { ok: true, data: true };
  }

  copyClientLink(url: string): ElevationDataResult<true> {
    const allowed = allowedClientLinkUrl(url);
    if (!allowed) return { ok: false, code: "error", message: CLIENT_LINK_COPY.unsafeUrl, retryable: false };
    clipboard.writeText(allowed);
    return { ok: true, data: true };
  }

  copyClientLinkDraft(draft: ClientLinkDraft): ElevationDataResult<true> {
    if (!draftUrlsAllowed(draft)) return { ok: false, code: "error", message: CLIENT_LINK_COPY.unsafeUrl, retryable: false };
    clipboard.writeText(formatClientLinkDraft(draft));
    return { ok: true, data: true };
  }

  private async saveWebOsFile(folderLabel: string, fileName: string, bytes: Uint8Array): Promise<{ folder: string; file: string }> {
    const folder = engagementDealFolder(this.config().localWorkingFolder, folderLabel);
    await mkdir(folder, { recursive: true });
    const target = path.win32.join(folder, fileName);
    rejectJDrive(target);
    await writeFile(target, bytes);
    return { folder, file: target };
  }

  private desktopFail<T>(result: { ok: false; code: string; message: string; retryable: boolean }): ElevationDataResult<T> {
    return {
      ok: false,
      code: result.code === "signed-out" ? "signed-out" : result.code === "offline" ? "offline" : "error",
      message: result.message,
      retryable: result.retryable,
    };
  }

  async webOsLibrary(search = "", category = "all"): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsLibraryItem[]>> {
    return this.webOsLibraryItems(search, category, "resource");
  }

  private async webOsLibraryItems(
    search = "",
    category = "all",
    kind?: "template" | "resource",
  ): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsLibraryItem[]>> {
    if (elevationDemoActive()) {
      if (kind === "template") {
        const listed = elevationDemo.templates(search, category);
        if (!listed.ok) return listed;
        return {
          ok: true,
          data: listed.data.map((row) => ({
            ...row,
            source: row.source === "builtin" ? "builtin" as const : "workspace" as const,
          })),
        };
      }
      return elevationDemo.webOsLibrary(search, category);
    }
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const remote = await fetchWebOsLibrary({ token: token.token, search, category, kind });
    if (remote.ok) return remote;
    if (!this.client) return this.desktopFail(remote);
    try {
      const workspaceId = await this.workspace();
      if (kind === "resource") {
        const local = await listLibrary(this.client, this.tableCache, workspaceId, search, category);
        return {
          ok: true,
          data: local
            .filter((row) => row.kind === "resource")
            .map((row) => ({ ...row, source: "workspace" as const })),
        };
      }
      const local = await listTemplates(this.client, this.tableCache, workspaceId, search, category);
      return {
        ok: true,
        data: local.map((row) => ({ ...row, source: "workspace" as const })),
      };
    } catch {
      return this.desktopFail(remote);
    }
  }

  async downloadWebOsLibraryFile(input: { id?: string; name?: string }): Promise<ElevationDataResult<{ folder: string; file: string }>> {
    if (elevationDemoActive()) return elevationDemo.downloadWebOsLibraryFile(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const file = await fetchWebOsLibraryFile({ token: token.token, id: input.id, name: input.name });
    if (!file.ok) return this.desktopFail(file);
    return { ok: true, data: await this.saveWebOsFile("Forms and Templates", file.data.fileName, file.data.bytes) };
  }

  async openWebOs(pathName = "/"): Promise<ElevationDataResult<true>> {
    const target = pathName.startsWith("/deals/")
      ? allowedWebOsDesktopUrl(webOsDealPortalsUrl(pathName.split("/")[2] ?? ""))
      : allowedWebOsDesktopUrl(pathName === "/templates" ? webOsTemplatesPageUrl() : `https://elevate-web-os.vercel.app${pathName.startsWith("/") ? pathName : `/${pathName}`}`);
    if (!target) return { ok: false, code: "error", message: "Elevate OS will not open that Elevate Web OS address.", retryable: false };
    await shell.openExternal(target);
    return { ok: true, data: true };
  }

  async searchSop(query: string): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsSopSearch>> {
    if (elevationDemoActive()) return elevationDemo.searchSop(query);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchWebOsSop({ token: token.token, query });
    return result.ok ? result : this.desktopFail(result);
  }

  async searchIndustry(query: string): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsIndustryRow[]>> {
    if (elevationDemoActive()) return elevationDemo.searchIndustry(query);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchWebOsIndustry({ token: token.token, query });
    return result.ok ? result : this.desktopFail(result);
  }

  async listNdaEnvelopes(dealId: string): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsEnvelopePanel>> {
    if (elevationDemoActive()) return elevationDemo.listNdaEnvelopes(dealId);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchWebOsEnvelopes({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async listQuestions(dealId?: string): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsQuestionThread[]>> {
    if (elevationDemoActive()) return elevationDemo.listQuestions(dealId);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchWebOsQuestions({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async loanBoard(q = "", sort = "name"): Promise<ElevationDataResult<import("../shared/loan-suite").LoanBoard>> {
    if (elevationDemoActive()) return loanSuiteDemo.loanBoard(q, sort);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchLoanBoard({ token: token.token, q, sort });
    return result.ok ? result : this.desktopFail(result);
  }

  async saveLenderSubmission(input: { dealId: string; lender: string; status: string; submittedOn: string }): Promise<ElevationDataResult<true>> {
    if (elevationDemoActive()) return loanSuiteDemo.saveLenderSubmission(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await saveLoanBoardSubmission({ token: token.token, ...input });
    return result.ok ? result : this.desktopFail(result);
  }

  async useOfFunds(input: { description?: string; amount?: string; product?: string; useId?: string }): Promise<ElevationDataResult<import("../shared/loan-suite").UseOfFundsStudio>> {
    if (elevationDemoActive()) return loanSuiteDemo.useOfFunds(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchUseOfFunds({ token: token.token, ...input });
    return result.ok ? result : this.desktopFail(result);
  }

  async losMath(input: { principal: string; ratePct: string; termMonths: string; grossSde: number | null }): Promise<ElevationDataResult<import("../shared/loan-suite").LosMath>> {
    if (elevationDemoActive()) return loanSuiteDemo.losMath(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchLosMath({ token: token.token, ...input });
    return result.ok ? result : this.desktopFail(result);
  }

  async reviewQueue(): Promise<ElevationDataResult<import("../shared/loan-suite").ReviewQueue>> {
    if (elevationDemoActive()) return loanSuiteDemo.reviewQueue();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchReviewQueue({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  async creditPolicy(): Promise<ElevationDataResult<import("../shared/loan-suite").CreditPolicy>> {
    if (elevationDemoActive()) return loanSuiteDemo.creditPolicy();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchCreditPolicy({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  async saveCreditPolicy(enabled: string[]): Promise<ElevationDataResult<true>> {
    if (elevationDemoActive()) return loanSuiteDemo.saveCreditPolicy(enabled);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await saveCreditPolicyRemote({ token: token.token, enabled });
    return result.ok ? result : this.desktopFail(result);
  }

  async dealLoanSuite(dealId: string): Promise<ElevationDataResult<import("../shared/loan-suite").DealLoanSuite>> {
    if (elevationDemoActive()) return loanSuiteDemo.dealSuite(dealId);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchDealLoanSuite({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async saveDealLoanAction(dealId: string, action: Record<string, unknown>): Promise<ElevationDataResult<{ suite: import("../shared/loan-suite").DealLoanSuite; draft: string | null }>> {
    if (elevationDemoActive()) return loanSuiteDemo.saveDealAction(dealId, action);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await saveDealLoanAction({ token: token.token, dealId, action });
    return result.ok ? result : this.desktopFail(result);
  }

  async haloAnalysis(dealId: string): Promise<ElevationDataResult<HaloDeskAnalysis>> {
    if (elevationDemoActive()) return haloAnalysisDemo.analysis(dealId);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchHaloAnalysis({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async haloAnalysisAction(dealId: string, action: string, skillId?: string): Promise<ElevationDataResult<HaloDeskAnalysis>> {
    if (elevationDemoActive()) return haloAnalysisDemo.record();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postHaloAnalysis({ token: token.token, body: { action, dealId, skillId } });
    if (!result.ok) return this.desktopFail(result);
    if ("view" in result.data) return { ok: true, data: result.data };
    return { ok: false, code: "error", message: "The analysis response did not match Elevate Web OS.", retryable: false };
  }

  async haloFacts(dealId?: string): Promise<ElevationDataResult<import("../shared/halo-analysis").HaloDeskFact[]>> {
    if (elevationDemoActive()) return haloAnalysisDemo.facts(dealId);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchHaloFacts({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async haloSpreads(): Promise<ElevationDataResult<import("../shared/halo-analysis").HaloSpreadDeal[]>> {
    if (elevationDemoActive()) return haloAnalysisDemo.spreads();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchHaloSpreads({ token: token.token });
    return result.ok ? result : this.desktopFail(result);
  }

  async haloDealSpread(dealId: string): Promise<ElevationDataResult<import("../shared/halo-analysis").HaloDealSpread>> {
    if (elevationDemoActive()) return haloAnalysisDemo.dealSpread();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await fetchHaloDealSpread({ token: token.token, dealId });
    return result.ok ? result : this.desktopFail(result);
  }

  async haloSpreadAction(dealId: string, action: string, layoutId?: string): Promise<ElevationDataResult<import("../shared/halo-analysis").HaloDealSpread>> {
    if (elevationDemoActive()) return action === "layout" ? haloAnalysisDemo.layout(layoutId ?? "") : haloAnalysisDemo.saveSpread();
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await postHaloSpread({ token: token.token, body: { action, dealId, layoutId } });
    return result.ok ? result : this.desktopFail(result);
  }

  private async webHaloMemories(dealId: string): Promise<string[]> {
    const analysis = await this.haloAnalysis(dealId);
    return analysis.ok ? analysis.data.memories : [];
  }

  private async landHaloImport(dealId: string): Promise<void> {
    if (!dealId || elevationDemoActive()) return;
    const token = await this.advisorAccessToken();
    if (!token.ok) return;
    await postHaloAnalysis({ token: token.token, body: { action: "land", dealId } }).catch(() => undefined);
  }

  async downloadDealLoanReport(dealId: string, input: { report: string; format: string; sections?: string; scenario?: string; preset?: string }): Promise<ElevationDataResult<{ folder: string; file: string }>> {
    if (elevationDemoActive()) return loanSuiteDemo.downloadReport(input.report, input.format);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const file = await downloadDealLoanReport({ token: token.token, dealId, ...input });
    if (!file.ok) return this.desktopFail(file);
    return { ok: true, data: await this.saveWebOsFile("Loan reports", file.data.fileName, file.data.bytes) };
  }

  async replyQuestion(dealId: string, reply: string): Promise<ElevationDataResult<import("../shared/web-os-desktop").WebOsQuestionReplyResult>> {
    if (elevationDemoActive()) return elevationDemo.replyQuestion(dealId, reply);
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const result = await replyWebOsQuestion({ token: token.token, dealId, reply });
    return result.ok ? result : this.desktopFail(result);
  }

  async sendNdaEnvelope(input: WebOsEnvelopeSend) {
    if (elevationDemoActive()) return elevationDemo.sendNdaEnvelope(input);
    const token = await this.advisorAccessToken();
    if (!token.ok) return { ok: false as const, code: token.code === "signed-out" ? "signed-out" as const : "error" as const, message: token.message, retryable: token.retryable };
    return sendWebOsEnvelope({ token: token.token, request: input });
  }

  async downloadEnvelopePdf(dealId: string, envelopeId: string): Promise<ElevationDataResult<{ folder: string; file: string }>> {
    if (elevationDemoActive()) return elevationDemo.downloadNdaFile("Signed_NDA.pdf");
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const file = await fetchWebOsEnvelopePdf({ token: token.token, dealId, envelopeId });
    if (!file.ok) return this.desktopFail(file);
    return { ok: true, data: await this.saveWebOsFile("NDA", file.data.fileName, file.data.bytes) };
  }

  async downloadBlankNda(dealId: string): Promise<ElevationDataResult<{ folder: string; file: string }>> {
    if (elevationDemoActive()) return elevationDemo.downloadNdaFile("NDA_Blank_Form.pdf");
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const file = await fetchWebOsBlankNda({ token: token.token, dealId });
    if (!file.ok) return this.desktopFail(file);
    return { ok: true, data: await this.saveWebOsFile("NDA", file.data.fileName, file.data.bytes) };
  }

  async downloadSignedNda(dealId: string, accessId: string): Promise<ElevationDataResult<{ folder: string; file: string }>> {
    if (elevationDemoActive()) return elevationDemo.downloadNdaFile("Signed_NDA.pdf");
    const token = await this.advisorAccessToken();
    if (!token.ok) return this.desktopFail(token);
    const file = await fetchWebOsSignedNda({ token: token.token, dealId, accessId });
    if (!file.ok) return this.desktopFail(file);
    return { ok: true, data: await this.saveWebOsFile("NDA", file.data.fileName, file.data.bytes) };
  }

  copyNdaSigningLink(url: string): ElevationDataResult<true> {
    const allowed = allowedWebOsSigningUrl(url) ?? allowedWebOsDesktopUrl(url);
    if (!allowed) return { ok: false, code: "error", message: "Elevate OS will not copy that signing link.", retryable: false };
    clipboard.writeText(allowed);
    return { ok: true, data: true };
  }

  private async advisorAccessToken(): Promise<{ ok: true; token: string } | { ok: false; code: "signed-out" | "offline" | "error"; message: string; retryable: boolean }> {
    await this.ensureSessionReady();
    const client = this.client ?? this.buildClient();
    if (!client) {
      return { ok: false, code: "signed-out", message: CLIENT_LINK_COPY.signedOut, retryable: false };
    }
    const { data } = await client.auth.getSession();
    let session = data.session;
    const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
    const expiring = !session?.access_token || (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000);
    if (expiring) {
      try {
        const refreshed = await client.auth.refreshSession();
        if (refreshed.data.session?.access_token) {
          session = refreshed.data.session;
          this.persistSession(session);
        } else if (!session?.access_token || (expiresAtMs > 0 && expiresAtMs <= Date.now())) {
          return { ok: false, code: "signed-out", message: CLIENT_LINK_COPY.signedOut, retryable: false };
        }
      } catch {
        if (!session?.access_token || (expiresAtMs > 0 && expiresAtMs <= Date.now())) {
          return { ok: false, code: "offline", message: CLIENT_LINK_COPY.offline, retryable: true };
        }
      }
    }
    if (!session?.access_token) {
      return { ok: false, code: "signed-out", message: CLIENT_LINK_COPY.signedOut, retryable: false };
    }
    return { ok: true, token: session.access_token };
  }

  private toApiMetrics(workbook: FinancialWorkbook): ElevationPeriodMetrics[] {
    return computeAllMetrics(workbook).map((row) => ({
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
  }

  private bundle(workbook: FinancialWorkbook, source: ElevationWorkbookBundle["workbook"]["source"]): ElevationWorkbookBundle {
    return { workbook: { ...workbook, source }, metrics: this.toApiMetrics(workbook) };
  }

  private async withPages(engagementId: string, bundle: ElevationWorkbookBundle): Promise<ElevationWorkbookBundle> {
    if (elevationDemoActive() || !this.client || !(await this.signedIn())) return bundle;
    try {
      const workspaceId = await this.workspace();
      const detail = await this.requireEngagement(engagementId);
      const pages = await loadWorkbookPages(this.client, this.tableCache, workspaceId, engagementId, detail.name, detail.clientName ?? "");
      return pages ? { ...bundle, pages, pagesError: undefined } : bundle;
    } catch (error) {
      const message = error instanceof Error ? error.message : "The shared workbook pages could not be loaded.";
      return { ...bundle, pages: undefined, pagesError: message };
    }
  }

  private async assertWorkbookEditable(engagementId: string): Promise<void> {
    if (elevationDemoActive() || !this.client || !(await this.signedIn())) return;
    const { workbook } = await this.loadWorkbookMerged(engagementId);
    if (workbook.locked !== false) throw new Error("This page is locked. Turn on editing to change amounts, statuses, file assignments, or company switches.");
  }

  private pendingNeedsChoice(workbook: FinancialWorkbook): boolean {
    if (workbook.syncConflict || workbook.needsCompanyChoice) return true;
    return /locked|newer web edit was kept|choose the company/i.test(workbook.syncMessage ?? "");
  }

  private async companyNameFor(engagementId: string): Promise<string> {
    try {
      const detail = await this.requireEngagement(engagementId);
      return detail.name || "Operating company";
    } catch {
      return "Operating company";
    }
  }

  private async persistWorkbook(workbook: FinancialWorkbook, options: { overwriteConflicts?: boolean; clearLineIds?: string[]; companyId?: string } = {}): Promise<FinancialWorkbook> {
    this.workbookCache.write(workbook);
    if (elevationDemoActive() || !this.client || !(await this.signedIn())) return workbook;
    try {
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      const saved = await saveFinancialWorkbook(this.client, this.tableCache, workspaceId, workbook.engagementId, userId, workbook, email, {
        ...options,
        companyName: await this.companyNameFor(workbook.engagementId),
      });
      this.workbookCache.write(saved);
      return saved;
    } catch (error) {
      const message = error instanceof Error ? error.message : "The web workbook could not be updated.";
      const pending: FinancialWorkbook = {
        ...workbook,
        syncPending: true,
        sharedWorkbookSynced: false,
        syncConflict: workbook.syncConflict === true,
        syncMessage: message,
      };
      if (this.client) {
        try {
          const workspaceId = await this.workspace();
          const remote = await loadFinancialWorkbook(this.client, this.tableCache, workspaceId, workbook.engagementId);
          if (remote) pending.locked = remote.locked;
        } catch {
          /* keep the desk copy and its baselines when the shared workbook cannot be re-read */
        }
      }
      this.workbookCache.write(pending);
      return pending;
    }
  }

  private async persistWorkbookStrict(workbook: FinancialWorkbook): Promise<FinancialWorkbook> {
    this.workbookCache.write(workbook);
    if (!this.client || !(await this.signedIn())) {
      throw new Error("Sign in to save workbook changes to Supabase.");
    }
    const workspaceId = await this.workspace();
    const { userId, email } = await this.actor();
    if (!userId) throw new Error("signed out");
    const saved = await saveFinancialWorkbook(this.client, this.tableCache, workspaceId, workbook.engagementId, userId, workbook, email, {
      companyName: await this.companyNameFor(workbook.engagementId),
    });
    if (saved.sharedWorkbookSynced === false || saved.syncPending) {
      throw new Error(saved.syncMessage ?? "The shared workbook was not fully saved.");
    }
    this.workbookCache.write(saved);
    return saved;
  }

  private async loadWorkbookMerged(engagementId: string): Promise<{ workbook: FinancialWorkbook; source: ElevationWorkbookBundle["workbook"]["source"] }> {
    const cached = this.workbookCache.read(engagementId);
    if (elevationDemoActive() || !this.client || !(await this.signedIn())) {
      const base = cached ?? emptyWorkbook(engagementId);
      return { workbook: base, source: cached ? "cache" : "default" };
    }
    const workspaceId = await this.workspace();
    let remote: FinancialWorkbook | null = null;
    try {
      remote = await loadFinancialWorkbook(this.client, this.tableCache, workspaceId, engagementId);
    } catch {
      /* use cache when Supabase is unavailable */
    }
    let merged = mergeCachedWorkbook(engagementId, remote, cached);
    if (remote) merged = { ...merged, locked: remote.locked };
    if (merged.syncPending && !this.pendingNeedsChoice(merged)) {
      merged = await this.persistWorkbook(merged);
    }
    const source = remote && !merged.syncPending ? "supabase" : cached ? "cache" : remote ? "supabase" : "default";
    return { workbook: merged, source };
  }

  workbookLoad(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookLoad());
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      const { workbook, source } = await this.loadWorkbookMerged(engagementId);
      return this.withPages(engagementId, this.bundle(workbook, source));
    });
  }

  workbookSaveCell(engagementId: string, statement: ElevationStatementType, lineKey: string, periodId: string, value: number | null) {
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      await this.assertWorkbookEditable(engagementId);
      const { workbook: current, source } = await this.loadWorkbookMerged(engagementId);
      const updated = await this.persistWorkbook(setCellValue(current, statement as StatementType, lineKey, periodId, value));
      return this.withPages(engagementId, this.bundle(updated, updated.syncPending ? "cache" : source));
    });
  }

  workbookSaveAssumptions(engagementId: string, assumptions: FinancialWorkbook["assumptions"]) {
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      await this.assertWorkbookEditable(engagementId);
      const { workbook: current, source } = await this.loadWorkbookMerged(engagementId);
      const updated = await this.persistWorkbook({ ...current, assumptions, syncPending: true, updatedAt: new Date().toISOString() });
      return this.withPages(engagementId, this.bundle(updated, updated.syncPending ? "cache" : source));
    });
  }

  private previewFromStaging(staging: ImportStagingPreview): ElevationImportPreview {
    return {
      ...staging,
      mappings: suggestImportMappings(staging),
    };
  }

  private async parseFinancialPath(filePath: string): Promise<ElevationImportPreview> {
    const local = elevationLocalFilePath(filePath);
    const bytes = await this.files.readFile(local);
    const name = path.basename(local);
    const lower = name.toLowerCase();
    const preview = lower.endsWith(".pdf")
      ? this.previewFromStaging(await extractPdfFinancialPreview(name, bytes))
      : /\.(png|jpe?g|gif|webp|heic|heif)$/.test(lower)
        ? this.previewFromStaging(await extractImageFinancialPreview(name, bytes))
        : this.previewFromStaging(readFinancialFileBytes(name, bytes));
    return { ...preview, sourcePath: local };
  }

  workbookImportLocalFiles(engagementId: string) {
    if (elevationDemoActive()) {
      return Promise.resolve({
        ok: true as const,
        data: [{
          sourceName: "Example_PL_2024.pdf",
          sourceKind: "pdf" as const,
          periodLabels: ["2023", "2024"],
          rows: [
            { rowIndex: 1, label: "Revenue", values: [5_260_000, 5_740_000] },
            { rowIndex: 2, label: "COGS", values: [2_630_000, 2_870_000] },
          ],
          mappings: [],
          rawText: "Income statement 2023 2024 Revenue 5260000 5740000",
          pdfStatus: "text" as const,
          sourcePath: "C:\\Elevation HFC\\Deals\\Example_PL_2024.pdf",
        }],
      });
    }
    return wrapElevation(async (): Promise<ElevationImportPreview[]> => {
      void engagementId;
      const driveFolder = inspectElevationDriveFolder(this.files.elevationDriveFolder?.() ?? "");
      const paths = await this.files.pickFinancialFiles(driveFolder.connected ? driveFolder.path : undefined);
      if (!paths.length) throw new Error("No file was selected.");
      const previews: ElevationImportPreview[] = [];
      for (const filePath of paths) previews.push(await this.parseFinancialPath(filePath));
      return previews;
    });
  }

  workbookImportFromLocal(engagementId: string) {
    return this.workbookImportLocalFiles(engagementId).then((result) => {
      if (!result.ok) return result;
      const first = result.data[0];
      if (!first) return { ok: false as const, code: "error" as const, message: "No file was selected.", retryable: false };
      return { ok: true as const, data: first };
    });
  }

  fileImportedDocument(engagementId: string, preview: ElevationImportPreview, folder = "Halo filed documents") {
    if (elevationDemoActive()) {
      const document = {
        id: `demo-filed-${Date.now()}`,
        name: preview.sourceName,
        folder,
        mimeType: preview.sourceName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
        byteSize: 0,
        version: 1,
        createdAt: new Date().toISOString(),
        storagePath: `demo/${engagementId}/${preview.sourceName}`,
      };
      demoAddDocument(engagementId, document);
      return Promise.resolve({ ok: true as const, data: document });
    }
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      if (preview.driveFileId) {
        const downloaded = await this.files.gdriveDownload(preview.driveFileId);
        if (!downloaded) throw new Error("Could not download the Drive file.");
        return uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name: downloaded.name,
          folder: folder.trim().slice(0, 200) || "Halo filed documents",
          mimeType: downloaded.mimeType,
          bytes: downloaded.bytes,
        });
      }
      if (!preview.sourcePath) throw new Error("The imported file is no longer available to file.");
      const local = elevationLocalFilePath(preview.sourcePath);
      const bytes = await this.files.readFile(local);
      return uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
        name: preview.sourceName || path.basename(local),
        folder: folder.trim().slice(0, 200) || "Halo filed documents",
        mimeType: this.guessMime(preview.sourceName || local),
        bytes,
      });
    });
  }

  listDocumentReviews(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.documentReviews(engagementId));
    return Promise.resolve({ ok: true as const, data: this.documentReviewCache.read(engagementId) });
  }

  saveDocumentReview(engagementId: string, review: ElevationDocumentReview) {
    const next: ElevationDocumentReview = {
      ...review,
      id: review.id || `review-${Date.now().toString(36)}`,
      engagementId,
      documentName: String(review.documentName ?? "").trim().slice(0, 240) || "Imported document",
      folder: String(review.folder ?? "").trim().slice(0, 200),
      documentType: String(review.documentType ?? "").trim().slice(0, 120) || "Non-financial document",
      summary: String(review.summary ?? "").trim().slice(0, 1200),
      facts: Array.isArray(review.facts) ? review.facts.slice(0, 24) : [],
      issues: Array.isArray(review.issues) ? review.issues.slice(0, 24) : [],
      brain: String(review.brain ?? "").trim().slice(0, 80),
      createdAt: review.createdAt || new Date().toISOString(),
      documentId: review.documentId ?? null,
    };
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.saveDocumentReview(next));
    const current = this.documentReviewCache.read(engagementId).filter((row) => row.id !== next.id && row.documentName !== next.documentName);
    this.documentReviewCache.write(engagementId, [next, ...current]);
    return Promise.resolve({ ok: true as const, data: next });
  }

  workbookImportGdriveFolderFiles(engagementId: string) {
    if (elevationDemoActive()) {
      return this.workbookImportLocalFiles(engagementId);
    }
    return wrapElevation(async (): Promise<ElevationImportPreview[]> => {
      void engagementId;
      const live = await this.gdriveStatus();
      if (!live.driveFolder?.connected) throw new Error(live.reason || "Choose your Elevation Google Drive folder in Settings → Drives");
      const paths = await this.files.pickFinancialFiles(live.driveFolder.path);
      if (!paths.length) throw new Error("No file was selected.");
      const previews: ElevationImportPreview[] = [];
      for (const filePath of paths) previews.push(await this.parseFinancialPath(filePath));
      return previews;
    });
  }

  workbookImportFromGdrive(engagementId: string, fileId = "") {
    if (elevationDemoActive()) {
      const chosen = fileId.trim();
      if (!chosen) {
        return Promise.resolve({ ok: false as const, code: "error" as const, message: "Choose a file from Elevation Google Drive.", retryable: false });
      }
      if (chosen === "demo-appraisal") {
        return Promise.resolve({
          ok: true as const,
          data: {
            sourceName: "Example Appraisal Review.pdf",
            sourceKind: "pdf" as const,
            periodLabels: [],
            rows: [{ rowIndex: 1, label: "Appraised value", values: [1_250_000] }],
            mappings: [],
            rawText: "Appraisal Review. Property: Example commercial building, 100 Example Street. Appraised value: 1250000. Effective date: 15 November 2026. Roof replacement noted in 2024. No environmental report attached.",
            pdfStatus: "text" as const,
            driveFileId: chosen,
          },
        });
      }
      return Promise.resolve({
        ok: true as const,
        data: {
          sourceName: "Example_PL_2024.pdf",
          sourceKind: "pdf" as const,
          periodLabels: ["2023", "2024"],
          rows: [
            { rowIndex: 1, label: "Revenue", values: [5_260_000, 5_740_000] },
            { rowIndex: 2, label: "COGS", values: [2_630_000, 2_870_000] },
          ],
          mappings: [],
          rawText: "Income statement 2023 2024 Revenue 5260000 5740000",
          pdfStatus: "text" as const,
          driveFileId: chosen,
        },
      });
    }
    return wrapElevation(async (): Promise<ElevationImportPreview> => {
      void engagementId;
      const live = await this.gdriveStatus();
      if (live.driveFolder?.connected && !fileId.trim()) {
        throw new Error("Choose one or more files from the Elevation Google Drive folder.");
      }
      if (!live.oauthConnected) throw new Error(live.reason || "Choose your Elevation Google Drive folder in Settings → Drives");
      const token = await this.files.gdriveToken();
      if (!token) throw new Error("Not connected — sign in again");
      const chosenId = fileId.trim();
      if (!chosenId) throw new Error("Choose a file from Elevation Google Drive.");
      const downloaded = await this.files.gdriveDownload(chosenId);
      if (!downloaded) throw new Error("Could not download the Drive file.");
      const lower = downloaded.name.toLowerCase();
      const preview = lower.endsWith(".pdf")
        ? this.previewFromStaging(await extractPdfFinancialPreview(downloaded.name, downloaded.bytes))
        : /\.(png|jpe?g|gif|webp|heic|heif)$/.test(lower)
          ? this.previewFromStaging(await extractImageFinancialPreview(downloaded.name, downloaded.bytes))
          : this.previewFromStaging(readFinancialFileBytes(downloaded.name, downloaded.bytes));
      return { ...preview, driveFileId: chosenId };
    });
  }

  workbookApplyImport(engagementId: string, preview: ElevationImportPreview) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookApplyImport(preview));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      await this.assertWorkbookEditable(engagementId);
      const { workbook: current, source } = await this.loadWorkbookMerged(engagementId);
      const before = new Set(Object.keys(current.lineBaselines ?? {}));
      const mapped = applyImportMapping(preview, preview.mappings);
      const updated = applyImportToWorkbook(current, preview.periodLabels, mapped);
      const saved = await this.persistWorkbook({ ...updated, engagementId, syncPending: true, updatedAt: new Date().toISOString() });
      this.importUndo.set(engagementId, { snapshot: current, createdLineIds: await this.createdLineIds(engagementId, before) });
      return this.withPages(engagementId, this.bundle(saved, saved.syncPending ? "cache" : source));
    });
  }

  workbookApplyHaloSpread(engagementId: string, payload: HaloSpreadPayload, brain = "", sourceName = "") {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookApplyHaloSpread(payload, brain));
    return wrapElevation(async (): Promise<ElevationHaloSpreadApplyResult> => {
      const parsed = parseHaloSpreadJson(JSON.stringify(payload));
      if (!parsed.ok) throw new Error(parsed.message);
      const { workbook: current, source } = await this.loadWorkbookMerged(engagementId);
      if (!parsed.payload.rows.length || parsed.payload.documentKind === "non-financial") {
        return {
          bundle: await this.withPages(engagementId, this.bundle(current, source)),
          summary: {
            ...summarizeHaloSpread(parsed.payload, brain),
            appliedCount: 0,
          },
        };
      }
      await this.assertWorkbookEditable(engagementId);
      const before = new Set(Object.keys(current.lineBaselines ?? {}));
      const ready = parsed.payload.rows.filter((row) => row.confidence !== "low");
      const updated = applyHaloSpreadToWorkbook(current, ready);
      const saved = await this.persistWorkbook({
        ...updated,
        engagementId,
        importSourceName: sourceName,
        syncPending: true,
        updatedAt: new Date().toISOString(),
      });
      this.importUndo.set(engagementId, { snapshot: current, createdLineIds: await this.createdLineIds(engagementId, before) });
      return {
        bundle: await this.withPages(engagementId, this.bundle(saved, saved.syncPending ? "cache" : source)),
        summary: summarizeHaloSpread(parsed.payload, brain),
      };
    });
  }

  workbookUndoImport(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookUndoImport());
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      await this.assertWorkbookEditable(engagementId);
      const undo = this.importUndo.get(engagementId);
      if (!undo) throw new Error("There is no workbook import to undo.");
      let baselines = undo.snapshot.lineBaselines;
      let textBaselines = undo.snapshot.textBaselines;
      if (this.client && await this.signedIn()) {
        const workspaceId = await this.workspace();
        const remote = await loadFinancialWorkbook(this.client, this.tableCache, workspaceId, engagementId);
        baselines = remote?.lineBaselines ?? baselines;
        textBaselines = remote?.textBaselines ?? textBaselines;
      }
      const saved = await this.persistWorkbook({
        ...undo.snapshot,
        engagementId,
        advisorNote: undo.snapshot.advisorNote ?? "",
        lineBaselines: baselines,
        textBaselines,
        syncPending: true,
        updatedAt: new Date().toISOString(),
      }, { clearLineIds: undo.createdLineIds });
      if (saved.syncPending || saved.sharedWorkbookSynced === false) {
        return this.withPages(engagementId, this.bundle(saved, "cache"));
      }
      this.importUndo.delete(engagementId);
      return this.withPages(engagementId, this.bundle(saved, "supabase"));
    });
  }

  private async createdLineIds(engagementId: string, before: Set<string>): Promise<string[]> {
    if (!this.client || !(await this.signedIn())) return [];
    try {
      const workspaceId = await this.workspace();
      const remote = await loadFinancialWorkbook(this.client, this.tableCache, workspaceId, engagementId);
      return Object.keys(remote?.lineBaselines ?? {}).filter((id) => !before.has(id));
    } catch {
      return [];
    }
  }

  workbookSetLock(engagementId: string, locked: boolean) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookSetLock(locked));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to change the workbook lock.");
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      await setWorkbookLock(this.client, this.tableCache, workspaceId, engagementId, userId, locked, email);
      const cached = this.workbookCache.read(engagementId);
      if (cached) this.workbookCache.write({ ...cached, locked });
      if (!locked && cached?.syncPending && !cached.syncConflict) {
        const saved = await this.persistWorkbook({ ...cached, locked: false, syncPending: true });
        return this.withPages(engagementId, this.bundle(saved, saved.syncPending ? "cache" : "supabase"));
      }
      const { workbook, source } = await this.loadWorkbookMerged(engagementId);
      return this.withPages(engagementId, this.bundle({ ...workbook, locked }, source));
    });
  }

  workbookUpdateLine(engagementId: string, lineId: string, patch: { amountCents?: number | null; textValue?: string | null; status?: WorkbookLineStatus | null }) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookUpdateLine(lineId, patch));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to edit the shared workbook.");
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      await updateWorkbookPageLine(this.client, this.tableCache, workspaceId, engagementId, lineId, patch, userId, email);
      return this.workbookLoad(engagementId).then((result) => {
        if (!result.ok) throw new Error(result.message);
        return result.data;
      });
    });
  }

  workbookSetCompanyIncluded(engagementId: string, companyId: string, included: boolean) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookSetCompanyIncluded(companyId, included));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to edit the shared workbook.");
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      await setWorkbookCompanyIncluded(this.client, this.tableCache, workspaceId, engagementId, companyId, included, userId, email);
      return this.workbookLoad(engagementId).then((result) => {
        if (!result.ok) throw new Error(result.message);
        return result.data;
      });
    });
  }

  workbookAssignFile(engagementId: string, fileId: string, companyId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookAssignFile(fileId, companyId));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to edit the shared workbook.");
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      await assignWorkbookPageFile(this.client, this.tableCache, workspaceId, engagementId, fileId, companyId, userId, email);
      return this.workbookLoad(engagementId).then((result) => {
        if (!result.ok) throw new Error(result.message);
        return result.data;
      });
    });
  }

  workbookCreateCompany(engagementId: string, name: string, code: string, kind: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookCreateCompany(name, code, kind));
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to edit the shared workbook.");
      const workspaceId = await this.workspace();
      const { userId, email } = await this.actor();
      if (!userId) throw new Error("signed out");
      await createWorkbookPageCompany(this.client, this.tableCache, workspaceId, engagementId, name, code, kind, userId, email);
      return this.workbookLoad(engagementId).then((result) => {
        if (!result.ok) throw new Error(result.message);
        return result.data;
      });
    });
  }

  workbookChooseImportCompany(engagementId: string, companyId: string) {
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      const cached = this.workbookCache.read(engagementId);
      if (!cached) throw new Error("There is no imported workbook waiting for a company.");
      const chosen = (cached.companies ?? []).find((row) => row.id === companyId && row.included && row.kind !== "real_estate");
      if (!chosen) throw new Error("Choose an included operating company for this import.");
      const saved = await this.persistWorkbook({
        ...cached,
        importCompanyId: chosen.id,
        needsCompanyChoice: false,
        syncPending: true,
      }, { companyId: chosen.id });
      return this.withPages(engagementId, this.bundle(saved, saved.syncPending ? "cache" : "supabase"));
    });
  }

  workbookKeepDeskFigures(engagementId: string) {
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      const cached = this.workbookCache.read(engagementId);
      if (!cached) throw new Error("There is no desk copy to keep.");
      if (cached.locked !== false) throw new Error("Unlock the workbook before keeping desk figures.");
      if (this.client && await this.signedIn()) {
        const workspaceId = await this.workspace();
        const remote = await loadFinancialWorkbook(this.client, this.tableCache, workspaceId, engagementId);
        if (remote?.locked !== false) throw new Error("Unlock the workbook before keeping desk figures.");
      }
      const saved = await this.persistWorkbook({ ...cached, locked: false, syncPending: true, syncConflict: false }, { overwriteConflicts: true });
      return this.withPages(engagementId, this.bundle(saved, saved.syncPending ? "cache" : "supabase"));
    });
  }

  workbookUseWebFigures(engagementId: string) {
    return wrapElevation(async (): Promise<ElevationWorkbookBundle> => {
      this.workbookCache.clear(engagementId);
      const { workbook, source } = await this.loadWorkbookMerged(engagementId);
      return this.withPages(engagementId, this.bundle(workbook, source));
    });
  }

  workbookExport(engagementId: string, options: ElevationWorkbookExportOptions) {
    return wrapElevation(async () => {
      const load = await this.workbookLoad(engagementId);
      if (!load.ok) throw new Error(load.message);
      const detail = await this.requireEngagement(engagementId);
      const folder = exportsFolder(this.config().localWorkingFolder, detail.name);
      rejectJDrive(folder);
      await mkdir(folder, { recursive: true });
      const fileName = defaultExportFileName(options.format === "csv" ? "workbook-csv" : "workbook-xlsx", detail.name);
      const filePath = path.win32.join(folder, fileName);
      const workbook = load.data.workbook as FinancialWorkbook;
      if (options.format === "csv") await writeWorkbookCsv(workbook, filePath);
      else await writeWorkbookXlsx(workbook, filePath);
      if (options.uploadToDocuments && this.client && (await this.signedIn())) {
        const workspaceId = await this.workspace();
        const { userId } = await this.actor();
        const bytes = await this.files.readFile(filePath);
        await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name: fileName,
          folder: "Exports",
          mimeType: options.format === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          bytes,
        });
      }
      return { folder, filePath };
    });
  }

  workbookCoverExport(engagementId: string, kind: ElevationWorkbookCoverExportKind) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookCoverExport(kind));
    return wrapElevation(async () => {
      const load = await this.workbookLoad(engagementId);
      if (!load.ok) throw new Error(load.message);
      if (load.data.pagesError) throw new Error(load.data.pagesError);
      if (!load.data.pages) throw new Error("The shared workbook pages are not available for this export.");
      const detail = await this.requireEngagement(engagementId);
      const folder = exportsFolder(this.config().localWorkingFolder, detail.name);
      rejectJDrive(folder);
      await mkdir(folder, { recursive: true });
      const fileName = coverExportFileName(kind as CoverExportKind, load.data.pages.businessName);
      const filePath = path.win32.join(folder, fileName);
      rejectJDrive(filePath);
      await writeCoverExport(load.data.pages, kind as CoverExportKind, filePath);
      return { folder, filePath };
    });
  }

  workbookSourceDocument(engagementId: string, documentId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.workbookSourceDocument(documentId));
    return wrapElevation(async (): Promise<ElevationWorkbookSourceDocument> => {
      if (!this.client || !(await this.signedIn())) throw new Error("Sign in to open the original document.");
      const workspaceId = await this.workspace();
      const detail = await this.requireEngagement(engagementId);
      if (!detail) throw new Error("Engagement not found.");
      const file = await downloadDocumentBytes(this.client, this.tableCache, workspaceId, documentId);
      if (!file) throw new Error("The original document could not be opened.");
      const table = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId).catch(() => []);
      const listed = table.find((row) => row.id === documentId);
      if (table.length > 0 && !listed) throw new Error("That document is not on this engagement.");
      return {
        documentId,
        name: listed?.name ?? file.name,
        mimeType: listed?.mimeType ?? (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream"),
        bytesBase64: file.bytes.toString("base64"),
      };
    });
  }

  cimLoad(engagementId: string) {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.cimLoad());
    return wrapElevation(async (): Promise<ElevationCimSection[]> => this.loadCimList(engagementId));
  }

  private async loadCimList(engagementId: string): Promise<ElevationCimSection[]> {
    const cached = this.cimCache.read(engagementId);
    if (elevationDemoActive() || !this.client || !(await this.signedIn())) return mergeCimSections(null, cached);
    const workspaceId = await this.workspace();
    try {
      const remote = await loadCimSections(this.client, this.tableCache, workspaceId, engagementId);
      const merged = mergeCimSections(remote, cached);
      this.cimCache.write(engagementId, merged);
      return merged;
    } catch {
      return mergeCimSections(null, cached);
    }
  }

  cimSaveSection(engagementId: string, section: ElevationCimSection) {
    return wrapElevation(async (): Promise<ElevationCimSection[]> => {
      const rows = await this.loadCimList(engagementId);
      const list = rows.map((row) => (row.id === section.id ? section : row));
      this.cimCache.write(engagementId, list);
      if (this.client && (await this.signedIn())) {
        try {
          const workspaceId = await this.workspace();
          const { userId } = await this.actor();
          if (!userId) throw new Error("signed out");
          return await saveCimSections(this.client, this.tableCache, workspaceId, engagementId, userId, list);
        } catch {
          return list;
        }
      }
      return list;
    });
  }

  cimReorder(engagementId: string, orderedIds: string[]) {
    return wrapElevation(async (): Promise<ElevationCimSection[]> => {
      const rows = await this.loadCimList(engagementId);
      const list = reorderCimSections(rows, orderedIds);
      this.cimCache.write(engagementId, list);
      if (this.client && (await this.signedIn())) {
        try {
          const workspaceId = await this.workspace();
          const { userId } = await this.actor();
          if (!userId) throw new Error("signed out");
          return await saveCimSections(this.client, this.tableCache, workspaceId, engagementId, userId, list);
        } catch {
          return list;
        }
      }
      return list;
    });
  }

  cimInsertFinancialSummary(engagementId: string, sectionId: string) {
    return wrapElevation(async (): Promise<ElevationCimSection[]> => {
      const detail = await this.requireEngagement(engagementId);
      const { workbook } = await this.loadWorkbookMerged(engagementId);
      const summary = financialSummaryMarkdown(workbook, detail.name);
      const rows = await this.loadCimList(engagementId);
      const list = rows.map((row) => (
        row.id === sectionId || row.slug === "financial_overview"
          ? injectFinancialSummary(row as CimSection, summary)
          : row
      ));
      this.cimCache.write(engagementId, list);
      if (this.client && (await this.signedIn())) {
        try {
          const workspaceId = await this.workspace();
          const { userId } = await this.actor();
          if (!userId) throw new Error("signed out");
          return await saveCimSections(this.client, this.tableCache, workspaceId, engagementId, userId, list);
        } catch {
          return list;
        }
      }
      return list;
    });
  }

  cimExport(engagementId: string, options: ElevationCimExportOptions) {
    return wrapElevation(async () => {
      const detail = await this.requireEngagement(engagementId);
      const rows = await this.loadCimList(engagementId);
      const folder = exportsFolder(this.config().localWorkingFolder, detail.name);
      rejectJDrive(folder);
      await mkdir(folder, { recursive: true });
      const fileName = defaultExportFileName(options.format === "pdf" ? "cim-pdf" : "cim-docx", detail.name);
      const filePath = path.win32.join(folder, fileName);
      if (options.format === "docx") await writeCimDocx(rows as CimSection[], detail.name, filePath);
      else {
        const html = buildCimPrintHtml(rows as CimSection[], detail.name);
        await this.files.printHtmlToPdf(html, filePath);
      }
      if (options.uploadToDocuments && this.client && (await this.signedIn())) {
        const workspaceId = await this.workspace();
        const { userId } = await this.actor();
        const bytes = await this.files.readFile(filePath);
        await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name: fileName,
          folder: "Exports",
          mimeType: options.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          bytes,
        });
      }
      return { folder, filePath };
    });
  }

  openLocalFile(filePath: string): Promise<void> {
    const target = elevationLocalFilePath(filePath);
    return shell.openPath(target).then(() => undefined);
  }

  haloSkills(): Promise<ElevationDataResult<ElevationHaloSkillsSnapshot>> {
    if (elevationDemoActive()) return Promise.resolve(elevationDemo.haloSkills());
    return this.wrapHalo(async () => {
      const local = readLocalHaloSkills(this.dataDir);
      let remote: ElevationHaloSkillRow[] | null = null;
      if (this.client && (await this.signedIn())) {
        const { userId } = await this.actor();
        if (userId) {
          try {
            remote = await loadRemoteActiveSkills(this.client, userId);
          } catch {
            remote = null;
          }
        }
      }
      const skills = mergeHaloSkills(local, remote);
      return {
        skills: skills as ElevationHaloSkillView[],
        source: remote && remote.length ? "remote" : local.length ? "local" : "merged",
      };
    });
  }

  haloSaveSkills(rows: ElevationHaloSkillRow[]): Promise<ElevationDataResult<ElevationHaloSkillsSnapshot>> {
    return this.wrapHalo(async () => {
      const clean = rows.length ? rows : defaultHaloSkillRows();
      writeLocalHaloSkills(this.dataDir, clean);
      if (this.client && (await this.signedIn())) {
        const { userId } = await this.actor();
        if (userId) {
          try {
            await saveRemoteActiveSkills(this.client, userId, clean);
          } catch {
            /* keep local copy */
          }
        }
      }
      const skills = mergeHaloSkills(clean, null);
      return { skills: skills as ElevationHaloSkillView[], source: "local" };
    });
  }

  dealBuild(
    request: ElevationDealBuilderRequest,
    progress?: ElevationHaloRunProgress,
  ): Promise<ElevationDealBuildResult> {
    return runDealBuild(this.dealBuilderHost(), request, progress);
  }

  private dealBuilderHost(): DealBuilderHost {
    return {
      readFile: (filePath) => this.files.readFile(filePath),
      createEngagement: async (input) => {
        const created = await this.createEngagement(input.name, input);
        if (!created.ok) throw new Error(created.message);
        if (!elevationDemoActive() && this.client) {
          await updateEngagementRecord(this.client, this.tableCache, created.data.id, {
            summary: input.summary,
            side: input.side,
            value: input.value,
            stage: input.stage,
          }).catch(() => undefined);
        }
        return { id: created.data.id, name: created.data.name };
      },
      uploadDocument: async (engagementId, input) => {
        if (elevationDemoActive()) {
          demoAddDocument(engagementId, {
            id: `doc-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
            name: input.name,
            folder: input.folder,
            mimeType: this.guessMime(input.name),
            byteSize: input.bytes.length,
            version: 1,
            createdAt: new Date().toISOString(),
            storagePath: `demo/${engagementId}/${input.name}`,
          });
          return;
        }
        if (!this.client) throw new Error("signed out");
        const workspaceId = await this.workspace();
        const { userId } = await this.actor();
        await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name: input.name,
          folder: input.folder,
          mimeType: this.guessMime(input.name),
          bytes: input.bytes,
        });
      },
      saveContact: async (engagementId, contact) => {
        const saved = await this.saveContact(engagementId, {
          id: "",
          entityId: "",
          name: contact.name,
          role: contact.role,
          phone: contact.phone,
          email: contact.email,
          notes: contact.notes,
        });
        if (!saved.ok) throw new Error(saved.message);
      },
      applyWorkbookPreview: async (engagementId, preview) => {
        const applied = await this.workbookApplyImport(engagementId, preview);
        if (!applied.ok) throw new Error(applied.message);
        return preview.mappings.filter((row) => row.enabled).length;
      },
      saveListing: async (engagementId, draft) => {
        const current = emptyListingDraft();
        const saved = await this.saveListing(engagementId, {
          ...current,
          listing_headline: draft.listing_headline,
          business_description: draft.business_description,
        });
        if (!saved.ok) throw new Error(saved.message);
      },
      saveCimDraft: async (engagementId, markdown) => {
        const loaded = await this.cimLoad(engagementId);
        if (!loaded.ok) throw new Error(loaded.message);
        const first = loaded.data[0];
        if (!first) return;
        const saved = await this.cimSaveSection(engagementId, { ...first, bodyMarkdown: markdown, status: "draft" });
        if (!saved.ok) throw new Error(saved.message);
      },
      addDealNote: async (engagementId, note) => {
        const saved = await this.applyHaloAction({ type: "add_deal_note", engagementId, note });
        if (!saved.ok) throw new Error(saved.message);
      },
      syncMissingItems: async (engagementId, items) => {
        if (elevationDemoActive()) {
          demoSetChecklist(engagementId, items.map((item) => ({
            id: item.id,
            title: item.title,
            group: item.group,
            status: item.status === "received" ? "uploaded" : "requested",
            notes: item.notes,
          })));
          return;
        }
        for (const item of items) {
          const added = await this.addChecklist(engagementId, item.title, item.group);
          if (!added.ok) throw new Error(added.message);
          const match = added.data.find((row) => row.title === item.title);
          if (match && item.status === "received") {
            const saved = await this.saveChecklist(engagementId, match.id, "uploaded", item.notes);
            if (!saved.ok) throw new Error(saved.message);
          }
        }
      },
    };
  }

  haloRun(
    engagementId: string,
    request: ElevationHaloRunRequest,
    onDelta?: (text: string) => void,
    progress?: ElevationHaloRunProgress,
  ): Promise<ElevationHaloRunResult> {
    if (elevationDemoActive()) {
      return this.haloRunDemo(request, onDelta, progress);
    }
    return this.haloRunInner(engagementId, request, onDelta, progress).catch((error: unknown) => ({
      ok: false,
      message: error instanceof Error ? error.message.slice(0, 280) : "Halo could not run on this computer.",
    }));
  }

  private async haloRunDemo(
    request: ElevationHaloRunRequest,
    onDelta?: (text: string) => void,
    progress?: ElevationHaloRunProgress,
  ): Promise<ElevationHaloRunResult> {
    const startedAt = new Date().toISOString();
    progress?.onStarted?.(startedAt);
    progress?.onStep?.("Opening this engagement");
    progress?.onStep?.("Checking deal data");
    const files = prepareAttachments(request.attachments ?? []);
    for (const file of files) progress?.onStep?.(`Reading ${file.name}`);
    progress?.onStep?.("Asking the demo advisor");
    const attached = files.length ? await attachmentNote(files) : "";
    if (attached) progress?.onThinking?.(attached.slice(0, 400));
    const hold = Number(process.env.HERMES_DESK_HALO_DEMO_MS ?? "0");
    if (Number.isFinite(hold) && hold > 0) await new Promise((resolve) => setTimeout(resolve, hold));
    const result = elevationDemo.haloRun(request);
    if (result.ok) {
      progress?.onStep?.("Generating response");
      progress?.onDelta?.(result.text);
      onDelta?.(result.text);
    }
    progress?.onFinished?.(new Date().toISOString());
    return result;
  }

  private async haloRunInner(
    engagementId: string,
    request: ElevationHaloRunRequest,
    onDelta?: (text: string) => void,
    progress?: ElevationHaloRunProgress,
  ): Promise<ElevationHaloRunResult> {
    const startedAt = new Date().toISOString();
    progress?.onStarted?.(startedAt);
    try {
      if (!this.haloHost) return { ok: false, message: "Halo is not wired on this build." };
      progress?.onStep?.("Loading Halo skills");
      const snapshot = await this.haloSkills();
      if (!snapshot.ok) return { ok: false, message: snapshot.message };
      if (!this.client) throw new Error("signed out");
      progress?.onStep?.("Opening this engagement");
      const detail = await this.requireEngagement(engagementId);
      const workspaceId = await this.workspace();
      progress?.onStep?.("Checking deal documents");
      const documents = await listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId).catch(() => [] as ElevationDocument[]);
      progress?.onStep?.("Checking deal data");
      const [checklist, gates, workbook, cim] = await Promise.all([
        loadChecklist(this.client, this.tableCache, workspaceId, engagementId, documents.map((row) => row.name)).catch(() => [] as ElevationChecklistItem[]),
        listApprovalGates(this.client, this.tableCache, workspaceId).catch(() => [] as ElevationApprovalGate[]),
        this.loadWorkbookMerged(engagementId).catch(() => null),
        this.loadCimList(engagementId).catch(() => [] as ElevationCimSection[]),
      ]);
      const files = prepareAttachments(request.attachments ?? []);
      for (const file of files) progress?.onStep?.(`Reading ${file.name}`);
      const attached = files.length ? await attachmentNote(files) : "";
      const cimSection = request.cimSectionId
        ? cim.find((row) => row.id === request.cimSectionId) ?? null
        : null;
      const context = buildHaloEngagementContext({
        detail,
        checklist,
        documents,
        gates,
        metrics: workbook ? this.bundle(workbook.workbook, workbook.source).metrics : [],
        importPreview: request.importPreview ?? null,
        cimSection,
        workbook: workbook ? { periods: workbook.workbook.periods, cells: workbook.workbook.cells, addBacks: workbook.workbook.addBacks } : null,
        cimSections: cim,
        haloSkills: snapshot.data.skills,
      });
      const customPrompt = [request.customPrompt?.trim() ?? "", attached].filter(Boolean).join("\n\n");
      const knowledgeQuery = haloWebOsKnowledgeQuery({
        customPrompt: request.customPrompt,
        skillId: request.skillId,
        businessName: detail.name,
        summary: detail.summary,
      });
      let knowledge = "";
      try {
        const token = await this.advisorAccessToken();
        if (token.ok) {
          progress?.onStep?.("Checking SOP and industry knowledge");
          const loaded = await loadHaloWebOsKnowledge({ token: token.token, query: knowledgeQuery || detail.name });
          knowledge = formatHaloKnowledgeBlock(loaded);
        } else {
          knowledge = formatHaloKnowledgeBlock({
            sop: null,
            industry: [],
            diagnostics: [token.message || "Elevate Web OS knowledge is unavailable until Elevation HFC is signed in."],
          });
        }
      } catch (error) {
        knowledge = formatHaloKnowledgeBlock({
          sop: null,
          industry: [],
          diagnostics: [error instanceof Error ? error.message : "Elevate Web OS knowledge could not be loaded."],
        });
      }
      const snapshotBlock = this.haloWorkspaceSnapshot({
        detail,
        checklist,
        documents,
        gates,
        workbook: workbook?.workbook ?? null,
        cim,
        skills: snapshot.data.skills,
        incoming: request.workspaceSnapshot,
      });
      const unified = buildUnifiedHaloContext({
        skills: snapshot.data.skills,
        hermesSkills: loadEnabledHermesSkills(this.haloHost.hermesHome?.() ?? ""),
        knowledge,
        memory: formatHaloMemoryBlock({
          dataDir: this.dataDir,
          query: customPrompt || detail.name,
          dealMemory: [
            detail.summary,
            detail.nextStep,
            workbook?.workbook.advisorNote ?? "",
            ...await this.webHaloMemories(engagementId),
          ].filter(Boolean),
        }),
        history: request.conversationHistory,
        snapshot: snapshotBlock,
        extra: request.importPreview
          ? `Import preview rows:\n${JSON.stringify(request.importPreview.rows.slice(0, 80))}\nRaw text:\n${(request.importPreview.rawText || request.importPreview.pdfTextSample || "").slice(0, 8000)}`
          : "",
      });
      const bundle = buildHaloPromptBundle(snapshot.data.skills, {
        skillId: request.skillId,
        customPrompt: [customPrompt, unified].filter(Boolean).join("\n\n") || undefined,
        context,
      });
      if ("ok" in bundle && bundle.ok === false) return { ok: false, message: bundle.message };
      const promptBundle = bundle as ElevationHaloPromptBundle;
      const availability = await this.haloHost.modelAvailability();
      const engine = this.haloHost.haloEngine();
      const reply = await runHaloPrompt(
        engine,
        this.haloHost.deskBrain(),
        promptBundle,
        availability,
        this.haloHost.runLocal,
        onDelta,
        progress,
      );
      if (!reply.ok) return { ok: false, message: reply.message };
      return {
        ok: true,
        text: reply.text,
        provider: reply.provider,
        skillId: promptBundle.skillId,
        draftOnlyEmail: promptBundle.draftOnlyEmail,
        brainLabel: reply.brainLabel,
        fallbackUsed: reply.fallbackUsed,
        requestedBrain: reply.requestedBrain || haloBrainDisplayName(resolveHaloBrain(engine, this.haloHost.deskBrain())),
      };
    } finally {
      progress?.onFinished?.(new Date().toISOString());
    }
  }

  private wrapHalo<T>(fn: () => Promise<T>): Promise<ElevationDataResult<T>> {
    return wrapElevation(fn);
  }

  private haloWorkspaceSnapshot(input: {
    detail: ElevationEngagementDetail;
    checklist: ElevationChecklistItem[];
    documents: ElevationDocument[];
    gates: ElevationApprovalGate[];
    workbook: FinancialWorkbook | null;
    cim: ElevationCimSection[];
    skills: ElevationHaloSkillView[];
    incoming: unknown;
  }): ElevationWorkspaceSnapshot {
    const incoming = input.incoming && typeof input.incoming === "object" ? input.incoming as ElevationWorkspaceSnapshot : null;
    const lines = input.workbook
      ? (["income", "balance", "cashflow", "debt"] as StatementType[]).flatMap((statement) =>
        statementLineDefs(statement).map((line) => ({
          statement,
          lineKey: line.key,
          label: line.label,
          values: Object.fromEntries(input.workbook!.periods.map((period) => [period.label, input.workbook!.cells[statement]?.[line.key]?.[period.id] ?? null])),
        })))
      : [];
    return {
      view: incoming?.view ?? { area: "engagement", tab: "halo", engagementId: input.detail.id, dealTab: "halo" },
      engagementsSummary: incoming?.engagementsSummary ?? [{ id: input.detail.id, name: input.detail.name, stage: input.detail.stage, value: input.detail.value ?? undefined }],
      activeEngagement: incoming?.activeEngagement ?? {
        id: input.detail.id,
        name: input.detail.name,
        stage: input.detail.stage,
        notes: input.detail.summary,
        nextStep: input.detail.nextStep,
      },
      openChecklist: input.checklist.map((row) => ({ id: row.id, title: row.title, status: row.status })),
      recentDocuments: input.documents.map((row) => ({ id: row.id, name: row.name, folder: row.folder })),
      pendingApprovals: input.gates.slice(0, 8).map((row) => ({ id: row.id, title: row.gateName, status: row.status })),
      workbook: input.workbook ? {
        periods: input.workbook.periods.map((period) => period.label),
        kpis: {},
        lines,
      } : incoming?.workbook ?? null,
      cimSections: input.cim.map((row) => ({ id: row.id, title: row.title, status: row.status })),
      haloSkills: input.skills,
    };
  }

  private async requireEngagement(id: string): Promise<ElevationEngagementDetail> {
    if (!this.client) throw new Error("signed out");
    const detail = await loadEngagementDetail(this.client, this.tableCache, id);
    if (!detail) throw new Error("Engagement not found.");
    return detail;
  }
}