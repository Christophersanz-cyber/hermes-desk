import { app, autoUpdater as electronAutoUpdater, BaseWindow, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, safeStorage, screen, session, shell, Tray, WebContentsView, type WebContents } from "electron";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PERSONA_READ_MS, PERSONA_TIMEOUT, withTimeout } from "../shared/deadline";
import { handoverDecision, incomingVersion, retryLock, runningWindowActions, secondLaunch, shouldKillHolder } from "../shared/instance";
import { displayVersion } from "../shared/version";
import { resolveChromeTheme, titleBarColors } from "../shared/chrome";
import { APP_VERSION, type DeskSettings } from "../shared/types";
import { SETTINGS_PATH, settingsHashForTab } from "../shared/settings-route";
import { ATTACHMENT_EMPTY, ATTACHMENT_MAX_COUNT, ATTACHMENT_TOO_MANY, ATTACHMENT_TYPE, attachmentKindDecision, attachmentTooLarge, localFileDecision } from "../hermes/attachments";
import { readAvatarDataUrl, saveAvatarFile, type AvatarPicture } from "../hermes/avatars";
import { clearBackdropFile, pictureFromBytes, pictureFromDataUrl, readBackdropDataUrl, saveBackdropFile } from "../hermes/backdrop";
import { ANTHROPIC_TARGET, OPENAI_TARGET, cachedKeyPresence, clearAnthropicKey, clearCursorKey, clearOpenAIKey, invalidateKeyPresence, readAnthropicKey, readCursorKey, readOpenAIKey, readUpdateToken, writeAnthropicKey, writeCursorKey, writeOpenAIKey, writeUpdateToken } from "./credentials";
import { shouldCheckUpdatesOnFocus } from "../shared/updates";
import { createUpdateController } from "./update-controller";
import { attachFeed } from "./updates";
import { applyImaginationTool, cleanImagination, imaginationOrigin } from "../shared/imagination";
import { probeToolLinks } from "../shared/live-link";
import { previewImaginationFile } from "./imagination-preview";
import { isDashboardTool, type ToolDraft } from "../shared/tools";
import { faviconDataUrl, imageFileDataUrl } from "./favicons";
import { createImaginationHost } from "./imagination-host";
import { commandTool, dropToolView, hideToolViews, rememberTool, resetToolSession, shownTool, showToolView, type ToolBounds } from "./tool-views";
import { AccountStore } from "../hermes/account-store";
import { DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL } from "../shared/brain";
import { modelAllowed, modelGroups, type ModelAvailability } from "../shared/models";
import { BRAIN_CLIENT_FLAG, type SessionMcpServer } from "../shared/session-mcp";
import { listClaudeModels } from "../hermes/claude";
import { listOpenAIModels } from "../hermes/openai";
import { containerName, spawnCommand } from "../hermes/computer";
import { START_SHELL } from "../hermes/screen";
import { openScreenBridge, screenClientOrigin } from "./screen-bridge";
import { readSubscriptionAuth, spawnCli, whereCommandOutput } from "../hermes/subscription-cli";
import { loginTerminalPlans } from "../shared/subscription-auth";
import { runSubscriptionLogin } from "../hermes/subscription-login-run";
import type { SubscriptionLoginProvider } from "../shared/subscription-login";
import { ollamaChat, ollamaModels, ollamaPull } from "../hermes/ollama";
import { hostModelCache, invalidateHostModels } from "../hermes/model-cache";
import { probeHost } from "../hermes/probe";
import { ToolCatalog } from "../hermes/tool-store";
import { Companion } from "./mobile-server";
import { LOGIN_ARGS, startsHidden } from "./start-mode";
import { BackupSyncClient } from "../hermes/backup-sync-client";
import { PhoneTexts, phoneTextsHandlers } from "../hermes/phone-texts";
import { probeCodexAppServer, UsageMeterService } from "../hermes/usage-meter";
import { fallbackNote } from "../shared/fallback";
import { synthesizeEdge, synthesizePiper, transcribeLocal, windowsMicPrivacy } from "./voice-engine";
import { createDesk, type Desk } from "../hermes/service";
import { saveMessages } from "../hermes/messages";
import { recordUsage } from "../hermes/usage-log";
import { loadSettings } from "../hermes/settings";
import { connectorById, connectorCredentialTarget, connectorEndpoint, oauthClientHelp, oauthClientWrongProvider, pickConnectorAccount } from "../shared/connectors";
import { callConnector } from "../hermes/connector-api";
import { exchangeCredential, launchPowerShell } from "./credentials";
import { claudeDesktopConfigPath, claudeDesktopLaunch, writeClaudeDesktopConfig } from "../hermes/claude-desktop";
import { ConnectorVault } from "../hermes/connector-store";
import { refreshConnectorAccessToken } from "../hermes/connector-token";
import { isCalendarConnectorId, type DeskCalendarAccount } from "../shared/desk-calendar";
import { handleMcp, mcpToolName } from "../hermes/mcp-server";
import { desktopBridgeLaunch } from "../hermes/node-bridge";
import { startMcpHttp } from "../hermes/mcp-host";
import { googleOAuthServer, microsoftOAuthServer, packToken, revokeAccessToken, unpackToken, type SavedToken } from "../hermes/oauth-flow";
import { redact } from "../hermes/redact";
import { createCursorAgent, cursorAccount, cursorConversation, followCursorAgent, listCursorAgents, mergePullRequest, stopCursorAgent, watchCursorAgent } from "../hermes/cursor-cloud";
import { readCursorSession, writeCursorSession } from "../hermes/cursor-session";
import { runCommand } from "../hermes/tool-run";
import { agentIdOk, asksToMerge, githubPull, progressNote, repoUrlAllowed, safeHttps } from "../shared/cursor";
import { electronCipher } from "../hermes/secret-box";
import { cleanElevationWorkspaceConfig } from "../shared/elevation";
import { gdriveDownloadFile, gdriveSearchFiles } from "../elevation/gdrive";
import { registerElevationHaloRunIpc, registerElevationIpc } from "../elevation/ipc";
import { ElevationService } from "../elevation/service";
import { rejectJDrive } from "../elevation/paths";
import { cleanDrivesSettings, isElevationDriveAccount } from "../shared/drives";
import { assertOpenableDrivePath, drivesStatus, listLaptopDrives } from "./drives";
import { signInConnector } from "./oauth-session";
import { describeDesktopLaunch, findDesktopApp } from "../shared/desktop-app";
import { createT3Host } from "./t3-host";
import { fixWsl, inspectWsl } from "./wsl-config";
import { resolveTrayIconPath, TRAY_FALLBACK_DATA_URL } from "./tray-icon";
import { cleanupBeforeQuit } from "./cleanup-before-quit";
import { deskUserDataDir } from "../shared/user-data";

const dataDir = deskUserDataDir(app.getPath("appData"), process.env.HERMES_DESK_DATA);
app.setPath("userData", dataDir);

function mainLogFile(): string {
  return path.join(app.getPath("userData"), "logs", "main.log");
}

function logMain(line: string): void {
  try {
    mkdirSync(path.join(app.getPath("userData"), "logs"), { recursive: true });
    appendFileSync(mainLogFile(), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging must never crash the process.
  }
}

process.on("uncaughtException", (error) => {
  logMain(`uncaughtException ${error instanceof Error ? (error.stack || error.message) : String(error)}`);
});
process.on("unhandledRejection", (reason) => {
  logMain(`unhandledRejection ${reason instanceof Error ? (reason.stack || reason.message) : String(reason)}`);
});

const bootSettings = loadSettings(dataDir);
const toolCatalog = new ToolCatalog(dataDir, bootSettings);
const accountStore = new AccountStore(dataDir);
const hardwareAcceleration = bootSettings.hardwareAcceleration;
if (!hardwareAcceleration) app.disableHardwareAcceleration();

let desk: Desk;
let elevationService: ElevationService | null = null;
let t3Host: ReturnType<typeof createT3Host> | null = null;
const screenBridges = new Map<string, { close: () => void }>();
let imagination: ReturnType<typeof createImaginationHost>;
let beginCursorWatch: (id: string) => void = () => undefined;
let vault: ConnectorVault;
let companion: Companion | null = null;
let backupSyncClient: BackupSyncClient | null = null;
/** Started with --hidden or by the login item: stay in the tray, do not take focus. */
let startHidden = false;
const backupSync = {
  status: () => backupSyncClient?.status() ?? { configured: false, enabled: false, url: "", syncing: false, lastSyncAt: null, lastError: null, lastSummary: null },
  pair: async (url: string, code: string) => {
    if (!backupSyncClient) throw new Error("Elevate OS is still starting. Try again in a moment.");
    return backupSyncClient.pair(url, code);
  },
  syncNow: async () => (backupSyncClient ? backupSyncClient.syncNow() : backupSync.status()),
  setEnabled: (enabled: boolean) => (backupSyncClient ? backupSyncClient.setEnabled(enabled) : backupSync.status()),
};
let usageMeter: UsageMeterService | null = null;
let activeToken: string | null = null;
let updates: ReturnType<typeof createUpdateController> | null = null;
let lastFocusUpdateCheckMs = 0;

function fallbackAccountName(): string {
  return process.env.HERMES_DESK_ACCOUNT || os.userInfo().username || "Account";
}

function accountName(): string {
  return accountStore.publicProfile(fallbackAccountName()).displayName;
}

function sendToApp(channel: string, ...args: unknown[]): void {
  if (appContents && !appContents.isDestroyed()) appContents.send(channel, ...args);
}

function broadcastAccount() {
  sendToApp("account:changed", accountStore.publicProfile(fallbackAccountName()));
}

function mobileDir(): string {
  const candidates = [path.join(app.getAppPath(), "mobile"), path.join(__dirname, "../../mobile")];
  return candidates.find((dir) => existsSync(path.join(dir, "index.html"))) ?? candidates[0];
}

function idleMobile() {
  return {
    enabled: false,
    listening: false,
    port: null,
    tailscaleUrl: null,
    note: null,
    pairingUrl: null,
    pairingCode: null,
    qrDataUrl: null,
    pairingExpiresAt: null,
    devices: [],
  };
}
let mainWindow: BaseWindow | null = null;
let shellView: WebContentsView | null = null;
let appContents: WebContents | null = null;
let tray: Tray | null = null;
const previewPaths = new Set<string>();
const capture = process.env.HERMES_DESK_CAPTURE === "1";

const mcpStdio = process.argv.includes("--mcp-stdio");

function runningVersion(): string {
  return displayVersion(app.getVersion(), APP_VERSION);
}

function instancePath(): string {
  return path.join(dataDir, "instance.json");
}

function rememberInstance(): void {
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(instancePath(), `${JSON.stringify({ version: runningVersion(), execPath: process.execPath, pid: process.pid })}\n`);
  } catch {
    /* A second launch can still tell a newer installer from a missing record. */
  }
}

function heldInstance(): { version: string; execPath: string; pid?: number } | null {
  try {
    const parsed = JSON.parse(readFileSync(instancePath(), "utf8")) as { version?: unknown; execPath?: unknown; pid?: unknown };
    if (typeof parsed.version !== "string" || !parsed.version.trim()) return null;
    return {
      version: parsed.version.trim(),
      execPath: typeof parsed.execPath === "string" ? parsed.execPath : "",
      pid: typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : undefined,
    };
  } catch {
    return null;
  }
}

function killProcess(pid: number): boolean {
  try {
    process.kill(pid);
    return true;
  } catch {
    return false;
  }
}

/** 0.9.4 may not have written instance.json with a pid. Do not taskkill our own MyBot.exe. */
function killOtherMyBotProcesses(): void {
  if (process.platform !== "win32") return;
  try {
    spawnSync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and ($_.Name -eq 'MyBot.exe' -or $_.Name -eq 'My Bot.exe' -or $_.Name -eq 'Hermes Desk.exe' -or $_.Name -eq 'hermes-desk.exe' -or ($_.ExecutablePath -and $_.ExecutablePath -match '(?i)\\Programs\\hermes-desk\\')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ], { windowsHide: true, timeout: 8000 });
  } catch {
    /* Installer taskkill still runs; a leftover lock shows the tray-quit dialog. */
  }
}

let holdingLock = false;
if (mcpStdio) holdingLock = true;
else {
  holdingLock = app.requestSingleInstanceLock({ version: runningVersion() });
  if (holdingLock) rememberInstance();
}

function rendererIndex(): string {
  return path.join(__dirname, "../renderer/index.html");
}

function devUrl(hash = ""): string | null {
  const base = process.env.HERMES_DESK_DEV_SERVER;
  if (!base) return null;
  return `${base}${hash}`;
}

function isAppUrl(url: string): boolean {
  const dev = process.env.HERMES_DESK_DEV_SERVER;
  if (dev && (url === dev || url.startsWith(`${dev}/`) || url.startsWith(`${dev}#`))) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "file:") return false;
    const own = pathToFileURL(rendererIndex());
    return parsed.pathname === own.pathname;
  } catch {
    return false;
  }
}

function audioRequest(details: object): boolean {
  const kinds = "mediaTypes" in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
  return !kinds.includes("video") && (kinds.length === 0 || kinds.includes("audio"));
}

function grantMicrophone(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permission === "media" && audioRequest(details));
  });
  ses.setPermissionCheckHandler((_contents, permission, _origin, details) => {
    if (permission !== "media") return true;
    const kind = details.mediaType ?? "unknown";
    return kind === "audio" || kind === "unknown";
  });
}

function audioBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw new Error("The recording could not be read.");
}

function harden(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") void shell.openExternal(url);
    } catch {
      /* Leave the blocked window closed. */
    }
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
}

function settingsOpen(url: string): boolean {
  try {
    return new URL(url).hash.startsWith("#/settings");
  } catch {
    return false;
  }
}

function rememberPreview(filePath: string): void {
  if (filePath) previewPaths.add(path.resolve(filePath));
}

function seedPreviews(): void {
  const dir = path.join(dataDir, "messages");
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as { attachments?: { path?: string }[] }[];
      if (!Array.isArray(parsed)) continue;
      for (const message of parsed) {
        for (const file of message.attachments ?? []) rememberPreview(file.path ?? "");
      }
    } catch {
      /* A bad history file does not widen the preview allowlist. */
    }
  }
}

function chromeColors() {
  const settings = desk.getSettings();
  return titleBarColors(resolveChromeTheme(settings.theme, nativeTheme.shouldUseDarkColors), settings.themeColors);
}

function paintChrome(): void {
  const colors = chromeColors();
  const win = mainWindow;
  if (win && !win.isDestroyed()) {
    win.setBackgroundColor(colors.color);
    if (process.platform === "win32" || process.platform === "linux") {
      win.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: colors.height });
    }
  }
  shellView?.setBackgroundColor(colors.color);
}

function createMainWindow(): BaseWindow {
  const bounds = desk.getSettings().window;
  const chrome = chromeColors();
  const win = new BaseWindow({
    width: bounds.width || 1280,
    height: bounds.height || 840,
    x: bounds.x,
    y: bounds.y,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Elevate OS",
    backgroundColor: chrome.color,
    frame: false,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: chrome.color, symbolColor: chrome.symbolColor, height: chrome.height },
    autoHideMenuBar: true,
  });
  const appView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: bootSettings.spellCheck,
    },
  });
  appView.setBackgroundColor(chrome.color);
  shellView = appView;
  win.contentView.addChildView(appView);
  const fit = () => {
    if (win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    appView.setBounds({ x: 0, y: 0, width, height });
  };
  fit();
  appContents = appView.webContents;
  harden(appView.webContents);
  if (bounds.maximized) win.maximize();
  fit();
  const dev = devUrl();
  if (dev) void appView.webContents.loadURL(dev);
  else void appView.webContents.loadFile(rendererIndex());
  appView.webContents.once("did-finish-load", () => {
    fit();
    if (!win.isDestroyed() && !startHidden) win.show();
  });
  win.on("close", (event) => {
    if (capture || quitting) return;
    event.preventDefault();
    win.hide();
  });
  const remember = () => {
    if (win.isDestroyed()) return;
    const box = win.getBounds();
    desk.updateSettings({
      window: {
        ...desk.getSettings().window,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        maximized: win.isMaximized(),
      },
    });
  };
  win.on("resize", () => {
    fit();
    remember();
  });
  win.on("move", remember);
  return win;
}

function forgetModels(): void {
  invalidateHostModels();
  invalidateKeyPresence();
  desk?.invalidateModelCache();
}

