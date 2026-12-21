import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import type { Cipher } from "../hermes/secret-box";

export type StoredElevationSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: { id: string; email?: string };
};

export class ElevationSessionStore {
  private readonly file: string;

  constructor(dataDir: string, private readonly cipher: Cipher | undefined) {
    const dir = path.join(dataDir, "elevation");
    mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "session.bin");
  }

  read(): StoredElevationSession | null {
    if (!existsSync(this.file)) return null;
    try {
      const raw = readFileSync(this.file, "utf8").trim();
      if (!raw) return null;
      const plain = this.cipher ? this.cipher.decrypt(raw) : raw;
      const parsed = JSON.parse(plain) as StoredElevationSession;
      if (typeof parsed.access_token !== "string" || typeof parsed.refresh_token !== "string") return null;
      if (!parsed.user || typeof parsed.user.id !== "string") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  write(session: StoredElevationSession): void {
    const plain = JSON.stringify(session);
    const stored = this.cipher ? this.cipher.encrypt(plain) : plain;
    writeFileSync(this.file, `${stored}\n`, { encoding: "utf8", mode: 0o600 });
  }

  clear(): void {
    if (!existsSync(this.file)) return;
    try { unlinkSync(this.file); } catch { /* ignore */ }
  }
}