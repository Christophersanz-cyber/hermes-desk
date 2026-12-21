import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Cipher } from "../hermes/secret-box";
import { emptyWorkbook, parseWorkbookJson, serializeWorkbook, type FinancialWorkbook } from "./workbook";

export class WorkbookCacheStore {
  private readonly dir: string;

  constructor(dataDir: string, private readonly cipher: Cipher | undefined) {
    this.dir = path.join(dataDir, "elevation", "workbooks");
    mkdirSync(this.dir, { recursive: true });
  }

  private file(engagementId: string): string {
    const safe = engagementId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
    return path.join(this.dir, `${safe}.bin`);
  }

  read(engagementId: string): FinancialWorkbook | null {
    const file = this.file(engagementId);
    if (!existsSync(file)) return null;
    try {
      const raw = readFileSync(file, "utf8").trim();
      if (!raw) return null;
      const plain = this.cipher ? this.cipher.decrypt(raw) : raw;
      return parseWorkbookJson(plain, engagementId);
    } catch {
      return null;
    }
  }

  write(workbook: FinancialWorkbook): void {
    const plain = serializeWorkbook({ ...workbook, syncPending: workbook.syncPending });
    const stored = this.cipher ? this.cipher.encrypt(plain) : plain;
    writeFileSync(this.file(workbook.engagementId), `${stored}\n`, { encoding: "utf8", mode: 0o600 });
  }

  clear(engagementId: string): void {
    const file = this.file(engagementId);
    if (!existsSync(file)) return;
    try { unlinkSync(file); } catch { /* ignore */ }
  }
}

export function mergeCachedWorkbook(engagementId: string, remote: FinancialWorkbook | null, cached: FinancialWorkbook | null): FinancialWorkbook {
  if (!remote && !cached) return emptyWorkbook(engagementId);
  if (!remote) return cached ?? emptyWorkbook(engagementId);
  if (!cached) return remote;
  if (cached.syncPending) {
    const remoteTime = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
    const cacheTime = cached.updatedAt ? Date.parse(cached.updatedAt) : 0;
    if (cacheTime >= remoteTime) return { ...cached, workbookId: remote.workbookId ?? cached.workbookId };
  }
  return remote;
}