import type { ToolSpec } from "./tools";

export const IMAGINATION_TOOL_ID = "your-imagination";
export const IMAGINE_CAPABILITY_ID = "imagine";

export type ImaginationRuntime = "windows" | "docker";

export const IMAGINATION_CONTAINER = "mybot-imagination";
export const IMAGINATION_IMAGE = "mybot-imagination:local";

export type ImaginationSettings = {
  appPath: string;
  comfyPath: string;
  appPort: number;
  comfyPort: number;
  mediaHub: string;
  shareMedia: boolean;
  runtime: ImaginationRuntime;
  stagingPath: string;
  castPath: string;
  memoryLimit: string;
};

export type ImagineAction = "library" | "generate" | "film" | "progress" | "interrupt" | "clear" | "cast";

export type CastCard = { name: string; aliases?: string[] };

export type ImaginationStatus = {
  appUp: boolean;
  comfyUp: boolean;
  busy: boolean;
  driveMessage: string;
  detail: string;
  error: string;
  phase: "idle" | "starting" | "stopping";
  logs: string[];
  runtime: ImaginationRuntime;
  container: string;
};

export const DEFAULT_IMAGINATION: ImaginationSettings = {
  appPath: "C:\\Project\\your imagination",
  comfyPath: "C:\\Project\\ComfyUI_windows_portable",
  appPort: 7860,
  comfyPort: 8188,
  mediaHub: "J:\\My Drive\\Comfyui Media Hub",
  shareMedia: false,
  runtime: "docker",
  stagingPath: "C:\\ProgramData\\MyBot\\imagination-staging",
  castPath: "C:\\Project\\Your Imagination Cast",
  memoryLimit: "",
};

function cleanPath(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim();
  if (!text || text.length > 240 || /[\0\r\n]/.test(text)) return fallback;
  return text;
}

function cleanPort(value: unknown, fallback: number): number {
  const port = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fallback;
  return port;
}

export function cleanImagination(value: unknown): ImaginationSettings {
  const row = value && typeof value === "object" ? value as Partial<ImaginationSettings> : {};
  return {
    appPath: cleanPath(row.appPath, DEFAULT_IMAGINATION.appPath),
    comfyPath: cleanPath(row.comfyPath, DEFAULT_IMAGINATION.comfyPath),
    appPort: cleanPort(row.appPort, DEFAULT_IMAGINATION.appPort),
    comfyPort: cleanPort(row.comfyPort, DEFAULT_IMAGINATION.comfyPort),
    mediaHub: cleanPath(row.mediaHub, DEFAULT_IMAGINATION.mediaHub),
    shareMedia: row.shareMedia === true,
    runtime: row.runtime === "windows" ? "windows" : "docker",
    stagingPath: cleanPath(row.stagingPath, DEFAULT_IMAGINATION.stagingPath),
    castPath: cleanPath(row.castPath, DEFAULT_IMAGINATION.castPath),
    memoryLimit: cleanMemoryLimit(row.memoryLimit),
  };
}

function cleanMemoryLimit(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text) return "";
  if (!/^\d+(?:\.\d+)?[gGmM]$/.test(text)) return "";
  return text.toLowerCase();
}

export function imaginationOrigin(settings: ImaginationSettings): string {
  return `http://127.0.0.1:${settings.appPort}`;
}

const PREVIEW_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/;

/** Preview bytes are loaded by the main process. The page only receives a data URL. */
export function imaginationViewUrl(port: number, file: string): string {
  const name = file.trim();
  if (!PREVIEW_FILE.test(name) || name.includes("..")) return "";
  const clean = Math.trunc(Number(port));
  if (!Number.isInteger(clean) || clean < 1 || clean > 65535) return "";
  return `http://127.0.0.1:${clean}/api/view?filename=${encodeURIComponent(name)}`;
}

export function applyImaginationTool(tool: ToolSpec, settings: ImaginationSettings): ToolSpec {
  if (tool.id !== IMAGINATION_TOOL_ID) return tool;
  return {
    ...tool,
    url: imaginationOrigin(settings),
    hosts: [`127.0.0.1:${settings.appPort}`],
  };
}

export function loopbackImagination(url: string, toolHosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || parsed.username || parsed.password) return false;
  return toolHosts.includes(`127.0.0.1:${parsed.port}`);
}

export function queueBusy(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const row = body as { queue_running?: unknown; queue_pending?: unknown };
  const running = Array.isArray(row.queue_running) ? row.queue_running.length : 0;
  const pending = Array.isArray(row.queue_pending) ? row.queue_pending.length : 0;
  return running + pending > 0;
}

export function progressRunning(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const row = body as { prompt_id?: unknown; pct?: unknown };
  if (!row.prompt_id) return false;
  const pct = Number(row.pct);
  return Number.isFinite(pct) && pct < 100;
}

export function jobBusy(queue: unknown, progress: unknown): boolean {
  return queueBusy(queue) || progressRunning(progress);
}

export function mediaHubMessage(hub: string, mounted: (letter: string) => boolean): string {
  const match = /^([A-Za-z]):/.exec(hub.trim());
  if (!match) return "";
  if (mounted(match[1].toUpperCase())) return "";
  return `${match[1].toUpperCase()}: is not mounted. Your Imagination needs the media hub at ${hub}.`;
}

export const COMFY_EXTRA_ARGS = [
  "--lowvram",
  "--fast",
  "fp16_accumulation",
  "--preview-method",
  "auto",
  "--disable-auto-launch",
  "--disable-pinned-memory",
  "--disable-dynamic-vram",
] as const;

