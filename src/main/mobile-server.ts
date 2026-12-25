import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import type { MobileStatus } from "../shared/api";
import { botColor } from "../shared/bot-color";
import { RateGate, formatPairingCode, isTailscaleAddress, normalizePairingCode, preferredMobilePort, serveArgs, serveNotEnabled, serveOffArgs, serveOffFor, tailnetHttpUrl, tailscaleHttpsUrl, usablePort } from "../shared/mobile";
import { cleanModelChoice, selectionLabel, type ModelChoice, type ModelGroupView } from "../shared/models";
import { documentFromLegacy, pageToMarkdown } from "../shared/page";
import type { ChatEvent, DeskGroup, DeskMessage, DeskPage, LibraryEntry, SaveResult, SkillSummary } from "../shared/types";
import { meterLines, meterPercent, type MeterSnapshot } from "../shared/usage-meter";
import type { FallbackSettings } from "../shared/fallback";
import { readAvatarDataUrl } from "../hermes/avatars";
import { attachmentTooLarge, savePhoneAttachments } from "../hermes/attachments";
import { attachmentContentType, isReplyImage, servableAttachment } from "../hermes/reply-files";
import { defaultHermesHome } from "../hermes/paths";
import { PhoneBridge, PHONE_POLL_MAX_MS } from "../hermes/phone-bridge";
import { buildSnapshot, mergeSnapshot, MAX_IMPORT_BYTES, type SyncBotMeta } from "../hermes/backup-sync";
import { hashSecret, MobileStore, newPairingCode, newSecret, secretsMatch } from "../hermes/mobile-store";
import type { ElevationService } from "../elevation/service";

export type CompanionDesk = {
  listBots(): { slug: string; displayName: string; title: string; avatar: string; pinned: boolean; hidden: boolean; preview: string; protected: boolean; unread: number; color?: string }[];
  /** Cheap visibility check. When present, slug routes use this instead of listBots(). */
  botVisible?(slug: string): { slug: string; protected: boolean } | null;
  /** Group chats (0.14.1). Optional so an older desk still works; without it the phone sees no groups. */
  groups?(): DeskGroup[];
  messages(slug: string): DeskMessage[];
  markRead(slug: string): void;
  streamChat(slug: string, text: string, attachments: { name: string; path: string; bytes?: number }[], parentId: string | null, requestId: string): AsyncGenerator<ChatEvent>;
  stop(slug: string): void;
  /** Live status line for a chat running on this computer (busy + latest real step). */
  liveActivity?(slug: string): { busy: boolean; text: string; startedAt?: string | null };
  answerApproval(id: string, choice: "once" | "deny"): boolean;
  answerClarify?(id: string, answers: Record<string, string>): boolean;
  pickQuestion?(slug: string, messageId: string, option: string): void;
  sendOutgoing?(slug: string, messageId: string, fields: { recipients: string; subject: string; body: string; from?: string }): Promise<{ ok: boolean; message: string }>;
  discardOutgoing?(slug: string, messageId: string): void;
  page?(id: string): DeskPage;
  pages?(): { id: string; title: string; slug: string; updatedAt: string }[];
  checkPage?(id: string, itemId: string, done: boolean): DeskPage;
  clearPage?(id: string): DeskPage;
  library?(slug: string): LibraryEntry[];
  skills(slug: string): { skills: SkillSummary[]; configError: string | null; protected: boolean };
  readSkill(slug: string, folder: string, relativePath: string): { text: string; binary: boolean };
  saveSkill(slug: string, folder: string, content: string): SaveResult;
  saveHelper(slug: string, folder: string, relativePath: string, content: string): SaveResult;
  chatModel(slug: string): ModelChoice;
  setChatModel(slug: string, choice: ModelChoice): ModelChoice;
  modelCatalog(): ModelGroupView[] | Promise<ModelGroupView[]>;
  usageMeter?(slug: string, refresh?: boolean): Promise<{ brain: string; snapshot: MeterSnapshot; cooldownUntil: number | null }>;
  fallbackStatus?(): { settings: FallbackSettings; cooldowns: Record<string, number> };
  getSettings?(): {
    timezone?: string;
    hermesHome?: string;
    bots?: Record<string, import("../shared/types").BotAppearance>;
    elevationWorkspaceEnabled?: boolean;
  };
  /** Backup sync: fill the looks (name, title, picture, colour) a bot lacks here, keeping the desk's in-memory settings consistent. */
  applySyncedBotMeta?(fills: Record<string, SyncBotMeta>): void;
};

export type CompanionTool = { id: string; name: string; url: string; icon: string; iconData: string | null; desktopOnly?: boolean };

const FILES: Record<string, { name: string; type: string }> = {
  "/": { name: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { name: "index.html", type: "text/html; charset=utf-8" },
  "/app.css": { name: "app.css", type: "text/css; charset=utf-8" },
  "/app.js": { name: "app.js", type: "text/javascript; charset=utf-8" },
  "/sw.js": { name: "sw.js", type: "text/javascript; charset=utf-8" },
  "/manifest.webmanifest": { name: "manifest.webmanifest", type: "application/manifest+json" },
  "/icon.png": { name: "icon.png", type: "image/png" },
  "/icon-192.png": { name: "icon-192.png", type: "image/png" },
  "/icon-512.png": { name: "icon-512.png", type: "image/png" },
};

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const FOLDER = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const RELATIVE = /^[a-zA-Z0-9._/-]{1,180}$/;
const NO_CLI = "Tailscale was not found on this computer. Install Tailscale, sign in on this PC and on the phone, then turn Mobile off and on. Elevate OS uses tailscale serve, which stays on your tailnet. It does not use funnel.";
const SERVE_FAILED = "Tailscale is installed, but Elevate OS could not publish the private address. Turn Mobile off and on once Tailscale is signed in. The server stays on this computer only.";

function loopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function allowedClient(address: string | undefined): boolean {
  return loopback(address) || isTailscaleAddress(address);
}

function findTailscale(): string | null {
  const named = process.platform === "win32" ? "tailscale.exe" : "tailscale";
  const extra = process.platform === "win32"
    ? ["C:\\Program Files\\Tailscale\\tailscale.exe"]
    : ["/usr/bin/tailscale", "/usr/local/bin/tailscale"];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, named);
    if (existsSync(candidate)) return candidate;
  }
  for (const candidate of extra) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function runCommand(bin: string, args: string[], timeoutMs = 8_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { shell: false, windowsHide: true });
    } catch {
      resolve({ code: 1, stdout: "", stderr: "" });
      return;
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    const take = (chunk: Buffer, into: Buffer[]) => {
      size += chunk.length;
      if (size < 200_000) into.push(chunk);
    };
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => take(chunk, out));
    child.stderr?.on("data", (chunk: Buffer) => take(chunk, err));
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: 1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
  });
}

