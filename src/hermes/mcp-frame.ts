export type FrameState = { buffer: Buffer };

export function encodeFrame(json: string): Buffer {
  const body = Buffer.from(json, "utf8");
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "utf8");
  return Buffer.concat([header, body]);
}

export function pushFrames(state: FrameState, chunk: Buffer): unknown[] {
  state.buffer = state.buffer.length ? Buffer.concat([state.buffer, chunk]) : chunk;
  const messages: unknown[] = [];
  while (state.buffer.length) {
    const headerEnd = state.buffer.indexOf("\r\n\r\n");
    if (headerEnd < 0) break;
    const header = state.buffer.subarray(0, headerEnd).toString("utf8");
    const match = /content-length:\s*(\d+)/i.exec(header);
    if (!match) {
      state.buffer = Buffer.alloc(0);
      break;
    }
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (state.buffer.length < start + length) break;
    const body = state.buffer.subarray(start, start + length).toString("utf8");
    state.buffer = state.buffer.subarray(start + length);
    try {
      messages.push(JSON.parse(body));
    } catch {
      messages.push(null);
    }
  }
  return messages;
}
