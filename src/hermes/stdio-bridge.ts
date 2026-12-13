import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { encodeFrame, pushFrames, type FrameState } from "./mcp-frame";

export function removeMcpSession(sessionPath: string): void {
  try {
    if (existsSync(sessionPath)) unlinkSync(sessionPath);
  } catch {
    /* Quitting still succeeds when the session file is already gone. */
  }
}

export async function runStdioBridge(options: {
  sessionPath: string;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  fetchImpl?: typeof fetch;
  /** "brain" when a brain CLI launched the bridge: the host then lists only the phone tools. */
  client?: "brain";
}): Promise<void> {
  const fail = (id: unknown) => {
    options.stdout.write(encodeFrame(JSON.stringify({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32000, message: "Open My Bot first." },
    })));
  };
  if (!existsSync(options.sessionPath)) {
    fail(null);
    return;
  }
  let session: { port?: unknown; token?: unknown };
  try {
    session = JSON.parse(readFileSync(options.sessionPath, "utf8")) as { port?: unknown; token?: unknown };
  } catch {
    fail(null);
    return;
  }
  const port = typeof session.port === "number" ? session.port : 0;
  const token = typeof session.token === "string" ? session.token : "";
  if (!port || !token) {
    fail(null);
    return;
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const state: FrameState = { buffer: Buffer.alloc(0) };
  for await (const chunk of options.stdin) {
    const messages = pushFrames(state, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    for (const message of messages) {
      const id = message && typeof message === "object" && "id" in message ? (message as { id?: unknown }).id : null;
      try {
        const response = await fetchImpl(`http://127.0.0.1:${port}/mcp${options.client === "brain" ? "?client=brain" : ""}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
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
        fail(id);
      }
    }
  }
}
