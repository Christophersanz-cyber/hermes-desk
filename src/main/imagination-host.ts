import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import os from "node:os";
import path from "node:path";
import { dockerSource } from "../hermes/computer";
import { moveStagedFiles, stageHubInputs } from "./imagination-mover";
import {
  COMFY_EXTRA_ARGS,
  IMAGINATION_CONTAINER,
  queueBusy,
  mediaHubMessage,
  type ImaginationSettings,
  type ImaginationStatus,
} from "../shared/imagination";

export type { ImaginationStatus };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
type CommandResult = { code: number; stdout: string; stderr: string };
type Runner = (file: string, args: string[], init?: { cwd?: string; env?: NodeJS.ProcessEnv }) => Promise<CommandResult>;

type HostOptions = {
  logDir?: string;
  timeoutMs?: number;
  pollMs?: number;
  maxLogBytes?: number;
  sweepMs?: number;
  platform?: NodeJS.Platform;
  exists?: (file: string) => boolean;
  composeFile?: string;
  run?: Runner;
};

const LOG_LIMIT = 200;
const LOG_KEEP = 3;

function pathBeside(root: string, ...parts: string[]): string {
  const slash = root.includes("\\") ? "\\" : "/";
  return [root.replace(/[\\/]+$/, ""), ...parts].join(slash);
}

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
  const composeFile = options.composeFile ?? "";
  let phase: ImaginationStatus["phase"] = "idle";
  let lastError = "";
  let starting: Promise<ImaginationStatus> | null = null;
  let containerLabel = "";
  let moving = false;
  let waitingNoted = -1;
  let watcher: FSWatcher | null = null;
  let watchTimer: ReturnType<typeof setTimeout> | null = null;
  let sweep: ReturnType<typeof setInterval> | null = null;
  let lastMoverError = "";
  const sweepMs = options.sweepMs ?? 10_000;

  const run: Runner = options.run ?? ((file, args, init) => new Promise((resolve) => {
    const child = spawnImpl(file, args, {
      cwd: init?.cwd,
      env: init?.env ?? process.env,
      windowsHide: true,
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: 1, stdout, stderr: stderr || "The command took too long." });
    }, 180_000);
    child.stdout?.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr?.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  }));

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

  async function containerListing(): Promise<string> {
    const result = await run("docker", ["ps", "--filter", `name=${IMAGINATION_CONTAINER}`, "--filter", "status=running", "--format", "{{.Names}} {{.Ports}}"]);
    return result.code === 0 ? result.stdout : "";
  }

  async function refreshContainer(settings: ImaginationSettings): Promise<string> {
    if (settings.runtime !== "docker") {
      containerLabel = "";
      return "";
    }
    const listing = await containerListing();
    if (!listing.includes(IMAGINATION_CONTAINER)) {
      containerLabel = "Not running";
      return containerLabel;
    }
    const health = await run("docker", ["inspect", "--format", "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}", IMAGINATION_CONTAINER]);
    const word = health.stdout.trim();
    containerLabel = word === "healthy" || word === "running" ? "Healthy" : (word || "Running");
    return containerLabel;
  }

  async function status(): Promise<ImaginationStatus> {
    const settings = readSettings();
    const [appUp, comfyUp, running, label] = await Promise.all([
      probe(settings.appPort),
      probe(settings.comfyPort),
      busy(),
      refreshContainer(settings),
    ]);
    const driveMessage = drive(settings);
    let detail = "Your Imagination is not running.";
    if (phase === "starting") {
      if (settings.runtime === "docker") detail = "Starting the Docker computer.";
      else if (appUp && comfyUp) detail = "Your Imagination and ComfyUI are up.";
      else if (appUp) detail = "Your Imagination is up. Waiting for ComfyUI.";
      else if (comfyUp) detail = "ComfyUI is up. Waiting for Your Imagination.";
      else detail = "Starting Your Imagination.";
    } else if (phase === "stopping") {
      detail = settings.runtime === "docker" ? "Stopping the Docker computer." : "Stopping Your Imagination.";
    } else if (settings.runtime === "docker") {
      if (label === "Not running") detail = "Docker computer is not running.";
      else if (appUp && comfyUp) detail = "Docker computer is healthy.";
      else detail = "Docker computer is running. Waiting for Your Imagination.";
    } else if (appUp && comfyUp) {
      detail = "Your Imagination is listening.";
    } else if (appUp) {
      detail = "Your Imagination is listening. ComfyUI is not.";
    } else if (comfyUp) {
      detail = "ComfyUI is listening. Your Imagination is not.";
    }
    if (settings.runtime === "docker" && phase === "idle") void moveOnce();
    const error = lastError === driveMessage ? "" : lastError;
    return {
      appUp,
      comfyUp,
      busy: running,
      driveMessage,
      detail,
      error,
      phase,
      logs: logs.filter((line) => line !== driveMessage).slice(-80),
      runtime: settings.runtime,
      container: label,
    };
  }

  async function waitUntil(ready: () => Promise<boolean>): Promise<boolean> {
    const began = Date.now();
    while (true) {
      if (await ready()) return true;
      if (Date.now() - began >= timeoutMs) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.max(pollMs, 10)));
    }
  }

  async function ours(): Promise<boolean> {
    return (await containerListing()).includes(IMAGINATION_CONTAINER);
  }

  async function runStart(): Promise<ImaginationStatus> {
    const settings = readSettings();
    if (await probe(settings.appPort)) {
      log("Your Imagination is already listening. Elevate OS did not start a second copy.");
      lastError = "";
      return status();
    }
    if (await probe(settings.comfyPort)) {
      const mine = settings.runtime === "docker" && await ours();
      if (!mine) {
        const message = "ComfyUI is already running on this computer. Elevate OS did not start another one.";
        log(message);
        lastError = message;
        return status();
      }
      log("The Docker computer is already running.");
      lastError = "";
      return status();
    }
    if (settings.runtime === "docker") return startDocker(settings);
    if (drive(settings)) {
      lastError = "";
      return status();
    }
    return startWindows(settings);
  }

  async function startDocker(settings: ImaginationSettings): Promise<ImaginationStatus> {
    if (!composeFile) {
      const message = "The Docker compose file is not in this copy of Elevate OS.";
      log(message);
      lastError = message;
      return status();
    }
    phase = "starting";
    lastError = "";
    if (path.isAbsolute(settings.stagingPath)) {
      try { mkdirSync(settings.stagingPath, { recursive: true }); } catch { /* Compose reports a missing folder. */ }
    }
    const nodes = pathBeside(settings.comfyPath, "ComfyUI", "custom_nodes");
    const userDir = pathBeside(settings.comfyPath, "ComfyUI", "user");
    if (exists(settings.comfyPath)) {
      try {
        mkdirSync(nodes, { recursive: true });
        mkdirSync(userDir, { recursive: true });
      } catch {
        /* Compose reports a missing folder. */
      }
    }
    const env = {
      ...process.env,
      YI_APP: dockerSource(settings.appPath),
      YI_COMFY: dockerSource(settings.comfyPath),
      YI_COMFY_NODES: dockerSource(nodes),
      YI_COMFY_USER: dockerSource(userDir),
      YI_STAGING: dockerSource(settings.stagingPath),
      YI_CAST: dockerSource(settings.castPath),
      YI_APP_PORT: String(settings.appPort),
      YI_COMFY_PORT: String(settings.comfyPort),
      YI_COMFY_EXTRA_ARGS: COMFY_EXTRA_ARGS.join(" "),
    };
    const composeArgs = ["compose", "-f", composeFile];
    if (settings.memoryLimit) {
      const override = path.join(os.tmpdir(), "mybot-imagination-memory.yml");
      writeFileSync(override, `services:\n  imagination:\n    mem_limit: ${settings.memoryLimit}\n`);
      composeArgs.push("-f", override);
    }
    composeArgs.push("up", "-d");
    const result = await run("docker", composeArgs, { cwd: path.dirname(composeFile), env });
    if (result.code !== 0) {
      phase = "idle";
      const message = (result.stderr || result.stdout || "Docker could not start Your Imagination.").trim().slice(0, 240);
      log(message);
      lastError = message;
      return status();
    }
    log("The Docker computer is starting.");
    scanOutputs();
    const ready = await waitUntil(async () => (await probe(settings.appPort)) && (await probe(settings.comfyPort)));
    phase = "idle";
    if (!ready) {
      const message = "Your Imagination did not come up in time.";
      log(message);
      lastError = message;
    }
    return status();
  }

  async function startWindows(settings: ImaginationSettings): Promise<ImaginationStatus> {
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

  async function stopDocker(): Promise<ImaginationStatus> {
    phase = "stopping";
    lastError = "";
    const result = await run("docker", ["compose", "-f", composeFile, "down"], { cwd: composeFile ? path.dirname(composeFile) : undefined });
    if (result.code !== 0) {
      phase = "idle";
      const message = (result.stderr || result.stdout || "Docker could not stop Your Imagination.").trim().slice(0, 240);
      log(message);
      lastError = message;
      return status();
    }
    const settings = readSettings();
    const down = await waitUntil(async () => !(await probe(settings.appPort)) && !(await probe(settings.comfyPort)));
    phase = "idle";
    if (!down) {
      const message = "Your Imagination is still listening.";
      log(message);
      lastError = message;
    } else {
      log("The Docker computer stopped.");
      lastError = "";
    }
    return status();
  }

  async function stop(force = false): Promise<ImaginationStatus> {
    if (!force && await busy()) {
      log("A job is running. Stop stays off until the queue is idle.");
      lastError = "A job is running.";
      return status();
    }
    const settings = readSettings();
    if (settings.runtime === "docker") return stopDocker();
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

  function noteMoverError(error: unknown): void {
    const message = error instanceof Error ? error.message : "The staging mover failed.";
    const line = `Staging mover: ${message}`.replace(/\s+/g, " ").trim().slice(0, 400);
    if (!line || line === lastMoverError) return;
    lastMoverError = line;
    log(line);
  }

  function loadSettings(): ImaginationSettings | null {
    try {
      const settings = readSettings();
      lastMoverError = "";
      return settings;
    } catch (error) {
      noteMoverError(error);
      return null;
    }
  }

  function ensureWatch(): void {
    const settings = loadSettings();
    if (!settings || settings.runtime !== "docker" || watcher) return;
    const root = settings.stagingPath;
    if (!root || !exists(root)) return;
    try {
      watcher = watch(root, { recursive: true }, () => {
        if (watchTimer) clearTimeout(watchTimer);
        watchTimer = setTimeout(() => { void moveOnce(); }, 800);
      });
      watcher.on("error", () => {
        try { watcher?.close(); } catch { /* The watch already ended. */ }
        watcher = null;
      });
    } catch {
      watcher = null;
    }
  }

  function scanOutputs(): void {
    try {
      ensureWatch();
      void moveOnce();
    } catch (error) {
      noteMoverError(error);
    }
    if (sweep) return;
    sweep = setInterval(() => {
      try {
        ensureWatch();
        void moveOnce();
      } catch (error) {
        noteMoverError(error);
      }
    }, sweepMs);
    sweep.unref?.();
  }

  function closeOutputs(): void {
    if (watchTimer) clearTimeout(watchTimer);
    watchTimer = null;
    if (sweep) clearInterval(sweep);
    sweep = null;
    try { watcher?.close(); } catch { /* The watch already ended. */ }
    watcher = null;
  }

  async function moveOnce(): Promise<void> {
    if (moving) return;
    const settings = loadSettings();
    if (!settings || settings.runtime !== "docker") return;
    moving = true;
    try {
      if (await busy()) return;
      const report = moveStagedFiles(settings.stagingPath, settings.mediaHub, !drive(settings));
      if (report.moved.length) {
        waitingNoted = -1;
        log(`Moved ${report.moved.length} file(s) to the media hub.`);
      } else if (report.waiting.length > 0 && report.waiting.length !== waitingNoted) {
        waitingNoted = report.waiting.length;
        log(`${report.waiting.length} finished file(s) are waiting in staging.`);
      }
    } catch (error) {
      noteMoverError(error);
    } finally {
      moving = false;
    }
  }

  async function stageInputs(names: readonly string[]): Promise<void> {
    const settings = readSettings();
    if (settings.runtime !== "docker") return;
    stageHubInputs(settings.stagingPath, settings.mediaHub, names, !drive(settings));
  }

  return { status, start, stop, log, stageInputs, settle: moveOnce, scanOutputs, closeOutputs };
}
