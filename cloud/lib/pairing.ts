import { randomBytes } from "node:crypto";

/** Same alphabet as PAIRING_ALPHABET in src/shared/mobile.ts. Cloud does not import outside this folder. */
export const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizePairingCode(value: string): string {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .split("")
    .filter((ch) => PAIRING_ALPHABET.includes(ch))
    .join("");
}

export function formatPairingCode(code: string): string {
  const normal = normalizePairingCode(code);
  if (normal.length === 8) return `${normal.slice(0, 4)}-${normal.slice(4)}`;
  return normal;
}

export function newPairingCode(): string {
  const bytes = randomBytes(8);
  let code = "";
  for (const byte of bytes) code += PAIRING_ALPHABET[byte % PAIRING_ALPHABET.length];
  return formatPairingCode(code);
}
