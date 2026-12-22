import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isMap, parseDocument } from "yaml";
import { brainBridgeLaunch, MYBOT_MCP_NAME, type LocalMcpLaunch } from "../shared/session-mcp";
import { atomicWrite, backupFile } from "./atomic";
import { listProfileLocations } from "./paths";
import { isProtectedProfile } from "./protected";

export type HermesMcpRow = { slug: string; written: boolean; skipped?: string };

/**
 * Put Elevate OS's stdio bridge into each writable profile's `mcp_servers`, so Hermes (Nous and free
 * models) sees the phone tools. Only the command and its arguments are written. The HTTP token
 * stays in mcp-session.json, which the bridge reads at start. A backup is kept.
 */
export function syncHermesMcp(options: { hermesHome: string; launch: LocalMcpLaunch | null }): HermesMcpRow[] {
  const home = options.hermesHome;
  if (!home || !existsSync(home)) return [];
  const want = options.launch ? brainBridgeLaunch(options.launch) : null;
  const rows: HermesMcpRow[] = [];
  for (const profile of listProfileLocations(home)) {
    if (isProtectedProfile(profile.slug)) {
      rows.push({ slug: profile.slug, written: false, skipped: "The mail profile is read-only." });
      continue;
    }
    const file = path.join(profile.directory, "config.yaml");
    const raw = existsSync(file) ? readFileSync(file, "utf8") : "";
    const doc = parseDocument(raw);
    if (doc.errors.length > 0) {
      rows.push({ slug: profile.slug, written: false, skipped: "config.yaml could not be read." });
      continue;
    }
    const servers = doc.get("mcp_servers");
    const current = servers && isMap(servers) ? (servers.toJSON() as Record<string, unknown>)[MYBOT_MCP_NAME] : undefined;
    if (!want) {
      if (current === undefined) {
        rows.push({ slug: profile.slug, written: false });
        continue;
      }
      doc.deleteIn(["mcp_servers", MYBOT_MCP_NAME]);
    } else {
      const entry = { command: want.command, args: want.args, ...(want.env ? { env: want.env } : {}) };
      if (current && JSON.stringify(current) === JSON.stringify(entry)) {
        rows.push({ slug: profile.slug, written: false });
        continue;
      }
      doc.setIn(["mcp_servers", MYBOT_MCP_NAME], entry);
    }
    if (existsSync(file)) backupFile(profile.directory, "config.yaml", file);
    const next = doc.toString();
    atomicWrite(file, next.endsWith("\n") ? next : `${next}\n`);
    rows.push({ slug: profile.slug, written: true });
  }
  return rows;
}
