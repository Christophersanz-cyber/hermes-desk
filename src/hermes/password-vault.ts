import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import type { Cipher } from "./secret-box";
import type { VaultEntry } from "../shared/types";

type Stored = { id: string; name: string; sealed: string };

function filePath(dataDir: string): string {
  return path.join(dataDir, "vault.json");
}

function readAll(dataDir: string): Stored[] {
  try {
    const parsed = JSON.parse(readFileSync(filePath(dataDir), "utf8")) as { entries?: Stored[] };
    return Array.isArray(parsed.entries) ? parsed.entries.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && typeof item.sealed === "string") : [];
  } catch {
    return [];
  }
}

export function vaultProtectionLabel(platform: string, available: boolean): string {
  if (!available) return "This computer cannot encrypt secrets. Nothing is stored.";
  const kept = " The value is stored and never filled into chat.";
  if (platform === "win32") return `Vault values are encrypted with Windows DPAPI. They are not shown in chat.${kept}`;
  return `Vault values are encrypted with the operating system store. Windows DPAPI is used on Windows. Values are not shown in chat.${kept}`;
}

export function listVault(dataDir: string): VaultEntry[] {
  return readAll(dataDir).map((item) => ({ id: item.id, name: item.name }));
}

export function putVault(dataDir: string, cipher: Cipher, name: string, secret: string): VaultEntry {
  const cleanName = name.trim().slice(0, 80);
  const cleanSecret = secret.trim();
  if (!cleanName || !cleanSecret || cleanSecret.length > 4000) throw new Error("A vault entry needs a name and a value.");
  const entries = readAll(dataDir);
  const existing = entries.find((item) => item.name.toLowerCase() === cleanName.toLowerCase());
  const id = existing?.id ?? randomBytes(4).toString("hex");
  const sealed = cipher.encrypt(cleanSecret);
  const next = { id, name: cleanName, sealed };
  const index = entries.findIndex((item) => item.id === id);
  if (index >= 0) entries[index] = next;
  else entries.push(next);
  atomicWrite(filePath(dataDir), JSON.stringify({ entries }, null, 2));
  return { id, name: cleanName };
}

export function removeVault(dataDir: string, id: string): void {
  if (!/^[a-f0-9]{8}$/.test(id)) throw new Error("That vault entry is not on this computer.");
  const entries = readAll(dataDir);
  const next = entries.filter((item) => item.id !== id);
  if (next.length === entries.length) throw new Error("That vault entry is not on this computer.");
  atomicWrite(filePath(dataDir), JSON.stringify({ entries: next }, null, 2));
}

export function vaultRequest(text: string): { name: string; secret: string | null } | null {
  const named = /^(?:please\s+)?(?:save|store)\s+(?:a\s+)?(?:vault entry|password)\s+(?:named|for)\s+([^:\n]{1,80})(?::\s*([\s\S]+))?$/i.exec(text.trim());
  if (!named) return null;
  const name = named[1].trim();
  if (!name) return null;
  const secret = named[2]?.trim() ?? "";
  if (!secret) return { name, secret: null };
  if (secret.length > 4000) return null;
  return { name, secret };
}
