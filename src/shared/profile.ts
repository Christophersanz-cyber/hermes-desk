export const OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1";
export const AVATAR_COLORS = ["#116dd2", "#111111", "#7ddec4", "#ffd27a", "#ffb0c2", "#d4c4ff"] as const;

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;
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
  if (!value || value.length > 180_000 || /[\r\n\0]/.test(value)) return false;
  if (IMAGE.test(value) || COLOR.test(value)) return true;
  return value.length <= 8 && !/[\s\\/]/.test(value);
}

export function ollamaModelName(value: string): boolean {
  return MODEL_NAME.test(value);
}
