import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CONNECTORS, connectorById, connectorCapability, connectorEndpoint, type ConnectorView } from "../shared/connectors";
import type { HostProbe, RegistryTool } from "../shared/registry";
import { unpackToken, type SavedToken } from "./oauth-flow";
import type { Cipher } from "./secret-box";

export type ConnectorAccount = {
  id: string;
  connectorId: string;
  label: string;
  tenant: string;
  identity: string;
  preferred: boolean;
  status: "" | "needs-sign-in" | "error";
  lastError: string;
};

type SecretFile = Record<string, string>;

function blankAccount(id: string, connectorId: string, label = "", tenant = ""): ConnectorAccount {
  return { id, connectorId, label, tenant, identity: "", preferred: false, status: "", lastError: "" };
}

function defaultAccounts(): ConnectorAccount[] {
  return CONNECTORS.map((item) => blankAccount(item.id, item.id));
}

function readAccount(row: { id?: unknown; connectorId?: unknown; label?: unknown; tenant?: unknown; identity?: unknown; preferred?: unknown; status?: unknown; lastError?: unknown }, id: string, connectorId: string): ConnectorAccount {
  const account = blankAccount(
    id,
    connectorId,
    typeof row.label === "string" ? row.label.replace(/[\r\n]/g, "").trim().slice(0, 40) : "",
    typeof row.tenant === "string" ? row.tenant.trim().slice(0, 64) : "",
  );
  account.identity = typeof row.identity === "string" ? row.identity.replace(/[\r\n]/g, "").trim().slice(0, 120) : "";
  account.preferred = row.preferred === true;
  account.status = row.status === "needs-sign-in" || row.status === "error" ? row.status : "";
  account.lastError = typeof row.lastError === "string" ? row.lastError.replace(/[\r\n]/g, " ").trim().slice(0, 200) : "";
  return account;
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
  const saved = new Map<string, ConnectorAccount>();
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as { id?: unknown; connectorId?: unknown };
    const connectorId = typeof row.connectorId === "string" ? row.connectorId : "";
    const id = typeof row.id === "string" ? row.id : "";
    const def = connectorById(connectorId);
    if (!def || !/^[a-z][a-z0-9-]{0,40}$/.test(id)) continue;
    const account = readAccount(row, id, connectorId);
    if (id === connectorId) {
      saved.set(id, account);
      continue;
    }
    if (!def.multiple || extra.some((item) => item.id === id)) continue;
    extra.push(account);
  }
  return [
    ...defaults.map((account) => saved.get(account.id) ?? account),
    ...extra,
  ];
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
    if (!def || def.auth === "local") throw new Error("That service does not take another account.");
    const accounts = this.accounts();
    let n = 2;
    let id = `${connectorId}-${n}`;
    while (accounts.some((account) => account.id === id)) {
      n += 1;
      id = `${connectorId}-${n}`;
      if (n > 12) throw new Error("That service already has enough accounts.");
    }
    const account = blankAccount(id, connectorId, clean);
    this.writeAccounts([...accounts, account]);
    return account;
  }

  patchAccount(id: string, patch: Partial<Pick<ConnectorAccount, "label" | "identity" | "preferred" | "status" | "lastError" | "tenant">>) {
    const accounts = this.accounts();
    const current = accounts.find((account) => account.id === id);
    if (!current) throw new Error("That account is not in the list.");
    const next = accounts.map((account) => {
      if (patch.preferred && account.connectorId === current.connectorId) return { ...account, preferred: account.id === id };
      if (account.id !== id) return account;
      return {
        ...account,
        label: patch.label !== undefined ? patch.label.replace(/[\r\n]/g, "").trim().slice(0, 40) : account.label,
        identity: patch.identity !== undefined ? patch.identity.replace(/[\r\n]/g, "").trim().slice(0, 120) : account.identity,
        tenant: patch.tenant !== undefined ? patch.tenant.trim().slice(0, 64) : account.tenant,
        status: patch.status !== undefined ? patch.status : account.status,
        lastError: patch.lastError !== undefined ? patch.lastError.slice(0, 200) : account.lastError,
        preferred: patch.preferred !== undefined ? patch.preferred : account.preferred,
      };
    });
    this.writeAccounts(next);
  }

  setTenant(id: string, tenant: string) {
    const clean = tenant.trim().slice(0, 64);
    const accounts = this.accounts().map((account) => account.id === id ? { ...account, tenant: clean } : account);
    if (!accounts.some((account) => account.id === id)) throw new Error("That account is not in the list.");
    this.writeAccounts(accounts);
  }

  views(_probe: HostProbe): ConnectorView[] {
    return this.accounts().map((account) => {
      const def = connectorById(account.connectorId)!;
      const endpoint = connectorEndpoint(def);
      let status: ConnectorView["status"] = "not-connected";
      if (endpoint && this.hasSecret(account.id)) status = "connected";
      else if (account.status === "needs-sign-in") status = "needs-sign-in";
      else if (account.status === "error") status = "error";
      return {
        id: account.id,
        connectorId: account.connectorId,
        name: def.name,
        label: account.label,
        blurb: def.blurb,
        auth: def.auth,
        status,
        multiple: def.multiple,
        needsTenant: def.needsTenant,
        tenant: account.tenant,
        identity: account.identity,
        preferred: account.preferred,
        lastError: account.lastError,
        tools: def.tools,
      };
    });
  }

  tools(): RegistryTool[] {
    const accounts = this.accounts();
    const tools: RegistryTool[] = [];
    for (const def of CONNECTORS) {
      const connected = accounts.some((account) => account.connectorId === def.id && this.hasSecret(account.id));
      const tool = connectorCapability(def, connected);
      if (tool) tools.push(tool);
    }
    return tools;
  }
}
