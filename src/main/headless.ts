/**
 * Elevate OS headless node: runs the phone companion server (port 18791) without Electron,
 * for an always-on Linux box such as the Oracle Always Free VM.
 *
 * Same /api routes, pairing and Tailscale-only access as the desktop app. No window, no tray,
 * no auto-update, no paid API keys. Connector tokens are encrypted with a 0600 per-node key.
 *
 * Env:
 *   HERMES_DESK_DATA   data folder (default ~/.local/share/mybot)
 *   MYBOT_MOBILE_DIR   folder with mobile/index.html (default <repo>/mobile)
 *   HERMES_HOME / HERMES_BIN  optional, defaults ~/.hermes and ~/.local/bin/hermes
 * Signals:
 *   SIGUSR1  print a fresh 10-minute pairing code to the journal
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConnectorVault } from "../hermes/connector-store";
import { spawnCommand } from "../hermes/computer";
import { hostModelCache } from "../hermes/model-cache";
import { ollamaModels } from "../hermes/ollama";
import { probeHost } from "../hermes/probe";
import { fileKeyCipher } from "../hermes/secret-box";
import { createDesk } from "../hermes/service";
import { PAID_KEY_ENV } from "../hermes/subscription-cli";
import { probeCodexAppServer, UsageMeterService } from "../hermes/usage-meter";
import { DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL } from "../shared/brain";
import { pickConnectorAccount } from "../shared/connectors";
import { isCalendarConnectorId, type DeskCalendarAccount } from "../shared/desk-calendar";
import { modelAllowed } from "../shared/models";
import { headlessBridgeLaunch, startHeadlessMcp } from "./headless-mcp";
import { Companion } from "./mobile-server";

function version(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function mobileDir(): string {
  const candidates = [process.env.MYBOT_MOBILE_DIR ?? "", path.join(__dirname, "../../mobile")].filter(Boolean);
  return candidates.find((dir) => existsSync(path.join(dir, "index.html"))) ?? candidates[candidates.length - 1];
}

function logPairing(status: ReturnType<Companion["status"]>): void {
  if (status.pairingCode) {
    console.info(`[mybot] Pairing code ${status.pairingCode} (expires ${status.pairingExpiresAt}). Open ${status.pairingUrl ?? status.tailscaleUrl} on the phone.`);
  } else {
    console.info(`[mybot] No pairing code: ${status.note ?? "Tailscale address not ready yet"}`);
  }
}

async function main(): Promise<void> {
  // Never let a paid key reach a brain from this box.
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of PAID_KEY_ENV) delete env[name];

  const dataDir = env.HERMES_DESK_DATA || path.join(os.homedir(), ".local", "share", "mybot");
  mkdirSync(dataDir, { recursive: true });

  const cipher = fileKeyCipher(dataDir);
  const vault = new ConnectorVault(dataDir, cipher);
  const connectorSecret = async (id: string): Promise<string> => {
    try {
      return vault.readToken(id)?.token ?? "";
    } catch {
      return "";
    }
  };

  const usageMeter = new UsageMeterService({
    env,
    probeCodex: probeCodexAppServer,
    ollamaUp: () => ollamaModels().then((listed) => listed.installed).catch(() => false),
  });

  const desk = createDesk({
    dataDir,
    env,
    usageMeter,
    readKey: async () => null,
    readOpenAIKey: async () => null,
    readCursorKey: async () => null,
    readGithubToken: async () => {
      const accounts = vault.accounts().filter((account) => account.connectorId === "github" && vault.hasSecret(account.id));
      const picked = pickConnectorAccount(accounts, "");
      if ("id" in picked) return connectorSecret(picked.id);
      return accounts[0] ? connectorSecret(accounts[0].id) : "";
    },
    listConnectors: (slug?: string) => {
      const target = slug || "my-bot";
      const saved = desk.getSettings().bots[target]?.connectorAccounts;
      const connected = vault.accounts().filter((account) => vault.hasSecret(account.id));
      const allowed = Array.isArray(saved)
        ? new Set(connected.filter((account) => new Set(saved).has(account.id)).map((account) => account.id))
        : new Set(connected.map((account) => account.id));
      const connectors = new Set(vault.accounts().filter((account) => allowed.has(account.id)).map((account) => account.connectorId));
      return vault.tools().filter((tool) => connectors.has(tool.id));
    },
    readConnectorSecret: connectorSecret,
    listCalendarAccounts: async () => {
      const saved = desk.getSettings().bots["my-bot"]?.connectorAccounts;
      const connected = vault.accounts().filter((account) => vault.hasSecret(account.id));
      const allowed = Array.isArray(saved)
        ? new Set(connected.filter((account) => new Set(saved).has(account.id)).map((account) => account.id))
        : new Set(connected.map((account) => account.id));
      return vault.accounts().flatMap((account) => {
        if (!isCalendarConnectorId(account.connectorId) || !allowed.has(account.id) || !vault.hasSecret(account.id)) return [];
        const status: DeskCalendarAccount["status"] = account.status === "needs-sign-in" || account.status === "error" ? account.status : "connected";
        return [{
          id: account.id,
          connectorId: account.connectorId,
          label: account.label,
          identity: account.identity,
          status,
        }];
      });
    },
    resolveConnectorAccount: async (connectorId: string, requested: string, slug?: string) => {
      const target = slug || "my-bot";
      const saved = desk.getSettings().bots[target]?.connectorAccounts;
      const connected = vault.accounts().filter((account) => vault.hasSecret(account.id));
      const allowed = Array.isArray(saved)
        ? new Set(connected.filter((account) => new Set(saved).has(account.id)).map((account) => account.id))
        : new Set(connected.map((account) => account.id));
      const accounts = vault.accounts().filter((account) => account.connectorId === connectorId && allowed.has(account.id));
      const picked = pickConnectorAccount(accounts, requested);
      if ("ask" in picked) return `ask:${picked.ask}`;
      return picked.id;
    },
    modelAvailability: () => hostModelCache.get(async () => {
      const settings = desk.getSettings();
      const [probe, local] = await Promise.all([
        probeHost(spawnCommand, existsSync(settings.hermesBin)),
        ollamaModels().catch(() => ({ installed: false, models: [] as { name: string }[] })),
      ]);
      const claudeModels = probe.claudeCli
        ? [DEFAULT_CLAUDE_MODEL, DEFAULT_SONNET_MODEL, "claude-haiku-4-5"].filter(modelAllowed)
        : [];
      return {
        claude: probe.claudeCli,
        claudeModels,
        chatgpt: probe.codexCli,
        chatgptModels: probe.codexCli ? ["chatgpt"] : [],
        grok: probe.grokCli,
        grokModels: probe.grokCli ? ["grok"] : [],
        nous: probe.hermes,
        ollama: local.installed,
        ollamaModels: local.models.map((item) => item.name).filter(modelAllowed),
        claudeCli: probe.claudeCli,
        codexCli: probe.codexCli,
      };
    }),
    cipher,
    vaultPlatform: "linux-headless",
    phoneTools: {
      connected: () => companion.phone.connected() ?? false,
      launch: () => headlessBridgeLaunch(dataDir),
    },
  });

  const companion = new Companion({
    dataDir,
    staticDir: mobileDir(),
    version: version(),
    accountName: () => `Elevate OS node (${os.hostname()})`,
    desk,
    tools: () => [],
  });

  const mcpHost = await startHeadlessMcp({ dataDir, phone: () => companion.phone });
  // Hermes reads mcp_servers when its gateway starts. This writes only the Elevate OS entry (mail profile skipped, backups kept).
  try {
    desk.syncPhoneMcp();
  } catch (error) {
    console.warn(`[mybot] Hermes MCP sync skipped: ${error instanceof Error ? error.message : String(error)}`);
  }
  // Keep Hermes fallback_providers synced on headless Oracle just like desktop.
  void desk.syncFallbackConfig().catch((error: unknown) => {
    console.warn(`[mybot] Fallback config sync skipped: ${error instanceof Error ? error.message : String(error)}`);
  });

  const status = await companion.setEnabled(true);
  console.info(`[mybot] Headless node ${version()} listening on 127.0.0.1:${status.port}${status.tailscaleUrl ? ` and ${status.tailscaleUrl}` : ""}`);
  logPairing(status);

  process.on("SIGUSR1", () => {
    void companion.refreshPairing().then(logPairing);
  });
  const stop = () => {
    desk.releaseWarm();
    void Promise.allSettled([mcpHost.close(), companion.shutdown()]).finally(() => process.exit(0));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

void main().catch((error: unknown) => {
  console.error(`[mybot] Headless node failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
