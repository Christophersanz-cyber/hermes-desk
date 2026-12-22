import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { startMcpHttp } from "../hermes/mcp-host";
import { handleMcp } from "../hermes/mcp-server";
import { nodeBridgeLaunch } from "../hermes/node-bridge";
import { removeMcpSession } from "../hermes/stdio-bridge";
import type { PhoneToolName } from "../shared/phone-tools";
import type { LocalMcpLaunch } from "../shared/session-mcp";

export type PhoneLink = {
  connected: () => boolean;
  callText: (tool: PhoneToolName, args: Record<string, unknown>) => Promise<string>;
};

/** The headless node's MCP host: 127.0.0.1 only, per-launch token in mcp-session.json (0600), phone text tools only. */
export async function startHeadlessMcp(options: { dataDir: string; phone: () => PhoneLink | undefined }): Promise<{ port: number; close: () => Promise<void> }> {
  const token = randomBytes(32).toString("hex");
  const host = await startMcpHttp({
    token,
    handle: (message, info) => handleMcp(message, {
      client: info.client,
      // The node has no desktop tools to offer; every client only ever sees the phone's.
      tools: () => [],
      call: async () => "This node does not run Elevate OS tools.",
      phone: {
        connected: () => options.phone()?.connected() ?? false,
        call: (tool, args) => options.phone()?.callText(tool, args) ?? Promise.resolve('{"ok":false,"error":"phone_not_connected"}'),
      },
    }),
  });
  const sessionFile = path.join(options.dataDir, "mcp-session.json");
  writeFileSync(sessionFile, JSON.stringify({ port: host.port, token }), { mode: 0o600 });
  return {
    port: host.port,
    close: async () => {
      removeMcpSession(sessionFile);
      await host.close();
    },
  };
}

/** Plain-Node launch of the stdio bridge, resolved from where headless.js is installed. */
export function headlessBridgeLaunch(dataDir: string, nodePath = process.execPath, mainDir = __dirname): LocalMcpLaunch {
  return nodeBridgeLaunch({ nodePath, scriptPath: path.join(mainDir, "mcp-stdio.js"), dataDir });
}
