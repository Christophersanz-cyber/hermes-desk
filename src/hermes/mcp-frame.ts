export type FrameState = { buffer: Buffer };

export function encodeFrame(json: string): Buffer {
  const line = json.replace(/\r?\n/g, "");
  return Buffer.from(`${line}\n`, "utf8");
}

export function pushFrames(state: FrameState, chunk: Buffer): unknown[] {
  state.buffer = state.buffer.length ? Buffer.concat([state.buffer, chunk]) : chunk;
  const messages: unknown[] = [];
  while (state.buffer.length) {
    const newline = state.buffer.indexOf(0x0a);
    if (newline < 0) break;
    const line = state.buffer.subarray(0, newline).toString("utf8").replace(/\r$/, "").trim();
    state.buffer = state.buffer.subarray(newline + 1);
    if (!line) continue;
    try {
      messages.push(JSON.parse(line));
    } catch {
      messages.push(null);
    }
  }
  return messages;
}
