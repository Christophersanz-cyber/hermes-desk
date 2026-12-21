import type { Desk } from "../hermes/service";
import { removeMcpSession } from "../hermes/stdio-bridge";
import type { Companion } from "./mobile-server";

export type QuitCleanupDeps = {
  desk?: Pick<Desk, "releaseWarm" | "stopMailRecaps">;
  imagination?: { closeOutputs: () => void };
  mcpHost?: { close: () => Promise<void> };
  mcpSessionFile?: string;
  companion?: Pick<Companion, "shutdown"> | null;
};

/** Safe when `desk` / `imagination` / `mcpHost` are not initialized yet (second instance, early quit). */
export function cleanupBeforeQuit(deps: QuitCleanupDeps): void {
  deps.desk?.releaseWarm();
  deps.desk?.stopMailRecaps();
  deps.imagination?.closeOutputs();
  if (deps.mcpHost) void deps.mcpHost.close();
  if (deps.mcpSessionFile) removeMcpSession(deps.mcpSessionFile);
  void deps.companion?.shutdown();
}