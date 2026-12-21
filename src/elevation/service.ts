import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { shell } from "electron";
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
  type ElevationDocument,
  type ElevationEngagementDetail,
  type ElevationFilePickResult,
  type ElevationGdriveStatus,
  type ElevationPortalAccess,
  type ElevationPortalState,
  type ElevationWorkspaceConfig,
  supabaseProjectRef,
} from "../shared/elevation";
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
  listEngagementDocuments,
  listLibrary,
  loadChecklist,
  loadPortalState,
  saveChecklistItem,
  saveEngagementContact,
  setPortalRevoked,
  updateClosingDetails,
  uploadDocument,
  uploadLibraryItem,
} from "./data-deal-room";
import {
  createEngagement,
  loadApprovals,
  loadClients,
  loadCommandCenter,
  loadEngagementDetail,
  loadEngagements,
  loadInbox,
  loadPipeline,
  loadUploads,
  updateEngagementStage,
  wrapElevation,
} from "./data";
import { elevationLocalFilePath, engagementDealFolder, rejectJDrive } from "./paths";
import type { StoredElevationSession } from "./session-store";
import { ElevationSessionStore } from "./session-store";
import { ENGAGEMENT_TABLES } from "./tables";
import { resolveWorkspaceId } from "./workspace";

export type ElevationFileHost = {
  pickFiles: () => Promise<string[]>;
  readFile: (filePath: string) => Promise<Buffer>;
  gdriveToken: () => Promise<string | null>;
  gdriveSearch: (query: string) => Promise<{ id: string; name: string }[]>;
  gdriveDownload: (id: string) => Promise<{ name: string; bytes: Buffer; mimeType: string } | null>;
};

export type ElevationSignInResult =
  | { ok: true; mfaRequired: false }
  | { ok: true; mfaRequired: true; factorId: string }
  | { ok: false; message: string };

export class ElevationService {
  private client: SupabaseClient | null = null;
  private clientKey = "";
  private pendingFactorId: string | null = null;
  private workspaceId: string | null = null;
  private readonly tableCache: Record<string, string> = {};
  private readonly sessions: ElevationSessionStore;

  constructor(
    dataDir: string,
    cipher: Cipher | undefined,
    private readonly getConfig: () => ElevationWorkspaceConfig,
    private readonly files: ElevationFileHost,
  ) {
    this.sessions = new ElevationSessionStore(dataDir, cipher);
    void this.restoreSession();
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
    return this.client;
  }

  private async restoreSession(): Promise<void> {
    const stored = this.sessions.read();
    const client = this.buildClient();
    if (!stored || !client) return;
    const { error } = await client.auth.setSession({
      access_token: stored.access_token,
      refresh_token: stored.refresh_token,
    });
    if (error) this.sessions.clear();
  }

