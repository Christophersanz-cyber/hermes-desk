import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Cipher } from "../hermes/secret-box";
import type { CimSection } from "./cim";
import { defaultCimSections } from "./cim";

export class CimCacheStore {
  private readonly dir: string;

  constructor(dataDir: string, private readonly cipher: Cipher | undefined) {
    this.dir = path.join(dataDir, "elevation", "cim");
    mkdirSync(this.dir, { recursive: true });
  }

  private file(engagementId: string): string {
    const safe = engagementId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    return path.join(this.dir, `${safe}.bin`);
  }

  read(engagementId: string): CimSection[] | null {
    const file = this.file(engagementId);
    if (!existsSync(file)) return null;
    try {
      const raw = readFileSync(file, "utf8").trim();
      if (!raw) return null;
      const plain = this.cipher ? this.cipher.decrypt(raw) : raw;
      const parsed = JSON.parse(plain) as CimSection[];
      return Array.isArray(parsed) && parsed.length ? parsed : null;
    } catch {
      return null;
    }
  }

  write(engagementId: string, sections: CimSection[]): void {
    const plain = JSON.stringify(sections);
    const stored = this.cipher ? this.cipher.encrypt(plain) : plain;
    writeFileSync(this.file(engagementId), `${stored}\n`, { encoding: "utf8", mode: 0o600 });
  }
}

export function mergeCimSections(remote: CimSection[] | null, cached: CimSection[] | null): CimSection[] {
  if (remote?.length) return remote;
  if (cached?.length) return cached;
  return defaultCimSections();
}