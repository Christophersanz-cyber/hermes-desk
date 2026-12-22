import { existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { parse as parseYaml, parseDocument } from "yaml";
import type { ComputerConfig, ComputerStatus } from "../shared/types";
import { atomicWrite, backupFile } from "./atomic";
import { assertWritableProfile } from "./protected";

export const DEFAULT_IMAGE = "nousresearch/hermes-sandbox:desktop";
export const DEFAULT_CPUS = 2;
export const DEFAULT_MEMORY_MB = 2048;
export const DOCKER_INSTALL_URL = "https://www.docker.com/products/docker-desktop/";

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const IMAGE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,180}$/;

export type CommandResult = { code: number; stdout: string; stderr: string };
export type CommandRunner = (file: string, args: string[], timeoutMs?: number) => Promise<CommandResult>;

export type ComputerDraft = {
  mode: "laptop" | "container";
  image: string;
  cpus: number;
  memoryMb: number;
  sharedFolder: string;
};

export function volumeName(slug: string): string {
  assertSlug(slug);
  return `mybot-${slug.toLowerCase()}`;
}

export function containerName(slug: string): string {
  return volumeName(slug);
}

function assertSlug(slug: string): void {
  if (!SLUG.test(slug)) throw new Error("That bot name cannot own a container.");
}

export function dockerSource(folder: string): string {
  const normalized = folder.replace(/\\/g, "/");
  const drive = /^([A-Za-z]):\/(.*)$/.exec(normalized);
  if (!drive) return normalized;
  return `/${drive[1].toLowerCase()}/${drive[2]}`.replace(/\/+$/, "");
}

export function hostFromDocker(source: string): string {
  const drive = /^\/([a-zA-Z])\/(.*)$/.exec(source);
  if (!drive) return source;
  return `${drive[1].toUpperCase()}:\\${drive[2].replace(/\//g, "\\")}`;
}

export function assertSharedFolder(folder: string): string {
  if (!folder.trim()) return "";
  if (!path.isAbsolute(folder)) throw new Error("Choose a full path for the shared folder.");
  const resolved = path.resolve(folder);
  if (resolved === path.parse(resolved).root) throw new Error("A whole drive cannot be shared.");
  const home = path.resolve(os.homedir());
  if (resolved.toLowerCase() === home.toLowerCase()) throw new Error("The home folder cannot be shared. Pick a folder inside it.");
  if (!existsSync(resolved)) throw new Error("That shared folder is not on this laptop.");
  const info = statSync(resolved);
  if (!info.isDirectory()) throw new Error("The shared folder has to be a directory.");
  return resolved;
}

export function runArgs(slug: string, draft: ComputerDraft, sharedHost: string): string[] {
  const args = [
    "run", "-d",
    "--name", containerName(slug),
    "--label", `mybot.profile=${slug.toLowerCase()}`,
    "--cpus", String(draft.cpus),
    "--memory", `${draft.memoryMb}m`,
    "--restart", "no",
    "--mount", `type=volume,source=${volumeName(slug)},target=/workspace`,
    "--workdir", "/workspace",
    "--entrypoint", "sleep",
  ];
  if (sharedHost) args.push("--mount", `type=bind,source=${dockerSource(sharedHost)},target=/shared`);
  args.push(draft.image, "infinity");
  if (args.includes("-p") || args.includes("--publish") || args.includes("--network=host")) {
    throw new Error("The container was not started.");
  }
  return args;
}

export function terminalPlans(slug: string): { file: string; args: string[] }[] {
  const name = containerName(slug);
  const execArgs = ["exec", "-it", name, "bash"];
  return [
    { file: "wt.exe", args: ["-w", "0", "nt", "docker", ...execArgs] },
    { file: "cmd.exe", args: ["/d", "/c", "start", "Elevate OS computer", "docker", ...execArgs] },
  ];
}

