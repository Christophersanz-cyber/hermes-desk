import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import { DEFAULT_MOBILE_PORT, PAIRING_ALPHABET, formatPairingCode, usablePort } from "../shared/mobile";

export type StoredDevice = {
  id: string;
  name: string;
  tokenHash: string;
  createdAt: string;
  lastSeen: string | null;
};

type MobileFile = {
  schema: 1;
  enabled: boolean;
  port?: number;
  devices: StoredDevice[];
};

const HASH = /^[a-f0-9]{64}$/;

export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function newPairingCode(): string {
  const bytes = randomBytes(8);
  let code = "";
  for (const byte of bytes) code += PAIRING_ALPHABET[byte % PAIRING_ALPHABET.length];
  return formatPairingCode(code);
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function secretsMatch(secret: string, hash: string): boolean {
  if (!HASH.test(hash)) return false;
  const got = Buffer.from(hashSecret(secret), "hex");
  const want = Buffer.from(hash, "hex");
  return timingSafeEqual(got, want);
}

function cleanDevice(value: unknown): StoredDevice | null {
  if (!value || typeof value !== "object") return null;
  const record = value as StoredDevice;
  if (!/^[a-z0-9-]{8,80}$/i.test(record.id || "")) return null;
  if (!HASH.test(record.tokenHash || "")) return null;
  const name = String(record.name || "Phone").replace(/[^\w .+-]/g, "").trim().slice(0, 40) || "Phone";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : new Date().toISOString();
  const lastSeen = typeof record.lastSeen === "string" ? record.lastSeen : null;
  return { id: record.id, name, tokenHash: record.tokenHash, createdAt, lastSeen };
}

export class MobileStore {
  private enabled = false;
  private port = DEFAULT_MOBILE_PORT;
  private devices: StoredDevice[] = [];

  constructor(private readonly dataDir: string) {
    const file = this.file();
    if (!existsSync(file)) return;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<MobileFile>;
      this.enabled = parsed.enabled === true;
      this.port = typeof parsed.port === "number" && usablePort(parsed.port) ? parsed.port : DEFAULT_MOBILE_PORT;
      this.devices = Array.isArray(parsed.devices)
        ? parsed.devices.map(cleanDevice).filter((device): device is StoredDevice => device !== null).slice(0, 24)
        : [];
    } catch {
      this.enabled = false;
      this.devices = [];
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.persist();
  }

  preferredPort(): number {
    return this.port;
  }

  setPreferredPort(port: number): void {
    if (!usablePort(port) || this.port === port) return;
    this.port = port;
    this.persist();
  }

  list(): StoredDevice[] {
    return this.devices.map((device) => ({ ...device }));
  }

  add(name: string, token: string): StoredDevice {
    const device: StoredDevice = {
      id: randomBytes(8).toString("hex"),
      name: name.replace(/[^\w .+-]/g, "").trim().slice(0, 40) || "Phone",
      tokenHash: hashSecret(token),
      createdAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
    };
    this.devices = [...this.devices, device].slice(-24);
    this.persist();
    return device;
  }

  findToken(token: string): StoredDevice | null {
    return this.devices.find((device) => secretsMatch(token, device.tokenHash)) ?? null;
  }

  touch(id: string): void {
    const now = new Date().toISOString();
    let changed = false;
    this.devices = this.devices.map((device) => {
      if (device.id !== id) return device;
      const previous = device.lastSeen ? Date.parse(device.lastSeen) : 0;
      if (Date.now() - previous < 30_000) return device;
      changed = true;
      return { ...device, lastSeen: now };
    });
    if (changed) this.persist();
  }

  revoke(id: string): void {
    this.devices = this.devices.filter((device) => device.id !== id);
    this.persist();
  }

  private file(): string {
    return path.join(this.dataDir, "mobile.json");
  }

  private persist(): void {
    const body: MobileFile = { schema: 1, enabled: this.enabled, port: this.port, devices: this.devices };
    atomicWrite(this.file(), `${JSON.stringify(body, null, 2)}\n`);
  }
}