function showSettings(tab?: string): void {
  mainWindow?.show();
  mainWindow?.focus();
  const hash = tab?.trim() ? settingsHashForTab(tab) : SETTINGS_PATH;
  void appContents?.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`);
  forgetModels();
  void currentModels(true);
}

let quitting = false;
electronAutoUpdater.on("before-quit-for-update", () => { quitting = true; });

function publicSettings() {
  const settings = desk.getSettings();
  const imagination = cleanImagination(settings.imagination);
  const drives = cleanDrivesSettings(settings.drives);
  const tools = toolCatalog.list().map((tool) => applyImaginationTool(tool, imagination));
  return {
    ...settings,
    imagination,
    drives,
    tools,
    pinnedTools: tools.filter((tool) => tool.pinned && !tool.hidden).map((tool) => tool.id),
  };
}

function broadcastSettings(): void {
  sendToApp("settings:changed", publicSettings());
}

function fillToolIcons(): void {
  void (async () => {
    for (const tool of toolCatalog.list()) {
      if (tool.iconData || tool.hidden) continue;
      const icon = await faviconDataUrl(tool.url);
      if (!icon) continue;
      const current = toolCatalog.find(tool.id);
      if (!current || current.iconData) continue;
      toolCatalog.setIcon(tool.id, icon);
      broadcastSettings();
    }
  })();
}

function wireIpc(): void {
  const wrap = (fn: (...args: unknown[]) => unknown) => async (_event: unknown, ...args: unknown[]) => {
    try {
      return await fn(...args);
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : "Elevate OS could not do that.");
      throw new Error(message.slice(0, 300), { cause: error });
    }
  };
  ipcMain.handle("boot", () => ({
    version: runningVersion(),
    platform: process.platform,
    hardwareAcceleration,
    capture,
    accountName: accountName(),
    hostname: os.hostname(),
    execPath: process.execPath,
    packaged: app.isPackaged,
  }));
  ipcMain.handle("settings:get", () => publicSettings());
  ipcMain.handle("settings:update", (event, patch: Partial<DeskSettings>) => {
    const nextPatch = { ...(patch ?? {}) };
    if (Array.isArray(nextPatch.pinnedTools)) toolCatalog.setPins(nextPatch.pinnedTools.map(String));
    delete nextPatch.tools;
    delete nextPatch.pinnedTools;
    const next = desk.updateSettings(nextPatch, { allowPaths: settingsOpen(event.sender.getURL()) });
    forgetModels();
    session.defaultSession.setSpellCheckerEnabled(next.spellCheck);
    if (process.platform === "win32") app.setLoginItemSettings({ openAtLogin: next.openAtLogin, args: [...LOGIN_ARGS] });
    broadcastSettings();
    paintChrome();
    return publicSettings();
  });
  ipcMain.handle("bots:list", () => desk.listBots());
  ipcMain.handle("bots:create", wrap((input) => desk.createBot(input as never)));
  ipcMain.handle("bots:appearance", wrap((slug, appearance) => desk.setAppearance(slug as string, appearance as never)));
  ipcMain.handle("bots:description", wrap((slug, description) => desk.setDescription(slug as string, description as string)));
  ipcMain.handle("bots:model", wrap((slug, provider, model) => desk.setModel(slug as string, provider as "nous" | "openai-codex" | "ollama", model as string | null)));
  ipcMain.handle("account:get", () => accountStore.publicProfile(fallbackAccountName()));
  ipcMain.handle("account:save", wrap((profile) => {
    const body = profile && typeof profile === "object" ? profile as { displayName?: string; avatar?: string } : {};
    const saved = accountStore.save(body, fallbackAccountName());
    broadcastAccount();
    return saved;
  }));
  ipcMain.handle("connections:get", wrap(() => desk.connections()));
  ipcMain.handle("ollama:status", wrap(() => ollamaModels()));
  ipcMain.handle("ollama:pull", wrap((name) => ollamaPull(String(name ?? ""))));
  ipcMain.handle("ollama:chat", wrap((model, text) => ollamaChat(String(model ?? ""), String(text ?? ""))));
  ipcMain.handle("orchestrator:status", wrap(async () => {
    const settings = desk.getSettings();
    const probe = await probeHost(spawnCommand, existsSync(settings.hermesBin));
    const key = await readAnthropicKey();
    const cursorKey = (await readCursorKey()) ?? "";
    const account = cursorKey.trim() ? await cursorAccount(cursorKey) : { connected: false, name: "", email: "" };
    const tokenFor = async (id: string) => {
      const accounts = vault.accounts().filter((item) => item.connectorId === id && vault.hasSecret(item.id));
      return accounts[0] ? connectorSecret(accounts[0].id) : "";
    };
    const live = await probeToolLinks({
      tokens: {
        github: await tokenFor("github"),
        vercel: await tokenFor("vercel"),
        supabase: await tokenFor("supabase"),
        resend: await tokenFor("resend"),
      },
      imaginationUrl: imaginationOrigin(cleanImagination(settings.imagination)),
      cursorConnected: account.connected,
      t3Connected: t3Host ? (await t3Host.status()).state === "connected" : false,
    });
    const availability = await currentModels();
    const view = await desk.registry({ ...probe, anthropicKey: Boolean(key), cursorKey: false }, live, availability);
    const openai = await readOpenAIKey();
    return { ...view, keySaved: Boolean(key), openaiKeySaved: Boolean(openai) };
  }));
  ipcMain.handle("orchestrator:openai-key", wrap(async (secret: unknown) => {
    const value = typeof secret === "string" ? secret.trim() : "";
    if (!value) throw new Error("Paste the OpenAI key first.");
    await writeOpenAIKey(value);
    desk.invalidateModelCache();
    return true;
  }));
  ipcMain.handle("orchestrator:openai-key-clear", wrap(async () => {
    await clearOpenAIKey();
    desk.invalidateModelCache();
    return true;
  }));
  ipcMain.handle("models:catalog", wrap(async () => modelGroups(await currentModels())));
  ipcMain.handle("orchestrator:key", wrap(async (secret: unknown) => {
    const value = typeof secret === "string" ? secret.trim() : "";
    if (!value) throw new Error("Paste the Anthropic key first.");
    await writeAnthropicKey(value);
    desk.invalidateModelCache();
    return true;
  }));
  ipcMain.handle("orchestrator:key-clear", wrap(async () => {
    await clearAnthropicKey();
    desk.invalidateModelCache();
    return true;
  }));
  ipcMain.handle("cursor:status", wrap(async () => {
    const settings = desk.getSettings();
    const probe = await probeHost(spawnCommand, existsSync(settings.hermesBin));
    const key = await readCursorKey();
    if (!key) return { keySaved: false, localCli: probe.cursorAgentCli, connected: false, account: "" };
    const account = await cursorAccount(key);
    const label = [account.name, account.email].filter(Boolean).join(" · ");
    return { keySaved: true, localCli: probe.cursorAgentCli, connected: account.connected, account: label };
  }));
  ipcMain.handle("cursor:key", wrap(async (secret: unknown) => {
    const value = typeof secret === "string" ? secret.trim() : "";
    if (!value) throw new Error("Paste the Cursor key first.");
    await writeCursorKey(value);
    return true;
  }));
  ipcMain.handle("cursor:key-clear", wrap(async () => {
    await clearCursorKey();
    return true;
  }));
  ipcMain.handle("cursor:list", wrap(async () => {
    const key = await readCursorKey();
    if (!key) return { agents: [], note: "Cursor is not connected. Add the API key in Settings, Connectors." };
    const agents = await listCursorAgents(key);
    return { agents, note: "" };
  }));
  ipcMain.handle("cursor:launch", wrap(async (repo: unknown, prompt: unknown, ref: unknown) => {
    const key = await readCursorKey();
    if (!key) throw new Error("Add a Cursor API key in Settings, Connectors.");
    const url = typeof repo === "string" ? repo.trim() : "";
    const text = typeof prompt === "string" ? prompt.trim() : "";
    if (!repoUrlAllowed(url)) throw new Error("The repository address must be an https URL.");
    if (!text) throw new Error("Write what the agent should do.");
    if (asksToMerge(text)) throw new Error("Merging a pull request uses the Merge button, after Approve.");
    const watch = await createCursorAgent({ key, prompt: text, repo: url, ref: typeof ref === "string" ? ref : "" });
    writeCursorSession(dataDir, { id: watch.agent.id, name: watch.agent.name, prUrl: watch.prUrl });
    beginCursorWatch(watch.agent.id);
    return { ok: true, message: `Started ${watch.agent.name}.`, agent: watch.agent };
  }));
  ipcMain.handle("cursor:follow", wrap(async (id: unknown, prompt: unknown) => {
    const key = await readCursorKey();
    if (!key) throw new Error("Add a Cursor API key in Settings, Connectors.");
    const agentId = typeof id === "string" ? id : "";
    if (!agentIdOk(agentId)) throw new Error("That Cursor agent id is not valid.");
    const text = typeof prompt === "string" ? prompt.trim() : "";
    if (!text) throw new Error("Write the follow-up first.");
    if (asksToMerge(text)) {
      const session = readCursorSession(dataDir);
      if (!session?.prUrl || !githubPull(session.prUrl)) return { ok: false, message: "There is no pull request to merge yet." };
      const approved = await desk.requestApproval("Merge pull request", session.prUrl);
      if (!approved) return { ok: false, message: "Denied. The pull request was not merged." };
      return mergePullRequest({ prUrl: session.prUrl, token: await connectorSecret("github"), approved: true });
    }
    await followCursorAgent({ key, id: agentId, prompt: text });
    beginCursorWatch(agentId);
    return { ok: true, message: "Sent that to Cursor." };
  }));
  ipcMain.handle("cursor:stop", wrap(async (id: unknown) => {
    const key = await readCursorKey();
    if (!key) throw new Error("Add a Cursor API key in Settings, Connectors.");
    const agentId = typeof id === "string" ? id : "";
    if (!agentIdOk(agentId)) throw new Error("That Cursor agent id is not valid.");
    const agent = await stopCursorAgent({ key, id: agentId });
    return { ok: true, message: `Stopped ${agent.name}. Status: ${agent.status}.`, agent };
  }));
  ipcMain.handle("cursor:watch", wrap(async (id: unknown) => {
    const key = await readCursorKey();
    if (!key) throw new Error("Add a Cursor API key in Settings, Connectors.");
    const agentId = typeof id === "string" ? id : "";
    if (!agentIdOk(agentId)) throw new Error("That Cursor agent id is not valid.");
    const watch = await cursorConversation(key, agentId);
    writeCursorSession(dataDir, { id: watch.agent.id, name: watch.agent.name, prUrl: watch.prUrl });
    beginCursorWatch(agentId);
    return watch;
  }));
  ipcMain.handle("cursor:local", wrap(async (prompt: unknown) => {
    const text = typeof prompt === "string" ? prompt.trim().slice(0, 8000) : "";
    if (!text) throw new Error("Write what the local agent should do.");
    const output = await runCommand("cursor-agent", "", text);
    desk.note(`Local cursor-agent\n\n${output}`);
    return output;
  }));
  ipcMain.handle("cursor:merge", wrap(async (prUrl: unknown) => {
    const link = safeHttps(prUrl);
    if (!githubPull(link)) return { ok: false, message: "That pull request link is not a GitHub pull request." };
    const approved = await desk.requestApproval("Merge pull request", link);
    if (!approved) return { ok: false, message: "Denied. The pull request was not merged." };
    return mergePullRequest({ prUrl: link, token: await connectorSecret("github"), approved: true });
  }));
  ipcMain.handle("orchestrator:add", wrap((input) => desk.addCapability(input as never)));
  ipcMain.handle("orchestrator:remove", wrap((id) => desk.removeCapability(String(id ?? ""))));
  ipcMain.handle("connectors:list", wrap(async () => {
    const settings = desk.getSettings();
    const probe = await probeHost(spawnCommand, existsSync(settings.hermesBin));
    return vault.views(probe);
  }));
  ipcMain.handle("connectors:save-key", wrap(async (id: unknown, secret: unknown) => {
    const accountId = String(id ?? "");
    const value = typeof secret === "string" ? secret : "";
    if (!value.trim()) throw new Error("Paste an API key in this sheet, then Continue.");
    vault.savePlain(accountId, value);
    if (process.platform === "win32") {
      await exchangeCredential("write", connectorCredentialTarget(accountId), value, launchPowerShell);
    }
    const account = vault.accounts().find((item) => item.id === accountId);
    const def = account ? connectorById(account.connectorId) : undefined;
    if (def?.id === "github") {
      const identity = await accountIdentity("api-key", value.trim());
      if (identity) vault.patchAccount(accountId, { identity, status: "", lastError: "" });
    }
    return true;
  }));
  ipcMain.handle("connectors:disconnect", wrap(async (id: unknown) => {
    const accountId = String(id ?? "");
    const account = vault.accounts().find((item) => item.id === accountId);
    const def = account ? connectorById(account.connectorId) : undefined;
    const saved = vault.readToken(accountId);
    if (def?.provider === "google" && saved?.token) await revokeAccessToken(saved.token);
    vault.disconnect(accountId);
    if (process.platform === "win32") {
      await exchangeCredential("delete", connectorCredentialTarget(accountId), "", launchPowerShell).catch(() => undefined);
    }
    if (account) vault.patchAccount(accountId, { identity: "", status: "", lastError: "" });
    return { revoked: def?.provider === "google" };
  }));
  ipcMain.handle("connectors:add", wrap((connectorId: unknown, label: unknown) => vault.addAccount(String(connectorId ?? ""), String(label ?? ""))));
  ipcMain.handle("connectors:oauth", wrap(async (id: unknown) => {
    const accountId = String(id ?? "");
    const account = vault.accounts().find((item) => item.id === accountId);
    const def = account ? connectorById(account.connectorId) : undefined;
    if (!account || !def || def.auth !== "oauth") throw new Error("That service uses an API key.");
    const settings = desk.getSettings();
    const clientId = def.provider === "google" ? (settings.googleClientId || "") : (settings.microsoftClientId || "");
    if (!clientId.trim()) {
      throw new Error(oauthClientHelp(def.provider));
    }
    const wrongId = oauthClientWrongProvider(def.provider, clientId);
    if (wrongId) throw new Error(wrongId);
    const brand = def.provider === "microsoft" ? "Microsoft" as const : "Google" as const;
    const server = brand === "Google" ? googleOAuthServer() : microsoftOAuthServer(account.tenant || "common");
    const token = await signInConnector({
      clientId: clientId.trim(),
      clientSecret: brand === "Google" ? (settings.googleClientSecret || "") : "",
      scopes: def.consent.scopes,
      server,
      brand,
      extra: brand === "Google"
        ? { access_type: "offline", prompt: "select_account consent" }
        : { prompt: "select_account" },
      openBrowser: async (url) => {
        await shell.openExternal(url);
      },
    });
    await storeConnectorToken(accountId, token);
    const identity = await accountIdentity(def.provider, token.token);
    vault.patchAccount(accountId, { identity, status: "", lastError: "" });
    return true;
  }));
  ipcMain.handle("connectors:test", wrap(async (id: unknown) => {
    const accountId = String(id ?? "");
    const account = vault.accounts().find((item) => item.id === accountId);
    if (!account) throw new Error("That account is not in the list.");
    const token = await connectorSecret(accountId);
    if (!token) throw new Error("Connect that account first.");
    return callConnector({ connectorId: account.connectorId, action: "test", input: "", token });
  }));
  ipcMain.handle("connectors:patch", wrap((id: unknown, patch: unknown) => {
    const body = patch && typeof patch === "object" ? patch as { label?: unknown; preferred?: unknown } : {};
    vault.patchAccount(String(id ?? ""), {
      label: typeof body.label === "string" ? body.label : undefined,
      preferred: typeof body.preferred === "boolean" ? body.preferred : undefined,
    });
    return true;
  }));
  ipcMain.handle("claude-desktop:connect", wrap(() => {
    const launch = claudeDesktopLaunch(process.execPath, app.getAppPath(), app.isPackaged, dataDir);
    const result = writeClaudeDesktopConfig({
      configPath: claudeDesktopConfigPath(app.getPath("appData")),
      command: launch.command,
      args: launch.args,
      env: launch.env,
      now: new Date().toISOString(),
    });
    return { ok: true, backup: result.backup ? path.basename(result.backup) : "" };
  }));
  ipcMain.handle("tasks:list", () => desk.tasks());
  ipcMain.handle("desk:brief", () => desk.deskBrief());
  ipcMain.handle("desk:calendar", (_event, window) => desk.deskBriefCalendar(window));
  ipcMain.handle("tasks:cancel", wrap((id) => desk.cancelTask(String(id ?? ""))));
  ipcMain.handle("persona:get", wrap((slug) => withTimeout(desk.persona(slug as string), PERSONA_READ_MS, PERSONA_TIMEOUT)));
  ipcMain.handle("persona:save", wrap((slug, content) => desk.savePersona(slug as string, content as string)));
  ipcMain.handle("computer:get", wrap((slug) => desk.computer(slug as string)));
  ipcMain.handle("computer:save", wrap((slug, draft) => desk.saveComputer(slug as string, draft as never)));
  ipcMain.handle("computer:status", wrap((slug) => desk.computerStatus(slug as string)));
  ipcMain.handle("screen:status", wrap((slug) => desk.screenStatus(slug as string)));
  ipcMain.handle("screen:close", wrap((slug) => {
    screenBridges.get(String(slug))?.close();
    screenBridges.delete(String(slug));
  }));
  ipcMain.handle("screen:open", (event, slug) => wrap(async () => {
    const name = String(slug);
    const report = await desk.screenStatus(name);
    if (!report.available) return report;
    screenBridges.get(name)?.close();
    const started = await spawnCommand("docker", ["exec", containerName(name), "sh", "-c", START_SHELL], 20000);
    if (!started.stdout.includes("yes")) {
      return { available: false, detail: "Xvnc did not start inside the container. No port was published.", endpoint: null };
    }
    const bridge = await openScreenBridge(containerName(name), {
      origin: screenClientOrigin(event.sender.getURL(), process.env.HERMES_DESK_DEV_SERVER ?? null),
    });
    screenBridges.set(name, bridge);
    return { available: true, detail: report.detail, endpoint: bridge.url };
  })(event));
  ipcMain.handle("computer:start", wrap((slug) => desk.startComputer(slug as string)));
  ipcMain.handle("computer:stop", wrap((slug) => desk.stopComputer(slug as string)));
  ipcMain.handle("computer:reset", wrap((slug, confirmation) => desk.resetComputer(slug as string, confirmation as string)));
  ipcMain.handle("computer:terminal", wrap(async (slug) => {
    const plans = desk.computerTerminal(slug as string);
    const status = await desk.computerStatus(slug as string);
    if (status.state !== "running") throw new Error("Start the container before opening a terminal.");
    for (const plan of plans) {
      const opened = await new Promise<boolean>((resolve) => {
        const child = spawn(plan.file, plan.args, { shell: false, detached: true, stdio: "ignore", windowsHide: false });
        child.once("error", () => resolve(false));
        child.once("spawn", () => { child.unref(); resolve(true); });
      });
      if (opened) return true;
    }
    throw new Error("Windows Terminal and the console could not open.");
  }));
  ipcMain.handle("drives:list", () => listLaptopDrives());
  ipcMain.handle("drives:status", () => {
    const settings = desk.getSettings();
    return drivesStatus(cleanDrivesSettings(settings.drives).elevationDriveFolder, cleanElevationWorkspaceConfig(settings.elevation).localWorkingFolder);
  });
  ipcMain.handle("drives:open", wrap(async (targetPath) => {
    const openable = assertOpenableDrivePath(String(targetPath ?? ""));
    const error = await shell.openPath(openable);
    if (error) throw new Error(error);
  }));
  ipcMain.handle("dialog:folder", async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const picked = parent
      ? await dialog.showOpenDialog(parent, { properties: ["openDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory"] });
    return picked.filePaths[0] ?? null;
  });
  ipcMain.handle("dialog:file", async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const picked = parent
      ? await dialog.showOpenDialog(parent, { properties: ["openFile"] })
      : await dialog.showOpenDialog({ properties: ["openFile"] });
    return picked.filePaths[0] ?? null;
  });
  ipcMain.handle("backdrop:pick", wrap(async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const options = { properties: ["openFile"] as Array<"openFile">, filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp"] }] };
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const file = picked.filePaths[0];
    if (!file) return null;
    const picture = pictureFromBytes(readFileSync(file));
    const relative = saveBackdropFile(dataDir, picture);
    desk.updateSettings({ backdrop: "custom", backdropImage: relative });
    broadcastSettings();
    return publicSettings();
  }));
  ipcMain.handle("backdrop:save", wrap((dataUrl) => {
    const picture = pictureFromDataUrl(String(dataUrl ?? ""));
    const relative = saveBackdropFile(dataDir, picture);
    desk.updateSettings({ backdrop: "custom", backdropImage: relative });
    broadcastSettings();
    return publicSettings();
  }));
  ipcMain.handle("backdrop:read", wrap(async () => {
    const settings = desk.getSettings();
    if (!settings.backdropImage) return null;
    try {
      return await readBackdropDataUrl(dataDir, settings.backdropImage);
    } catch {
      return null;
    }
  }));
  ipcMain.handle("backdrop:clear", wrap(() => {
    clearBackdropFile(dataDir);
    desk.updateSettings({ backdrop: "solid", backdropImage: "" });
    broadcastSettings();
    return publicSettings();
  }));
  ipcMain.handle("memories:list", wrap((slug) => desk.memories(slug as string)));
  ipcMain.handle("memories:add", wrap((slug, kind, text) => desk.addMemory(slug as string, kind === "user" ? "user" : "memory", text as string)));
  ipcMain.handle("memories:edit", wrap((slug, id, text) => desk.editMemory(slug as string, id as string, text as string)));
  ipcMain.handle("memories:remove", wrap((slug, id) => desk.removeMemory(slug as string, id as string)));
  ipcMain.handle("skills:list", wrap((slug) => desk.skills(slug as string)));
  ipcMain.handle("skills:read", wrap((slug, folder, relativePath) => desk.readSkill(slug as string, folder as string, relativePath as string)));
  ipcMain.handle("skills:save", wrap((slug, folder, content) => desk.saveSkill(slug as string, folder as string, content as string)));
  ipcMain.handle("skills:saveHelper", wrap((slug, folder, relativePath, content) => desk.saveHelper(slug as string, folder as string, relativePath as string, content as string)));
  ipcMain.handle("skills:restore", wrap((slug, relativePath, backupId) => desk.restoreFile(slug as string, relativePath as string, backupId as string)));
  ipcMain.handle("skills:backups", wrap((slug, relativePath) => desk.backups(slug as string, relativePath as string)));
  ipcMain.handle("skills:create", wrap((slug, folder, description) => desk.createSkill(slug as string, folder as string, description as string)));
  ipcMain.handle("skills:rename", wrap((slug, folder, nextFolder) => desk.renameSkill(slug as string, folder as string, nextFolder as string)));
  ipcMain.handle("skills:enabled", wrap((slug, skillName, enabled) => desk.setSkillEnabled(slug as string, skillName as string, Boolean(enabled))));
  ipcMain.handle("skills:remove", wrap((slug, folder) => desk.removeSkill(slug as string, folder as string)));
  ipcMain.handle("skills:helper:create", wrap((slug, folder, relativePath, content) => desk.createHelper(slug as string, folder as string, relativePath as string, content as string)));
  ipcMain.handle("skills:helper:remove", wrap((slug, folder, relativePath) => desk.removeHelper(slug as string, folder as string, relativePath as string)));
  ipcMain.handle("cron:list", wrap((slug) => desk.cron(slug as string)));
  ipcMain.handle("cron:create", wrap((slug, input) => desk.createCron(slug as string, input as never)));
  ipcMain.handle("cron:pause", wrap((slug, jobId, paused) => desk.setCronPaused(slug as string, jobId as string, Boolean(paused))));
  ipcMain.handle("routines:list", wrap((slug) => desk.routines(slug as string)));
  ipcMain.handle("routines:save", wrap((slug, input) => desk.saveRoutine(slug as string, input as never)));
  ipcMain.handle("routines:delete", wrap((slug, id) => desk.deleteRoutine(slug as string, id as string)));
  ipcMain.handle("vault:status", wrap(() => desk.vaultStatus()));
  ipcMain.handle("vault:save", wrap((name, secret) => desk.saveVault(name as string, secret as string)));
  ipcMain.handle("vault:remove", wrap((id) => desk.removeVault(id as string)));
  ipcMain.handle("vault:submit", wrap((slug, messageId, secret) => desk.submitVault(slug as string, messageId as string, secret as string)));
  ipcMain.handle("channels:list", wrap(() => desk.channels()));
  ipcMain.handle("channels:save", wrap((id, token) => desk.saveChannel(id as string, token as string)));
  ipcMain.handle("channels:clear", wrap((id) => desk.clearChannel(id as string)));
  ipcMain.handle("messages:list", wrap((slug) => desk.messages(slug as string)));
  ipcMain.handle("messages:read", wrap((slug) => desk.markRead(slug as string)));
  ipcMain.handle("messages:read-all", wrap(() => desk.markAllRead()));
  ipcMain.handle("messages:draft", wrap((slug, draft) => desk.setDraft(slug as string, draft as string)));
  ipcMain.handle("messages:send-outgoing", wrap((slug, messageId, fields) => desk.sendOutgoing(slug as string, messageId as string, fields as { recipients: string; subject: string; body: string; from?: string })));
  ipcMain.handle("messages:discard-outgoing", wrap((slug, messageId) => desk.discardOutgoing(slug as string, messageId as string)));
  ipcMain.handle("messages:pick-question", wrap((slug, messageId, option) => desk.pickQuestion(slug as string, messageId as string, option as string)));
  ipcMain.handle("messages:react", wrap((slug, messageId, emoji) => desk.setReaction(slug as string, messageId as string, emoji as string)));
  ipcMain.handle("chat:stop", wrap((slug) => desk.stop(slug as string)));
  ipcMain.handle("chat:clear", wrap((slug) => desk.clearChat(slug as string)));
  ipcMain.handle("chat:share", wrap(async (text) => {
    const body = String(text ?? "").trim();
    if (!body) return { ok: false, message: "There is nothing to copy." };
    try {
      clipboard.writeText(body);
      return { ok: true, message: "Copied the conversation." };
    } catch {
      const options = { defaultPath: "conversation.txt", filters: [{ name: "Text", extensions: ["txt"] }] };
      const parent = BrowserWindow.getFocusedWindow();
      const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      if (picked.canceled || !picked.filePath) return { ok: false, message: "" };
      writeFileSync(picked.filePath, `${body}\n`);
      return { ok: true, message: "Saved the conversation." };
    }
  }));
  ipcMain.handle("chat:approval", wrap((id, choice) => desk.answerApproval(id as string, choice === "once" ? "once" : "deny")));
  ipcMain.handle("chat:clarify", wrap((id, answers) => desk.answerClarify(id as string, answers && typeof answers === "object" ? answers as Record<string, string> : {})));
  ipcMain.handle("gateway:status", wrap(() => desk.gateway()));
  ipcMain.handle("usage:get", wrap(() => desk.usage()));
  ipcMain.handle("usage:meter", wrap((slug, refresh) => desk.usageMeter(String(slug ?? ""), refresh === true)));
  ipcMain.handle("phone:tools", wrap((slug) => desk.phoneTools(String(slug ?? ""))));
  // Texts panel: the owner's clicks. Never reachable by a brain (MCP only lists the four brain phone tools).
  const phoneTexts = phoneTextsHandlers(() => (companion ? new PhoneTexts(companion.phone) : undefined));
  for (const [channel, handler] of Object.entries(phoneTexts)) ipcMain.handle(channel, wrap(handler));
  ipcMain.handle("fallback:status", wrap(() => desk.fallbackStatus()));
  ipcMain.handle("fallback:sync", wrap(() => desk.syncFallbackConfig()));
  ipcMain.handle("memory:shared", wrap(() => desk.sharedMemories()));
  ipcMain.handle("memory:shared-add", wrap((text) => desk.addSharedMemory(String(text ?? ""))));
  ipcMain.handle("memory:shared-edit", wrap((id, text) => desk.editSharedMemory(String(id ?? ""), String(text ?? ""))));
  ipcMain.handle("memory:shared-remove", wrap((id) => desk.removeSharedMemory(String(id ?? ""))));
  ipcMain.handle("library:list", wrap((slug) => desk.library(String(slug ?? ""))));
  ipcMain.handle("pages:get", wrap((id) => desk.page(String(id ?? ""))));
  ipcMain.handle("pages:check", wrap((id, itemId, done) => desk.checkPage(String(id ?? ""), String(itemId ?? ""), done === true)));
  ipcMain.handle("pages:clear", wrap((id) => desk.clearPage(String(id ?? ""))));
  ipcMain.handle("groups:list", wrap(() => desk.groups()));
  ipcMain.handle("groups:add", wrap((name, members) => desk.addGroup(String(name ?? ""), Array.isArray(members) ? members.map(String) : [])));
  ipcMain.handle("groups:delete", wrap((id) => desk.deleteGroup(String(id ?? ""))));
  ipcMain.handle("templates:export", wrap(async (slug) => {
    const doc = desk.exportTemplate(String(slug ?? ""));
    const options = { defaultPath: `${String(slug ?? "bot")}.mybot.json`, filters: [{ name: "Elevate OS template", extensions: ["json"] }] };
    const parent = BrowserWindow.getFocusedWindow();
    const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { ok: false, message: "" };
    writeFileSync(picked.filePath, `${JSON.stringify(doc, null, 2)}\n`);
    return { ok: true, message: "Saved the template. It has the setup and no keys." };
  }));
  ipcMain.handle("templates:import", wrap(async () => {
    const options = { properties: ["openFile" as const], filters: [{ name: "Elevate OS template", extensions: ["json"] }] };
    const parent = BrowserWindow.getFocusedWindow();
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, message: "", slug: "" };
    const slug = await desk.importTemplate(readFileSync(picked.filePaths[0], "utf8"));
    return { ok: true, message: `Imported ${slug}.`, slug };
  }));
  ipcMain.handle("window:settings", (_event, tab?: unknown) => showSettings(typeof tab === "string" ? tab : undefined));
  ipcMain.handle("window:minimize", () => mainWindow?.minimize());
  ipcMain.handle("window:maximize", () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle("window:close", () => mainWindow?.close());
  const liveTool = (id: unknown) => {
    const tool = typeof id === "string" ? toolCatalog.find(id) : null;
    return tool ? applyImaginationTool(tool, cleanImagination(desk.getSettings().imagination)) : null;
  };
  ipcMain.handle("tools:show", (_event, id: string, bounds: ToolBounds) => {
    if (id === "ollama") return false;
    const tool = liveTool(id);
    if (!tool || !mainWindow) return false;
    if (tool.hidden && !isDashboardTool(tool.id)) return false;
    showToolView(mainWindow, tool, bounds);
    return true;
  });
  ipcMain.handle("tools:hide", () => {
    if (mainWindow) hideToolViews(mainWindow);
  });
  ipcMain.handle("imagination:status", () => imagination.status());
  ipcMain.handle("imagination:start", () => imagination.start());
  ipcMain.handle("imagination:stop", (_event, force?: boolean) => imagination.stop(force === true));
  ipcMain.handle("imagination:preview", wrap(async (file: unknown) => {
    const settings = cleanImagination(desk.getSettings().imagination);
    return previewImaginationFile(settings.appPort, String(file ?? ""), fetch);
  }));
  ipcMain.handle("imagination:wsl", () => inspectWsl());
  ipcMain.handle("imagination:wsl-fix", wrap(() => fixWsl()));
  ipcMain.handle("subscription:status", wrap(async () => {
    forgetModels();
    return readSubscriptionAuth(spawnCli);
  }));
  ipcMain.handle("subscription:login", wrap(async (provider: unknown) => {
    const chosen: SubscriptionLoginProvider = provider === "chatgpt" || provider === "grok" ? provider : "claude";
    const sendStatus = (message: string) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send("subscription:login-status", message);
      }
    };
    try {
      const result = await runSubscriptionLogin({
        provider: chosen,
        openExternal: (url) => shell.openExternal(url),
        onStatus: sendStatus,
      });
      forgetModels();
      desk.releaseWarm();
      if (!result.ok) throw new Error(result.message);
      return result;
    } catch (error) {
      const command = chosen === "chatgpt" ? "codex" : chosen === "grok" ? "grok" : "claude";
      const whereOutput = process.platform === "win32" ? await whereCommandOutput(command) : "";
      for (const plan of loginTerminalPlans(command, process.platform, whereOutput)) {
        const opened = await new Promise<boolean>((resolve) => {
          const child = spawn(plan.file, plan.args, { shell: false, detached: true, stdio: "ignore", windowsHide: false });
          child.once("error", () => resolve(false));
          child.once("exit", () => { forgetModels(); desk.releaseWarm(); });
          child.once("spawn", () => { child.unref(); resolve(true); });
        });
        if (opened) return { ok: true, signedIn: false, openedUrl: null, message: "Finish sign-in in the browser. Elevate OS will re-check automatically." };
      }
      throw error instanceof Error ? error : new Error("A terminal could not be opened.");
    }
  }));
  ipcMain.handle("t3:status", wrap(() => t3Host?.status() ?? Promise.reject(new Error("T3 Code is only on Elevation."))));
  ipcMain.handle("t3:connect", wrap(() => t3Host?.connect() ?? Promise.reject(new Error("T3 Code is only on Elevation."))));
  ipcMain.handle("t3:disconnect", wrap(() => t3Host?.disconnect() ?? Promise.reject(new Error("T3 Code is only on Elevation."))));
  ipcMain.handle("t3:open", wrap(() => t3Host?.open() ?? Promise.reject(new Error("T3 Code is only on Elevation."))));
  ipcMain.handle("desktop:open", wrap((id: unknown) => {
    const key = String(id ?? "");
    const file = findDesktopApp(key, existsSync, process.env);
    const plan = describeDesktopLaunch(key, file);
    if (!plan.opened || !plan.file) return plan;
    const child = spawn(plan.file, [], { detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", () => undefined);
    child.unref();
    return plan;
  }));
  ipcMain.handle("tools:command", (_event, id: string, command: "back" | "forward" | "reload" | "external" | "home") => {
    const tool = liveTool(id);
    if (!tool || tool.hidden) return false;
    if (!["back", "forward", "reload", "external", "home"].includes(command)) return false;
    rememberTool(tool);
    commandTool(id, command);
    return true;
  });
  ipcMain.handle("tools:save", (_event, input: ToolDraft) => {
    const tool = toolCatalog.save(input ?? {});
    broadcastSettings();
    if (!tool.iconData) {
      void faviconDataUrl(tool.url).then((icon) => {
        if (!icon || toolCatalog.find(tool.id)?.iconData) return;
        toolCatalog.setIcon(tool.id, icon);
        broadcastSettings();
      });
    }
    return tool;
  });
  ipcMain.handle("tools:remove", async (_event, id: string) => {
    const tool = liveTool(id);
    if (!tool) return false;
    const builtin = tool.builtin;
    toolCatalog.remove(id);
    if (!builtin) {
      await resetToolSession(id);
      if (mainWindow) dropToolView(mainWindow, id);
    } else if (mainWindow) {
      hideToolViews(mainWindow);
    }
    broadcastSettings();
    return true;
  });
  ipcMain.handle("tools:restore", (_event, id: string) => {
    toolCatalog.restore(id);
    broadcastSettings();
    return true;
  });
  ipcMain.handle("tools:move", (_event, id: string, direction: "up" | "down") => {
    toolCatalog.move(id, direction === "up" ? -1 : 1);
    broadcastSettings();
    return toolCatalog.list();
  });
  ipcMain.handle("tools:reorder", (_event, ids: string[]) => {
    if (!Array.isArray(ids)) return toolCatalog.list();
    toolCatalog.reorder(ids.map(String));
    broadcastSettings();
    return toolCatalog.list();
  });
  ipcMain.handle("tools:reset", async (_event, id: string) => {
    const tool = liveTool(id);
    if (!tool) return false;
    rememberTool(tool);
    await resetToolSession(id);
    return true;
  });
  ipcMain.handle("tools:restoreDefaults", () => {
    toolCatalog.restoreDefaults();
    broadcastSettings();
    fillToolIcons();
    return toolCatalog.list();
  });
  ipcMain.handle("tools:favicon", (_event, url: string) => faviconDataUrl(String(url ?? "")));
  ipcMain.handle("tools:pickIcon", async () => {
    const picked = await dialog.showOpenDialog({
      title: "Tool icon",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "ico"] }],
    });
    const file = picked.filePaths[0];
    if (!file || !existsSync(file)) return null;
    const bytes = readFileSync(file);
    return imageFileDataUrl(bytes);
  });
  ipcMain.handle("shell:open", (_event, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") return false;
      void shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle("avatars:save", wrap((owner, picture) => {
    const body = picture && typeof picture === "object" ? picture as Partial<AvatarPicture> : null;
    if (!body || (body.mime !== "image/png" && body.mime !== "image/webp") || typeof body.base64 !== "string") {
      throw new Error("That picture could not be saved.");
    }
    return saveAvatarFile(dataDir, String(owner ?? ""), { mime: body.mime, base64: body.base64 });
  }));
  ipcMain.handle("avatars:read", wrap((relative) => readAvatarDataUrl(dataDir, String(relative ?? ""))));
  ipcMain.handle("updates:state", () => updates?.view() ?? null);
  ipcMain.handle("updates:check", () => {
    if (!updates) throw new Error("The check did not finish.");
    return updates.check();
  });
  ipcMain.handle("updates:install", () => {
    quitting = true;
    return updates?.install() ?? false;
  });
  ipcMain.handle("updates:token", (_event, secret: unknown) => {
    if (!updates) throw new Error("Elevate OS could not store the GitHub token.");
    return updates.saveToken(typeof secret === "string" ? secret : "");
  });
  ipcMain.handle("dialog:files", async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const picked = parent
      ? await dialog.showOpenDialog(parent, { properties: ["openFile", "multiSelections"] })
      : await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
    const files: { name: string; path: string; bytes: number }[] = [];
    let error = "";
    for (const file of picked.filePaths) {
      const name = path.basename(file);
      if (name === ".env" || file.endsWith(".env")) continue;
      let size: number;
      try {
        const info = statSync(file);
        if (!info.isFile()) continue;
        size = info.size;
      } catch {
        continue;
      }
      const decision = localFileDecision(name, size);
      if (decision === "skip") continue;
      if (decision === "large") {
        if (!error) error = attachmentTooLarge(name);
        continue;
      }
      if (decision === "empty") {
        if (!error) error = ATTACHMENT_EMPTY;
        continue;
      }
      rememberPreview(file);
      files.push({ name, path: file, bytes: size });
    }
    return { files, error };
  });
  ipcMain.handle("files:accept", (_event, raw: unknown) => {
    const paths = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
    const files: { name: string; path: string; bytes: number }[] = [];
    let error = "";
    if (paths.length > ATTACHMENT_MAX_COUNT) error = ATTACHMENT_TOO_MANY;
    for (const file of paths.slice(0, ATTACHMENT_MAX_COUNT)) {
      const name = path.basename(file);
      if (name === ".env" || file.endsWith(".env")) continue;
      let size: number;
      try {
        const info = statSync(file);
        if (!info.isFile()) continue;
        size = info.size;
      } catch {
        if (!error) error = "That file could not be read.";
        continue;
      }
      const decision = attachmentKindDecision(name, size);
      if (decision === "skip") continue;
      if (decision === "type") {
        if (!error) error = ATTACHMENT_TYPE;
        continue;
      }
      if (decision === "large") {
        if (!error) error = attachmentTooLarge(name);
        continue;
      }
      if (decision === "empty") {
        if (!error) error = ATTACHMENT_EMPTY;
        continue;
      }
      rememberPreview(file);
      files.push({ name, path: file, bytes: size });
    }
    return { files, error };
  });
  ipcMain.handle("files:save-paste", (_event, raw: unknown) => {
    const body = raw && typeof raw === "object" ? raw as { name?: unknown; base64?: unknown } : {};
    const name = path.basename(String(body.name ?? "pasted-file"));
    const base64 = String(body.base64 ?? "").replace(/\s/g, "");
    if (!base64) return { file: null, error: ATTACHMENT_EMPTY };
    let bytes: Buffer;
    try {
      bytes = Buffer.from(base64, "base64");
    } catch {
      return { file: null, error: "That file could not be read." };
    }
    const decision = attachmentKindDecision(name, bytes.length);
    if (decision === "type") return { file: null, error: ATTACHMENT_TYPE };
    if (decision === "large") return { file: null, error: attachmentTooLarge(name) };
    if (decision === "empty" || decision === "skip") return { file: null, error: decision === "skip" ? ATTACHMENT_TYPE : ATTACHMENT_EMPTY };
    const dir = path.join(dataDir, "attachments", "halo");
    mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `${randomUUID()}-${name.replace(/[^\w.\- ()]+/g, "_")}`);
    writeFileSync(dest, bytes);
    rememberPreview(dest);
    return { file: { name, path: dest, bytes: bytes.length }, error: "" };
  });
  ipcMain.handle("mobile:status", () => companion?.status() ?? idleMobile());
  ipcMain.handle("mobile:set", async (_event, enabled: boolean) => companion ? companion.setEnabled(Boolean(enabled)) : idleMobile());
  ipcMain.handle("mobile:refresh", async () => companion ? companion.refreshPairing() : idleMobile());
  ipcMain.handle("mobile:revoke", (_event, id: string) => {
    if (!companion || typeof id !== "string") return idleMobile();
    return companion.revoke(id);
  });
  ipcMain.handle("backupsync:status", () => backupSync.status());
  ipcMain.handle("backupsync:pair", async (_event, url: unknown, code: unknown) => backupSync.pair(String(url ?? ""), String(code ?? "")));
  ipcMain.handle("backupsync:now", () => backupSync.syncNow());
  ipcMain.handle("backupsync:enable", (_event, enabled: unknown) => backupSync.setEnabled(enabled === true));
  ipcMain.handle("voice:privacy", () => windowsMicPrivacy());
  ipcMain.handle("voice:transcribe", async (event, wav: unknown) => {
    const device = desk.getSettings().whisperDevice === "gpu" ? "gpu" : "cpu";
    const text = await transcribeLocal(dataDir, audioBuffer(wav), device, (label, ratio) => {
      if (!event.sender.isDestroyed()) event.sender.send("voice:progress", { label, ratio });
    });
    return text;
  });
  ipcMain.handle("voice:speak", async (event, text: unknown) => {
    const settings = desk.getSettings();
    const spoken = String(text ?? "");
    const progress = (label: string, ratio: number) => {
      if (!event.sender.isDestroyed()) event.sender.send("voice:progress", { label, ratio });
    };
    if (settings.speechEngine === "edge") {
      const audio = await synthesizeEdge(spoken, settings.speechVoice, settings.speechRate);
      return { mime: "audio/mpeg", audio };
    }
    const audio = await synthesizePiper(dataDir, spoken, progress, undefined, { voice: settings.speechVoice, rate: settings.speechRate });
    return { mime: "audio/wav", audio };
  });
  ipcMain.handle("files:open", wrap(async (slug: unknown, target: unknown) => {
    const file = desk.openableFile(String(slug ?? ""), String(target ?? ""));
    const error = await shell.openPath(file);
    if (error) throw new Error("That file could not be opened.");
    return true;
  }));
  ipcMain.handle("files:preview", (_event, filePath: string) => {
    if (typeof filePath !== "string" || !previewPaths.has(path.resolve(filePath)) || !existsSync(filePath)) return null;
    const ext = path.extname(filePath).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) return null;
    const buf = readFileSync(filePath);
    if (buf.length > 4_000_000) return null;
    const mime = ext === ".png" ? "image/png" : ext === ".gif" ? "image/gif" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${buf.toString("base64")}`;
  });
  ipcMain.handle("chat:start", async (event, payload: { requestId: string; slug: string; text: string; parentId: string | null; attachments: { name: string; path: string }[] }) => {
    const bots = desk.listBots();
    const bot = bots.find((item) => item.slug === payload.slug);
    const attachments = (payload.attachments ?? []).filter((file) => previewPaths.has(path.resolve(file.path)));
    for await (const item of desk.streamChat(payload.slug, payload.text, attachments, payload.parentId, payload.requestId)) {
      if (event.sender.isDestroyed()) {
        desk.stop(payload.slug);
        break;
      }
      event.sender.send("chat:event", { requestId: payload.requestId, event: item });
      if (item.type === "done") {
        const focused = mainWindow?.isFocused() ?? false;
        const muted = desk.getSettings().bots[payload.slug]?.notifications === false;
        if (!focused && desk.getSettings().notifications && !muted && Notification.isSupported()) {
          const note = new Notification({
            title: bot?.displayName || "Elevate OS",
            body: item.text.slice(0, 180) || "A bot replied.",
          });
          note.on("click", () => {
            mainWindow?.show();
            mainWindow?.focus();
          });
          note.show();
        }
      }
    }
    return true;
  });
  if (elevationService) {
    registerElevationIpc(ipcMain, wrap, elevationService);
    registerElevationHaloRunIpc(ipcMain, elevationService, redact, (filePath) => previewPaths.has(path.resolve(filePath)));
  }
}

