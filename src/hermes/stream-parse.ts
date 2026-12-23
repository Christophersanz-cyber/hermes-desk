/**
 * Incremental parsers for subscription CLI stdout.
 * They hold a partial line and return the cumulative assistant text, or null when nothing new arrived.
 */

function rowsFrom(line: string): Record<string, unknown> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  return null;
}

export class ClaudeStreamParser {
  private pending = "";
  private text = "";
  private thinking = "";
  private thinkingChanged = false;

  feed(chunk: string): string | null {
    this.pending += chunk;
    let changed = false;
    let breakAt = this.pending.indexOf("\n");
    while (breakAt >= 0) {
      const line = this.pending.slice(0, breakAt).replace(/\r$/, "");
      this.pending = this.pending.slice(breakAt + 1);
      if (this.apply(line)) changed = true;
      breakAt = this.pending.indexOf("\n");
    }
    return changed ? this.text : null;
  }

  cumulative(): string {
    return this.text;
  }

  cumulativeThinking(): string {
    return this.thinking;
  }

  takeThinking(): string | null {
    if (!this.thinkingChanged) return null;
    this.thinkingChanged = false;
    return this.thinking;
  }

  private apply(line: string): boolean {
    const row = rowsFrom(line);
    if (!row) return false;
    const event = row.type === "stream_event" && row.event && typeof row.event === "object"
      ? row.event as Record<string, unknown>
      : row;
    if (event.type !== "content_block_delta" || !event.delta || typeof event.delta !== "object") return false;
    const delta = event.delta as { type?: unknown; text?: unknown; thinking?: unknown };
    if (delta.type === "thinking_delta") {
      const piece = typeof delta.thinking === "string" ? delta.thinking : typeof delta.text === "string" ? delta.text : "";
      if (!piece) return false;
      this.thinking += piece;
      this.thinkingChanged = true;
      return false;
    }
    if (delta.type === "input_json_delta") return false;
    if (delta.type !== "text_delta" || typeof delta.text !== "string" || !delta.text) return false;
    this.text += delta.text;
    return true;
  }
}

export class CodexStreamParser {
  private pending = "";
  private parts: string[] = [];
  private tools = false;
  private thinking = "";
  private thinkingChanged = false;
  /** In-progress text from item.updated or item.delta, when a capture actually contains those rows. */
  private open = "";

  sawTools(): boolean {
    return this.tools;
  }

  messages(): string[] {
    return this.parts.filter((part) => part.trim());
  }

  feed(chunk: string): string | null {
    this.pending += chunk;
    let changed = false;
    let breakAt = this.pending.indexOf("\n");
    while (breakAt >= 0) {
      const line = this.pending.slice(0, breakAt).replace(/\r$/, "");
      this.pending = this.pending.slice(breakAt + 1);
      if (this.apply(line)) changed = true;
      breakAt = this.pending.indexOf("\n");
    }
    return changed ? this.cumulative() : null;
  }

  cumulative(): string {
    return [...this.parts, this.open].filter((part) => part.trim()).join("\n").trim();
  }

  cumulativeThinking(): string {
    return this.thinking;
  }

  takeThinking(): string | null {
    if (!this.thinkingChanged) return null;
    this.thinkingChanged = false;
    return this.thinking;
  }

  private apply(line: string): boolean {
    const row = rowsFrom(line);
    if (!row) return false;
    const item = row.item && typeof row.item === "object" ? row.item as Record<string, unknown> : null;
    if (item && typeof item.type === "string" && item.type !== "agent_message" && item.type !== "reasoning") {
      if (row.type === "item.completed" || row.type === "item.started") this.tools = true;
    }
    if (item && item.type === "reasoning") {
      const text = typeof item.text === "string" ? item.text : typeof item.delta === "string" ? item.delta : typeof row.delta === "string" ? row.delta : "";
      if (text) {
        if (row.type === "item.delta" || (row.type === "item.updated" && !text.startsWith(this.thinking) && this.thinking && !this.thinking.endsWith(text))) {
          this.thinking += text;
        } else {
          this.thinking = text;
        }
        this.thinkingChanged = true;
      }
      return false;
    }
    if (!item || item.type !== "agent_message") return false;
    if (row.type === "item.completed" && typeof item.text === "string" && item.text.trim()) {
      this.parts.push(item.text.trim());
      this.open = "";
      return true;
    }
    if (row.type !== "item.updated" && row.type !== "item.delta") return false;
    if (typeof item.text === "string") {
      this.open = item.text;
      return true;
    }
    const delta = typeof item.delta === "string" ? item.delta : typeof row.delta === "string" ? row.delta : "";
    if (!delta) return false;
    this.open += delta;
    return true;
  }
}
