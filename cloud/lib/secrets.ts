import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSecret(value: string, pepper = ""): string {
  return createHash("sha256").update(`${pepper}\0${value}`).digest("hex");
}

export function hashesMatch(value: string, pepper: string, hash: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(hash)) return false;
  const got = Buffer.from(hashSecret(value, pepper), "hex");
  const want = Buffer.from(hash, "hex");
  return timingSafeEqual(got, want);
}
