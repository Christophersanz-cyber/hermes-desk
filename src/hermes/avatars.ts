import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite, assertInside } from "./atomic";
import { PERSONA_READ_MS, withTimeout } from "../shared/deadline";

const OWNER = /^[a-z][a-z0-9_-]{0,63}$/;
const RELATIVE = /^avatars\/[a-z0-9][a-z0-9_-]{0,63}\.(png|webp)$/i;
const MAX_BYTES = 400_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type AvatarPicture = {
  mime: "image/png" | "image/webp";
  base64: string;
};

export function saveAvatarFile(dataDir: string, owner: string, picture: AvatarPicture): string {
  const name = owner.trim().toLowerCase();
  if (!OWNER.test(name)) throw new Error("That picture could not be saved.");
  if (picture.base64.length > MAX_BYTES * 2) {
    throw new Error("That picture is too large to store. Elevate OS saves a 256 pixel image as a file instead.");
  }
  const bytes = Buffer.from(picture.base64, "base64");
  const webp = picture.mime === "image/webp";
  if (bytes.length < 16 || bytes.length > MAX_BYTES) {
    throw new Error("That picture is too large to store. Elevate OS saves a 256 pixel image as a file instead.");
  }
  if (webp) {
    if (bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WEBP") {
      throw new Error("That picture could not be saved.");
    }
  } else if (!bytes.subarray(0, 8).equals(PNG)) {
    throw new Error("That picture could not be saved.");
  }
  const dir = path.join(dataDir, "avatars");
  mkdirSync(dir, { recursive: true });
  const relative = `avatars/${name}.${webp ? "webp" : "png"}`;
  const full = assertInside(dir, path.join(dataDir, relative));
  atomicWrite(full, bytes);
  return relative;
}

export async function readAvatarDataUrl(dataDir: string, relative: string): Promise<string> {
  if (!RELATIVE.test(relative)) throw new Error("That picture could not be read.");
  const dir = path.join(dataDir, "avatars");
  mkdirSync(dir, { recursive: true });
  const full = assertInside(dir, path.join(dataDir, relative));
  const bytes = await withTimeout(readFile(full), PERSONA_READ_MS, "That picture could not be read.");
  if (bytes.length > MAX_BYTES) throw new Error("That picture could not be read.");
  const mime = relative.toLowerCase().endsWith(".webp") ? "image/webp" : "image/png";
  return `data:${mime};base64,${bytes.toString("base64")}`;
}