function revealMainWindow(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  for (const action of runningWindowActions({ minimized: win.isMinimized(), visible: win.isVisible() })) {
    if (action === "restore") win.restore();
    if (action === "show") win.show();
    if (action === "focus") win.focus();
  }
}

app.on("second-instance", (_event, _argv, _cwd, additionalData) => {
  if (handoverDecision(runningVersion(), incomingVersion(additionalData)) === "yield") {
    holdingLock = false;
    app.releaseSingleInstanceLock();
    app.quit();
    return;
  }
  revealMainWindow();
});

async function storeConnectorToken(id: string, token: SavedToken): Promise<void> {
  vault.saveToken(id, token);
  if (process.platform !== "win32") return;
  await exchangeCredential("write", connectorCredentialTarget(id), packToken(token), launchPowerShell);
}

async function preferredGdriveToken(): Promise<string | null> {
  const accounts = vault.accounts().filter((row) => row.connectorId === "gdrive" && isElevationDriveAccount(row));
  const preferred = accounts.find((row) => row.preferred) ?? accounts[0];
  if (!preferred) return null;
  const token = await connectorSecret(preferred.id);
  return token || null;
}

async function connectorSecret(id: string): Promise<string> {
  if (process.platform === "win32" && !vault.readToken(id)) {
    const raw = await exchangeCredential("read", connectorCredentialTarget(id), "", launchPowerShell).catch(() => null);
    const unpacked = raw ? unpackToken(raw) : null;
    if (unpacked?.token) vault.saveToken(id, unpacked);
  }
  const saved = vault.readToken(id);
  if (!saved?.token) return "";
  const refreshed = await refreshConnectorAccessToken(saved, {
    googleClientSecret: desk.getSettings().googleClientSecret || "",
  });
  if (!refreshed.ok) {
    if (refreshed.kind === "sign-in") {
      vault.patchAccount(id, { status: "needs-sign-in", lastError: "Sign in again." });
      return "";
    }
    return refreshed.token;
  }
  if (refreshed.refreshed) await storeConnectorToken(id, refreshed.token);
  if (vault.accounts().find((account) => account.id === id)?.status === "needs-sign-in" && refreshed.token.token) {
    vault.patchAccount(id, { status: "", lastError: "" });
  }
  return refreshed.token.token;
}

