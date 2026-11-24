import { iconDataAllowed } from "../shared/tools";

const MAX_BYTES = 200_000;

function mimeFor(bytes: Buffer, header: string | null): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && bytes.subarray(0, 3).toString("ascii") === "GIF") return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return "image/x-icon";
  if (header?.includes("image/svg")) return null;
  return null;
}

function asDataUrl(bytes: Buffer, header: string | null): string | null {
  if (bytes.length < 16 || bytes.length > MAX_BYTES) return null;
  const mime = mimeFor(bytes, header);
  if (!mime) return null;
  const data = `data:${mime};base64,${bytes.toString("base64")}`;
  return iconDataAllowed(data) ? data : null;
}

async function readImage(url: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  try {
    const response = await fetch(parsed, {
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": "my-bot", accept: "image/*,*/*;q=0.8" },
    });
    if (!response.ok || !response.url.startsWith("https:")) return null;
    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return asDataUrl(bytes, response.headers.get("content-type"));
  } catch {
    return null;
  }
}

function iconLinks(html: string, base: string): string[] {
  const found: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel=["'][^"']*icon/i.test(tag)) continue;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol === "https:") found.push(url.toString());
    } catch {
      /* skip a bad href */
    }
  }
  return found;
}

export async function faviconDataUrl(pageUrl: string): Promise<string | null> {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return null;
  }
  if (page.protocol !== "https:" || page.username || page.password) return null;
  const candidates: string[] = [];
  try {
    const response = await fetch(page, {
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": "my-bot", accept: "text/html" },
    });
    const type = response.headers.get("content-type") || "";
    const length = Number(response.headers.get("content-length") || 0);
    if (response.ok && response.url.startsWith("https:") && type.includes("text/html") && (length === 0 || length < 400_000)) {
      const html = (await response.text()).slice(0, 100_000);
      candidates.push(...iconLinks(html, response.url));
    }
  } catch {
    /* the start page can be a login wall; the icon path below still runs */
  }
  candidates.push(new URL("/favicon.ico", page.origin).toString());
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const image = await readImage(candidate);
    if (image) return image;
    if (seen.size >= 4) break;
  }
  return null;
}

export function imageFileDataUrl(bytes: Buffer): string | null {
  return asDataUrl(bytes, null);
}
