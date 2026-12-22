/**
 * The laptop's side of backup sync. Pairs once with the backup computer's companion, then every few
 * minutes (and shortly after a chat changes) pulls what the backup has and pushes what this computer has.
 * Additive only: nothing is ever deleted on either side. See backup-sync.ts.
 */
import { chmodSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import { buildSnapshot, mergeSnapshot, type SyncBotMeta, type SyncSummary } from "./backup-sync";
import { messagesRevision } from "./messages";
import type { BackupSyncStatus } from "../shared/api";

const FIRST_RUN_MS = 20_000;
const EVERY_MS = 5 * 60_000;
const AFTER_CHANGE_MS = 30_000;
const PULL_TIMEOUT_MS = 20_000;
const PUSH_TIMEOUT_MS = 60_000;

type Stored = { url: string; token: string; enabled: boolean; lastSyncAt: string | null; lastError: string | null; lastSummary: SyncSummary | null };

export type BackupSyncDeps = {
  dataDir: string;
  hermesHome: () => string;
  version: string;
  applyBotMeta?: (fills: Record<string, SyncBotMeta>) => void;
  localBots?: () => Record<string, import("../shared/types").BotAppearance>;
  fetch?: typeof fetch;
};

/** http(s) address of the backup computer, without a trailing slash or path. */
export function cleanBackupUrl(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `http://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

export class BackupSyncClient {
  private config: Stored;
  private running: Promise<void> | null = null;
  private first: ReturnType<typeof setTimeout> | null = null;
  private every: ReturnType<typeof setInterval> | null = null;
  private soon: ReturnType<typeof setTimeout> | null = null;
  private seenRevision = 0;
  private watch: ReturnType<typeof setInterval> | null = null;
  private stopped = true;

  constructor(private readonly deps: BackupSyncDeps) {
    this.config = this.load();
  }

  private file(): string {
    return path.join(this.deps.dataDir, "backup-sync.json");
  }

  private load(): Stored {
    const empty: Stored = { url: "", token: "", enabled: false, lastSyncAt: null, lastError: null, lastSummary: null };
    try {
      if (!existsSync(this.file())) return empty;
      const parsed = JSON.parse(readFileSync(this.file(), "utf8")) as Partial<Stored>;
      return {
        url: typeof parsed.url === "string" ? parsed.url : "",
        token: typeof parsed.token === "string" ? parsed.token : "",
        enabled: parsed.enabled === true,
        lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
        lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
        lastSummary: parsed.lastSummary && typeof parsed.lastSummary === "object" ? parsed.lastSummary : null,
      };
    } catch {
      return empty;
    }
  }

  private save(): void {
    try {
      atomicWrite(this.file(), `${JSON.stringify(this.config, null, 2)}\n`);
      try { chmodSync(this.file(), 0o600); } catch { /* Not every file system keeps modes. */ }
    } catch {
      // A failed status write must never stop a sync.
    }
  }

  status(): BackupSyncStatus {
    const c = this.config;
    return {
      configured: Boolean(c.url && c.token),
      enabled: c.enabled,
      url: c.url,
      syncing: this.running !== null,
      lastSyncAt: c.lastSyncAt,
      lastError: c.lastError,
      lastSummary: c.lastSummary,
    };
  }

  private http(): typeof fetch {
    return this.deps.fetch ?? fetch;
  }

  private async call(pathname: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
    const response = await this.http()(`${this.config.url}${pathname}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${this.config.token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let body: unknown;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (response.status === 401) throw new Error("The backup computer no longer recognises this computer. Set it up again with a new code.");
    if (!response.ok) {
      const message = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : `The backup computer answered ${response.status}.`;
      throw new Error(message);
    }
    return body;
  }

  /** Trade a pairing code from the backup computer for a token. Turns sync on. */
  async pair(rawUrl: string, code: string): Promise<BackupSyncStatus> {
    const url = cleanBackupUrl(rawUrl);
    if (!url) throw new Error("Enter the backup computer's address, such as http://100.64.0.2:18791.");
    if (!code.trim()) throw new Error("Enter the pairing code shown on the backup computer.");
    let response: Response;
    try {
      response = await this.http()(`${url}/api/pair`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: code.trim(), name: "Laptop sync" }),
        signal: AbortSignal.timeout(PULL_TIMEOUT_MS),
      });
    } catch {
      throw new Error("Elevate OS could not reach the backup computer. Check the address and that Tailscale is on.");
    }
    let body: { token?: unknown; error?: unknown } = {};
    try { body = await response.json() as typeof body; } catch { body = {}; }
    const token = typeof body.token === "string" ? body.token : "";
    if (!response.ok || !token) {
      throw new Error(typeof body.error === "string" && body.error ? body.error : "That pairing code is not valid.");
    }
    this.config = { ...this.config, url, token, enabled: true, lastError: null };
    this.save();
    this.schedule();
    return this.status();
  }

  setEnabled(enabled: boolean): BackupSyncStatus {
    this.config = { ...this.config, enabled: enabled && Boolean(this.config.url && this.config.token) };
    this.save();
    if (this.config.enabled) this.schedule(); else this.clearTimers();
    return this.status();
  }

  /** Never throws. Single flight: a call while one is running joins it. */
  syncNow(): Promise<BackupSyncStatus> {
    if (!this.config.url || !this.config.token) return Promise.resolve(this.status());
    if (!this.running) {
      this.running = this.run().finally(() => { this.running = null; });
    }
    return this.running.then(() => this.status());
  }

  private async run(): Promise<void> {
    try {
      // Pull first, so chats that only exist on the backup show up here.
      const remote = await this.call("/api/sync/export", { method: "GET" }, PULL_TIMEOUT_MS);
      mergeSnapshot({
        dataDir: this.deps.dataDir,
        hermesHome: this.deps.hermesHome(),
        snapshot: remote,
        applyBotMeta: this.deps.applyBotMeta,
        localBots: this.deps.localBots,
      });
      const own = buildSnapshot({ dataDir: this.deps.dataDir, hermesHome: this.deps.hermesHome(), version: this.deps.version });
      const pushed = await this.call("/api/sync/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(own),
      }, PUSH_TIMEOUT_MS) as { summary?: SyncSummary } | null;
      this.config = { ...this.config, lastSyncAt: new Date().toISOString(), lastError: null, lastSummary: pushed?.summary ?? null };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Backup sync failed.";
      this.config = { ...this.config, lastError: /timeout|aborted/i.test(message) ? "The backup computer took too long to answer." : message.slice(0, 240) };
    }
    this.seenRevision = messagesRevision();
    this.save();
  }

  private ready(): boolean {
    return this.config.enabled && Boolean(this.config.url && this.config.token);
  }

  private clearTimers(): void {
    for (const timer of [this.first, this.soon]) if (timer) clearTimeout(timer);
    for (const timer of [this.every, this.watch]) if (timer) clearInterval(timer);
    this.first = this.soon = null;
    this.every = this.watch = null;
  }

  private tick = (): void => {
    if (this.ready()) void this.syncNow();
  };

  private schedule(): void {
    this.clearTimers();
    if (this.stopped || !this.ready()) return;
    this.first = setTimeout(this.tick, FIRST_RUN_MS);
    this.every = setInterval(this.tick, EVERY_MS);
    this.seenRevision = messagesRevision();
    // Debounced: a change starts a 30 second countdown; more changes keep the same countdown.
    this.watch = setInterval(() => {
      const now = messagesRevision();
      if (now === this.seenRevision || this.soon) return;
      this.seenRevision = now;
      this.soon = setTimeout(() => { this.soon = null; this.tick(); }, AFTER_CHANGE_MS);
    }, 2_000);
    for (const timer of [this.first, this.every, this.soon, this.watch]) (timer as { unref?: () => void } | null)?.unref?.();
  }

  start(): void {
    this.stopped = false;
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
  }
}
