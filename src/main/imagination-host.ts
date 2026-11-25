import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { queueBusy, mediaHubMessage, type ImaginationSettings, type ImaginationStatus } from "../shared/imagination";

export type { ImaginationStatus };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

type HostOptions = {
  logDir?: string;
  timeoutMs?: number;
  pollMs?: number;
  maxLogBytes?: number;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
};

const LOG_LIMIT = 200;
const LOG_KEEP = 3;

export function createImaginationHost(
  readSettings: () => ImaginationSettings,
  fetchImpl: FetchLike = fetch,
  spawnImpl: typeof spawn = spawn,
  options: HostOptions = {},
) {
  const logs: string[] = [];
  const exists = options.exists ?? existsSync;
  const platform = options.platform ?? process.platform;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const pollMs = options.pollMs ?? 1000;
  const maxLogBytes = options.maxLogBytes ?? 1_048_576;
  let phase: ImaginationStatus["phase"] = "idle";
  let lastError = "";
  let starting: Promise<ImaginationStatus> | null = null;

  function log(line: string): void {
    const text = line.replace(/\s+/g, " ").trim().slice(0, 400);
    if (!text) return;
    logs.push(text);
    if (logs.length > LOG_LIMIT) logs.splice(0, logs.length - LOG_LIMIT);
    persist(text);
  }

  function persist(line: string): void {
    if (!options.logDir) return;
    try {
      mkdirSync(options.logDir, { recursive: true });
      const file = path.join(options.logDir, "imagination.log");
      rotate(file);
      appendFileSync(file, `${new Date().toISOString()} ${line}\n`, "utf8");
    } catch {
      /* The panel still has the in-memory line. */
    }
  }

  function rotate(file: string): void {
    let size: number;
    try {
      size = statSync(file).size;
    } catch {
      return;
    }
    if (size < maxLogBytes) return;
    rmSync(`${file}.${LOG_KEEP - 1}`, { force: true });
    for (let index = LOG_KEEP - 2; index >= 1; index -= 1) {
      try {
        renameSync(`${file}.${index}`, `${file}.${index + 1}`);
      } catch {
        /* That older log is already gone. */
      }
    }
    try {
      renameSync(file, `${file}.1`);
    } catch {
      /* The current log was already moved. */
    }
  }

  function pipe(child: ChildProcess): void {
    child.stdout?.on("data", (chunk: Buffer) => log(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => log(chunk.toString("utf8")));
    child.on("exit", (code) => log(`start-windows.bat exited (${code ?? "closed"}).`));
  }

  async function probe(port: number): Promise<boolean> {
    try {
      const response = await fetchImpl(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) });
      return response.status > 0;
    } catch {
      return false;
    }
  }

  async function readQueue(url: string): Promise<boolean | null> {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(1500) });
      if (response.status <= 0) return null;
      return queueBusy(await response.json());
    } catch {
      return null;
    }
  }

  async function busy(): Promise<boolean> {
    const settings = readSettings();
    if (!(await probe(settings.comfyPort))) return false;
    const throughApp = await readQueue(`http://127.0.0.1:${settings.appPort}/api/queue`);
    if (throughApp !== null) return throughApp;
    const direct = await readQueue(`http://127.0.0.1:${settings.comfyPort}/queue`);
    return direct === true;
  }

  function drive(settings: ImaginationSettings): string {
    return mediaHubMessage(settings.mediaHub, (letter) => exists(`${letter}:\\`));
  }

  async function status(): Promise<ImaginationStatus> {
    const settings = readSettings();
    const [appUp, comfyUp, running] = await Promise.all([probe(settings.appPort), probe(settings.comfyPort), busy()]);
    const driveMessage = drive(settings);
    let detail = "Your Imagination is not running.";
    if (phase === "starting") {
      if (appUp && comfyUp) detail = "Your Imagination and ComfyUI are up.";
      else if (appUp) detail = "Your Imagination is up. Waiting for ComfyUI.";
      else if (comfyUp) detail = "ComfyUI is up. Waiting for Your Imagination.";
      else detail = "Starting Your Imagination.";
    } else if (phase === "stopping") {
      detail = "Stopping Your Imagination.";
    } else if (appUp && comfyUp) {
      detail = "Your Imagination is listening.";
    } else if (appUp) {
      detail = "Your Imagination is listening. ComfyUI is not.";
    } else if (comfyUp) {
      detail = "ComfyUI is listening. Your Imagination is not.";
    }
    return { appUp, comfyUp, busy: running, driveMessage, detail, error: lastError, phase, logs: logs.slice(-80) };
  }

  async function waitUntil(ready: () => Promise<boolean>): Promise<boolean> {
    const began = Date.now();
    while (true) {
      if (await ready()) return true;
      if (Date.now() - began >= timeoutMs) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.max(pollMs, 10)));
    }
  }

  async function runStart(): Promise<ImaginationStatus> {
    const settings = readSettings();
    const driveMessage = drive(settings);
    if (await probe(settings.appPort)) {
      log("Your Imagination is already listening. My Bot did not start a second copy.");
      lastError = "";
      return status();
    }
    if (driveMessage) {
      log(driveMessage);
      lastError = driveMessage;
      return status();
    }
    if (platform !== "win32") {
      const message = "Your Imagination starts on Windows.";
      log(message);
      lastError = message;
      return status();
    }
    const bat = path.join(settings.appPath, "start-windows.bat");
    if (!exists(bat)) {
      const message = `start-windows.bat was not found in ${settings.appPath}.`;
      log(message);
      lastError = message;
      return status();
    }
    phase = "starting";
    lastError = "";
    const child = spawnImpl("cmd.exe", ["/d", "/c", "start-windows.bat"], {
      cwd: settings.appPath,
      windowsHide: true,
      env: { ...process.env, YI_HIDDEN: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    child.unref?.();
    pipe(child);
    log("Your Imagination is starting.");
    const ready = await waitUntil(async () => (await probe(settings.appPort)) && (await probe(settings.comfyPort)));
    phase = "idle";
    if (!ready) {
      const message = "Your Imagination did not come up in time.";
      log(message);
      lastError = message;
    }
    return status();
  }

  function start(): Promise<ImaginationStatus> {
    if (starting) return starting;
    starting = runStart().finally(() => { starting = null; });
    return starting;
  }

  async function stop(force = false): Promise<ImaginationStatus> {
    if (!force && await busy()) {
      const message = "A job is running. Stop stays off until the queue is idle.";
      log(message);
      lastError = "A job is running.";
      return status();
    }
    const settings = readSettings();
    const appUp = await probe(settings.appPort);
    const comfyUp = await probe(settings.comfyPort);
    if (!appUp && !comfyUp) {
      log("Your Imagination is not running.");
      lastError = "";
      return status();
    }
    phase = "stopping";
    lastError = "";
    if (!appUp) {
      phase = "idle";
      const message = "ComfyUI is still listening, and Your Imagination is not running to shut it down.";
      log(message);
      lastError = message;
      return status();
    }
    try {
      const response = await fetchImpl(`http://127.0.0.1:${settings.appPort}/api/shutdown`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(8000),
      });
      if (response.status >= 400) throw new Error(String(response.status));
      log("Shutdown was sent.");
    } catch {
      phase = "idle";
      const message = "Your Imagination did not accept shutdown.";
      log(message);
      lastError = message;
      return status();
    }
    const down = await waitUntil(async () => !(await probe(settings.appPort)) && !(await probe(settings.comfyPort)));
    phase = "idle";
    if (!down) {
      const message = "Your Imagination is still listening.";
      log(message);
      lastError = message;
    } else {
      log("Your Imagination stopped.");
      lastError = "";
    }
    return status();
  }

  return { status, start, stop, log };
}
