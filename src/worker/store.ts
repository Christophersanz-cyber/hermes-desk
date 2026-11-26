import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "../hermes/atomic";
import type { Cipher } from "../hermes/secret-box";

/**
 * Saved link state for the laptop worker. The worker token is sealed with the
 * existing secret box (Electron safeStorage) before it touches disk.
 */
export type WorkerRecord = {
  url: string;
  workerId: string;
  label: string;
  sealedToken: string;
  folders: string[];
  lastHeartbeatAt: string | null;
};

const EMPTY: WorkerRecord = { url: "", workerId: "", label: "", sealedToken: "", folders: [], lastHeartbeatAt: null };

export const WORKER_FILE = "cloud-worker.json";

function clean(raw: unknown): WorkerRecord {
  if (!raw || typeof raw !== "object") return { ...EMPTY, folders: [] };
  const row = raw as Record<string, unknown>;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const folders = Array.isArray(row.folders)
    ? [...new Set(row.folders.filter((item): item is string => typeof item === "string" && path.isAbsolute(item)))].slice(0, 20)
    : [];
  return {
    url: text(row.url, 300),
    workerId: text(row.workerId, 100),
    label: text(row.label, 80),
    sealedToken: text(row.sealedToken, 8000),
    folders,
    lastHeartbeatAt: typeof row.lastHeartbeatAt === "string" ? row.lastHeartbeatAt : null,
  };
}

export class WorkerStore {
  private readonly file: string;

  constructor(dataDir: string, private readonly cipher: Cipher | null) {
    this.file = path.join(dataDir, WORKER_FILE);
  }

  read(): WorkerRecord {
    if (!existsSync(this.file)) return { ...EMPTY, folders: [] };
    try {
      return clean(JSON.parse(readFileSync(this.file, "utf8")));
    } catch {
      return { ...EMPTY, folders: [] };
    }
  }

  private write(record: WorkerRecord): void {
    atomicWrite(this.file, JSON.stringify(record, null, 2));
  }

  patch(patch: Partial<Omit<WorkerRecord, "sealedToken">>): WorkerRecord {
    const next = clean({ ...this.read(), ...patch });
    this.write(next);
    return next;
  }

  /** Never returns the token to anything but the worker's own HTTP client. */
  readToken(): string {
    const sealed = this.read().sealedToken;
    if (!sealed || !this.cipher) return "";
    try {
      return this.cipher.decrypt(sealed);
    } catch {
      return "";
    }
  }

  saveLink(link: { url: string; workerId: string; label: string; token: string }): WorkerRecord {
    if (!this.cipher) throw new Error("This computer cannot encrypt secrets, so the laptop cannot be linked.");
    const current = this.read();
    const next = clean({
      ...current,
      url: link.url,
      workerId: link.workerId,
      label: link.label,
      sealedToken: this.cipher.encrypt(link.token),
      lastHeartbeatAt: null,
    });
    this.write(next);
    return next;
  }

  /** Forget the token and worker id. The cloud URL and folders stay so relinking is quick. */
  clearLink(): WorkerRecord {
    const current = this.read();
    const next = clean({ ...current, workerId: "", sealedToken: "", lastHeartbeatAt: null });
    this.write(next);
    return next;
  }

  linked(): boolean {
    const record = this.read();
    return Boolean(record.url && record.workerId && record.sealedToken);
  }
}
