import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from "electron";
import os from "node:os";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP_VERSION } from "../shared/types";
import { createDesk, type Desk } from "../hermes/service";
import { loadSettings } from "../hermes/settings";

const dataDir = process.env.HERMES_DESK_DATA || path.join(app.getPath("appData"), "Hermes Desk");
app.setPath("userData", dataDir);

const bootSettings = loadSettings(dataDir);
const hardwareAcceleration = bootSettings.hardwareAcceleration;
if (!hardwareAcceleration) app.disableHardwareAcceleration();

let desk: Desk;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
const previewPaths = new Set<string>();
const capture = process.env.HERMES_DESK_CAPTURE === "1";

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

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

function harden(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") void shell.openExternal(url);
    } catch {
      /* Leave the blocked window closed. */
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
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

function createMainWindow(): BrowserWindow {
  const bounds = desk.getSettings().window;
  const win = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 840,
    x: bounds.x,
    y: bounds.y,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Hermes Desk",
    backgroundColor: "#0e1014",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: bootSettings.spellCheck,
    },
  });
  harden(win);
  if (bounds.maximized) win.maximize();
  const dev = devUrl();
  if (dev) void win.loadURL(dev);
  else void win.loadFile(rendererIndex());
  win.once("ready-to-show", () => win.show());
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
  win.on("resize", remember);
  win.on("move", remember);
  return win;
}

function showSettings(): void {
  mainWindow?.show();
  mainWindow?.focus();
  void mainWindow?.webContents.executeJavaScript("location.hash = '#/settings'");
}

let quitting = false;

function broadcastSettings(): void {
  const settings = desk.getSettings();
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("settings:changed", settings);
  }
}

function wireIpc(): void {
  const wrap = (fn: (...args: unknown[]) => unknown) => async (_event: unknown, ...args: unknown[]) => {
    try {
      return await fn(...args);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Hermes Desk could not do that.";
      throw new Error(message, { cause: error });
    }
  };
  ipcMain.handle("boot", () => ({
    version: APP_VERSION,
    platform: process.platform,
    hardwareAcceleration,
    capture,
    accountName: process.env.HERMES_DESK_ACCOUNT || os.userInfo().username || "Account",
  }));
  ipcMain.handle("settings:get", () => desk.getSettings());
  ipcMain.handle("settings:update", (event, patch) => {
    const next = desk.updateSettings(patch, { allowPaths: settingsOpen(event.sender.getURL()) });
    if (process.platform === "win32") app.setLoginItemSettings({ openAtLogin: next.openAtLogin });
    broadcastSettings();
    return next;
  });
  ipcMain.handle("bots:list", () => desk.listBots());
  ipcMain.handle("bots:create", wrap((input) => desk.createBot(input as never)));
  ipcMain.handle("bots:appearance", wrap((slug, appearance) => desk.setAppearance(slug as string, appearance as never)));
  ipcMain.handle("bots:description", wrap((slug, description) => desk.setDescription(slug as string, description as string)));
  ipcMain.handle("bots:model", wrap((slug, provider, model) => desk.setModel(slug as string, provider as "nous", model as string | null)));
  ipcMain.handle("persona:get", wrap((slug) => desk.persona(slug as string)));
  ipcMain.handle("persona:save", wrap((slug, content) => desk.savePersona(slug as string, content as string)));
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
  ipcMain.handle("messages:list", wrap((slug) => desk.messages(slug as string)));
  ipcMain.handle("messages:read", wrap((slug) => desk.markRead(slug as string)));
  ipcMain.handle("messages:draft", wrap((slug, draft) => desk.setDraft(slug as string, draft as string)));
  ipcMain.handle("messages:react", wrap((slug, messageId, emoji) => desk.setReaction(slug as string, messageId as string, emoji as string)));
  ipcMain.handle("chat:stop", wrap((slug) => desk.stop(slug as string)));
  ipcMain.handle("chat:approval", wrap((id, choice) => desk.answerApproval(id as string, choice === "once" ? "once" : "deny")));
  ipcMain.handle("gateway:status", wrap(() => desk.gateway()));
  ipcMain.handle("usage:get", wrap(() => desk.usage()));
  ipcMain.handle("window:settings", () => showSettings());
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
  ipcMain.handle("updates:check", async () => {
    try {
      const response = await fetch("https://api.github.com/repos/Christophersanz-cyber/hermes-desk/releases/latest", {
        headers: { accept: "application/vnd.github+json", "user-agent": "hermes-desk" },
      });
      if (!response.ok) return { available: false, detail: "No GitHub release is available for this app." };
      const body = await response.json() as { tag_name?: string; html_url?: string };
      return {
        available: true,
        current: APP_VERSION,
        latest: body.tag_name ?? null,
        url: typeof body.html_url === "string" ? body.html_url : null,
        detail: null,
      };
    } catch {
      return { available: false, detail: "Update check is not available." };
    }
  });
  ipcMain.handle("dialog:files", async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const picked = await dialog.showOpenDialog(parent!, { properties: ["openFile", "multiSelections"] });
    return picked.filePaths
      .filter((file) => path.basename(file) !== ".env" && !file.endsWith(".env"))
      .map((file) => {
        rememberPreview(file);
        return { name: path.basename(file), path: file };
      });
  });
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
            title: bot?.displayName || "Hermes Desk",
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
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(() => {
  desk = createDesk({ dataDir, env: process.env });
  seedPreviews();
  Menu.setApplicationMenu(null);
  wireIpc();
  mainWindow = createMainWindow();
  const iconPath = [
    path.join(process.resourcesPath, "icon.png"),
    path.join(app.getAppPath(), "public", "icon.png"),
  ].find((candidate) => existsSync(candidate)) ?? "";
  const icon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromDataURL("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==") : icon);
  tray.setToolTip("Hermes Desk");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Hermes Desk", click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: "Settings", click: () => showSettings() },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
  if (capture) void captureShots(mainWindow);
});

app.on("before-quit", () => { quitting = true; });
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

async function captureShots(win: BrowserWindow): Promise<void> {
  const out = process.env.HERMES_DESK_SHOTS || path.join(process.cwd(), "shots");
  mkdirSync(out, { recursive: true });
  await new Promise<void>((resolve) => { win.webContents.once("did-finish-load", () => resolve()); });
  await new Promise((resolve) => setTimeout(resolve, 700));
  await win.webContents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('main')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  writeFileSync(path.join(out, "main-window.png"), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript("window.__hermesCapture && window.__hermesCapture('skills')").catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 500));
  writeFileSync(path.join(out, "skill-editor.png"), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript("location.hash = '#/settings'");
  await new Promise((resolve) => setTimeout(resolve, 500));
  writeFileSync(path.join(out, "settings.png"), (await win.webContents.capturePage()).toPNG());
  quitting = true;
  app.quit();
}