async function tailscaleHost(bin: string): Promise<{ ip: string; dns: string }> {
  const ipRun = await runCommand(bin, ["ip", "-4"], 5_000);
  const ip = (ipRun.stdout || "").trim().split(/\s+/)[0] || "";
  const status = await runCommand(bin, ["status", "--json"], 8_000);
  let dns = "";
  try {
    const parsed = JSON.parse(status.stdout) as { Self?: { DNSName?: string; TailscaleIPs?: string[] } };
    dns = String(parsed.Self?.DNSName || "").trim();
  } catch {
    // Keep dns empty when status is not JSON.
  }
  return { ip, dns };
}

function deviceLabel(header: string | undefined): string {
  const text = (header ?? "").toLowerCase();
  if (text.includes("iphone")) return "iPhone";
  if (text.includes("ipad")) return "iPad";
  if (text.includes("android")) return "Android";
  return "Phone";
}

function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8"): void {
  const payload = type.startsWith("application/json") ? JSON.stringify(body) : String(body);
  res.writeHead(status, {
    "content-type": type,
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  res.end(payload);
}

function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function routeOf(url: string): { path: string; query: URLSearchParams } {
  const parsed = new URL(url, "http://127.0.0.1");
  let pathname = parsed.pathname || "/";
  if (pathname === "/mybot") pathname = "/";
  else if (pathname.startsWith("/mybot/")) pathname = pathname.slice("/mybot".length);
  return { path: pathname || "/", query: parsed.searchParams };
}

const avatarCache = new Map<string, { mtimeMs: number; size: number; url: string }>();

export async function companionAvatar(dataDir: string, avatar: string): Promise<string> {
  if (!avatar.startsWith("avatars/")) return avatar;
  const full = path.resolve(dataDir, avatar);
  let info;
  try {
    info = statSync(full);
  } catch {
    return "";
  }
  const hit = avatarCache.get(full);
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit.url;
  try {
    const url = await readAvatarDataUrl(dataDir, avatar);
    avatarCache.set(full, { mtimeMs: info.mtimeMs, size: info.size, url });
    if (avatarCache.size > 64) {
      const oldest = avatarCache.keys().next().value;
      if (oldest && oldest !== full) avatarCache.delete(oldest);
    }
    return url;
  } catch {
    return "";
  }
}

function publicMessage(error: unknown): string {
  const message = error instanceof Error ? error.message.trim() : "";
  if (!message || message.length >= 240 || /[\\/]/.test(message)) return "Elevate OS could not do that.";
  return message;
}

function phoneMessage(message: DeskMessage, dataDir?: string): Record<string, unknown> {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    createdAt: message.createdAt,
    approvalState: message.approvalState ?? null,
    attachments: message.attachments.map((file) => ({
      name: file.name,
      bytes: typeof file.bytes === "number" && Number.isFinite(file.bytes) ? Math.max(0, Math.round(file.bytes)) : 0,
      image: isReplyImage(file.name),
      // Only files Elevate OS stored itself can be downloaded by the phone (GET /api/attachment).
      served: dataDir ? servableAttachment(dataDir, file.path) !== null : false,
    })),
    fallback: message.fallback === true,
    ...(message.worked ? { worked: { startedAt: message.worked.startedAt, finishedAt: message.worked.finishedAt } } : {}),
    ...(message.question ? { question: message.question } : {}),
    ...(message.draft ? { draft: message.draft } : {}),
    ...(message.clarify ? { clarify: message.clarify } : {}),
    ...(message.page ? { page: message.page } : {}),
    ...(message.bot ? { bot: { slug: message.bot.slug, displayName: message.bot.displayName } } : {}),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[ch] ?? ch));
}

function pageShareHtml(page: DeskPage): string {
  const document = page.document?.sections?.length ? page.document : documentFromLegacy(page.title, page.body);
  const blocks = document.sections.map((section) => {
    if (section.type === "checklist") {
      const done = section.items.filter((item) => item.done).length;
      const rows = section.items.map((item) => {
        const mark = item.done ? " checked" : "";
        const style = item.done ? "text-decoration:line-through" : "";
        return `<label style="display:flex;gap:12px;align-items:center;min-height:44px;color:#f5f5f5;${style}"><input type="checkbox" disabled${mark}> ${escapeHtml(item.text)}</label>`;
      }).join("");
      const title = section.title ? `<h2 style="font-size:18px;margin:18px 0 6px">${escapeHtml(section.title)}</h2>` : "";
      return `${title}<p style="color:#f5f5f5">${done} of ${section.items.length} done</p>${rows}`;
    }
    return `<div>${escapeHtml(pageToMarkdown({ title: document.title, sections: [section] })).replace(/\n/g, "<br>")}</div>`;
  }).join("");
  const checks = document.sections.flatMap((section) => section.type === "checklist" ? section.items : []);
  const summary = checks.length ? `<p style="color:#f5f5f5">${checks.filter((item) => item.done).length} of ${checks.length} done</p>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(document.title)}</title><style>body{margin:0;background:#121212;color:#f5f5f5;font:16px/1.6 system-ui,sans-serif}main{max-width:780px;margin:0 auto;padding:48px 24px 96px}h1{font-size:40px;line-height:1.15;letter-spacing:-.03em;margin:0 0 12px}p{color:#acacac}input{width:22px;height:22px}</style></head><body><main><p>Page</p><h1>${escapeHtml(document.title)}</h1><p>Stored on this computer. This link stays on your tailnet.</p>${summary}${blocks}</main></body></html>`;
}

