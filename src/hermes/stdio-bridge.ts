import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { encodeFrame, pushFrames, type FrameState } from "./mcp-frame";

export function removeMcpSession(sessionPath: string): void {
  try {
    if (existsSync(sessionPath)) unlinkSync(sessionPath);
  } catch {
    /* Quitting still succeeds when the session file is already gone. */
  }
}

/** Elevate OS's local MCP host, from mcp-session.json. Null when Elevate OS is not running (no file, or a bad one). */
function readSession(sessionPath: string): { port: number; token: string } | null {
  try {
    if (!existsSync(sessionPath)) return null;
    const session = JSON.parse(readFileSync(sessionPath, "utf8")) as { port?: unknown; token?: unknown };
    const port = typeof session.port === "number" ? session.port : 0;
    const token = typeof session.token === "string" ? session.token : "";
    return port && token ? { port, token } : null;
  } catch {
    return null;
  }
}

/**
 * Forwards MCP messages from stdin to Elevate OS's local host and writes the answers to stdout.
 * It stays up until stdin ends. When Elevate OS is not open it answers each request with an error
 * instead of exiting, because a bridge that exits shows up in Claude only as "CONNECTION_CLOSED".
 * The session file is read for every message, so a restart of Elevate OS (new port and token) is picked up.
 */
export async function runStdioBridge(options: {
  sessionPath: string;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  fetchImpl?: typeof fetch;
  /** "brain" when a brain CLI launched the bridge: the host then lists only the phone tools. */
  client?: "brain";
}): Promise<void> {
  const fail = (id: unknown, message = "Open Elevate OS first.") => {
    options.stdout.write(encodeFrame(JSON.stringify({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32000, message },
    })));
  };
  const fetchImpl = options.fetchImpl ?? fetch;
  const state: FrameState = { buffer: Buffer.alloc(0) };
  for await (const chunk of options.stdin) {
    const messages = pushFrames(state, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    for (const message of messages) {
      const hasId = Boolean(message && typeof message === "object" && "id" in message);
      const id = hasId ? (message as { id?: unknown }).id : null;
      const session = readSession(options.sessionPath);
      if (!session) {
        // Notifications get no answer in JSON-RPC.
        if (hasId || message === null) fail(id, "Elevate OS is not open on this computer. Open Elevate OS, then try again.");
        continue;
      }
      try {
        const response = await fetchImpl(`http://127.0.0.1:${session.port}/mcp${options.client === "brain" ? "?client=brain" : ""}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify(message),
        });
        if (response.status === 202) continue;
        const text = await response.text();
        if (!response.ok || !text) {
          fail(id);
          continue;
        }
        options.stdout.write(encodeFrame(text));
      } catch {
        fail(id, "Elevate OS did not answer. Make sure it is open, then try again.");
      }
    }
  }
}
