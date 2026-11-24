import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { agentIdOk, githubPull, publicName, safeHttps, type CursorSession } from "../shared/cursor";
import { atomicWrite } from "./atomic";

function fileFor(dataDir: string): string {
  return path.join(dataDir, "cursor-session.json");
}

export function readCursorSession(dataDir: string): CursorSession | null {
  const file = fileFor(dataDir);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { id?: unknown; name?: unknown; prUrl?: unknown };
    const id = typeof parsed.id === "string" ? parsed.id : "";
    if (!agentIdOk(id)) return null;
    const prUrl = safeHttps(parsed.prUrl);
    return {
      id,
      name: publicName(parsed.name),
      prUrl: prUrl && githubPull(prUrl) ? prUrl : "",
    };
  } catch {
    return null;
  }
}

export function writeCursorSession(dataDir: string, session: CursorSession): void {
  if (!agentIdOk(session.id)) return;
  const prUrl = safeHttps(session.prUrl);
  const body = {
    id: session.id,
    name: publicName(session.name),
    prUrl: prUrl && githubPull(prUrl) ? prUrl : "",
  };
  atomicWrite(fileFor(dataDir), `${JSON.stringify(body, null, 2)}\n`);
}