function listCalendarAccounts(): DeskCalendarAccount[] {
  const allowed = allowedConnectorIds("my-bot");
  return vault.accounts().flatMap((account) => {
    if (!isCalendarConnectorId(account.connectorId) || !allowed.has(account.id) || !vault.hasSecret(account.id)) return [];
    const viewStatus = account.status === "needs-sign-in" || account.status === "error" ? account.status : "connected";
    return [{
      id: account.id,
      connectorId: account.connectorId,
      label: account.label,
      identity: account.identity,
      status: viewStatus,
    }];
  });
}

async function accountIdentity(provider: string, token: string): Promise<string> {
  const headers = { authorization: `Bearer ${token}` };
  try {
    if (provider === "google") {
      const response = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers });
      const body = await response.json() as { email?: unknown };
      return typeof body.email === "string" ? body.email : "";
    }
    if (provider === "microsoft") {
      const response = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", { headers });
      const body = await response.json() as { mail?: unknown; userPrincipalName?: unknown };
      if (typeof body.mail === "string" && body.mail) return body.mail;
      return typeof body.userPrincipalName === "string" ? body.userPrincipalName : "";
    }
    if (provider === "api-key") {
      const response = await fetch("https://api.github.com/user", { headers: { ...headers, "user-agent": "My-Bot", accept: "application/vnd.github+json" } });
      if (!response.ok) return "";
      const body = await response.json() as { login?: unknown };
      return typeof body.login === "string" ? body.login : "";
    }
  } catch {
    return "";
  }
  return "";
}

function allowedConnectorIds(slug = "my-bot"): Set<string> {
  const target = slug || "my-bot";
  const saved = desk.getSettings().bots[target]?.connectorAccounts;
  const connected = vault.accounts().filter((account) => vault.hasSecret(account.id));
  if (!Array.isArray(saved)) return new Set(connected.map((account) => account.id));
  const allow = new Set(saved);
  return new Set(connected.filter((account) => allow.has(account.id)).map((account) => account.id));
}

async function loadCurrentModels(): Promise<ModelAvailability> {
  const settings = desk.getSettings();
  const [probe, anthropic, openaiPresence, local] = await Promise.all([
    probeHost(spawnCommand, existsSync(settings.hermesBin)),
    cachedKeyPresence(ANTHROPIC_TARGET, () => readAnthropicKey()),
    cachedKeyPresence(OPENAI_TARGET, () => readOpenAIKey()),
    ollamaModels().catch(() => ({ installed: false, models: [] as { name: string }[] })),
  ]);
  const key = anthropic.key || (anthropic.present ? ((await readAnthropicKey())?.trim() || "") : "");
  const openai = openaiPresence.key || (openaiPresence.present ? ((await readOpenAIKey())?.trim() || "") : "");
  const [claudeListed, openaiListed] = await Promise.all([
    key ? listClaudeModels(key).then((list) => list.filter(modelAllowed)).catch(() => [] as string[]) : Promise.resolve([] as string[]),
    openai ? listOpenAIModels(openai).then((list) => list.filter(modelAllowed)).catch(() => [] as string[]) : Promise.resolve([] as string[]),
  ]);
  const claudeOn = probe.claudeCli || Boolean(key);
  const chatgptOn = probe.codexCli || Boolean(openai);
  const grokOn = probe.grokCli;
  const claudeModels = claudeOn
    ? [...new Set([DEFAULT_CLAUDE_MODEL, ...(claudeListed.length ? claudeListed : [DEFAULT_SONNET_MODEL, "claude-haiku-4-5"])])].filter(modelAllowed)
    : [];
  return {
    claude: claudeOn,
    claudeModels,
    chatgpt: chatgptOn,
    chatgptModels: chatgptOn ? (openaiListed.length ? openaiListed : ["chatgpt"]) : [],
    grok: grokOn,
    grokModels: grokOn ? ["grok"] : [],
    nous: probe.hermes,
    ollama: local.installed,
    ollamaModels: local.models.map((item) => item.name).filter(modelAllowed),
    claudeCli: probe.claudeCli,
    codexCli: probe.codexCli,
  };
}