function cleanDraft(slug: string, draft: ComputerDraft): ComputerDraft {
  assertSlug(slug);
  const mode = draft.mode === "container" ? "container" : "laptop";
  const image = (draft.image || DEFAULT_IMAGE).trim();
  if (!IMAGE.test(image)) throw new Error("That image name cannot be saved.");
  const cpus = Number(draft.cpus);
  const memoryMb = Math.round(Number(draft.memoryMb));
  if (!Number.isFinite(cpus) || cpus < 0.5 || cpus > 8) throw new Error("CPU must be between 0.5 and 8.");
  if (!Number.isFinite(memoryMb) || memoryMb < 512 || memoryMb > 8192) throw new Error("Memory must be between 512 MB and 8 GB.");
  return {
    mode,
    image,
    cpus,
    memoryMb,
    sharedFolder: mode === "container" ? assertSharedFolder(draft.sharedFolder || "") : "",
  };
}

function readTerminal(profileDir: string): Record<string, unknown> {
  const file = path.join(profileDir, "config.yaml");
  if (!existsSync(file)) return {};
  try {
    const parsed = parseYaml(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object") return {};
    const terminal = (parsed as { terminal?: unknown }).terminal;
    return terminal && typeof terminal === "object" ? terminal as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function sharedFromVolumes(slug: string, volumes: unknown): string {
  if (!Array.isArray(volumes)) return "";
  const own = `${volumeName(slug)}:/workspace`;
  for (const entry of volumes) {
    if (typeof entry !== "string" || entry === own) continue;
    const match = /^(.*):\/shared$/.exec(entry);
    if (match?.[1]) return hostFromDocker(match[1]);
  }
  return "";
}

export function readComputer(profileDir: string, slug: string): ComputerConfig {
  assertSlug(slug);
  const terminal = readTerminal(profileDir);
  const backend = typeof terminal.backend === "string" ? terminal.backend : "local";
  const mode = backend === "docker" ? "container" : "laptop";
  const image = typeof terminal.docker_image === "string" && terminal.docker_image.trim()
    ? terminal.docker_image.trim()
    : DEFAULT_IMAGE;
  const cpus = typeof terminal.container_cpu === "number" ? terminal.container_cpu : DEFAULT_CPUS;
  const memoryMb = typeof terminal.container_memory === "number" ? terminal.container_memory : DEFAULT_MEMORY_MB;
  return {
    mode,
    backend,
    image,
    cpus,
    memoryMb,
    volume: volumeName(slug),
    sharedFolder: sharedFromVolumes(slug, terminal.docker_volumes),
    protected: false,
  };
}

export function saveComputer(profileDir: string, slug: string, draft: ComputerDraft): ComputerConfig {
  assertWritableProfile(slug);
  const clean = cleanDraft(slug, draft);
  const file = path.join(profileDir, "config.yaml");
  const raw = existsSync(file) ? readFileSync(file, "utf8") : "";
  const doc = parseDocument(raw);
  if (doc.errors.length > 0) throw new Error("config.yaml could not be read, so the computer was left unchanged.");
  const volumes = clean.mode === "container"
    ? [clean.sharedFolder ? `${dockerSource(clean.sharedFolder)}:/shared` : "", `${volumeName(slug)}:/workspace`].filter(Boolean)
    : [];
  doc.setIn(["terminal", "backend"], clean.mode === "container" ? "docker" : "local");
  doc.setIn(["terminal", "docker_image"], clean.image);
  doc.setIn(["terminal", "container_cpu"], clean.cpus);
  doc.setIn(["terminal", "container_memory"], clean.memoryMb);
  doc.setIn(["terminal", "container_persistent"], true);
  doc.setIn(["terminal", "docker_persist_across_processes"], true);
  doc.setIn(["terminal", "docker_mount_cwd_to_workspace"], false);
  doc.setIn(["terminal", "cwd"], clean.mode === "container" ? "/workspace" : ".");
  doc.setIn(["terminal", "docker_volumes"], volumes);
  if (existsSync(file)) backupFile(profileDir, "config.yaml", file);
  const next = doc.toString();
  atomicWrite(file, next.endsWith("\n") ? next : `${next}\n`);
  return { ...readComputer(profileDir, slug), protected: false };
}

export function spawnCommand(file: string, args: string[], timeoutMs = 20000): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { shell: false, windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: 1, stdout, stderr: stderr || "The command took too long." });
    }, timeoutMs);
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
  });
}

