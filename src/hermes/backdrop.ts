import { existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite, assertInside } from "./atomic";
import { PERSONA_READ_MS, withTimeout } from "../shared/deadline";
import { cleanBackdropImage } from "../shared/backdrop";

const MAX_BYTES = 8_000_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DATA_URL = /^data:image\/(png|jpeg|jpg|webp);base64,([a-z0-9+/]+={0,2})$/i;

export type BackdropPicture = {
  mime: "image/png" | "image/jpeg" | "image/webp";
  bytes: Buffer;
};

function mimeOf(bytes: Buffer): BackdropPicture["mime"] | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function extOf(mime: BackdropPicture["mime"]): "png" | "jpg" | "webp" {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

export function pictureFromBytes(bytes: Buffer): BackdropPicture {
  if (bytes.length < 16 || bytes.length > MAX_BYTES) {
    throw new Error("That picture is too large. Choose an image under 8 MB.");
  }
  const mime = mimeOf(bytes);
  if (!mime) throw new Error("Choose a PNG, JPEG, or WebP picture.");
  return { mime, bytes };
}

export function pictureFromDataUrl(value: string): BackdropPicture {
  const match = DATA_URL.exec(value.trim());
  if (!match) throw new Error("Choose a PNG, JPEG, or WebP picture.");
  return pictureFromBytes(Buffer.from(match[2], "base64"));
}

function backdropDir(dataDir: string): string {
  const dir = path.join(dataDir, "backdrop");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function clearBackdropFile(dataDir: string): void {
  const dir = path.join(dataDir, "backdrop");
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (!/^custom\.(png|jpe?g|webp)$/i.test(name)) continue;
    try {
      unlinkSync(assertInside(dir, path.join(dir, name)));
    } catch {
      /* A leftover file is unused once settings no longer point at it. */
    }
  }
}

export function saveBackdropFile(dataDir: string, picture: BackdropPicture): string {
  const dir = backdropDir(dataDir);
  clearBackdropFile(dataDir);
  const relative = `backdrop/custom.${extOf(picture.mime)}`;
  const full = assertInside(dir, path.join(dataDir, relative));
  atomicWrite(full, picture.bytes);
  return relative;
}

export async function readBackdropDataUrl(dataDir: string, relative: string): Promise<string> {
  const cleaned = cleanBackdropImage(relative);
  if (!cleaned) throw new Error("That picture could not be read.");
  const dir = backdropDir(dataDir);
  const full = assertInside(dir, path.join(dataDir, cleaned));
  const bytes = await withTimeout(readFile(full), PERSONA_READ_MS, "That picture could not be read.");
  const picture = pictureFromBytes(bytes);
  return `data:${picture.mime};base64,${picture.bytes.toString("base64")}`;
}
