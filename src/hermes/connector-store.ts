import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CONNECTORS, connectorById, connectorCapability, connectorEndpoint, type ConnectorDef, type ConnectorView } from "../shared/connectors";
import type { HostProbe, RegistryTool } from "../shared/registry";
import { unpackToken, type SavedToken } from "./oauth-flow";
import type { Cipher } from "./secret-box";

export type ConnectorAccount = {
  id: string;
  connectorId: string;
  label: string;
  tenant: string;
};

type SecretFile = Record<string, string>;

function defaultAccounts(): ConnectorAccount[] {
  return CONNECTORS.map((item) => ({ id: item.id, connectorId: item.id, label: "", tenant: "" }));
}

export function parseAccounts(raw: string | null): ConnectorAccount[] {
  const defaults = defaultAccounts();
  if (!raw) return defaults;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return defaults;
  }
  const rows = body && typeof body === "object" && Array.isArray((body as { accounts?: unknown }).accounts)
    ? (body as { accounts: unknown[] }).accounts
    : [];
  const extra: ConnectorAccount[] = [];
  const tenants = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as { id?: unknown; connectorId?: unknown; label?: unknown; tenant?: unknown };
    const connectorId = typeof row.connectorId === "string" ? row.connectorId : "";
    const id = typeof row.id === "string" ? row.id : "";
    const def = connectorById(connectorId);
    if (!def || !/^[a-z][a-z0-9-]{0,40}$/.test(id)) continue;
    const label = typeof row.label === "string" ? row.label.replace(/[\r\n]/g, "").trim().slice(0, 40) : "";
    const tenant = typeof row.tenant === "string" ? row.tenant.trim().slice(0, 64) : "";
    if (id === connectorId) {
      labels.set(id, label);
      tenants.set(id, tenant);
      continue;
    }
    if (!def.multiple || extra.some((account) => account.id === id)) continue;
    extra.push({ id, connectorId, label, tenant });
  }
  return [
    ...defaults.map((account) => ({ ...account, label: labels.get(account.id) ?? "", tenant: tenants.get(account.id) ?? "" })),
    ...extra,
  ];
}

function localConnected(def: ConnectorDef, probe: HostProbe): boolean {
  if (def.local === "ollama") return probe.ollama;
  if (def.local === "docker") return probe.dockerCli;
  if (def.local === "hermes") return probe.hermes;
  if (def.local === "tailscale") return probe.tailscaleCli;
  return false;
}

export class ConnectorVault {
  constructor(private dir: string, private cipher: Cipher) {}

  private accountFile(): string {
    return path.join(this.dir, "connectors.json");
  }

  private secretFile(): string {
    return path.join(this.dir, "connector-secrets.json");
  }

  accounts(): ConnectorAccount[] {
    const raw = existsSync(this.accountFile()) ? readFileSync(this.accountFile(), "utf8") : null;
    return parseAccounts(raw);
  }

  private writeAccounts(accounts: ConnectorAccount[]) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.accountFile(), JSON.stringify({ accounts }, null, 2));
  }

  private secrets(): SecretFile {
    if (!existsSync(this.secretFile())) return {};
    try {
      const body = JSON.parse(readFileSync(this.secretFile(), "utf8")) as unknown;
      if (!body || typeof body !== "object" || Array.isArray(body)) return {};
      return Object.fromEntries(Object.entries(body).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } catch {
      return {};
    }
  }

  private writeSecrets(secrets: SecretFile) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.secretFile(), JSON.stringify(secrets), { mode: 0o600 });
  }

  private sealed(id: string): string {
    return this.secrets()[id] ?? "";
  }

  hasSecret(id: string): boolean {
    return Boolean(this.sealed(id));
  }

  savePlain(id: string, plain: string) {
    const account = this.accounts().find((item) => item.id === id);
    const def = account ? connectorById(account.connectorId) : undefined;
    if (!account || !def || def.auth === "local") throw new Error("That service does not take a key.");
    const value = plain.trim();
    if (value.length < 8 || value.length > 4000) throw new Error("That key does not look usable.");
    const secrets = this.secrets();
    secrets[id] = this.cipher.encrypt(value);
    this.writeSecrets(secrets);
  }

  saveToken(id: string, token: SavedToken) {
    const secrets = this.secrets();
    secrets[id] = this.cipher.encrypt(JSON.stringify({
      token: token.token,
      refresh: token.refresh,
      expiresAt: token.expiresAt,
      tokenEndpoint: token.tokenEndpoint,
      clientId: token.clientId,
    }));
    this.writeSecrets(secrets);
  }

  readToken(id: string): SavedToken | null {
    const sealed = this.sealed(id);
    if (!sealed) return null;
    try {
      const packed = unpackToken(this.cipher.decrypt(sealed));
      return packed.token ? packed : null;
    } catch {
      return null;
    }
  }

  disconnect(id: string) {
    const secrets = this.secrets();
    delete secrets[id];
    this.writeSecrets(secrets);
  }

  addAccount(connectorId: string, label: string): ConnectorAccount {
    const def = connectorById(connectorId);
    const clean = label.replace(/[\r\n]/g, "").trim().slice(0, 40);
    if (!def?.multiple || !clean) throw new Error("Name the account first.");
    const accounts = this.accounts();
    let n = 2;
    let id = `${connectorId}-${n}`;
    while (accounts.some((account) => account.id === id)) {
      n += 1;
      id = `${connectorId}-${n}`;
      if (n > 12) throw new Error("That service already has enough accounts.");
    }
    const account = { id, connectorId, label: clean, tenant: "" };
    this.writeAccounts([...accounts, account]);
    return account;
  }

  setTenant(id: string, tenant: string) {
    const clean = tenant.trim().slice(0, 64);
    const accounts = this.accounts().map((account) => account.id === id ? { ...account, tenant: clean } : account);
    if (!accounts.some((account) => account.id === id)) throw new Error("That account is not in the list.");
    this.writeAccounts(accounts);
  }

  views(probe: HostProbe): ConnectorView[] {
    return this.accounts().map((account) => {
      const def = connectorById(account.connectorId)!;
      const endpoint = connectorEndpoint(def, account.tenant);
      const connected = def.transport === "local"
        ? localConnected(def, probe)
        : Boolean(endpoint) && this.hasSecret(account.id);
      return {
        id: account.id,
        connectorId: account.connectorId,
        name: def.name,
        label: account.label,
        blurb: def.blurb,
        auth: def.auth,
        status: connected ? "connected" : "not-connected",
        multiple: def.multiple,
        needsTenant: def.needsTenant,
        tenant: account.tenant,
      };
    });
  }

  tools(): RegistryTool[] {
    const tools: RegistryTool[] = [];
    for (const account of this.accounts()) {
      const def = connectorById(account.connectorId);
      if (!def) continue;
      const tool = connectorCapability(def, account, this.hasSecret(account.id));
      if (tool) tools.push(tool);
    }
    return tools;
  }
}
