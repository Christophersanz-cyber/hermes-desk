import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { shell } from "electron";
import {
  cleanElevationWorkspaceConfig,
  elevationOpenFolderPath,
  ELEVATION_CLIENT_PORTAL_URL,
  type ElevationAuthStatus,
  type ElevationCommandCenter,
  type ElevationDataResult,
  type ElevationEngagementDetail,
  type ElevationWorkspaceConfig,
  supabaseProjectRef,
} from "../shared/elevation";
import type { Cipher } from "../hermes/secret-box";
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
import type { StoredElevationSession } from "./session-store";
import { ElevationSessionStore } from "./session-store";

export type ElevationSignInResult =
  | { ok: true; mfaRequired: false }
  | { ok: true; mfaRequired: true; factorId: string }
  | { ok: false; message: string };

export class ElevationService {
  private client: SupabaseClient | null = null;
  private clientKey = "";
  private pendingFactorId: string | null = null;
  private readonly tableCache: Record<string, string> = {};
  private readonly sessions: ElevationSessionStore;

  constructor(
    dataDir: string,
    cipher: Cipher | undefined,
    private readonly getConfig: () => ElevationWorkspaceConfig,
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
    for (const key of Object.keys(this.tableCache)) delete this.tableCache[key];
    if (this.client) await this.client.auth.signOut();
    this.sessions.clear();
  }

  private async signedIn(): Promise<boolean> {
    const status = await this.authStatus();
    return status.signedIn;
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
      return createEngagement(this.client, this.tableCache, { name });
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
}