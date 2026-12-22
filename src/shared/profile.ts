export const OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1";
export const AVATAR_COLORS = ["#116dd2", "#111111", "#7ddec4", "#ffd27a", "#ffb0c2", "#d4c4ff"] as const;

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;
const AVATAR_FILE = /^avatars\/[a-z0-9][a-z0-9_-]{0,63}\.(png|webp)$/i;
export const AVATAR_DATA_LIMIT = 180_000;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;

export type AccountProfile = {
  schema: 1;
  displayName: string;
  avatar: string;
};

export function cleanDisplayName(value: string): string | null {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || name.length > 40 || /[\r\n\0]/.test(value)) return null;
  return name;
}

export function cleanTitle(value: string): string | null {
  const title = value.replace(/\s+/g, " ").trim();
  if (title.length > 80 || /[\r\n\0]/.test(value)) return null;
  return title;
}

export function avatarAllowed(value: string): boolean {
  if (!value || /[\r\n\0]/.test(value)) return false;
  if (AVATAR_FILE.test(value)) return true;
  if (value.length > AVATAR_DATA_LIMIT) return false;
  if (IMAGE.test(value) || COLOR.test(value)) return true;
  return value.length <= 8 && !/[\s\\/]/.test(value);
}

export function avatarRejection(value: string): string | null {
  if (avatarAllowed(value)) return null;
  const photo = value.startsWith("data:image/png") || value.startsWith("data:image/jpeg") || value.startsWith("data:image/webp");
  if (photo && value.length > AVATAR_DATA_LIMIT) {
    return "That picture is too large to store. Elevate OS saves a 256 pixel image as a file instead.";
  }
  return "That avatar cannot be saved.";
}

export function ollamaModelName(value: string): boolean {
  return MODEL_NAME.test(value);
}
