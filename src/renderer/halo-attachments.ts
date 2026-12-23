export const HALO_ATTACHMENT_EXTENSIONS = new Set([
  "pdf", "docx", "txt", "csv", "xlsx",
  "png", "jpg", "jpeg", "gif", "webp", "heic", "heif",
  "md", "markdown", "json", "xml", "html", "htm", "css",
  "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "yml", "yaml", "log", "ini", "toml",
]);

export const HALO_ATTACHMENT_MAX_COUNT = 8;
export const HALO_PDF_MAX_BYTES = 12_000_000;
export const HALO_ATTACHMENT_MAX_BYTES = 4_000_000;
export const HALO_ATTACHMENT_LIMIT_TEXT = "Elevate OS reads PDFs up to 12 MB and other attachments up to 4 MB.";
export const HALO_ATTACHMENT_TYPE = "Elevate OS can attach a PDF, Word document, Excel sheet, text, Markdown, code, CSV, or photo.";
export const HALO_ATTACHMENT_TOO_MANY = "Elevate OS can attach up to 8 files at a time.";
export const HALO_ATTACHMENT_EMPTY = "That file is empty.";

export type HaloAttachment = { name: string; path: string; bytes?: number };

export function haloExtension(name: string): string {
  const leaf = name.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  if (dot <= 0) return "";
  return leaf.slice(dot + 1).toLowerCase();
}

export function haloByteLimit(name: string): number {
  return haloExtension(name) === "pdf" ? HALO_PDF_MAX_BYTES : HALO_ATTACHMENT_MAX_BYTES;
}

export function haloFileDecision(name: string, size: number): "ok" | "skip" | "large" | "empty" | "type" {
  if (!name || name === ".env" || name.endsWith(".env")) return "skip";
  if (!HALO_ATTACHMENT_EXTENSIONS.has(haloExtension(name))) return "type";
  if (size > haloByteLimit(name)) return "large";
  if (size <= 0) return "empty";
  return "ok";
}

export function haloAttachError(name: string, decision: "skip" | "large" | "empty" | "type"): string {
  if (decision === "large") return `${name} is too large. ${HALO_ATTACHMENT_LIMIT_TEXT}`;
  if (decision === "empty") return HALO_ATTACHMENT_EMPTY;
  if (decision === "type" || decision === "skip") return HALO_ATTACHMENT_TYPE;
  return HALO_ATTACHMENT_TYPE;
}

export function mergeHaloAttachments(current: HaloAttachment[], incoming: HaloAttachment[]): { files: HaloAttachment[]; error: string } {
  const files = [...current];
  let error = "";
  for (const file of incoming) {
    if (files.some((row) => row.path === file.path)) continue;
    if (files.length >= HALO_ATTACHMENT_MAX_COUNT) {
      error = HALO_ATTACHMENT_TOO_MANY;
      break;
    }
    files.push(file);
  }
  return { files, error };
}

export function filesFromDataTransfer(list: FileList | File[] | null | undefined): File[] {
  if (!list) return [];
  return [...list];
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