function currentModels(force = false): Promise<ModelAvailability> {
  return hostModelCache.get(() => loadCurrentModels(), force);
}

async function sessionMcpServers(): Promise<SessionMcpServer[]> {
  const list: SessionMcpServer[] = [];
  for (const account of vault.accounts()) {
    const def = connectorById(account.connectorId);
    if (!def || def.transport !== "mcp") continue;
    const url = connectorEndpoint(def);
    if (!url) continue;
    const token = await connectorSecret(account.id);
    if (!token) continue;
    list.push({ id: account.id, url, token });
  }
  return list;
}

app.whenReady().then(async () => {
  if (mcpStdio) {
    const { runStdioBridge } = await import("../hermes/stdio-bridge");
    await runStdioBridge({
      sessionPath: path.join(dataDir, "mcp-session.json"),
      client: process.argv.includes(BRAIN_CLIENT_FLAG) ? "brain" : undefined,
      stdin: process.stdin,
      stdout: process.stdout,
    });
    app.exit(0);
    return;
  }
  grantMicrophone();
  if (!holdingLock) {
    const current = { version: runningVersion(), execPath: process.execPath, pid: process.pid };
    const holder = heldInstance();
    const plan = secondLaunch(current, holder);
    if (plan === "quit") {
      app.quit();
      return;
    }
    if (shouldKillHolder(current, holder) && holder?.pid) killProcess(holder.pid);
    killOtherMyBotProcesses();
    holdingLock = await retryLock(() => app.requestSingleInstanceLock({ version: runningVersion() }), (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    if (!holdingLock) {
      killOtherMyBotProcesses();
      const again = heldInstance();
      if (again?.pid && again.pid !== process.pid) killProcess(again.pid);
      holdingLock = await retryLock(() => app.requestSingleInstanceLock({ version: runningVersion() }), (ms) => new Promise((resolve) => setTimeout(resolve, ms)), 4000, 250);
    }
    if (!holdingLock) {
      dialog.showErrorBox("Elevate OS is already open", "Quit the other Elevate OS from the tray (Quit, not Close), then open this version again.");
      app.quit();
      return;
    }
    rememberInstance();
  }
  vault = new ConnectorVault(dataDir, electronCipher(safeStorage));
  const packagedCompose = path.join(process.resourcesPath, "docker", "imagination", "docker-compose.yml");
  const composeFile = existsSync(packagedCompose)
    ? packagedCompose
    : path.join(app.getAppPath(), "docker", "imagination", "docker-compose.yml");
  imagination = createImaginationHost(
    () => cleanImagination(desk.getSettings().imagination),
    fetch,
    spawn,
    { logDir: path.join(dataDir, "logs"), composeFile },
  );
  usageMeter = new UsageMeterService({
    env: process.env,
    probeCodex: probeCodexAppServer,
    ollamaUp: () => ollamaModels().then((listed) => listed.installed).catch(() => false),
  });
  usageMeter.onChange((snapshot) => { sendToApp("usage:meter-changed", snapshot); });
  const meterService = usageMeter;
  t3Host = createT3Host({ dataDir });
  desk = createDesk({
    dataDir,
    env: process.env,
    usageMeter: meterService,
    readKey: () => readAnthropicKey(),
    readOpenAIKey: () => readOpenAIKey(),
    readCursorKey: () => readCursorKey(),
    readGithubToken: async () => {
      const accounts = vault.accounts().filter((account) => account.connectorId === "github" && vault.hasSecret(account.id));
      const picked = pickConnectorAccount(accounts, "");
      if ("id" in picked) return connectorSecret(picked.id);
      return accounts[0] ? connectorSecret(accounts[0].id) : Promise.resolve("");
    },
    onCursorStarted: (watch) => beginCursorWatch(watch.agent.id),
    listConnectors: (slug?: string) => {
      const allowed = allowedConnectorIds(slug);
      const connectors = new Set(vault.accounts().filter((account) => allowed.has(account.id)).map((account) => account.connectorId));
      return vault.tools().filter((tool) => connectors.has(tool.id));
    },
    readConnectorSecret: connectorSecret,
    listCalendarAccounts: async () => listCalendarAccounts(),
    resolveConnectorAccount: async (connectorId: string, requested: string, slug?: string) => {
      const allowed = allowedConnectorIds(slug);
      const accounts = vault.accounts().filter((account) => account.connectorId === connectorId && allowed.has(account.id));
      const picked = pickConnectorAccount(accounts, requested);
      if ("ask" in picked) return `ask:${picked.ask}`;
      return picked.id;
    },
    modelAvailability: () => currentModels(),
    mcpServers: () => sessionMcpServers(),
    phoneTools: {
      connected: () => companion?.phone.connected() ?? false,
      launch: () => desktopBridgeLaunch({ execPath: process.execPath, mainDir: __dirname, dataDir }),
    },
    onExternalApproval: (pending) => { sendToApp("approval:pending", pending); },
    cipher: safeStorage.isEncryptionAvailable() ? electronCipher(safeStorage) : undefined,
    vaultPlatform: process.platform,
    onTaskDone: (text) => {
      if (!Notification.isSupported()) return;
      const note = new Notification({ title: "Elevate OS", body: text });
      note.show();
    },
    onChatChanged: (slug) => {
      sendToApp("chat:changed", { slug });
    },
    onInbox: (slug, preview) => {
      sendToApp("inbox:changed", { slug });
      const focused = mainWindow?.isFocused() ?? false;
      const muted = desk.getSettings().bots[slug]?.notifications === false;
      if (focused || !desk.getSettings().notifications || muted || !Notification.isSupported()) return;
      const bot = desk.listBots().find((item) => item.slug === slug);
      const note = new Notification({
        title: bot?.displayName || "Mail",
        body: preview.slice(0, 180) || "A mail recap is ready.",
      });
      note.on("click", () => {
        mainWindow?.show();
        mainWindow?.focus();
      });
      note.show();
    },
    t3: t3Host,
    ensureImagination: () => imagination.start().then(() => undefined),
    prepareImagination: (names) => imagination.stageInputs(names),
    settleImagination: () => imagination.settle(),
  });
  void desk.gateway();
  // Keep each profile's Hermes fallback_providers in step with the fallback order: subscriptions and free brains only.
  void desk.syncFallbackConfig();
  desk.watchMailRecaps();
  imagination.scanOutputs();
  const sessionToken = randomBytes(32).toString("hex");
  const mcpHost = await startMcpHttp({
    token: sessionToken,
    handle: (message, info) => handleMcp(message, {
      client: info.client,
      tools: () => desk.capabilities().filter((tool) => tool.enabled && tool.runnable && tool.id !== "t3").map((tool) => ({
        name: mcpToolName(tool.id),
        description: `${tool.name}. ${tool.kind}.`,
        toolId: tool.id,
      })),
      call: (toolId, task) => desk.externalCall(toolId, task),
      phone: {
        connected: () => companion?.phone.connected() ?? false,
        call: (tool, args) => companion?.phone.callText(tool, args) ?? Promise.resolve('{"ok":false,"error":"phone_not_connected"}'),
      },
    }),
  });
  const sessionFile = path.join(dataDir, "mcp-session.json");
  writeFileSync(sessionFile, JSON.stringify({ port: mcpHost.port, token: sessionToken }), { mode: 0o600 });
  app.once("before-quit", () => {
    cleanupBeforeQuit({ desk, imagination, mcpHost, mcpSessionFile: sessionFile });
  });
  const cursorStops = new Map<string, AbortController>();
  beginCursorWatch = (id: string) => {
    if (!agentIdOk(id)) return;
    cursorStops.get(id)?.abort();
    const controller = new AbortController();
    cursorStops.set(id, controller);
    void (async () => {
      const key = await readCursorKey();
      if (!key || controller.signal.aborted) return;
      let lastNote = "";
      let lastAt = 0;
      try {
        await watchCursorAgent({
          key,
          id,
          signal: controller.signal,
          onUpdate: (watch) => {
            writeCursorSession(dataDir, { id: watch.agent.id, name: watch.agent.name, prUrl: watch.prUrl });
            sendToApp("cursor:progress", watch);
            const note = progressNote(watch);
            const now = Date.now();
            if (note !== lastNote && (watch.finished || now - lastAt > 2500)) {
              lastNote = note;
              lastAt = now;
              desk.note(note);
            }
          },
          onFinished: (watch) => {
            if (!Notification.isSupported()) return;
            const body = watch.prUrl ? `Pull request: ${watch.prUrl}` : `${watch.agent.name || "Cursor"} finished.`;
            const note = new Notification({ title: "Elevate OS", body: body.slice(0, 180) });
            note.on("click", () => {
              mainWindow?.show();
              mainWindow?.focus();
            });
            note.show();
          },
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        desk.note(redact(error instanceof Error ? error.message : "Cursor could not be watched.").slice(0, 300));
      } finally {
        if (cursorStops.get(id) === controller) cursorStops.delete(id);
      }
    })();
  };
  companion = new Companion({
    dataDir,
    staticDir: mobileDir(),
    version: runningVersion(),
    accountName,
    desk,
    tools: () => toolCatalog.list().filter((tool) => !tool.hidden).map((tool) => ({
      id: tool.id,
      name: tool.name,
      url: tool.url,
      icon: tool.icon,
      iconData: tool.iconData,
      desktopOnly: tool.desktopOnly === true,
    })),
    elevation: () => elevationService,
  });
  startHidden = !capture && startsHidden(process.argv, app.getLoginItemSettings().wasOpenedAtLogin === true);
  if (process.platform === "win32" && desk.getSettings().openAtLogin) {
    // Re-register once so an existing login item also starts hidden.
    app.setLoginItemSettings({ openAtLogin: true, args: [...LOGIN_ARGS] });
  }
  backupSyncClient = new BackupSyncClient({
    dataDir,
    hermesHome: () => desk.getSettings().hermesHome,
    version: runningVersion(),
    applyBotMeta: (fills) => desk.applySyncedBotMeta(fills),
    localBots: () => desk.getSettings().bots,
  });
  backupSyncClient.start();
  app.once("before-quit", () => backupSyncClient?.stop());
  seedPreviews();
  Menu.setApplicationMenu(null);
  const packaged = app.isPackaged;
  const portable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  updates = createUpdateController({
    version: runningVersion(),
    packaged,
    portable,
    readToken: async () => {
      const value = await readUpdateToken(process.env.GH_TOKEN);
      activeToken = value;
      return value;
    },
    writeToken: async (secret) => {
      await writeUpdateToken(secret);
      activeToken = secret;
    },
    feed: attachFeed((event) => updates?.apply(event), () => activeToken, () => { quitting = true; }),
    log: (line) => { if (line) console.info(line); },
  });
  updates.subscribe((view) => { sendToApp("updates:changed", view); });
  session.defaultSession.setSpellCheckerEnabled(desk.getSettings().spellCheck);
  const broadcastElevationAuth = (status: import("../shared/elevation").ElevationAuthStatus) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("elevation:auth-changed", status);
    }
  };
  elevationService = new ElevationService(
    dataDir,
    safeStorage.isEncryptionAvailable() ? electronCipher(safeStorage) : undefined,
    () => cleanElevationWorkspaceConfig(desk.getSettings().elevation),
    {
      pickFiles: async (defaultPath?: string) => {
        const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
        const start = defaultPath?.trim() || cleanDrivesSettings(desk.getSettings().drives).elevationDriveFolder || cleanElevationWorkspaceConfig(desk.getSettings().elevation).localWorkingFolder;
        const dialogOptions = {
          properties: ["openFile", "multiSelections"] as Array<"openFile" | "multiSelections">,
          defaultPath: start?.trim() || undefined,
        };
        const picked = parent
          ? await dialog.showOpenDialog(parent, dialogOptions)
          : await dialog.showOpenDialog(dialogOptions);
        return picked.filePaths.filter((file) => {
          try {
            rejectJDrive(file);
            return existsSync(file) && statSync(file).isFile();
          } catch {
            return false;
          }
        });
      },
      pickFinancialFiles: async (defaultPath?: string) => {
        const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
        const filters = [{ name: "Financial files", extensions: ["xlsx", "xls", "csv", "pdf", "png", "jpg", "jpeg", "webp"] }];
        const start = defaultPath?.trim() || cleanDrivesSettings(desk.getSettings().drives).elevationDriveFolder || cleanElevationWorkspaceConfig(desk.getSettings().elevation).localWorkingFolder;
        const dialogOptions = {
          properties: ["openFile", "multiSelections"] as Array<"openFile" | "multiSelections">,
          filters,
          defaultPath: start?.trim() || undefined,
        };
        const picked = parent
          ? await dialog.showOpenDialog(parent, dialogOptions)
          : await dialog.showOpenDialog(dialogOptions);
        return picked.filePaths.filter((file) => {
          try {
            rejectJDrive(file);
            return existsSync(file) && statSync(file).isFile();
          } catch {
            return false;
          }
        });
      },
      printHtmlToPdf: async (html, filePath) => {
        rejectJDrive(filePath);
        const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
        try {
          await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
          const pdf = await win.webContents.printToPDF({ printBackground: true });
          mkdirSync(path.dirname(filePath), { recursive: true });
          writeFileSync(filePath, pdf);
        } finally {
          win.destroy();
        }
      },
      readFile: async (filePath) => readFileSync(filePath),
      gdriveToken: preferredGdriveToken,
      elevationDriveFolder: () => cleanDrivesSettings(desk.getSettings().drives).elevationDriveFolder,
      gdriveSearch: async (query) => {
        const token = await preferredGdriveToken();
        if (!token) return [];
        return gdriveSearchFiles(token, query);
      },
      gdriveDownload: async (id) => {
        const token = await preferredGdriveToken();
        if (!token) return null;
        return gdriveDownloadFile(token, id);
      },
    },
    {
      deskBrain: () => desk.getSettings().brain || "claude",
      haloEngine: () => cleanElevationWorkspaceConfig(desk.getSettings().elevation).haloEngine,
      modelAvailability: () => loadCurrentModels(),
      runLocal: async ({ brain, prompt, onDelta, onThinking, onStep }) => desk.runHaloAdvisor({ brain, prompt, onDelta, onThinking, onStep }),
      hermesHome: () => desk.getSettings().hermesHome,
    },
    (status) => broadcastElevationAuth(status),
  );
  wireIpc();
  mainWindow = createMainWindow();
  nativeTheme.on("updated", () => {
    if (desk.getSettings().theme === "system") paintChrome();
  });
  if (packaged && updates) {
    const checker = updates;
    void checker.check();
    const timer = setInterval(() => { void checker.check(); }, checker.intervalMs);
    app.once("before-quit", () => clearInterval(timer));
  }
  mainWindow.on("focus", () => {
    if (!packaged || !updates) return;
    const now = Date.now();
    if (!shouldCheckUpdatesOnFocus(updates.view().phase, lastFocusUpdateCheckMs, now)) return;
    lastFocusUpdateCheckMs = now;
    void updates.check();
  });
  void companion?.boot();
  fillToolIcons();
  const trayPath = resolveTrayIconPath(process.resourcesPath, app.getAppPath());
  const icon = trayPath ? nativeImage.createFromPath(trayPath) : nativeImage.createEmpty();
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromDataURL(TRAY_FALLBACK_DATA_URL) : icon);
  tray.setToolTip("Elevate OS");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Elevate OS", click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: "Settings", click: () => showSettings() },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
  if (capture && appContents) void captureShots(appContents);
});

app.on("before-quit", () => {
  quitting = true;
  try {
    const liveDesk = desk as Desk | undefined;
    cleanupBeforeQuit({ desk: liveDesk, companion });
  } catch (error) {
    logMain(`before-quit ${error instanceof Error ? (error.stack || error.message) : String(error)}`);
  }
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

async function captureShots(contents: WebContents): Promise<void> {
  const out = process.env.HERMES_DESK_SHOTS || path.join(process.cwd(), "shots");
  mkdirSync(out, { recursive: true });
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01640") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText("button", "Limited partners");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("limited-partners.png");
      await clickText("button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await clickText("tr.elevation-click-row", "Acme HVAC Services");
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await clickText("button", "Contacts & Q&A");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "Collaborators");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("deal-collaborators.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01639") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      await contents.executeJavaScript(`(() => { window.location.hash = "#/settings?tab=elevation-hfc"; return window.location.hash; })()`);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await contents.executeJavaScript(`(() => {
        const heading = [...document.querySelectorAll("h2, h3")].find((item) => (item.textContent || "").trim() === "Workspace admin");
        if (heading) heading.scrollIntoView({ block: "start" });
        return Boolean(heading);
      })()`);
      await save("settings-workspace-admin.png");
      await contents.executeJavaScript(`(() => {
        const heading = [...document.querySelectorAll("h3")].find((item) => (item.textContent || "").trim() === "Security");
        if (heading) heading.scrollIntoView({ block: "start" });
        return Boolean(heading);
      })()`);
      await save("settings-security.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01638") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText("button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "Portals & NDAs");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("nda-prefill-mode.png");
      await clickText("button", "Buyers");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const button = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Create accountant link");
        if (button) button.click();
        return Boolean(button);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("deal-buyers.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01637") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await save("home-businesses.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Clients");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("client-groups.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Relationships");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("relationships.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Pipeline");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("pipeline-stages.png");
      await clickText("button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const node = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Contacts & Q&A" || (item.textContent || "").includes("Ownership"));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await clickText("button", "Ownership");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("deal-ownership.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01636") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Cited Facts");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("cited-facts.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Spreads");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("spreads.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr, button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const node = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Workbook & Halo");
        if (node) node.click();
        return Boolean(node);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 700));
      await contents.executeJavaScript(`(() => {
        const node = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Analysis");
        if (node) node.click();
        return Boolean(node);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("deal-analysis.png");
      await contents.executeJavaScript(`(() => {
        const node = [...document.querySelectorAll("button")].find((item) => (item.textContent || "").trim() === "Spread");
        if (node) node.click();
        return Boolean(node);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("deal-spread.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01635") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Data Room");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("data-room.png");
      await clickText("button", "Rename");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await save("data-room-rename.png");
      await clickText("button", "Cancel");
      await clickText("button", "Delete");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await save("data-room-delete-confirm.png");
      await clickText("button", "Cancel");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const buttons = [...document.querySelectorAll("button")].filter((item) => (item.textContent || "").trim() === "Remove");
        const target = buttons[0];
        if (target) { target.scrollIntoView({ block: "center" }); target.click(); }
        return Boolean(target);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await contents.executeJavaScript(`document.querySelector(".elevation-main, .elevation-workspace, main")?.scrollTo?.(0, 0); window.scrollTo(0, 0); document.querySelector('[aria-label="Confirm template title"]')?.scrollIntoView({ block: "center" });`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("templates-remove-confirm.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr, button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "Documents");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("deal-documents-manage.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01634") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Loan Board");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("loan-board.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Use of Funds");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("use-of-funds.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Review Queue");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("review-queue.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Credit Policy");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("credit-policy.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr, button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "Loans & Underwriting");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("los-calculator.png");
      await clickText(".elevation-view-toggle button", "Loan capacity");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("loan-capacity.png");
      await clickText(".elevation-view-toggle button", "Scenarios");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("scenarios-rate-sensitivity.png");
      await clickText(".elevation-view-toggle button", "Underwriting");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("underwriting.png");
      await clickText(".elevation-view-toggle button", "Preflight");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("preflight-partner-bank.png");
      await clickText(".elevation-view-toggle button", "Reports");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("reports-presets.png");
      await clickText(".elevation-view-toggle button", "Financial master");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("financial-master.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01632") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Knowledge");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-view-toggle button", "Industry Benchmarks");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("knowledge-industry.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save("forms-templates.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Approvals");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save("approvals.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Audit Log");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save("audit-log.png");
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr, button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("overview-intake.png");
      await clickText("button", "Portals & NDAs");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`document.querySelector(".elevation-envelope-tracker")?.scrollIntoView({ block: "center" })`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save("portals-ndas.png");
      await clickText("button", "Contacts & Q&A");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("button", "Client Questions");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save("client-questions.png");
      await clickText("button", "Workbook & Halo");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText(".elevation-web-workbook-rail button", "SDE Bridge");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await contents.executeJavaScript(`([...document.querySelectorAll("h3")].find((node) => (node.textContent || "").includes("Income statement")) || document.querySelector(".elevation-web-workbook-card"))?.scrollIntoView({ block: "start" })`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save("workbook-sde-source.png");
      await clickText(".elevation-web-workbook-rail button", "Real Estate");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await contents.executeJavaScript(`document.querySelector(".elevation-web-workbook-estate-row")?.scrollIntoView({ block: "center" })`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save("workbook-real-estate.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01631") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").trim() === ${JSON.stringify(text)} || (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button, .elevation-sidebar-nav button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText("tbody tr, button", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "Workbook & Halo");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("workbook-default.png");
      const showCard = () => contents.executeJavaScript(`document.querySelector(".elevation-web-workbook-card")?.scrollIntoView({ block: "start" })`);
      await showCard();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save("workbook-summary.png");
      const pages = [
        ["Cover", "workbook-cover.png"],
        ["SDE Bridge", "workbook-sde.png"],
        ["Balance Sheet", "workbook-balance.png"],
        ["Cash Flow", "workbook-cashflow.png"],
        ["Add-backs", "workbook-addbacks.png"],
        ["Assumptions", "workbook-assumptions.png"],
        ["Loan Request", "workbook-loan.png"],
        ["Debt Schedule", "workbook-debt.png"],
        ["Real Estate", "workbook-real-estate.png"],
        ["Month-by-Month", "workbook-monthly.png"],
      ] as const;
      for (const [label, file] of pages) {
        await clickText(".elevation-web-workbook-rail button", label);
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (label === "Cover") {
          await contents.executeJavaScript(`([...document.querySelectorAll("h3")].find((node) => (node.textContent || "").includes("Where these pages send")) || document.querySelector(".elevation-web-workbook-card"))?.scrollIntoView({ block: "start" })`);
        } else {
          await showCard();
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        await save(file);
      }
      await clickText(".elevation-web-workbook-rail button", "SDE Bridge");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText("button", "1,905,000");
      await contents.executeJavaScript(`new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (document.querySelector("[data-source-ready='true']") || Date.now() - started > 4000) resolve(true);
          else setTimeout(tick, 100);
        };
        tick();
      })`);
      await contents.executeJavaScript(`document.querySelector(".elevation-web-workbook-source-canvas")?.scrollIntoView({ block: "center" })`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("workbook-source.png");
      await clickText("button", "Close");
      await new Promise((resolve) => setTimeout(resolve, 300));
      await contents.executeJavaScript(`document.querySelector(".elevation-toolbar")?.scrollIntoView({ block: "center" })`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("workbook-import-toolbar.png");
      await clickText("button", "CIM Builder");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("workbook-cim-builder.png");
      await clickText("button", "Financial Workbook");
      await new Promise((resolve) => setTimeout(resolve, 500));
      desk.updateSettings({ theme: "light", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-web-workbook-rail button", "Consolidated Summary");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("workbook-summary-light.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01630") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      desk.updateSettings({ theme: "dark", themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1400));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText(".elevation-tabs button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("forms-templates.png");
      await clickText(".elevation-toolbar button", "Upload");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await contents.executeJavaScript(`document.querySelector(".elevation-template-upload")?.scrollIntoView({ block: "nearest" })`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save("forms-templates-upload.png");
      await clickText(".elevation-tabs button", "Knowledge");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("knowledge-sop.png");
      await clickText("button", "Industry Benchmarks");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("knowledge-industry.png");
      await clickText("button", "Resources Library");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save("resources.png");
      await clickText(".elevation-tabs button", "Data Room");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("dataroom.png");
      await contents.executeJavaScript(`(() => {
        const panel = document.querySelector(".elevation-panel");
        const scroller = panel?.closest(".elevation-main, .elevation-shell, main") || panel?.parentElement;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        const note = [...document.querySelectorAll("td")].find((item) => (item.textContent || "").includes("Unlinked intake note"));
        note?.scrollIntoView({ block: "center" });
        return Boolean(note);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("dataroom-unlinked.png");
      await clickText(".elevation-tabs button", "Audit Log");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save("audit-log.png");
      await clickText(".elevation-tabs button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`document.querySelector("[aria-label='Deal actions']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText("button", "Delete engagement");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await save("delete-confirmation.png");
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01625") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await save(`${theme}-nav-buttons.png`);
      await contents.executeJavaScript(`document.querySelector("[aria-label='Collapse sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${theme}-nav-buttons-rail-collapsed.png`);
      await contents.executeJavaScript(`document.querySelector("[aria-label='Expand sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await contents.executeJavaScript(`document.querySelector("[aria-label='Collapse Elevation sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${theme}-nav-buttons-elevation-collapsed.png`);
      await contents.executeJavaScript(`document.querySelector("[aria-label='Expand Elevation sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText(".elevation-tabs button", "Inbox");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-inbox-item", "client invitation");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`document.querySelector(".elevation-invitation-table")?.scrollIntoView({ block: "center" })`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-inbox-invitation-portal.png`);
      await contents.executeJavaScript(`document.querySelector("[aria-label='Back']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`${theme}-nav-back.png`);
      await clickText(".elevation-tabs button", "Clients");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await contents.executeJavaScript(`(() => {
        const input = document.querySelector("[aria-label='Search clients']");
        if (!(input instanceof HTMLInputElement)) return false;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "Acme");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${theme}-clients-search.png`);
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save(`${theme}-client-dashboard.png`);
      await contents.executeJavaScript(`(() => {
        const body = document.querySelector(".elevation-body");
        const activity = [...document.querySelectorAll("h3")].find((node) => (node.textContent || "").includes("Recent activity"));
        activity?.scrollIntoView({ block: "center" });
        return body ? body.scrollTop : -1;
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-client-dashboard-activity.png`);
      await contents.executeJavaScript(`(() => {
        const body = document.querySelector(".elevation-body");
        if (body) body.scrollTop = 640;
        body?.dispatchEvent(new Event("scroll", { bubbles: true }));
        return body ? body.scrollTop : -1;
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${theme}-back-to-top.png`);
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01626") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1200);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 900));
      const save = async (name: string) => {
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await save(`01-command-center-${theme}.png`);
      await clickText(".elevation-command-head .text-btn", "Elevation Google Drive");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save(`02-drive-picker-${theme}.png`);
      await clickText(".elevation-drive-file-row", "Example Appraisal Review.pdf");
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`02b-drive-picker-selected-${theme}.png`);
      await clickText(".elevation-drive-picker .text-btn", "Use selected files");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`03-destination-confirm-${theme}.png`);
      await clickText(".elevation-destination-confirm .text-btn", "Confirm destination");
      await new Promise((resolve) => setTimeout(resolve, 2200));
      await save(`04-appraisal-halo-${theme}.png`);
      await clickText(".elevation-home-reset", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-command-head .text-btn", "Elevation Google Drive");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-drive-file-row", "Example Appraisal Review.pdf");
      await clickText(".elevation-drive-file-row", "Example_PL_2024.pdf");
      await clickText(".elevation-drive-picker .text-btn", "Use selected files");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-destination-confirm .text-btn", "Confirm destination");
      await new Promise((resolve) => setTimeout(resolve, 2800));
      await save(`04b-mixed-import-reviews-${theme}.png`);
      await clickText(".elevation-home-reset", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-command-head .text-btn", "Import from C:\\");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save(`05-local-import-destination-${theme}.png`);
      await clickText(".elevation-destination-confirm .text-btn", "Confirm destination");
      await new Promise((resolve) => setTimeout(resolve, 1600));
      await save(`06-local-pl-halo-${theme}.png`);
      await clickText(".elevation-home-reset", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-sidebar-nav button", "Workbook");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save(`07-workbook-chooser-${theme}.png`);
      await clickText(".elevation-table .text-btn", "Open Workbook & CIM");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save(`08-workbook-${theme}.png`);
    } catch (error) {
      console.error(error);
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01621") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await save(`${theme}-workspace-home-rail.png`);
      await contents.executeJavaScript(`(() => {
        document.querySelector("[aria-label='Collapse sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        document.querySelector("[aria-label='Collapse Elevation sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${theme}-workspace-home-rail-collapsed.png`);
      await contents.executeJavaScript(`(() => {
        document.querySelector("[aria-label='Expand sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        document.querySelector("[aria-label='Expand Elevation sidebar']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText(".elevation-tabs button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText("[aria-label='Deal actions']", "•••");
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-deal-hubs-menu.png`);
      await clickText("[aria-label='Deal actions']", "•••");
      await clickText(".elevation-home-reset", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 600));
      await clickText(".elevation-tabs button", "Inbox");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await save(`${theme}-inbox-client-questions.png`);
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01620") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await save(`${theme}-elevation-top-tabs.png`);
      await clickText(".elevation-tabs button", "Knowledge");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const input = document.querySelector("[aria-label='Search SOP 50 10 8.1']");
        if (input) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          setter?.call(input, "eligibility");
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`${theme}-knowledge-sop.png`);
      await clickText(".elevation-view-toggle button", "Industry Benchmarks");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`${theme}-knowledge-industry.png`);
      await clickText(".elevation-tabs button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save(`${theme}-forms-templates.png`);
      await clickText(".elevation-tabs button", "Engagements");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-subtabs button", "Portals & NDAs");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const tracker = document.querySelector(".elevation-envelope-tracker");
        if (tracker) tracker.scrollIntoView({ block: "center" });
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-portals-ndas.png`);
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01618") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-subtabs button", "Portals & NDAs");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const section = document.querySelector(".elevation-client-link");
        if (section) section.scrollIntoView({ block: "start" });
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-portal-send-actions.png`);
      await clickText(".elevation-client-link .text-btn", "Send portal link");
      await new Promise((resolve) => setTimeout(resolve, 250));
      await save(`${theme}-portal-sending.png`);
      await new Promise((resolve) => setTimeout(resolve, 1400));
      await save(`${theme}-portal-sent.png`);
      await clickText("button", "← Back");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-tabs button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-row-actions .text-btn", "Request from client");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = 0; })()`);
      await clickText(".elevation-dialog .text-btn", "Create & Send Email");
      await new Promise((resolve) => setTimeout(resolve, 250));
      await save(`${theme}-request-sending.png`);
      await new Promise((resolve) => setTimeout(resolve, 1400));
      await save(`${theme}-request-sent.png`);
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01617") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await clickText("tbody tr", "Acme HVAC");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-subtabs button", "Portals & NDAs");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await contents.executeJavaScript(`(() => {
        const section = document.querySelector(".elevation-client-link");
        if (section) section.scrollIntoView({ block: "start" });
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${theme}-portal-send-actions.png`);
      await clickText(".elevation-client-link .text-btn", "Send portal link");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`${theme}-portal-sent.png`);
      await clickText("button", "← Back");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await clickText(".elevation-tabs button", "Forms & Templates");
      await new Promise((resolve) => setTimeout(resolve, 800));
      await clickText(".elevation-row-actions .text-btn", "Request from client");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = 0; })()`);
      await save(`${theme}-request-from-client.png`);
    } catch (error) {
      writeFileSync(path.join(out, "capture-error.txt"), error instanceof Error ? (error.stack || error.message) : String(error));
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01616") {
    try {
      if (mainWindow) {
        mainWindow.setSize(1440, 1100);
        mainWindow.center();
      }
      if (contents.isLoading()) {
        await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      }
      const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
      desk.updateSettings({ theme, themeColors: "cortana", backdrop: "solid", elevationWorkspaceEnabled: true, accent: "#116dd2" });
      broadcastSettings();
      paintChrome();
      await contents.reload();
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const save = async (name: string) => {
        await new Promise((resolve) => setTimeout(resolve, 350));
        await contents.capturePage();
        writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
      };
      const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
        if (node) node.click();
        return Boolean(node);
      })()`);
      const waitFor = async (selector: string, timeoutMs = 12000) => {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
          const found = await contents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
          if (found) return true;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return false;
      };
      const waitForText = async (selector: string, text: string, timeoutMs = 12000) => {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
          const found = await contents.executeJavaScript(`(() => [...document.querySelectorAll(${JSON.stringify(selector)})].some((node) => (node.textContent || "").includes(${JSON.stringify(text)})))()`);
          if (found) return true;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return false;
      };
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await clickText("button", "New Deal with Halo");
      await waitFor(".elevation-deal-builder");
      await clickText("button", "Choose files");
      await waitFor(".elevation-builder-files li");
      await contents.executeJavaScript(`(() => {
        const select = document.querySelector(".elevation-deal-builder select");
        if (select instanceof HTMLSelectElement) {
          select.value = "sell_side";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const area = document.querySelector(".elevation-deal-builder textarea");
        if (area instanceof HTMLTextAreaElement) {
          area.focus();
          area.select();
        }
      })()`);
      contents.insertText("Create a sell-side engagement for Harborlight Manufacturing LLC.");
      const instructed = await (async () => {
        const started = Date.now();
        while (Date.now() - started < 4000) {
          const value = String(await contents.executeJavaScript(`document.querySelector(".elevation-deal-builder textarea")?.value || ""`));
          if (value.includes("Harborlight Manufacturing LLC")) return true;
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        return false;
      })();
      if (!instructed) throw new Error("Deal builder instructions did not stick.");
      if (!await waitFor(".elevation-deal-builder")) throw new Error("Deal builder closed before the screenshot.");
      await save(`deal-builder-${theme}.png`);
      await clickText("button", "Build engagement");
      const built = await waitFor(".elevation-build-summary", 20000);
      if (!built) {
        const failed = await contents.executeJavaScript(`(() => ({
          error: document.querySelector(".elevation-builder-error")?.textContent || "",
          thinking: document.querySelector("[data-testid='halo-thinking']")?.textContent || "",
          modal: document.querySelector(".elevation-deal-builder")?.innerText?.slice(0, 1800) || "",
        }))()`);
        await save(`deal-builder-failed-${theme}.png`);
        throw new Error(`Deal builder summary did not appear. ${JSON.stringify(failed)}`);
      }
      await contents.executeJavaScript(`(() => {
        const modal = document.querySelector(".elevation-deal-builder");
        const summary = document.querySelector(".elevation-build-summary");
        if (modal instanceof HTMLElement && summary instanceof HTMLElement) {
          modal.scrollTop = Math.max(0, summary.offsetTop - 16);
        }
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await save(`deal-builder-summary-${theme}.png`);
      await clickText(".elevation-deal-builder button", "Close");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText(".elevation-tabs button", "Engagements");
      if (!await waitForText(".elevation-engagements h3, .elevation-panel h3", "Active engagements")) {
        throw new Error("Engagements list did not open.");
      }
      await clickText(".elevation-row-actions .text-btn", "Archive");
      if (!await waitForText("body", "Harborlight Manufacturing LLC archived")) throw new Error("Archive did not finish.");
      await clickText(".elevation-view-toggle button", "Archived");
      if (!await waitForText(".elevation-panel h3", "Archived engagements")) {
        throw new Error("Archived engagements view did not open.");
      }
      await save(`engagements-archived-${theme}.png`);
      const archivedName = String(await contents.executeJavaScript(`(() => document.querySelector(".elevation-table tbody tr td")?.textContent || "")()`) ?? "").trim();
      await clickText(".elevation-row-actions .text-btn.danger", "Delete");
      if (!await waitFor("input[aria-label='Type the exact engagement name']")) {
        throw new Error("Delete confirmation did not open.");
      }
      await contents.executeJavaScript(`(() => {
        const input = document.querySelector("input[aria-label='Type the exact engagement name']");
        if (input instanceof HTMLInputElement) {
          input.focus();
          input.select();
        }
      })()`);
      contents.insertText(archivedName);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await save(`engagement-delete-${theme}.png`);
    } catch (error) {
      logMain(`v01616 capture ${error instanceof Error ? (error.stack || error.message) : String(error)}`);
      process.exitCode = 1;
    }
    quitting = true;
    app.exit(typeof process.exitCode === "number" ? process.exitCode : 0);
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "appearance") {
    if (mainWindow) {
      mainWindow.setSize(1440, 1100);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    const save = async (name: string) => { writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG()); };
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    desk.updateSettings({ lastProfile: "my-bot", theme: "light", themeColors: "editorial", backdrop: "solid" });
    broadcastSettings();
    paintChrome();
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await wait(1200);
    await save("desktop_editorial_light.png");
    desk.updateSettings({ theme: "dark", themeColors: "editorial", backdrop: "solid" });
    broadcastSettings();
    paintChrome();
    await wait(800);
    await save("desktop_editorial_dark.png");
    desk.updateSettings({ theme: "dark", themeColors: "editorial", backdrop: "dusk" });
    broadcastSettings();
    paintChrome();
    await wait(800);
    await save("desktop_dusk_backdrop.png");
    await contents.executeJavaScript("location.hash = '#/settings'");
    await wait(800);
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Background Custom Photo']")?.scrollIntoView({ block: "nearest" });
    })()`);
    await wait(400);
    await save("settings_appearance.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01614") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
    const prefix = theme === "light" ? "light" : "dark";
    const shotSet = process.env.HERMES_DESK_SHOT_SET === "status" ? "status" : "signin";
    if (shotSet === "signin") {
      await contents.executeJavaScript(`(() => {
        const style = document.createElement("style");
        style.textContent = ".stamp { opacity: 1 !important; }";
        document.head.appendChild(style);
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await save(`${prefix}-chat-timestamps.png`);
      await clickText("[role='tab'], .info button, .tabs button, .pane-label", "Library");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await clickText("button, .library-item, a, .file-row", "Desk snapshot");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await save(`${prefix}-page-stat-hint.png`);
      await contents.executeJavaScript(`document.querySelector(".page-split .text-btn, .page-toolbar .text-btn")?.click()`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await contents.executeJavaScript(`(() => {
        const row = [...document.querySelectorAll(".bot-row")].find((item) => (item.textContent || "").includes("Space"));
        row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 160 }));
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await clickText("button", "Clear chat");
      await new Promise((resolve) => setTimeout(resolve, 300));
      await save(`${prefix}-delete-button.png`);
      await contents.executeJavaScript(`document.querySelector(".clear-actions .text-btn")?.click()`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await contents.executeJavaScript("location.hash = '#/settings'");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await clickText("nav button", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await contents.executeJavaScript(`(() => {
        const key = document.querySelector('[aria-label="Supabase anon key"]');
        if (key instanceof HTMLInputElement) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
          setter?.call(key, "");
          key.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const form = document.querySelector(".elevation-signin-form");
        if (form instanceof HTMLFormElement) form.requestSubmit();
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await contents.executeJavaScript(`(() => {
        const banner = document.querySelector(".elevation-signin-banner");
        if (banner instanceof HTMLElement) banner.scrollIntoView({ block: "center" });
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await save(`${prefix}-elevation-signin-banner.png`);
    } else {
      await clickText(".workspace-row", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 900));
      await save(`${prefix}-status-dots.png`);
      await contents.executeJavaScript("location.hash = '#/settings'");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await clickText("nav button", "Elevation HFC");
      await new Promise((resolve) => setTimeout(resolve, 700));
      await save(`${prefix}-status-pills.png`);
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01613") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
    const prefix = theme === "light" ? "light" : "dark";
    await contents.executeJavaScript(`localStorage.removeItem("elevate-os.ask-halo.position")`);
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await clickText("tbody tr", "Acme HVAC");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await contents.executeJavaScript(`document.querySelector("[aria-label='Ask Halo']")?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await save(`${prefix}-ask-halo-default.png`);
    await contents.executeJavaScript(`(() => {
      const drawer = document.querySelector(".elevation-ask-halo-drawer");
      const head = document.querySelector(".elevation-ask-halo-head");
      if (!(drawer instanceof HTMLElement) || !(head instanceof HTMLElement)) return false;
      const rect = head.getBoundingClientRect();
      const startX = rect.left + 48;
      const startY = rect.top + 18;
      const pointer = (type, x, y, target) => {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
      };
      pointer("pointerdown", startX, startY, head);
      pointer("pointermove", 220, 96, window);
      pointer("pointerup", 220, 96, window);
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save(`${prefix}-ask-halo-dragged.png`);
    await contents.executeJavaScript(`(() => {
      const minimize = [...document.querySelectorAll(".elevation-ask-halo-head button")].find((button) => (button.textContent || "").includes("Minimize"));
      minimize?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await save(`${prefix}-ask-halo-minimized.png`);
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01612") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    const theme = process.env.HERMES_DESK_HALO_SHOT_THEME === "light" ? "light" : "dark";
    const prefix = theme === "light" ? "light" : "dark";
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await clickText("tbody tr", "Acme HVAC");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await contents.executeJavaScript(`document.querySelector("[aria-label='Ask Halo']")?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const note = process.env.HERMES_DESK_HALO_NOTE || "";
    const sheet = process.env.HERMES_DESK_HALO_SHEET || "";
    await contents.executeJavaScript(`(async () => {
      const paths = ${JSON.stringify([note, sheet].filter(Boolean))};
      if (paths.length && window.hermesDesk.acceptLocalFiles) {
        const accepted = await window.hermesDesk.acceptLocalFiles(paths);
        const drawer = document.querySelector(".elevation-ask-halo-drawer");
        if (drawer && accepted.files?.length) {
          const drop = document.querySelector(".elevation-ask-halo-compose");
          drop?.dispatchEvent(new Event("drop-seed"));
        }
        window.__haloAccepted = accepted;
      }
    })()`);
    // Drive the attach path the same way a drop does: accept the files, then show chips.
    await contents.executeJavaScript(`(async () => {
      const paths = ${JSON.stringify([note, sheet].filter(Boolean))};
      const accepted = paths.length && window.hermesDesk.acceptLocalFiles
        ? await window.hermesDesk.acceptLocalFiles(paths)
        : { files: [] };
      const input = document.querySelector("[aria-label='Attach a file']");
      void input;
      const chips = document.querySelector(".elevation-ask-halo-attached");
      if (!chips && accepted.files?.length) {
        // Fall through: the paperclip picker is native, so seed chips by dropping File objects with paths.
      }
      const drawer = document.querySelector(".elevation-ask-halo-drawer");
      if (drawer) {
        const dt = new DataTransfer();
        for (const file of accepted.files || []) {
          dt.items.add(new File(["FAKE"], file.name, { type: "text/plain" }));
        }
        drawer.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save(`${prefix}-ask-halo-drop.png`);
    await contents.executeJavaScript(`(async () => {
      const paths = ${JSON.stringify([note, sheet].filter(Boolean))};
      if (!paths.length || !window.hermesDesk.acceptLocalFiles) return;
      const accepted = await window.hermesDesk.acceptLocalFiles(paths);
      const drawer = document.querySelector(".elevation-ask-halo-drawer");
      drawer?.dispatchEvent(new DragEvent("dragleave", { bubbles: true, cancelable: true }));
      const attach = document.querySelector("[aria-label='Attach a file']");
      void attach;
      // Put the accepted files on the compose chips by synthesizing a drop the drawer can read.
      if (drawer && accepted.files?.length) {
        const dt = new DataTransfer();
        for (const file of accepted.files) {
          const blob = new File(["FAKE example attachment"], file.name, { type: "text/plain" });
          Object.defineProperty(blob, "path", { value: file.path });
          dt.items.add(blob);
        }
        drawer.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await save(`${prefix}-ask-halo-attached.png`);
    await contents.executeJavaScript(`(() => {
      const input = document.querySelector("[aria-label='Message Halo']");
      if (input instanceof HTMLInputElement) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "Summarize the attached example files");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      document.querySelector(".elevation-ask-halo-compose button[type='submit']")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      const toggle = document.querySelector(".halo-thinking-toggle");
      if (toggle && toggle.getAttribute("aria-expanded") !== "true") toggle.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await save(`${prefix}-ask-halo-thinking-expanded.png`);
    await new Promise((resolve) => setTimeout(resolve, 4500));
    await contents.executeJavaScript(`(() => {
      const toggles = [...document.querySelectorAll(".halo-thinking-toggle")];
      const last = toggles.at(-1);
      if (last && last.getAttribute("aria-expanded") === "true") last.click();
      last?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await save(`${prefix}-ask-halo-thinking-collapsed.png`);
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01611") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await clickText("tbody tr", "Acme HVAC");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await clickText(".elevation-subtabs button", "Portals & NDAs");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      const section = document.querySelector(".elevation-client-link");
      if (section) section.scrollIntoView({ block: "start" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const shot = process.env.HERMES_DESK_CLIENT_LINK_SHOT || "01-client-link-none.png";
    await save(shot);
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v01610") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".orch-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`document.querySelector(".calendar-rail-widget")?.scrollIntoView({ block: "start" })`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save(process.env.HERMES_DESK_CALENDAR_DEMO_FAIL === "1" ? "03-calendar-google-failure.png" : "01-calendar-both-sources.png");
    if (process.env.HERMES_DESK_CALENDAR_DEMO_FAIL !== "1") {
      await clickText(".calendar-source-toggle", "Calendars");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save("02-calendar-source-chooser.png");
    }
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0169") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".orch-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("01-main-window.png");
    await save("02-assistant-chat.png");
    await contents.executeJavaScript(`location.hash = "#/settings"`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("03-settings.png");
    await contents.executeJavaScript(`location.hash = ""`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await save("04-workspace.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0168") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await clickText(".elevation-tabs button", "Forms & Templates");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await save("01-forms-and-templates.png");
    await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = body.scrollHeight; })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save("06-forms-scrolled-last-row.png");
    await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = 0; })()`);
    await clickText(".elevation-row-actions .text-btn", "Add to deal");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = 0; })()`);
    await save("02-add-to-deal-dialog.png");
    await clickText(".elevation-dialog .text-btn", "Cancel");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await clickText(".elevation-row-actions .text-btn", "Request from client");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => { const body = document.querySelector(".elevation-body"); if (body) body.scrollTop = 0; })()`);
    await save("03-request-from-client-dialog.png");
    await clickText(".elevation-dialog .text-btn", "Cancel");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await clickText(".elevation-tabs button", "Engagements");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await clickText("tbody tr", "Acme HVAC");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await clickText(".elevation-subtabs button", "Checklist");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("09-request-received.png");
    await clickText(".elevation-subtabs button", "Deal Package");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await save("04-deal-package-bizbuysell.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0168-missing") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await clickText(".elevation-tabs button", "Forms & Templates");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await save("05-forms-missing-library-items.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0167") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    await contents.executeJavaScript(`(() => {
      if (window.__hermesUpdateRail) {
        window.__hermesUpdateRail({
          phase: "ready",
          current: "0.16.6",
          latest: "0.16.7",
          percent: 100,
          notes: "Halo rail update icon",
          detail: "Ready. Restart when you want the new version.",
          tokenSaved: true,
          packaged: true,
          portable: false,
        });
      }
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("01-bottom-left-halo-update-icon.png");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await save("01-bottom-left-halo-update-icon-spun.png");
    await contents.executeJavaScript(`location.hash = "#/settings?tab=drives"`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("settings-drives.png");
    await contents.executeJavaScript(`location.hash = "#/settings?tab=elevation-hfc"`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("settings-elevation-hfc.png");
    await contents.executeJavaScript(`(() => {
      const body = document.querySelector(".settings-body");
      const row = [...document.querySelectorAll("strong")].find((node) => (node.textContent || "").trim() === "Cloud drive");
      row?.scrollIntoView({ block: "center" });
      if (body && row) body.scrollTop = Math.max(0, body.scrollTop);
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save("settings-elevation-hfc-drive.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0166") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    await contents.executeJavaScript(`(() => {
      if (window.__hermesUpdateRail) {
        window.__hermesUpdateRail({
          phase: "ready",
          current: "0.16.5",
          latest: "0.16.6",
          percent: 100,
          notes: "Halo rail update icon",
          detail: "Ready. Restart when you want the new version.",
          tokenSaved: true,
          packaged: true,
          portable: false,
        });
      }
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("01-bottom-left-halo-update-icon.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0163") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickAria = (label: string) => contents.executeJavaScript(`(() => {
      const node = [...document.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === ${JSON.stringify(label)});
      if (node) node.click();
      return Boolean(node);
    })()`);
    await contents.executeJavaScript(`window.__hermesCapture && window.__hermesCapture("calendar-rail")`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await contents.executeJavaScript(`(() => {
      if (window.__hermesUpdateRail) {
        window.__hermesUpdateRail({
          phase: "ready",
          current: "0.16.2",
          latest: "0.16.3",
          percent: 100,
          notes: "Rail update badge demo",
          detail: "Ready. Restart when you want the new version.",
          tokenSaved: true,
          packaged: true,
          portable: false,
        });
      }
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("01-calendar-rail-day-week-month.png");
    await save("02-bottom-left-connected-apps-and-update-badge.png");
    await clickAria("Connected Apps");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("03-connected-apps-settings-open.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0162") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("01-elevation-signed-in-animated-halo.png");
    await clickText(".elevation-ask-halo-fab", "Ask Halo");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("02-elevation-ask-halo-open-animated.png");
    await clickText(".elevation-ask-halo-head .icon-btn", "Close");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await clickText(".orch-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await clickText(".rail-item-btn", "Lender follow-up");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await save("03-right-rail-detail-drilldown-source.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "v0161") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await clickText("nav button", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const form = document.querySelector(".elevation-signin-form");
      if (!(form instanceof HTMLElement)) return false;
      form.insertAdjacentHTML("beforeend", '<div class="elevation-mfa-panel"><p class="meta">Two-factor authentication is required for advisor@elevationhfc.com.</p><label class="field"><span>6-digit authenticator code</span><input aria-label="MFA code" value="123456" /></label><button class="text-btn primary" type="button">Verify 2FA code</button></div><p class="elevation-signin-banner" role="alert">Enter your authenticator code.</p>');
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save("01-elevation-settings-2fa.png");
    await contents.executeJavaScript("location.hash = ''");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await clickText(".orch-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await clickText(".rail-item-btn", "Lender follow-up");
    await new Promise((resolve) => setTimeout(resolve, 450));
    await save("02-mybot-resizable-right-rail-popup.png");
    await clickText(".detail-modal .text-btn.primary", "Close");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await clickText(".elevation-ask-halo-fab", "Ask Halo");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await save("03-elevation-floating-ask-halo.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "elevation") {
    if (mainWindow) {
      mainWindow.setSize(1440, 900);
      mainWindow.center();
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    const clickText = (selector: string, text: string) => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = nodes.find((item) => (item.textContent || "").includes(${JSON.stringify(text)}));
      if (node) node.click();
      return Boolean(node);
    })()`);
    await save("01-mybot-rail-with-workspaces.png");
    await clickText(".workspace-row", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("02-elevation-command-center.png");
    await clickText(".elevation-tabs button", "Inbox");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await save("02b-elevation-inbox.png");
    await clickText(".elevation-tabs button", "Command Center");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await clickText("tbody tr", "Acme HVAC");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await clickText(".elevation-subtabs button", "Workbook & CIM");
    await new Promise((resolve) => setTimeout(resolve, 900));
    await save("03-elevation-deal-room-workbook.png");
    await clickText(".elevation-subtabs button", "Halo AI");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await clickText(".elevation-halo-chip", "SDE & Adjusted EBITDA Review");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await save("04-elevation-halo-copilot.png");
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await clickText("nav button", "Elevation HFC");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await contents.executeJavaScript(`(() => {
      document.documentElement.style.zoom = "0.78";
      const area = document.querySelector(".settings-body");
      if (area instanceof HTMLElement) area.scrollTop = 0;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 450));
    await save("05-elevation-settings.png");
    await contents.executeJavaScript("document.documentElement.style.zoom = ''");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "0154") {
    // The data folder is seeded by the capture runner (a Hermes chat, other bots' chats, one bad-looking Activity row).
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const save = async (name: string) => { writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG()); };
    const click = (selector: string, text = "") => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = ${JSON.stringify(text)} ? nodes.find((item) => (item.textContent || "").trim().includes(${JSON.stringify(text)})) : nodes[0];
      if (node) node.click();
      return Boolean(node);
    })()`);
    await click(".bot-row", "Hermes");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await save(process.env.HERMES_DESK_FILE === "claude" ? "hermes-0154-claude-selected.png" : process.env.HERMES_DESK_FILE === "live" ? "hermes-0155-live.png" : "hermes-0154-chat.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "094") {
    desk.saveRoutine("my-bot", {
      name: "Standup",
      match: "standup",
      prompt: "List today's work. Sample routine on this test VM.",
    });
    try {
      desk.saveVault("Sample login", "sample-value-not-shown");
    } catch {
      // The shot shows the real protection line when this computer cannot encrypt.
    }
    saveMessages(dataDir, "my-bot", [
      {
        id: "vault-ask",
        role: "assistant",
        text: "Enter the value for Sample login. It is not shown in the chat.",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        secretForm: { name: "Sample login", state: "open" },
      },
    ]);
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Vault entry']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "vault-form.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Event routines']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "routines.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").trim() === "Vault");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(path.join(out, "vault.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").includes("Connectors"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Channels']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "channels.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "093") {
    const home = process.env.HERMES_HOME;
    if (home) {
      const dir = path.join(home, "profiles", "research");
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "SOUL.md"), "Sample persona on this test VM.\n");
      writeFileSync(path.join(dir, "config.yaml"), "model:\n  provider: nous\nterminal:\n  backend: docker\n");
    }
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").includes("Computer"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await contents.executeJavaScript(`(() => {
      const select = document.querySelector("[aria-label='Bot computer']");
      if (!select) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setter?.call(select, "research");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 800));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Computer screen']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "screen.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = document.querySelector("[aria-label='Voice conversation']");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 800));
    writeFileSync(path.join(out, "voice.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "092") {
    const group = desk.addGroup("Morning", ["my-bot"]);
    saveMessages(dataDir, `group-${group.id}`, [
      {
        id: "user-1",
        role: "user",
        text: "Who is in? Sample message on this test VM.",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
      },
      {
        id: "reply-1",
        role: "assistant",
        text: "Sample reply. No model was called for this capture.",
        createdAt: new Date().toISOString(),
        parentId: "user-1",
        attachments: [],
        reactions: [],
        model: "Elevate OS",
      },
    ]);
    recordUsage(dataDir, {
      at: new Date().toISOString(),
      slug: "my-bot",
      provider: "hermes",
      model: "hermes",
      requests: 1,
      inputTokens: null,
      outputTokens: null,
    });
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === "Morning");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(path.join(out, "group.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").includes("Usage"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Usage breakdown']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "usage.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "091") {
    desk.addSharedMemory("The office is closed Friday. Sample fact on this test VM.");
    desk.addMemory("my-bot", "memory", "Sample note for Elevate OS only.");
    desk.writePage("my-bot", "Weekly note", "The build is green.\n\nSample page on this test VM.");
    desk.saveOutput("my-bot", "notes.txt", "Sample file written by Elevate OS.");
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      const toggle = document.querySelector("[aria-label='Toggle details pane']");
      if (toggle && toggle.getAttribute("aria-pressed") !== "true") toggle.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === "Library");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(path.join(out, "library.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript(`(() => {
      const button = document.querySelector("[aria-label='Open page Weekly note']");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(path.join(out, "page.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").includes("Memory"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Shared memory']")?.scrollIntoView({ block: "start" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "shared-memory.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "090") {
    saveMessages(dataDir, "my-bot", [
      {
        id: "user-1",
        role: "user",
        text: "Send an email to ada@example.com subject Lunch saying I will be late.",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
      },
      {
        id: "draft-1",
        role: "assistant",
        text: "Review this draft before it is sent.",
        createdAt: new Date().toISOString(),
        parentId: "user-1",
        attachments: [],
        reactions: [],
        draft: {
          channel: "mail",
          recipients: "ada@example.com",
          subject: "Lunch",
          body: "I will be late.",
          state: "pending",
        },
      },
      {
        id: "ask-1",
        role: "assistant",
        text: "Add a README · FINISHED\nRepo: https://github.com/acme/app\nBranch: cursor/add-readme\nPull request: https://github.com/acme/app/pull/12\n\nSample data on this test VM.",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        question: {
          prompt: "Which agent should I watch?",
          options: ["watch bc_abc123"],
          picked: "",
        },
      },
      {
        id: "work-1",
        role: "status",
        text: "Cursor is working. Add a README",
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
        notice: true,
      },
    ]);
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await contents.executeJavaScript(`(() => {
      const card = document.querySelector("[aria-label='Outgoing draft']");
      card?.scrollIntoView({ block: "start" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "draft-question.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Which agent should I watch?']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "question.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("nav button")].find((node) => (node.textContent || "").includes("Connectors"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Cursor']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "cursor-connector.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "083") {
    saveMessages(dataDir, "my-bot", [{
      id: "note-1",
      role: "assistant",
      text: "The notes are ready.",
      createdAt: new Date().toISOString(),
      parentId: null,
      attachments: [],
      reactions: [],
    }]);
    desk.markAllRead();
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    await contents.executeJavaScript(`(() => {
      const button = document.querySelector("[aria-label='Notifications']");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "header-cleared.png"), (await contents.capturePage()).toPNG());
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Notifications button icon']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    writeFileSync(path.join(out, "icon-picker.png"), (await contents.capturePage()).toPNG());
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "082") {
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll(".pin-open")].find((node) => (node.textContent || "").includes("Cursor"));
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    await save("cursor-agents-shell.png");
    const cursorView = shownTool();
    if (cursorView) {
      writeFileSync(path.join(out, "cursor-agents-view.png"), (await cursorView.view.webContents.capturePage()).toPNG());
      writeFileSync(path.join(out, "cursor-agents-meta.json"), JSON.stringify(cursorView.bounds));
    }
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === "Tools");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await contents.executeJavaScript(`(() => {
      const node = document.querySelector("[aria-label='Sign in to Claude']");
      node?.closest(".set-row")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save("settings-signin.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "theme") {
    desk.updateSettings({ lastProfile: "my-bot", theme: "dark", themeColors: "mybot" });
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => { writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG()); };
    const click = (selector: string, text = "") => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = ${JSON.stringify(text)} ? nodes.find((item) => (item.textContent || "").trim().includes(${JSON.stringify(text)})) : nodes[0];
      if (node) node.click();
      return Boolean(node);
    })()`);
    await click(".orch-row, .bot-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 600));
    await save("chat-mybot-dark.png");
    desk.updateSettings({ theme: "light", themeColors: "mybot" });
    broadcastSettings();
    paintChrome();
    await new Promise((resolve) => setTimeout(resolve, 800));
    await save("chat-mybot-light.png");
    desk.updateSettings({ theme: "dark", themeColors: "mybot" });
    broadcastSettings();
    paintChrome();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await click("button[aria-label='Model']");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await save("brain-picker-mybot.png");
    await click("button[aria-label='Model']");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Theme colors']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save("settings-appearance-mybot.png");
    await click("button[aria-label='Theme colors Laptop']");
    await new Promise((resolve) => setTimeout(resolve, 700));
    await contents.executeJavaScript("location.hash = ''");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await save("chat-laptop.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "create-bot") {
    // Drives the real chat on this test VM: types the request, sends it, and Elevate OS creates the bot.
    saveMessages(dataDir, "my-bot", []);
    desk.updateSettings({ lastProfile: "my-bot" });
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => { writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG()); };
    const click = (selector: string, text = "") => contents.executeJavaScript(`(() => {
      const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const node = ${JSON.stringify(text)} ? nodes.find((item) => (item.textContent || "").trim().includes(${JSON.stringify(text)})) : nodes[0];
      if (node) node.click();
      return Boolean(node);
    })()`);
    const request = process.env.HERMES_DESK_CREATE_TEXT
      || "Create a new bot named Scout. Title: Research helper. Rules: cite every source; keep answers under 200 words. Skills: web-research: search the web and summarize the top 3 results; daily-brief: list what changed since yesterday";
    await click(".bot-row", "Elevate OS");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const box = document.querySelector("textarea[aria-label='Message']");
      if (!box) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(box, ${JSON.stringify(request)});
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await click("button[aria-label='Send']");
    await new Promise((resolve) => setTimeout(resolve, 3500));
    await contents.executeJavaScript(`(() => {
      document.querySelector(".bot-card")?.scrollIntoView({ block: "end" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save("chat.png");
    await click(".bot-card button");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await save("new-bot-chat.png");
    await click(".info button", "Skills");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await save("new-bot-skills.png");
    const settingsShot = async (name: string) => {
      await click("button[aria-label='Bot settings']");
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await save(`${name}-settings.png`);
      await contents.executeJavaScript(`(() => {
        const dialog = document.querySelector("[aria-label='Edit bot']");
        for (const node of [dialog, ...(dialog ? dialog.querySelectorAll("*") : [])]) {
          if (node && node.scrollHeight > node.clientHeight + 4) node.scrollTop = node.scrollHeight;
        }
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await save(`${name}-settings-end.png`);
      await click("[aria-label='Edit bot'] button[aria-label='Close']");
      await new Promise((resolve) => setTimeout(resolve, 400));
    };
    await settingsShot("new-bot");
    await click(".bot-row", "Front desk");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await settingsShot("existing-bot");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "usage-meter") {
    // Sample numbers on this test VM; no model is called.
    const now = Date.now();
    desk.updateSettings({ chatModels: { "my-bot": { mode: "manual", provider: "claude", model: "claude-opus-4-6" } } });
    usageMeter?.observe({
      brain: "claude",
      state: "limited",
      windows: [
        { label: "5-hour", usedPercent: 100, resetsAt: now + 100 * 60_000 },
        { label: "Weekly", usedPercent: 41, resetsAt: now + 3 * 86_400_000 },
      ],
      source: "Claude Code",
      fetchedAt: now,
    });
    saveMessages(dataDir, "my-bot", [
      { id: "u-1", role: "user", text: "Draft the reply to Dr. Patel about the billing codes.", createdAt: new Date(now - 60_000).toISOString(), parentId: null, attachments: [], reactions: [] },
      { id: "n-1", role: "status", text: fallbackNote({ brain: "claude", reason: "limit", window: "5-hour", resetsAt: now + 100 * 60_000 }, "chatgpt", now), createdAt: new Date(now - 55_000).toISOString(), parentId: "u-1", attachments: [], reactions: [], notice: true, fallback: true },
      { id: "a-1", role: "assistant", text: "Here's a short reply:\n\n> Dr. Patel, thanks for flagging the codes. We corrected them and resubmitted today.", createdAt: new Date(now - 50_000).toISOString(), parentId: "u-1", attachments: [], reactions: [], model: "ChatGPT, your subscription" },
    ]);
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await contents.reload();
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const save = async (name: string) => { writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG()); };
    await save("desktop-chat-fallback.png");
    await contents.executeJavaScript(`(() => {
      document.querySelector(".usage-meter")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save("desktop-usage-tooltip.png");
    await contents.executeJavaScript(`(() => {
      document.querySelector(".usage-meter")?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    })()`);
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === "Tools");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      document.querySelector("[aria-label='Brain fallback']")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save("desktop-settings-fallback.png");
    quitting = true;
    app.quit();
    return;
  }
  if (process.env.HERMES_DESK_CAPTURE_ONLY === "subscription") {
    if (contents.isLoading()) {
      await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    const save = async (name: string) => {
      writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
    };
    await contents.executeJavaScript("location.hash = '#/settings'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === "Tools");
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await contents.executeJavaScript(`(() => {
      const node = document.querySelector("[aria-label='Use my subscription for Claude']");
      node?.closest(".set-row")?.scrollIntoView({ block: "center" });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await save("settings-subscription.png");
    quitting = true;
    app.quit();
    return;
  }
  if (contents.isLoading()) {
    await new Promise<void>((resolve) => { contents.once("did-finish-load", () => resolve()); });
  }
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const save = async (name: string) => {
    writeFileSync(path.join(out, name), (await contents.capturePage()).toPNG());
  };
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('main')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await save("main-window.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('cursor-toast')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("cursor-launch.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('cursor-menu')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("cursor-menu.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('tool-icon')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("imagination-icon.png");
  await save("side-rail.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('picker')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  await save("model-picker.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('closed')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await save("pane-closed.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('imagine')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  await save("imagination-shell.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('imagine-starting')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await save("imagination-starting.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('imagine-refused')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await save("imagination-refused.png");
  const imagineView = shownTool();
  if (imagineView) {
    writeFileSync(path.join(out, "imagination-view.png"), (await imagineView.view.webContents.capturePage()).toPNG());
    writeFileSync(path.join(out, "imagination-meta.json"), JSON.stringify({
      ...imagineView.bounds,
      scale: screen.getPrimaryDisplay().scaleFactor || 1,
    }));
  }
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('imagine-chat')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 800));
  await save("imagine-chat.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('info')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await save("info-pane.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('skills')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await save("skill-editor.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('tool')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 4000));
  await save("tool-bot.png");
  const tool = shownTool();
  if (tool) {
    writeFileSync(path.join(out, "tool-layer.png"), (await tool.view.webContents.capturePage()).toPNG());
    writeFileSync(path.join(out, "tool-meta.json"), JSON.stringify({
      ...tool.bounds,
      scale: screen.getPrimaryDisplay().scaleFactor || 1,
      url: tool.view.webContents.getURL(),
      title: tool.view.webContents.getTitle(),
    }));
  }
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('clear-menu')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("clear-menu.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('clear-ask')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("clear-ask.png");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('clear-done')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("clear-done.png");
  await contents.executeJavaScript("location.hash = '#/settings'");
  await new Promise((resolve) => setTimeout(resolve, 600));
  await save("settings.png");
  const openPage = async (label: string, file: string) => {
    await contents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll("button")].find((node) => (node.textContent || "").trim() === ${JSON.stringify(label)});
      if (button) button.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await save(file);
  };
  await openPage("Computer", "settings-computer.png");
  await openPage("Permissions", "settings-permissions.png");
  await openPage("Usage & Billing", "settings-usage.png");
  await openPage("Connectors", "settings-connectors.png");
  await contents.executeJavaScript("window.__hermesConnectors && window.__hermesConnectors('consent')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await save("gmail-consent.png");
  await contents.executeJavaScript("window.__hermesConnectors && window.__hermesConnectors('details')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await save("gmail-consent-details.png");
  await contents.executeJavaScript("window.__hermesConnectors && window.__hermesConnectors('two')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await contents.executeJavaScript(`(() => {
    const node = [...document.querySelectorAll("h3")].find((item) => (item.textContent || "") === "Gmail");
    node?.scrollIntoView({ block: "start" });
  })()`).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await save("gmail-two-accounts.png");
  await openPage("Imagination", "settings-imagination.png");
  await openPage("Updates", "settings-updates.png");
  await contents.executeJavaScript("location.hash = ''");
  await contents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('main')");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await openPage("Library", "library.png");
  quitting = true;
  app.quit();
}