export function containerComfyArguments(port: number, hub = "/hub"): string[] {
  return [
    "ComfyUI/main.py",
    "--listen",
    "0.0.0.0",
    "--port",
    String(port),
    ...COMFY_EXTRA_ARGS,
    "--input-directory",
    `${hub}/input`,
    "--output-directory",
    `${hub}/output`,
    "--temp-directory",
    "/var/lib/mybot/tmp",
  ];
}

export function comfyArguments(settings: ImaginationSettings): string[] {
  const input = `${settings.mediaHub}\\input`;
  const output = `${settings.mediaHub}\\output`;
  return [
    "-s",
    "ComfyUI\\main.py",
    "--windows-standalone-build",
    "--fast",
    "fp16_accumulation",
    "--lowvram",
    "--preview-method",
    "auto",
    "--disable-auto-launch",
    "--listen",
    "127.0.0.1",
    "--port",
    String(settings.comfyPort),
    "--use-sage-attention",
    "--input-directory",
    input,
    "--output-directory",
    output,
  ];
}

export function imagineAction(action: string, input: string): ImagineAction {
  const verb = action.trim().toLowerCase();
  if (verb === "clear") return "clear";
  if (verb === "interrupt" || verb === "delete" || verb === "remove") return "interrupt";
  if (verb === "library") return "library";
  if (verb === "progress") return "progress";
  if (verb === "cast" || verb === "list-cast" || verb === "list_cast") return "cast";
  if (verb === "film" || /\b(storyboard|film clip|film job)\b/i.test(input)) return "film";
  if (/\b(list|show|who).{0,24}\bcast\b|\bcast cards\b/i.test(input)) return "cast";
  return "generate";
}

export function imagineJobOptions(input: string): { steps?: number; width?: number; height?: number } {
  const stepsMatch = /\bsteps\s*[:=]\s*(\d{1,3})\b/i.exec(input);
  const sizeMatch = /\b(\d{2,4})\s*[x×]\s*(\d{2,4})\b/i.exec(input);
  const widthMatch = /\bwidth\s*[:=]\s*(\d{2,4})\b/i.exec(input);
  const heightMatch = /\bheight\s*[:=]\s*(\d{2,4})\b/i.exec(input);
  const options: { steps?: number; width?: number; height?: number } = {};
  if (stepsMatch) {
    const steps = Number(stepsMatch[1]);
    if (steps >= 1 && steps <= 150) options.steps = steps;
  }
  const width = sizeMatch ? Number(sizeMatch[1]) : widthMatch ? Number(widthMatch[1]) : 0;
  const height = sizeMatch ? Number(sizeMatch[2]) : heightMatch ? Number(heightMatch[1]) : 0;
  if (width >= 64 && width <= 2048) options.width = width;
  if (height >= 64 && height <= 2048) options.height = height;
  return options;
}

export function imagineMode(input: string): "still" | "video" | "film" {
  if (/\b(film|storyboard)\b/i.test(input)) return "film";
  if (/\bvideo\b/i.test(input)) return "video";
  return "still";
}

export function castNames(input: string, cards: readonly CastCard[]): string[] {
  const found: string[] = [];
  for (const card of cards) {
    const labels = [card.name, ...(card.aliases ?? [])].filter((label) => label.trim().length > 0);
    const hit = labels.some((label) => new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(input));
    if (hit && !found.includes(card.name)) found.push(card.name);
  }
  return found;
}

export function imagineMetadata(fields: {
  promptId?: string;
  jobId?: string;
  status: string;
  pct?: number;
  file?: string;
  paths?: string;
  cast?: string;
  note?: string;
  error?: string;
}): string {
  const parts = [`status=${fields.status}`];
  if (fields.jobId) parts.push(`id=${fields.jobId.replace(/[\r\n\s]/g, "")}`);
  if (fields.promptId) parts.push(`prompt_id=${fields.promptId.replace(/[\r\n\s]/g, "")}`);
  if (typeof fields.pct === "number" && Number.isFinite(fields.pct)) parts.push(`pct=${Math.max(0, Math.min(100, Math.round(fields.pct)))}`);
  if (fields.file) parts.push(`file=${fields.file.replace(/[\r\n\s]/g, "").slice(0, 180)}`);
  if (fields.cast) parts.push(`cast=${fields.cast.replace(/[\r\n\s]/g, "").slice(0, 180)}`);
  const lines = [parts.join(" ")];
  if (fields.paths) lines.push(`paths=${fields.paths.replace(/[\r\n]/g, " ").slice(0, 500)}`);
  if (fields.note) lines.push(`note=${fields.note.replace(/[\r\n]/g, " ").slice(0, 240)}`);
  if (fields.error) lines.push(`error=${fields.error.replace(/[\r\n]/g, " ").slice(0, 240)}`);
  return lines.join("\n");
}

export function imagineCard(text: string): { status: string; pct: number; promptId: string; file: string; cast: string; note: string; error: string } | null {
  if (!/\bstatus=/.test(text) && !/\bpct=/.test(text)) return null;
  const read = (key: string) => new RegExp(`(?:^|\\s)${key}=([^\\s]+)`).exec(text)?.[1] ?? "";
  const line = (key: string) => new RegExp(`(?:^|\\n)${key}=([^\\n]+)`).exec(text)?.[1]?.trim() ?? "";
  const pct = Number(read("pct"));
  return {
    status: read("status") || "running",
    pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
    promptId: read("prompt_id") || read("id"),
    file: read("file"),
    cast: read("cast"),
    note: line("note"),
    error: line("error"),
  };
}
