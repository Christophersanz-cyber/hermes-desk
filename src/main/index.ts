import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, Tray } from "electron";
import os from "node:os";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HEALTH_PORT, APP_VERSION } from "../shared/types";
import { createDesk, type Desk } from "../hermes/service";
import { loadSettings } from "../hermes/settings";

const dataDir = process.env.HERMES_DESK_DATA || path.join(app.getPath("appData"), "Hermes Desk");
app.setPath("userData", dataDir);

const bootSettings = loadSettings(dataDir);
const hardwareAcceleration = bootSettings.hardwareAcceleration;
if (!hardwareAcceleration) app.disableHardwareAcceleration();
if (process.env.HERMES_DESK_NO_SANDBOX === "1") app.commandLine.appendSwitch("no-sandbox");

let desk: Desk;
let mainWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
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
      sandbox: false,
    },
  });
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

function openSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 920,
    height: 720,
    minWidth: 760,
    minHeight: 560,
    title: "Settings — Hermes Desk",
    backgroundColor: "#0e1014",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const dev = devUrl("#/settings");
  if (dev) void settingsWindow.loadURL(dev);
  else void settingsWindow.loadFile(rendererIndex(), { hash: "/settings" });
  settingsWindow.on("closed", () => { settingsWindow = null; });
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
    healthPort: HEALTH_PORT,
    hardwareAcceleration,
    capture,
    accountName: process.env.HERMES_DESK_ACCOUNT || os.userInfo().username || "Account",
  }));
  ipcMain.handle("settings:get", () => desk.getSettings());
  ipcMain.handle("settings:update", (_event, patch) => {
    const next = desk.updateSettings(patch);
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
  ipcMain.handle("window:settings", () => openSettingsWindow());
  ipcMain.handle("dialog:files", async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const picked = await dialog.showOpenDialog(parent!, { properties: ["openFile", "multiSelections"] });
    return picked.filePaths
      .filter((file) => path.basename(file) !== ".env" && !file.endsWith(".env"))
      .map((file) => ({ name: path.basename(file), path: file }));
  });
  ipcMain.handle("files:preview", (_event, filePath: string) => {
    if (typeof filePath !== "string" || !existsSync(filePath)) return null;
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
    for await (const item of desk.streamChat(payload.slug, payload.text, payload.attachments ?? [], payload.parentId)) {
      if (event.sender.isDestroyed()) {
        desk.stop(payload.slug);
        break;
      }
      event.sender.send("chat:event", { requestId: payload.requestId, event: item });
      if (item.type === "done") {
        const focused = mainWindow?.isFocused() ?? false;
        if (!focused && desk.getSettings().notifications && Notification.isSupported()) {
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

function startHealth(): void {
  const server = createServer((request, response) => {
    if (request.url === "/healthz") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ ok: true, name: "hermes-desk", version: APP_VERSION }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server.on("error", () => { /* another process already has this port */ });
  server.listen(HEALTH_PORT, "127.0.0.1");
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(() => {
  desk = createDesk({ dataDir, env: process.env });
  Menu.setApplicationMenu(null);
  wireIpc();
  startHealth();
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
    { label: "Settings", click: () => openSettingsWindow() },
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
  openSettingsWindow();
  const settings = settingsWindow;
  if (!settings) return;
  if (settings.webContents.isLoading()) {
    await new Promise<void>((resolve) => { settings.webContents.once("did-finish-load", () => resolve()); });
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  writeFileSync(path.join(out, "settings.png"), (await settings.webContents.capturePage()).toPNG());
  quitting = true;
  app.quit();
}
