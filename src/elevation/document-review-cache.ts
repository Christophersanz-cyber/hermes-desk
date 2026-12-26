import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Cipher } from "../hermes/secret-box";
import type { ElevationDocumentReview } from "../shared/elevation";

export class DocumentReviewCacheStore {
  private readonly dir: string;

  constructor(dataDir: string, private readonly cipher: Cipher | undefined) {
    this.dir = path.join(dataDir, "elevation", "document-reviews");
    mkdirSync(this.dir, { recursive: true });
  }

  private file(engagementId: string): string {
    const safe = engagementId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    return path.join(this.dir, `${safe}.bin`);
  }

  read(engagementId: string): ElevationDocumentReview[] {
    const file = this.file(engagementId);
    if (!existsSync(file)) return [];
    try {
      const raw = readFileSync(file, "utf8").trim();
      if (!raw) return [];
      const plain = this.cipher ? this.cipher.decrypt(raw) : raw;
      const parsed = JSON.parse(plain) as ElevationDocumentReview[];
      return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row.id === "string") : [];
    } catch {
      return [];
    }
  }

  write(engagementId: string, reviews: ElevationDocumentReview[]): void {
    const plain = JSON.stringify(reviews);
    const stored = this.cipher ? this.cipher.encrypt(plain) : plain;
    writeFileSync(this.file(engagementId), `${stored}\n`, { encoding: "utf8", mode: 0o600 });
  }
}
