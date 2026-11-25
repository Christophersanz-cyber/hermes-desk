import type { ToolSpec } from "./tools";

export const IMAGINATION_TOOL_ID = "your-imagination";
export const IMAGINE_CAPABILITY_ID = "imagine";

export type ImaginationSettings = {
  appPath: string;
  comfyPath: string;
  appPort: number;
  comfyPort: number;
  mediaHub: string;
  shareMedia: boolean;
};

export type ImagineAction = "library" | "generate" | "film" | "progress" | "interrupt" | "clear";

export type ImaginationStatus = {
  appUp: boolean;
  comfyUp: boolean;
  busy: boolean;
  driveMessage: string;
  detail: string;
  logs: string[];
};

export const DEFAULT_IMAGINATION: ImaginationSettings = {
  appPath: "C:\\Project\\your imagination",
  comfyPath: "C:\\Project\\ComfyUI_windows_portable",
  appPort: 7860,
  comfyPort: 8188,
  mediaHub: "J:\\My Drive\\Comfyui Media Hub",
  shareMedia: false,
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
  };
}

export function imaginationOrigin(settings: ImaginationSettings): string {
  return `http://127.0.0.1:${settings.appPort}`;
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
  if (verb === "film" || /\b(storyboard|film clip|film job)\b/i.test(input)) return "film";
  return "generate";
}

export function imagineMode(input: string): "t2i" | "video" | "edit" {
  if (/\bvideo\b/i.test(input)) return "video";
  if (/\bedit\b/i.test(input)) return "edit";
  return "t2i";
}

export function imagineMetadata(fields: { promptId?: string; status: string; pct?: number; file?: string }): string {
  const parts = [`status=${fields.status}`];
  if (fields.promptId) parts.push(`prompt_id=${fields.promptId}`);
  if (typeof fields.pct === "number" && Number.isFinite(fields.pct)) parts.push(`pct=${Math.max(0, Math.min(100, Math.round(fields.pct)))}`);
  if (fields.file) parts.push(`file=${fields.file.replace(/[\r\n]/g, " ").slice(0, 120)}`);
  return parts.join(" ");
}

export function imagineCard(text: string): { status: string; pct: number; promptId: string; file: string } | null {
  if (!/\bstatus=/.test(text) && !/\bpct=/.test(text)) return null;
  const read = (key: string) => new RegExp(`(?:^|\\s)${key}=([^\\s]+)`).exec(text)?.[1] ?? "";
  const pct = Number(read("pct"));
  return {
    status: read("status") || "running",
    pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
    promptId: read("prompt_id"),
    file: read("file"),
  };
}