  private persistSession(session: Session | null): void {
    if (!session?.access_token || !session.refresh_token || !session.user?.id) {
      this.sessions.clear();
      return;
    }
    const payload: StoredElevationSession = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? undefined,
      user: { id: session.user.id, email: session.user.email ?? undefined },
    };
    this.sessions.write(payload);
  }

  async authStatus(): Promise<ElevationAuthStatus> {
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
      };
    }
    const { data } = await client.auth.getSession();
    const session = data.session;
    if (!session?.user) {
      return {
        signedIn: false,
        email: null,
        userId: null,
        mfaRequired: Boolean(this.pendingFactorId),
        factorId: this.pendingFactorId,
        detail: "Signed out",
        projectRef: ref,
      };
    }
    this.persistSession(session);
    return {
      signedIn: true,
      email: session.user.email ?? null,
      userId: session.user.id,
      mfaRequired: false,
      factorId: null,
      detail: "Connected as Advisor · Row-Level Security Active",
      projectRef: ref,
    };
  }

  async signIn(email: string, password: string): Promise<ElevationSignInResult> {
    const client = this.buildClient();
    if (!client) return { ok: false, message: "Supabase URL and anon key are required in Settings." };
    const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return { ok: false, message: error.message.slice(0, 240) };
    if (data.session) {
      this.persistSession(data.session);
      this.pendingFactorId = null;
      return { ok: true, mfaRequired: false };
    }
    const factors = await client.auth.mfa.listFactors();
    const totp = factors.data?.totp?.find((row) => row.status === "verified");
    if (totp?.id) {
      this.pendingFactorId = totp.id;
      return { ok: true, mfaRequired: true, factorId: totp.id };
    }
    return { ok: false, message: "Sign-in did not return a session." };
  }

  async verifyMfa(code: string, factorId?: string): Promise<ElevationSignInResult> {
    const client = this.buildClient();
    if (!client) return { ok: false, message: "Supabase is not configured." };
    const id = factorId || this.pendingFactorId;
    if (!id) return { ok: false, message: "No MFA factor is pending." };
    const challenge = await client.auth.mfa.challenge({ factorId: id });
    if (challenge.error) return { ok: false, message: challenge.error.message };
    const verify = await client.auth.mfa.verify({
      factorId: id,
      challengeId: challenge.data.id,
      code: code.trim(),
    });
    if (verify.error) return { ok: false, message: verify.error.message };
    const { data } = await client.auth.getSession();
    if (!data.session) return { ok: false, message: "MFA succeeded but no session was stored." };
    this.persistSession(data.session);
    this.pendingFactorId = null;
    return { ok: true, mfaRequired: false };
  }

  async signOut(): Promise<void> {
    this.pendingFactorId = null;
    this.workspaceId = null;
    for (const key of Object.keys(this.tableCache)) delete this.tableCache[key];
    if (this.client) await this.client.auth.signOut();
    this.sessions.clear();
  }

  private async signedIn(): Promise<boolean> {
    const status = await this.authStatus();
    return status.signedIn;
  }

  private async actor(): Promise<{ userId: string | null; email: string }> {
    const status = await this.authStatus();
    return { userId: status.userId, email: status.email ?? "Advisor" };
  }

  private async workspace(): Promise<string> {
    if (this.workspaceId) return this.workspaceId;
    if (!this.client) throw new Error("signed out");
    const status = await this.authStatus();
    if (!status.userId) throw new Error("signed out");
    const id = await resolveWorkspaceId(this.client, this.tableCache, status.userId);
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
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadCommandCenter(this.client, this.tableCache);
    });
  }

  listEngagements(search = "") {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const rows = await loadEngagements(this.client, this.tableCache, 200);
      const q = search.trim().toLowerCase();
      if (!q) return rows;
      return rows.filter((row) => `${row.name} ${row.stage} ${row.side}`.toLowerCase().includes(q));
    });
  }

  getEngagement(id: string): Promise<ElevationDataResult<ElevationEngagementDetail | null>> {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadEngagementDetail(this.client, this.tableCache, id);
    });
  }

  createEngagement(name: string): Promise<ElevationDataResult<ElevationEngagementDetail>> {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return createEngagement(this.client, this.tableCache, { name, workspaceId });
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
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadClients(this.client, this.tableCache);
    });
  }

  pipeline() {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadPipeline(this.client, this.tableCache);
    });
  }

  inbox() {
    return wrapElevation(async () => {
      if (!await this.signedIn() || !this.client) throw new Error("signed out");
      return loadInbox(this.client, this.tableCache);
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
    return shell.openPath(target).then(() => undefined);
  }

  openPortal(): Promise<void> {
    return shell.openExternal(ELEVATION_CLIENT_PORTAL_URL);
  }

  pickLocalFiles(): Promise<ElevationFilePickResult> {
    return this.files.pickFiles()
      .then((paths) => {
        for (const file of paths) rejectJDrive(file);
        return { ok: true as const, paths };
      })
      .catch((error: unknown) => ({
        ok: false as const,
        message: error instanceof Error ? error.message.slice(0, 240) : "Could not open the file picker.",
      }));
  }

  gdriveStatus(): Promise<ElevationGdriveStatus> {
    return this.files.gdriveToken().then((token) => ({
      connected: Boolean(token),
      detail: token ? "Elevation Google Drive is connected in My Bot." : "Connect Google Drive under Settings → Connectors.",
    }));
  }

  listDocuments(engagementId: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listEngagementDocuments(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  uploadFromLocal(engagementId: string, folder: string) {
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
        uploaded.push(await uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
          name,
          folder: folder.trim().slice(0, 200) || "Advisor uploads",
          mimeType: this.guessMime(name),
          bytes,
        }));
      }
      return uploaded;
    });
  }

  saveDocumentToLocal(engagementId: string, documentId: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const detail = await loadEngagementDetail(this.client, this.tableCache, engagementId);
      if (!detail) throw new Error("Engagement not found.");
      const file = await downloadDocumentBytes(this.client, this.tableCache, workspaceId, documentId);
      if (!file) throw new Error("Document could not be downloaded.");
      const folder = engagementDealFolder(this.config().localWorkingFolder, detail.name);
      await mkdir(folder, { recursive: true });
      const target = path.win32.join(folder, file.name);
      rejectJDrive(target);
      await writeFile(target, file.bytes);
      return { folder, file: target };
    });
  }

  importFromGdrive(engagementId: string, folder: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const token = await this.files.gdriveToken();
      if (!token) throw new Error("Connect Google Drive under Settings → Connectors, then try again.");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      const hits = await this.files.gdriveSearch("");
      if (!hits.length) throw new Error("No files were found on Elevation Google Drive.");
      const first = hits[0]!;
      const downloaded = await this.files.gdriveDownload(first.id);
      if (!downloaded) throw new Error("Could not download the Drive file.");
      return uploadDocument(this.client, this.tableCache, workspaceId, engagementId, userId, {
        name: downloaded.name,
        folder: folder.trim().slice(0, 200) || "Google Drive",
        mimeType: downloaded.mimeType,
        bytes: downloaded.bytes,
      });
    });
  }

  listContacts(engagementId: string) {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listEngagementContacts(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  saveContact(engagementId: string, contact: ElevationContact) {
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

  auditLog(engagementId = "") {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listAuditLog(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  approvalGates() {
    return wrapElevation(async () => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return listApprovalGates(this.client, this.tableCache, workspaceId);
    });
  }

  decideGate(workflowId: string, gateId: string, decision: ElevationApprovalAction, note: string) {
    return wrapElevation(async (): Promise<ElevationApprovalGate[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const actor = await this.actor();
      return decideApprovalGate(this.client, this.tableCache, workspaceId, actor.userId, actor.email, workflowId, gateId, decision, note);
    });
  }

  portalState(engagementId: string) {
    return wrapElevation(async (): Promise<ElevationPortalState> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      return loadPortalState(this.client, this.tableCache, workspaceId, engagementId);
    });
  }

  setPortalAccess(accessId: string, revoked: boolean) {
    return wrapElevation(async (): Promise<ElevationPortalAccess[]> => {
      if (!this.client) throw new Error("signed out");
      const workspaceId = await this.workspace();
      const { userId } = await this.actor();
      return setPortalRevoked(this.client, this.tableCache, workspaceId, accessId, revoked, userId);
    });
  }
}