import { app, BrowserWindow, dialog, ipcMain, powerMonitor, safeStorage, type WebContents } from "electron";
import os from "node:os";
import path from "node:path";
import { cleanCloudUrl, type CloudWorkerStatus, type WorkerCapability } from "../shared/cloud";
import { cleanImagination } from "../shared/imagination";
import { electronCipher } from "../hermes/secret-box";
import { ollamaModels } from "../hermes/ollama";
import { runImagination } from "../hermes/imagination-client";
import { redact } from "../hermes/redact";
import type { Desk } from "../hermes/service";
import { CloudWorker } from "./worker";
import { WorkerStore } from "./store";

type ImaginationHost = {
  start: () => Promise<unknown>;
  stageInputs: (names: readonly string[]) => Promise<void>;
  settle: () => unknown;
};

function renderInput(prompt: string, options: Record<string, unknown>): string {
  const parts = [prompt];
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : null);
  const width = num(options.width);
  const height = num(options.height);
  const steps = num(options.steps);
  if (width && height && width <= 4096 && height <= 4096) parts.push(`${width}x${height}`);
  if (steps && steps <= 200) parts.push(`steps: ${steps}`);
  return parts.join(" ");
}

/**
 * Wires the laptop worker into the desktop app: IPC for the Settings Cloud
 * section, wake-from-sleep nudges, and a clean stop on quit. The worker only
 * starts when the laptop has been linked.
 */
export function startCloudWorker(options: {
  dataDir: string;
  desk: Desk;
  imagination: ImaginationHost;
  contents: () => WebContents | null;
}): CloudWorker {
  const cipher = safeStorage.isEncryptionAvailable() ? electronCipher(safeStorage) : null;
  const store = new WorkerStore(options.dataDir, cipher);
  const envUrl = cleanCloudUrl(process.env.MYBOT_CLOUD_URL ?? "") ?? "";
  let ollamaSeen: { at: number; installed: boolean } = { at: 0, installed: false };
  const view = (status: CloudWorkerStatus): CloudWorkerStatus => ({ ...status, url: status.url || envUrl });

  const capabilities = async (): Promise<WorkerCapability[]> => {
    const found: WorkerCapability[] = ["hermes"];
    if (Date.now() - ollamaSeen.at > 5 * 60_000) ollamaSeen = { at: Date.now(), installed: (await ollamaModels()).installed };
    if (ollamaSeen.installed) found.push("ollama");
    const settings = cleanImagination(options.desk.getSettings().imagination);
    if (settings.appPath || settings.comfyPath) found.push("imagination", "comfyui");
    if (store.read().folders.length > 0) found.push("files");
    return found;
  };

  const worker = new CloudWorker({
    store,
    fetchImpl: (url, init) => fetch(url, init),
    version: app.getVersion(),
    label: () => os.hostname(),
    desk: options.desk,
    capabilities,
    imagine: async (prompt, jobOptions, signal) => {
      await options.imagination.start().catch(() => undefined);
      const result = await runImagination({
        settings: cleanImagination(options.desk.getSettings().imagination),
        action: jobOptions.mode === "film" ? "film" : "generate",
        input: renderInput(prompt, jobOptions),
        signal,
        prepareInputs: (names) => options.imagination.stageInputs(names),
      });
      await Promise.resolve(options.imagination.settle()).catch(() => undefined);
      return result;
    },
    onStatus: (status) => options.contents()?.send("cloud:changed", view(status)),
  });

  const safe = <T extends unknown[]>(fn: (...args: T) => Promise<CloudWorkerStatus> | CloudWorkerStatus) => async (_event: unknown, ...args: T) => {
    try {
      return view(await fn(...args));
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : "My Bot could not do that.");
      throw new Error(message.slice(0, 300), { cause: error });
    }
  };

  ipcMain.handle("cloud:status", safe(() => worker.status()));
  ipcMain.handle("cloud:link", safe((url: unknown, code: unknown) => worker.link(String(url ?? ""), String(code ?? ""))));
  ipcMain.handle("cloud:unlink", safe(() => worker.unlink()));
  ipcMain.handle("cloud:add-folder", safe(async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? undefined;
    const picked = parent
      ? await dialog.showOpenDialog(parent, { properties: ["openDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory"] });
    const folder = picked.filePaths[0];
    if (!folder || !path.isAbsolute(folder)) return worker.status();
    return worker.setFolders([...store.read().folders, path.resolve(folder)]);
  }));
  ipcMain.handle("cloud:remove-folder", safe((folder: unknown) => (
    worker.setFolders(store.read().folders.filter((item) => item !== folder))
  )));

  powerMonitor.on("resume", () => worker.nudge());
  powerMonitor.on("unlock-screen", () => worker.nudge());
  app.once("before-quit", () => { void worker.stop(); });

  worker.start();
  return worker;
}