async function qrImage(text: string): Promise<string | null> {
  try {
    const loaded = await import("qrcode") as { toDataURL?: (value: string, opts: object) => Promise<string>; default?: { toDataURL: (value: string, opts: object) => Promise<string> } };
    const draw = loaded.toDataURL ?? loaded.default?.toDataURL;
    if (!draw) return null;
    return await draw(text, { margin: 1, width: 280, color: { dark: "#111111", light: "#ffffff" } });
  } catch {
    return null;
  }
}

export class Companion {
  private server: http.Server | null = null;
  private tailnetServer: http.Server | null = null;
  private port: number | null = null;
  private tailscaleUrl: string | null = null;
  private note: string | null = null;
  private pairing: { hash: string; code: string; expires: number; url: string } | null = null;
  private qrDataUrl: string | null = null;
  private serveStarted = false;
  /** Targeted `tailscale serve ... off` commands for mounts this process created. */
  private serveOff: string[][] = [];
  private readonly gate = new RateGate();
  readonly store: MobileStore;
  /** Tool calls for the paired phone (texts). The brain calls it, the phone long-polls it. */
  readonly phone = new PhoneBridge();

  constructor(private readonly options: {
    dataDir: string;
    staticDir: string;
    version: string;
    accountName: () => string;
    desk: CompanionDesk;
    tools: () => CompanionTool[];
    elevation?: () => ElevationService | null;
  }) {
    this.store = new MobileStore(options.dataDir);
  }

  async boot(): Promise<void> {
    if (this.store.isEnabled()) await this.setEnabled(true);
  }

  status(): MobileStatus {
    return {
      enabled: this.store.isEnabled(),
      listening: this.server !== null,
      port: this.port,
      tailscaleUrl: this.tailscaleUrl,
      note: this.note,
      pairingUrl: this.pairing && this.pairing.expires > Date.now() ? this.pairing.url : null,
      pairingCode: this.pairing && this.pairing.expires > Date.now() ? this.pairing.code : null,
      qrDataUrl: this.pairing && this.pairing.expires > Date.now() ? this.qrDataUrl : null,
      pairingExpiresAt: this.pairing ? new Date(this.pairing.expires).toISOString() : null,
      devices: this.store.list().map(({ id, name, createdAt, lastSeen }) => ({ id, name, createdAt, lastSeen })),
    };
  }

  async setEnabled(enabled: boolean): Promise<MobileStatus> {
    this.store.setEnabled(enabled);
    if (!enabled) {
      await this.shutdown();
      this.note = null;
      return this.status();
    }
    await this.listen();
    await this.expose();
    if (this.tailscaleUrl) await this.openPairing(this.tailscaleUrl);
    return this.status();
  }

  async refreshPairing(): Promise<MobileStatus> {
    if (this.tailscaleUrl) await this.openPairing(this.tailscaleUrl);
    return this.status();
  }

  revoke(id: string): MobileStatus {
    this.store.revoke(id);
    return this.status();
  }