function docker(run: CommandRunner, args: string[], timeoutMs?: number) {
  return run("docker", args, timeoutMs);
}

export async function computerStatus(slug: string, run: CommandRunner): Promise<ComputerStatus> {
  const name = containerName(slug);
  const version = await docker(run, ["version", "--format", "{{.Server.Version}}"], 8000);
  if (version.code !== 0) {
    return {
      installed: false,
      detail: "Docker is not installed on this laptop.",
      installUrl: DOCKER_INSTALL_URL,
      state: "missing",
      disk: null,
      volume: name,
    };
  }
  const inspect = await docker(run, ["inspect", "-f", "{{.State.Status}}", name], 8000);
  const state = inspect.code !== 0
    ? "missing"
    : inspect.stdout.trim() === "running"
      ? "running"
      : "stopped";
  let disk: string | null = null;
  if (state !== "missing") {
    const size = await docker(run, ["ps", "-a", "-s", "--filter", `name=^/${name}$`, "--format", "{{.Size}}"], 8000);
    const text = size.stdout.trim();
    disk = text || null;
  }
  return {
    installed: true,
    detail: state === "missing" ? "This bot has no container yet." : state === "running" ? "Container running." : "Container stopped.",
    installUrl: null,
    state,
    disk,
    volume: name,
  };
}

export async function startContainer(slug: string, profileDir: string, run: CommandRunner): Promise<ComputerStatus> {
  assertWritableProfile(slug);
  const config = readComputer(profileDir, slug);
  if (config.mode !== "container") throw new Error("Switch this bot to its own container before starting it.");
  const status = await computerStatus(slug, run);
  if (!status.installed) throw new Error("Docker is not installed on this laptop.");
  if (status.state === "running") return status;
  if (status.state === "stopped") {
    const started = await docker(run, ["start", containerName(slug)], 20000);
    if (started.code !== 0) throw new Error(started.stderr.trim() || "Docker did not start the container.");
    return computerStatus(slug, run);
  }
  const made = await docker(run, ["volume", "create", volumeName(slug)], 20000);
  if (made.code !== 0) throw new Error(made.stderr.trim() || "Docker did not create the volume.");
  const shared = config.sharedFolder ? assertSharedFolder(config.sharedFolder) : "";
  const started = await docker(run, runArgs(slug, {
    mode: "container",
    image: config.image,
    cpus: config.cpus,
    memoryMb: config.memoryMb,
    sharedFolder: shared,
  }, shared), 180000);
  if (started.code !== 0) throw new Error(started.stderr.trim() || "Docker did not start the container.");
  return computerStatus(slug, run);
}

export async function stopContainer(slug: string, run: CommandRunner): Promise<ComputerStatus> {
  assertWritableProfile(slug);
  const stopped = await docker(run, ["stop", containerName(slug)], 30000);
  if (stopped.code !== 0) throw new Error(stopped.stderr.trim() || "Docker did not stop the container.");
  return computerStatus(slug, run);
}

export async function resetContainer(slug: string, confirmation: string, run: CommandRunner): Promise<ComputerStatus> {
  assertWritableProfile(slug);
  assertSlug(slug);
  if (confirmation !== slug) throw new Error("Type the bot name to reset its computer.");
  await docker(run, ["rm", "-f", containerName(slug)], 30000);
  await docker(run, ["volume", "rm", volumeName(slug)], 30000);
  return computerStatus(slug, run);
}
