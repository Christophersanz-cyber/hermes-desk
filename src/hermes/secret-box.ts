import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type Cipher = {
  encrypt: (plain: string) => string;
  decrypt: (stored: string) => string;
};

export function memoryCipher(): Cipher {
  const values = new Map<string, string>();
  let next = 0;
  return {
    encrypt(plain: string) {
      const id = `sealed-${next}`;
      next += 1;
      values.set(id, plain);
      return id;
    },
    decrypt(stored: string) {
      const value = values.get(stored);
      if (value === undefined) throw new Error("The saved secret could not be read.");
      return value;
    },
  };
}

export function electronCipher(safeStorage: {
  isEncryptionAvailable: () => boolean;
  encryptString: (value: string) => Buffer;
  decryptString: (value: Buffer) => string;
}): Cipher {
  return {
    encrypt(plain: string) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer cannot encrypt secrets.");
      return safeStorage.encryptString(plain).toString("base64");
    },
    decrypt(stored: string) {
      return safeStorage.decryptString(Buffer.from(stored, "base64"));
    },
  };
}

/**
 * AES-256-GCM cipher backed by a per-node 32-byte key file (0600) in dataDir.
 * Used on headless Linux nodes (e.g. Oracle Always Free) where Electron safeStorage is unavailable.
 */
export function fileKeyCipher(dataDir: string): Cipher {
  const keyFile = path.join(dataDir, ".vault-key");
  const loadKey = (): Buffer => {
    mkdirSync(dataDir, { recursive: true });
    if (existsSync(keyFile)) {
      const existing = readFileSync(keyFile);
      if (existing.length === 32) return existing;
    }
    const fresh = randomBytes(32);
    writeFileSync(keyFile, fresh, { mode: 0o600 });
    try { chmodSync(keyFile, 0o600); } catch { /* Windows / restricted FS */ }
    return fresh;
  };
  const key = loadKey();
  return {
    encrypt(plain: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `gcm1:${Buffer.concat([iv, tag, encrypted]).toString("base64")}`;
    },
    decrypt(stored: string) {
      if (!stored.startsWith("gcm1:")) throw new Error("The saved secret could not be read.");
      const raw = Buffer.from(stored.slice(5), "base64");
      if (raw.length < 28) throw new Error("The saved secret could not be read.");
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const body = raw.subarray(28);
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
    },
  };
}
