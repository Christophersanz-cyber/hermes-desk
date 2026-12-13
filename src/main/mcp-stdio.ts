/**
 * Stdio MCP bridge for the headless node, run by plain Node (no Electron):
 *   node dist/main/mcp-stdio.js --mcp-stdio [--brain] [--data <dir>]
 * Reads mcp-session.json from the data folder and forwards to the node's local MCP host.
 */
import path from "node:path";
import { bridgeDataDir } from "../hermes/node-bridge";
import { runStdioBridge } from "../hermes/stdio-bridge";
import { BRAIN_CLIENT_FLAG } from "../shared/session-mcp";

void runStdioBridge({
  sessionPath: path.join(bridgeDataDir(process.argv.slice(2)), "mcp-session.json"),
  client: process.argv.includes(BRAIN_CLIENT_FLAG) ? "brain" : undefined,
  stdin: process.stdin,
  stdout: process.stdout,
}).then(() => process.exit(0));
