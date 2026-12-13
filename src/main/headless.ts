/**
 * My Bot headless node: runs the phone companion server (port 18791) without Electron,
 * for an always-on Linux box such as the Oracle Always Free VM.
 *
 * Same /api routes, pairing and Tailscale-only access as the desktop app. No window, no tray,
 * no auto-update, no secret vault (no Electron safeStorage), no paid API keys.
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
import { createDesk } from "../hermes/service";
import { PAID_KEY_ENV } from "../hermes/subscription-cli";
import { UsageMeterService } from "../hermes/usage-meter";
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

  const usageMeter = new UsageMeterService({ env });
  const desk = createDesk({
    dataDir,
    env,
    usageMeter,
    readKey: async () => null,
    readOpenAIKey: async () => null,
    readCursorKey: async () => null,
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
    accountName: () => `My Bot node (${os.hostname()})`,
    desk,
    tools: () => [],
  });

  const mcpHost = await startHeadlessMcp({ dataDir, phone: () => companion.phone });
  // Hermes reads mcp_servers when its gateway starts. This writes only the My Bot entry (mail profile skipped, backups kept).
  try {
    desk.syncPhoneMcp();
  } catch (error) {
    console.warn(`[mybot] Hermes MCP sync skipped: ${error instanceof Error ? error.message : String(error)}`);
  }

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