  async openPairing(baseUrl: string): Promise<void> {
    const code = newPairingCode();
    const normal = normalizePairingCode(code);
    const url = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}pair=${normal}`;
    this.pairing = { hash: hashSecret(normal), code: formatPairingCode(normal), expires: Date.now() + 10 * 60 * 1000, url };
    this.qrDataUrl = await qrImage(url);
  }

  async shutdown(): Promise<void> {
    this.phone.close();
    this.pairing = null;
    this.qrDataUrl = null;
    this.tailscaleUrl = null;
    const offs = this.serveOff.splice(0);
    if (!offs.length && this.serveStarted) offs.push(...serveOffArgs());
    this.serveStarted = false;
    if (offs.length) {
      const bin = findTailscale();
      if (bin) {
        for (const args of offs) {
          await runCommand(bin, args, 5_000);
        }
      }
    }
    const servers = [this.server, this.tailnetServer].filter(Boolean) as http.Server[];
    this.server = null;
    this.tailnetServer = null;
    this.port = null;
    if (!servers.length) return;
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  }

  private async listen(): Promise<void> {
    if (this.server) return;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const server = http.createServer((req, res) => {
        void this.handle(req, res).catch(() => {
          if (!res.headersSent) send(res, 500, { error: "Elevate OS could not do that." });
          else res.end();
        });
      });
      server.requestTimeout = 0;
      server.headersTimeout = 20_000;
      try {
        const port = await new Promise<number>((resolve, reject) => {
          server.once("error", reject);
          const wanted = preferredMobilePort(this.store.preferredPort()) + attempt;
          if (!usablePort(wanted)) {
            reject(new Error("forbidden port"));
            return;
          }
          server.listen(wanted, "127.0.0.1", () => {
            const address = server.address();
            if (!address || typeof address === "string") reject(new Error("no port"));
            else resolve(address.port);
          });
        });
        if (!usablePort(port)) {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          continue;
        }
        this.server = server;
        this.port = port;
        this.store.setPreferredPort(port);
        const bin = findTailscale();
        if (bin) {
          const { ip } = await tailscaleHost(bin);
          if (isTailscaleAddress(ip)) {
            const extra = http.createServer((req, res) => {
              void this.handle(req, res).catch(() => {
                if (!res.headersSent) send(res, 500, { error: "Elevate OS could not do that." });
                else res.end();
              });
            });
            extra.requestTimeout = 0;
            extra.headersTimeout = 20_000;
            try {
              await new Promise<void>((resolve, reject) => {
                extra.once("error", reject);
                extra.listen(port, ip, () => resolve());
              });
              this.tailnetServer = extra;
            } catch {
              try { extra.close(); } catch { /* The extra port was not taken. */ }
            }
          }
        }
        return;
      } catch {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
    this.note = "Elevate OS could not open a local port.";
  }

  private async expose(): Promise<void> {
    const port = this.port;
    if (!port) return;
    const bin = findTailscale();
    if (!bin) {
      this.tailscaleUrl = null;
      this.note = NO_CLI;
      return;
    }
    // Prefer tailscale serve (HTTPS on the tailnet) when the tailnet allows it.
    // If Serve is not enabled, do not hang: fall back to a tailnet-only HTTP
    // address on this computer's Tailscale IP. Never use funnel.
    for (const args of serveArgs(port)) {
      const started = await runCommand(bin, args, 6_000);
      const text = `${started.stdout}\n${started.stderr}`;
      if (serveNotEnabled(text)) break;
      if (started.code !== 0 && !started.stdout && !started.stderr) continue;
      if (started.code === 0) this.rememberServeOff(args);
      const status = await runCommand(bin, ["serve", "status", "--json"], 5_000);
      const url = tailscaleHttpsUrl(status.stdout, port);
      if (url && !url.toLowerCase().includes("funnel")) {
        if (!this.serveOff.length) this.rememberServeOff(serveArgs(port)[0]);
        this.tailscaleUrl = url;
        this.note = "The phone must be on your tailnet. This address is not on the public internet.";
        this.serveStarted = true;
        return;
      }
    }
    const host = await tailscaleHost(bin);
    const fallback = tailnetHttpUrl(host.dns, host.ip, port);
    if (fallback) {
      this.tailscaleUrl = fallback;
      this.serveStarted = false;
      this.note = "The phone must be on your tailnet. Install Tailscale on the phone and sign in with the same account. This address stays on your tailnet; it is not on the public internet.";
      return;
    }
    this.tailscaleUrl = null;
    this.note = SERVE_FAILED;
  }

  private rememberServeOff(onArgs: string[]): void {
    const off = serveOffFor(onArgs);
    const key = off.join("\0");
    if (this.serveOff.some((args) => args.join("\0") === key)) return;
    this.serveOff.push(off);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!allowedClient(req.socket.remoteAddress)) {
      send(res, 403, { error: "Elevate OS only answers on this computer and your tailnet." });
      return;
    }
    if (!this.gate.allow("all", 240, 60_000)) {
      send(res, 429, { error: "Too many requests. Wait a moment and try again." });
      return;
    }
    const { path: pathname, query } = routeOf(req.url ?? "/");
    const file = FILES[pathname];
    if (req.method === "GET" && file) {
      this.serveFile(res, file);
      return;
    }
    if (/^\/p\/[a-z0-9-]{8,80}$/i.test(pathname) && this.options.desk.page) {
      try {
        const page = this.options.desk.page(pathname.slice(3));
        const html = pageShareHtml(page);
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff",
          "content-length": Buffer.byteLength(html),
        });
        res.end(html);
      } catch {
        send(res, 404, { error: "That page was not found." });
      }
      return;
    }
    if (!pathname.startsWith("/api/")) {
      send(res, 404, { error: "Not found." });
      return;
    }
    if (req.method === "POST" && pathname === "/api/pair") {
      await this.pair(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/health") {
      send(res, 200, { ok: true, version: this.options.version });
      return;
    }
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const device = token ? this.store.findToken(token) : null;
    if (!device || !this.gate.allow(`device:${device.id}`, 120, 60_000)) {
      send(res, device ? 429 : 401, { error: device ? "Too many requests. Wait a moment and try again." : "This phone is not paired." });
      return;
    }
    this.store.touch(device.id);
    if (req.method === "GET" && pathname === "/api/session") {
      const elevationOn = this.options.desk.getSettings?.().elevationWorkspaceEnabled === true;
      void this.elevationStatus().then((elevation) => {
        send(res, 200, {
          version: this.options.version,
          accountName: this.options.accountName(),
          elevationWorkspaceEnabled: elevationOn,
          elevation,
        });
      }).catch(() => {
        send(res, 200, {
          version: this.options.version,
          accountName: this.options.accountName(),
          elevationWorkspaceEnabled: elevationOn,
          elevation: { available: false, signedIn: false, detail: "Elevation HFC is unavailable." },
        });
      });
      return;
    }
    if (req.method === "GET" && pathname === "/api/bots") {
      const visible = this.options.desk.listBots().filter((bot) => !bot.hidden);
      const bots = [];
      for (const bot of visible) {
        bots.push({
          slug: bot.slug,
          displayName: bot.displayName,
          title: bot.title,
          avatar: await companionAvatar(this.options.dataDir, bot.avatar),
          pinned: bot.pinned,
          preview: bot.preview,
          protected: bot.protected,
          unread: bot.unread,
          // Optional extra (0.13.0): older phones ignore it, newer phones fall back to their own default without it.
          color: botColor(bot.slug, bot.color),
        });
      }
      send(res, 200, { bots });
      return;
    }
    if (req.method === "GET" && pathname === "/api/sync/export") {
      try {
        send(res, 200, buildSnapshot({ dataDir: this.options.dataDir, hermesHome: this.hermesHome(), version: this.options.version }));
      } catch {
        send(res, 500, { error: "Elevate OS could not read its chats to share them." });
      }
      return;
    }
    if (req.method === "POST" && pathname === "/api/sync/import") {
      const body = await this.jsonBody(req, res, MAX_IMPORT_BYTES, "That backup is too large to import.");
      if (!body) return;
      try {
        const desk = this.options.desk;
        const summary = mergeSnapshot({
          dataDir: this.options.dataDir,
          hermesHome: this.hermesHome(),
          snapshot: body,
          applyBotMeta: desk.applySyncedBotMeta ? (fills) => desk.applySyncedBotMeta?.(fills) : undefined,
          localBots: desk.getSettings ? () => desk.getSettings?.()?.bots ?? {} : undefined,
        });
        send(res, 200, { ok: true, summary });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/tools") {
      send(res, 200, {
        tools: this.options.tools().filter((tool) => tool.url.startsWith("https:") && tool.desktopOnly !== true).map((tool) => ({
          id: tool.id,
          name: tool.name,
          url: tool.url,
          icon: tool.icon,
          iconData: tool.iconData && tool.iconData.length < 80_000 ? tool.iconData : null,
        })),
      });
      return;
    }
    if (req.method === "GET" && pathname === "/api/messages") {
      const slug = query.get("slug") ?? "";
      const asGroup = this.groupBySlug(slug);
      if (asGroup) { this.groupHistory(res, asGroup, query.get("since") ?? ""); return; }
      if (!this.groupBySlug(slug) && !this.visibleBot(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
      try {
        const since = (query.get("since") ?? "").trim().slice(0, 200);
        let rows = this.options.desk.messages(slug);
        if (since) {
          const index = rows.findIndex((message) => message.id === since);
          if (index >= 0) rows = rows.slice(index + 1);
        }
        const messages = rows.map((message) => phoneMessage(message, this.options.dataDir));
        this.options.desk.markRead(slug);
        send(res, 200, { messages });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/groups") {
      send(res, 200, { groups: this.groupList() });
      return;
    }
    if (req.method === "GET" && pathname === "/api/group/messages") {
      const group = this.groupFor(query.get("id") ?? "");
      if (!group) { send(res, 404, { error: "That group was not found." }); return; }
      this.groupHistory(res, group, query.get("since") ?? "");
      return;
    }
    if (req.method === "POST" && pathname === "/api/group/chat") {
      await this.groupChat(req, res);
      return;
    }
    if (req.method === "POST" && pathname === "/api/group/stop") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const group = this.groupFor(String(body.id ?? ""));
      if (!group) { send(res, 404, { error: "That group was not found." }); return; }
      this.options.desk.stop(`group-${group.id}`);
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && pathname === "/api/attachment") {
      this.serveAttachment(res, query.get("slug") ?? "", query.get("id") ?? "", query.get("index") ?? "");
      return;
    }
    if (req.method === "GET" && pathname === "/api/skills") {
      const slug = query.get("slug") ?? "";
      if (!this.visibleBot(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
      try {
        const listed = this.options.desk.skills(slug);
        send(res, 200, {
          protected: listed.protected,
          configError: listed.configError && !/[\\/]/.test(listed.configError) ? listed.configError : null,
          skills: listed.skills.map((skill) => ({
            folder: skill.folder,
            name: skill.name,
            description: skill.description,
            enabled: skill.enabled,
            essential: skill.essential,
            files: skill.files
              .filter((file) => RELATIVE.test(file.relativePath) && !file.relativePath.includes(".."))
              .map((file) => ({ relativePath: file.relativePath, binary: file.binary })),
          })),
        });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/skill") {
      const slug = query.get("slug") ?? "";
      const folder = query.get("folder") ?? "";
      const relativePath = query.get("path") ?? "SKILL.md";
      if (!this.visibleBot(slug) || !FOLDER.test(folder) || !RELATIVE.test(relativePath) || relativePath.includes("..")) {
        send(res, 400, { error: "That skill file was not found." });
        return;
      }
      try {
        const file = this.options.desk.readSkill(slug, folder, relativePath);
        send(res, 200, { text: file.binary ? "" : file.text.slice(0, 200_000), binary: file.binary });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "PUT" && pathname === "/api/skill") {
      await this.saveSkill(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/phone/calls") {
      const wait = Math.max(0, Math.min(Number(query.get("wait") ?? 0) || 0, PHONE_POLL_MAX_MS / 1000)) * 1000;
      send(res, 200, { calls: await this.phone.poll(wait) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/phone/result") {
      const body = await this.jsonBody(req, res, 200_000);
      if (!body) return;
      const id = String(body.id ?? "");
      if (!/^[a-z0-9-]{8,80}$/i.test(id)) { send(res, 400, { error: "That call is not waiting." }); return; }
      send(res, 200, { ok: this.phone.resolve(id, body.result) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/stop") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const slug = String(body.slug ?? "");
      if (!this.visibleBot(slug) && !this.groupBySlug(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
      this.options.desk.stop(slug);
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && pathname === "/api/approval") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const id = String(body.id ?? "");
      const choice = body.choice === "once" ? "once" : "deny";
      if (!/^[a-z0-9:_-]{1,200}$/i.test(id)) { send(res, 400, { error: "That approval is not waiting." }); return; }
      send(res, 200, { ok: this.options.desk.answerApproval(id, choice) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/clarify") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const id = String(body.id ?? "");
      if (!/^[a-z0-9:_-]{1,200}$/i.test(id) || !this.options.desk.answerClarify) {
        send(res, 400, { error: "That question is not waiting." });
        return;
      }
      const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
        ? body.answers as Record<string, string>
        : { q0: String(body.answer ?? body.text ?? "") };
      send(res, 200, { ok: this.options.desk.answerClarify(id, answers) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/question") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const slug = String(body.slug ?? "");
      const id = String(body.id ?? "");
      const option = String(body.option ?? "").slice(0, 200);
      if (!this.visibleBot(slug) || !/^[a-z0-9:_-]{1,200}$/i.test(id) || !this.options.desk.pickQuestion) {
        send(res, 400, { error: "That question was not found." });
        return;
      }
      this.options.desk.pickQuestion(slug, id, option);
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && pathname === "/api/outgoing") {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const slug = String(body.slug ?? "");
      const id = String(body.id ?? "");
      if (!this.visibleBot(slug) || !/^[a-z0-9:_-]{1,200}$/i.test(id)) {
        send(res, 400, { error: "That draft was not found." });
        return;
      }
      if (body.action === "discard") {
        this.options.desk.discardOutgoing?.(slug, id);
        send(res, 200, { ok: true });
        return;
      }
      if (!this.options.desk.sendOutgoing) { send(res, 400, { error: "That draft was not found." }); return; }
      const result = await this.options.desk.sendOutgoing(slug, id, {
        recipients: String(body.recipients ?? ""),
        subject: String(body.subject ?? ""),
        body: String(body.body ?? ""),
        from: String(body.from ?? ""),
      });
      send(res, result.ok ? 200 : 400, result);
      return;
    }
    if (req.method === "GET" && pathname === "/api/library") {
      const slug = query.get("slug") ?? "";
      if (!this.visibleBot(slug) || !this.options.desk.library) { send(res, 400, { error: "That bot was not found." }); return; }
      try {
        send(res, 200, { entries: this.options.desk.library(slug) });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/page") {
      const id = query.get("id") ?? "";
      if (!/^[a-z0-9-]{8,80}$/i.test(id) || !this.options.desk.page) { send(res, 400, { error: "That page was not found." }); return; }
      try {
        send(res, 200, { page: this.options.desk.page(id) });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/pages") {
      if (!this.options.desk.pages) { send(res, 200, { pages: [] }); return; }
      try {
        send(res, 200, { pages: this.options.desk.pages() });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "POST" && (pathname === "/api/page/check" || pathname === "/api/page/clear")) {
      const body = await this.jsonBody(req, res);
      if (!body) return;
      const id = String(body.id ?? "");
      if (!/^[a-z0-9-]{8,80}$/i.test(id)) { send(res, 400, { error: "That page was not found." }); return; }
      try {
        const page = pathname === "/api/page/clear"
          ? this.options.desk.clearPage?.(id)
          : this.options.desk.checkPage?.(id, String(body.itemId ?? ""), body.done === true);
        if (!page) { send(res, 400, { error: "That page was not found." }); return; }
        send(res, 200, { page });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "POST" && pathname === "/api/chat") {
      await this.chat(req, res);
      return;
    }
    if (req.method === "GET" && pathname === "/api/usage/meter") {
      const slug = query.get("slug") ?? "";
      if (!this.visibleBot(slug) || !this.options.desk.usageMeter) { send(res, 400, { error: "That bot was not found." }); return; }
      try {
        // The laptop does all the reading; the phone only gets the numbers.
        const view = await this.options.desk.usageMeter(slug, query.get("refresh") === "1");
        const zone = this.options.desk.getSettings?.().timezone;
        send(res, 200, { ...view, percent: meterPercent(view.snapshot), lines: meterLines(view.snapshot, Date.now(), zone === "system" ? undefined : zone) });
      } catch (error) {
        send(res, 400, { error: publicMessage(error) });
      }
      return;
    }
    if (req.method === "GET" && pathname === "/api/activity") {
      const slug = query.get("slug") ?? "";
      if (!this.visibleBot(slug) && !this.groupBySlug(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
      // The same live line the desktop shows, for chats that were started on the laptop.
      const live = this.options.desk.liveActivity?.(slug) ?? { busy: false, text: "" };
      const busy = live.busy === true;
      send(res, 200, { busy, text: busy ? String(live.text || "").slice(0, 120) : "", startedAt: busy && typeof live.startedAt === "string" ? live.startedAt : null });
      return;
    }
    if (req.method === "GET" && pathname === "/api/fallback") {
      const status = this.options.desk.fallbackStatus?.();
      send(res, 200, { order: status?.settings.order ?? [], enabled: status?.settings.enabled !== false, cooldowns: status?.cooldowns ?? {} });
      return;
    }
    if (req.method === "GET" && pathname === "/api/models") {
      await this.getModels(res, query);
      return;
    }
    if ((req.method === "PUT" || req.method === "POST") && pathname === "/api/models") {
      await this.putModel(req, res);
      return;
    }
    if (pathname.startsWith("/api/elevation/")) {
      await this.elevationRoute(req, res, pathname, query);
      return;
    }
    send(res, 404, { error: "Not found." });
  }

  private elevationService(): ElevationService | null {
    return this.options.elevation?.() ?? null;
  }

  private elevationWorkspaceOn(): boolean {
    return this.options.desk.getSettings?.().elevationWorkspaceEnabled === true;
  }

  private async elevationStatus(): Promise<{ available: boolean; signedIn: boolean; detail: string }> {
    if (!this.elevationWorkspaceOn()) {
      return { available: false, signedIn: false, detail: "Turn on Elevation HFC under Settings → Workspaces on the laptop." };
    }
    const service = this.elevationService();
    if (!service) return { available: false, signedIn: false, detail: "Elevation HFC is not loaded on this laptop." };
    const auth = await service.authStatus();
    return {
      available: true,
      signedIn: auth.signedIn,
      detail: auth.detail,
    };
  }

  private async elevationRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, query: URLSearchParams): Promise<void> {
    if (!this.elevationWorkspaceOn()) {
      send(res, 403, { error: "Elevation HFC workspace is off on this laptop." });
      return;
    }
    const service = this.elevationService();
    if (!service) {
      send(res, 503, { error: "Elevation HFC is not available on this laptop." });
      return;
    }
    try {
      if (req.method === "GET" && pathname === "/api/elevation/status") {
        send(res, 200, await this.elevationStatus());
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/command-center") {
        send(res, 200, await service.commandCenter());
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/engagements") {
        send(res, 200, await service.listEngagements(query.get("search") ?? ""));
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/engagement") {
        const id = query.get("id") ?? "";
        if (!id) { send(res, 400, { error: "Missing engagement id." }); return; }
        send(res, 200, await service.getEngagement(id));
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/checklist") {
        const id = query.get("id") ?? "";
        if (!id) { send(res, 400, { error: "Missing engagement id." }); return; }
        send(res, 200, await service.checklist(id));
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/documents") {
        const id = query.get("id") ?? "";
        if (!id) { send(res, 400, { error: "Missing engagement id." }); return; }
        send(res, 200, await service.listDocuments(id));
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/approvals") {
        send(res, 200, await service.approvalGates());
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/halo/skills") {
        send(res, 200, await service.haloSkills());
        return;
      }
      if (req.method === "GET" && pathname === "/api/elevation/questions") {
        const id = query.get("id") ?? "";
        send(res, 200, await service.listQuestions(id || undefined));
        return;
      }
      if (req.method === "POST" && pathname === "/api/elevation/questions/reply") {
        const body = await this.jsonBody(req, res, 20_000, "That reply is too large.");
        if (!body) return;
        const dealId = String(body.dealId ?? "");
        const reply = String(body.reply ?? "");
        if (!dealId) { send(res, 400, { error: "Missing engagement id." }); return; }
        send(res, 200, await service.replyQuestion(dealId, reply));
        return;
      }
      if (req.method === "POST" && pathname === "/api/elevation/halo/run") {
        const body = await this.jsonBody(req, res, 64_000, "That Halo request is too large.");
        if (!body) return;
        const engagementId = String(body.engagementId ?? "");
        const request = (body.request ?? {}) as Record<string, unknown>;
        if (!engagementId) { send(res, 400, { error: "Missing engagement id." }); return; }
        send(res, 200, await service.haloRun(engagementId, {
          requestId: String(request.requestId ?? randomUUID()),
          skillId: typeof request.skillId === "string" ? request.skillId as never : undefined,
          customPrompt: typeof request.customPrompt === "string" ? request.customPrompt : undefined,
        }));
        return;
      }
      send(res, 404, { error: "Not found." });
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
    }
  }

  private serveFile(res: http.ServerResponse, file: { name: string; type: string }): void {
    const root = path.resolve(this.options.staticDir);
    const full = path.resolve(root, file.name);
    const prefix = root.endsWith(path.sep) ? root : root + path.sep;
    const inside = process.platform === "win32"
      ? full.toLowerCase().startsWith(prefix.toLowerCase())
      : full.startsWith(prefix);
    if (!inside || !existsSync(full)) {
      send(res, 404, { error: "Not found." });
      return;
    }
    let body: Buffer | string = readFileSync(full);
    if (file.type.startsWith("text/") || file.type.includes("json") || file.type.includes("javascript")) {
      body = body.toString("utf8").replaceAll("__APP_VERSION__", this.options.version);
    }
    res.writeHead(200, {
      "content-type": file.type,
      "cache-control": "no-cache",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-length": Buffer.byteLength(body),
    });
    res.end(body);
  }

  private async pair(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!this.gate.allow("pair", 8, 60_000)) {
      send(res, 429, { error: "Too many pairing attempts. Wait a minute and scan a new code." });
      return;
    }
    const body = await this.jsonBody(req, res);
    if (!body) return;
    const code = normalizePairingCode(String(body.code ?? ""));
    const current = this.pairing;
    if (!current || current.expires < Date.now() || !code || !secretsMatch(code, current.hash)) {
      send(res, 401, { error: "That pairing code is not valid." });
      return;
    }
    this.pairing = null;
    this.qrDataUrl = null;
    const token = newSecret();
    const named = typeof body.name === "string" ? body.name.replace(/[^\w .+-]/g, "").trim().slice(0, 40) : "";
    this.store.add(named || deviceLabel(req.headers["user-agent"]), token);
    send(res, 200, { token });
  }

  /** The saved thread of one group, each reply tagged with the member who wrote it (replies carry the member's name in model). */
  private groupHistory(res: http.ServerResponse, group: DeskGroup, rawSince: string): void {
    try {
      const slug = `group-${group.id}`;
      const since = rawSince.trim().slice(0, 200);
      let rows = this.options.desk.messages(slug);
      if (since) {
        const index = rows.findIndex((message) => message.id === since);
        if (index >= 0) rows = rows.slice(index + 1);
      }
      const members = this.memberInfo(group);
      const messages = rows.map((message) => {
        const name = (message.model || "").trim().toLowerCase();
        const speaker = message.role === "user" || !name
          ? null
          : members.find((member) => member.displayName.trim().toLowerCase() === name || member.slug === name) ?? null;
        return { ...phoneMessage(message, this.options.dataDir), speaker };
      });
      this.options.desk.markRead(slug);
      send(res, 200, { messages, members });
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
    }
  }

  /** A group named by its chat slug (group-xxxxxxxx), which is how the Android app already addresses a chat. */
  private groupBySlug(slug: string): DeskGroup | null {
    const match = /^group-([a-z0-9]{8})$/.exec(slug);
    return match ? this.groupFor(match[1]) : null;
  }

  private groupFor(id: string): DeskGroup | null {
    if (!/^[a-z0-9]{8}$/.test(id) || !this.options.desk.groups) return null;
    try {
      return this.options.desk.groups().find((group) => group.id === id) ?? null;
    } catch {
      return null;
    }
  }

  private memberInfo(group: DeskGroup): { slug: string; displayName: string; color: string }[] {
    const bots = this.options.desk.listBots();
    return group.members.map((slug) => {
      const bot = bots.find((item) => item.slug === slug);
      return { slug, displayName: bot?.displayName ?? slug, color: botColor(slug, bot?.color) };
    });
  }

  private groupList(): Record<string, unknown>[] {
    if (!this.options.desk.groups) return [];
    try {
      return this.options.desk.groups().map((group) => {
        let preview = "";
        let previewAt: string | null = null;
        try {
          const last = this.options.desk.messages(`group-${group.id}`).filter((message) => message.role === "user" || message.role === "assistant").at(-1);
          if (last) { preview = last.text.replace(/\s+/g, " ").trim().slice(0, 120); previewAt = last.createdAt; }
        } catch { /* a group with no history yet has no preview */ }
        return { id: group.id, name: group.name, members: group.members, memberBots: this.memberInfo(group), preview, previewAt };
      });
    } catch {
      return [];
    }
  }

  private async groupChat(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await this.jsonBody(req, res);
    if (!body) return;
    const group = this.groupFor(String(body.id ?? ""));
    if (!group) { send(res, 404, { error: "That group was not found." }); return; }
    const text = String(body.text ?? "").slice(0, 20_000);
    if (!text.trim()) { send(res, 400, { error: "Write a message before sending." }); return; }
    await this.streamTurn(req, res, `group-${group.id}`, text, []);
  }

  private async chat(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await this.jsonBody(req, res, 48 * 1024 * 1024, attachmentTooLarge());
    if (!body) return;
    const slug = String(body.slug ?? "");
    const text = String(body.text ?? "").slice(0, 20_000);
    const bot = this.groupBySlug(slug) ? { slug, protected: false } : this.visibleBot(slug);
    if (!bot) { send(res, 400, { error: "That bot was not found." }); return; }
    if (bot.protected) { send(res, 403, { error: "The mail profile is read-only." }); return; }
    let stored: { name: string; path: string; bytes: number }[];
    try {
      stored = savePhoneAttachments(this.options.dataDir, slug, body.attachments);
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
      return;
    }
    if (!text.trim() && stored.length === 0) { send(res, 400, { error: "Write a message before sending." }); return; }
    await this.streamTurn(req, res, slug, text, stored);
  }

  /** Runs one chat turn through the same desk.streamChat the laptop uses and streams its events. */
  private async streamTurn(req: http.IncomingMessage, res: http.ServerResponse, slug: string, text: string, stored: { name: string; path: string; bytes: number }[]): Promise<void> {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    });
    // The phone leaving (another app, screen off, lost signal) never stops the work on this
    // computer. Only the Stop button (/api/stop) does. The reply is saved as usual and the phone
    // catches up from /api/messages and /api/activity when it comes back.
    let closed = false;
    const onClose = () => {
      if (res.writableEnded) return;
      closed = true;
    };
    req.socket.on("close", onClose);
    try {
      for await (const event of this.options.desk.streamChat(slug, text, stored, null, randomUUID())) {
        // Keep draining so the turn finishes and saves; just stop writing to a gone phone.
        if (closed || res.writableEnded || res.destroyed) continue;
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch (error) {
      if (!res.writableEnded) res.write(`event: error\ndata: ${JSON.stringify({ type: "error", text: publicMessage(error) })}\n\n`);
    } finally {
      req.socket.off("close", onClose);
      if (!res.writableEnded) res.end();
    }
  }

  private async saveSkill(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await this.jsonBody(req, res, 500_000);
    if (!body) return;
    const slug = String(body.slug ?? "");
    const folder = String(body.folder ?? "");
    const relativePath = String(body.path ?? "SKILL.md");
    const content = String(body.content ?? "");
    if (!this.visibleBot(slug) || !FOLDER.test(folder) || !RELATIVE.test(relativePath) || relativePath.includes("..")) {
      send(res, 400, { error: "That skill file was not found." });
      return;
    }
    if (content.length > 400_000) { send(res, 400, { error: "That file is too large to save from the phone." }); return; }
    try {
      const saved = relativePath === "SKILL.md"
        ? this.options.desk.saveSkill(slug, folder, content)
        : this.options.desk.saveHelper(slug, folder, relativePath, content);
      send(res, saved.ok ? 200 : 400, { ok: saved.ok, errors: saved.errors });
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
    }
  }

  /** Streams one attachment of one chat message, only from Elevate OS's own attachments folder. */
  private serveAttachment(res: http.ServerResponse, slug: string, id: string, rawIndex: string): void {
    const missing = () => send(res, 404, { error: "That file is not on this computer any more." });
    if (!this.visibleBot(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
    const index = Number(rawIndex);
    if (!id || id.length > 200 || !Number.isInteger(index) || index < 0 || index > 64) { missing(); return; }
    let file: { name: string; path: string } | undefined;
    try {
      file = this.options.desk.messages(slug).find((message) => message.id === id)?.attachments[index];
    } catch {
      file = undefined;
    }
    const real = file ? servableAttachment(this.options.dataDir, file.path) : null;
    if (!file || !real) { missing(); return; }
    let size: number;
    try {
      size = statSync(real).size;
    } catch {
      missing();
      return;
    }
    const ascii = file.name.replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "file";
    res.writeHead(200, {
      "content-type": attachmentContentType(file.name),
      "content-length": size,
      "content-disposition": `inline; filename="${ascii}"`,
      "cache-control": "private, max-age=86400",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    const stream = createReadStream(real);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }

  private hermesHome(): string {
    return this.options.desk.getSettings?.()?.hermesHome || defaultHermesHome();
  }

  private visibleBot(slug: string): { slug: string; protected: boolean } | null {
    if (!SLUG.test(slug)) return null;
    if (this.options.desk.botVisible) return this.options.desk.botVisible(slug);
    const bot = this.options.desk.listBots().find((item) => item.slug === slug && !item.hidden);
    return bot ? { slug: bot.slug, protected: bot.protected } : null;
  }

  private async modelPayload(slug: string): Promise<{ slug: string; choice: ModelChoice; label: string; groups: ModelGroupView[] }> {
    const choice = this.options.desk.chatModel(slug);
    const groups = await Promise.resolve(this.options.desk.modelCatalog());
    return { slug, choice, label: selectionLabel(choice), groups };
  }

  private async getModels(res: http.ServerResponse, query: URLSearchParams): Promise<void> {
    const slug = query.get("slug") ?? "";
    if (!this.visibleBot(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
    try {
      send(res, 200, await this.modelPayload(slug));
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
    }
  }

  private async putModel(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await this.jsonBody(req, res);
    if (!body) return;
    const slug = String(body.slug ?? "");
    if (!this.visibleBot(slug)) { send(res, 400, { error: "That bot was not found." }); return; }
    const raw = body.choice && typeof body.choice === "object" && !Array.isArray(body.choice)
      ? body.choice as Record<string, unknown>
      : body;
    const current = this.options.desk.chatModel(slug);
    const clean = cleanModelChoice({
      mode: raw.mode ?? current.mode,
      provider: raw.provider ?? current.provider,
      model: raw.model ?? current.model,
    });
    if (!clean) { send(res, 400, { error: "That model is not valid." }); return; }
    try {
      this.options.desk.setChatModel(slug, clean);
      send(res, 200, await this.modelPayload(slug));
    } catch (error) {
      send(res, 400, { error: publicMessage(error) });
    }
  }

  private async jsonBody(req: http.IncomingMessage, res: http.ServerResponse, limit = 40_000, tooLarge = "Elevate OS could not read that."): Promise<Record<string, unknown> | null> {
    try {
      const raw = await readBody(req, limit);
      const parsed = raw ? JSON.parse(raw) as unknown : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        send(res, 400, { error: "Elevate OS could not read that." });
        return null;
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      const oversized = error instanceof Error && error.message === "too large";
      if (!res.headersSent) send(res, 400, { error: oversized ? tooLarge : "Elevate OS could not read that." });
      return null;
    }
  }
}
