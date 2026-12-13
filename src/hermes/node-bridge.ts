import os from "node:os";
import path from "node:path";
import type { LocalMcpLaunch } from "../shared/session-mcp";

/** Where headless and the node bridge keep mcp-session.json when nothing else says. */
export function defaultNodeDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.HERMES_DESK_DATA || path.join(os.homedir(), ".local", "share", "mybot");
}

/**
 * The stdio bridge launch for the headless node: plain Node, absolute paths, no Electron.
 * The data folder is passed as an argument so a brain that does not inherit HERMES_DESK_DATA still finds mcp-session.json.
 * The HTTP token is never here.
 */
export function nodeBridgeLaunch(options: { nodePath: string; scriptPath: string; dataDir: string }): LocalMcpLaunch {
  return {
    command: options.nodePath,
    args: [path.resolve(options.scriptPath), "--mcp-stdio", "--data", path.resolve(options.dataDir)],
  };
}

/**
 * The desktop's launch: MyBot.exe (or electron in development) runs dist/main/mcp-stdio.js as plain
 * Node. Starting the whole app as a stdio child closed the connection on Windows before the first
 * message (Claude: "my-bot … failed to connect: CONNECTION_CLOSED").
 */
export function desktopBridgeLaunch(options: { execPath: string; mainDir: string; dataDir: string }): LocalMcpLaunch {
  return {
    ...nodeBridgeLaunch({ nodePath: options.execPath, scriptPath: path.join(options.mainDir, "mcp-stdio.js"), dataDir: options.dataDir }),
    env: { ELECTRON_RUN_AS_NODE: "1" },
  };
}

/** The folder named by `--data <dir>`, else HERMES_DESK_DATA, else the default. */
export function bridgeDataDir(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): string {
  const at = argv.indexOf("--data");
  const given = at >= 0 ? argv[at + 1] : undefined;
  return given && !given.startsWith("--") ? given : defaultNodeDataDir(env);
}
