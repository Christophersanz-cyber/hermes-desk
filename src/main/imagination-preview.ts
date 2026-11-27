import { imaginationViewUrl } from "../shared/imagination";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_BYTES = 8_000_000;

export async function previewImaginationFile(port: number, file: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = imaginationViewUrl(port, file);
  if (!url) return "";
  let response: Response;
  try {
    response = await fetchImpl(url);
  } catch {
    return "";
  }
  if (!response.ok) return "";
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) return "";
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return "";
  return `data:${type};base64,${bytes.toString("base64")}`;
}
