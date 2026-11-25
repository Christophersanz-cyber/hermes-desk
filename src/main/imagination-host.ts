import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { comfyArguments, jobBusy, mediaHubMessage, type ImaginationSettings, type ImaginationStatus } from "../shared/imagination";

export type { ImaginationStatus };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const LOG_LIMIT = 200;

export function createImaginationHost(
  readSettings: () => ImaginationSettings,
  fetchImpl: FetchLike = fetch,
  spawnImpl: typeof spawn = spawn,
) {
  const logs: string[] = [];
  let comfy: ChildProcess | null = null;
  let app: ChildProcess | null = null;
  let comfyOwned = false;
  let appOwned = false;

  function log(line: string): void {
    logs.push(line.slice(0, 400));
    if (logs.length > LOG_LIMIT) logs.splice(0, logs.length - LOG_LIMIT);
  }

  function pipe(child: ChildProcess, label: string): void {
    child.stdout?.on("data", (chunk: Buffer) => log(`${label}: ${chunk.toString("utf8").trim()}`));
    child.stderr?.on("data", (chunk: Buffer) => log(`${label}: ${chunk.toString("utf8").trim()}`));
    child.on("exit", (code) => log(`${label} exited (${code ?? "closed"}).`));
  }

  async function probe(port: number): Promise<boolean> {
    try {
      const response = await fetchImpl(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) });
      return response.status > 0;
    } catch {
      return false;
    }
  }

  async function busy(): Promise<boolean> {
    const settings = readSettings();
    try {
      const queue = await fetchImpl(`http://127.0.0.1:${settings.appPort}/api/queue`, { signal: AbortSignal.timeout(1500) });
      const progress = await fetchImpl(`http://127.0.0.1:${settings.appPort}/api/progress`, { signal: AbortSignal.timeout(1500) });
      return jobBusy(await queue.json(), await progress.json());
    } catch {
      return false;
    }
  }

  function drive(settings: ImaginationSettings): string {
    return mediaHubMessage(settings.mediaHub, (letter) => existsSync(`${letter}:\\`));
  }

  async function status(): Promise<ImaginationStatus> {
    const settings = readSettings();
    const [appUp, comfyUp, running] = await Promise.all([probe(settings.appPort), probe(settings.comfyPort), busy()]);
    const driveMessage = drive(settings);
    const detail = driveMessage || (appUp ? "Your Imagination is listening." : "Your Imagination is not running.");
    return { appUp, comfyUp, busy: running, driveMessage, detail, logs: logs.slice(-80) };
  }

  function launch(label: string, exe: string, args: string[], cwd: string): ChildProcess | null {
    if (!existsSync(exe)) {
      log(`${label} was not found at ${exe}.`);
      return null;
    }
    const child = spawnImpl(exe, args, {
      cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    pipe(child, label);
    log(`${label} started.`);
    return child;
  }

  async function start(): Promise<ImaginationStatus> {
    const settings = readSettings();
    const driveMessage = drive(settings);
    if (driveMessage) log(driveMessage);
    const comfyUp = await probe(settings.comfyPort);
    if (comfyUp) log("ComfyUI is already listening. My Bot did not start a second one.");
    else if (driveMessage) log("ComfyUI was not started.");
    else if (process.platform === "win32") {
      const exe = path.join(settings.comfyPath, "python_embeded", "python.exe");
      comfy = launch("ComfyUI", exe, comfyArguments(settings), settings.comfyPath);
      comfyOwned = Boolean(comfy);
    } else {
      log("ComfyUI starts on Windows.");
    }
    const appUp = await probe(settings.appPort);
    if (appUp) log("Your Imagination is already listening. My Bot did not start a second copy.");
    else if (process.platform === "win32") {
      const local = process.env.LOCALAPPDATA || "";
      const exe = path.join(local, "YourImagination", "venv", "Scripts", "python.exe");
      app = launch("Your Imagination", exe, ["backend\\server.py"], settings.appPath);
      appOwned = Boolean(app);
    } else {
      log("Your Imagination starts on Windows.");
    }
    return status();
  }

  async function stop(): Promise<ImaginationStatus> {
    if (await busy()) {
      log("A job is running. Stop stays off until the queue is idle.");
      return status();
    }
    if (appOwned && app && !app.killed) {
      app.kill();
      appOwned = false;
      log("Your Imagination stopped.");
    }
    if (comfyOwned && comfy && !comfy.killed) {
      comfy.kill();
      comfyOwned = false;
      log("ComfyUI stopped.");
    } else if (await probe(readSettings().comfyPort)) {
      log("ComfyUI was already running. My Bot left it running.");
    }
    return status();
  }

  return { status, start, stop, log };
}
