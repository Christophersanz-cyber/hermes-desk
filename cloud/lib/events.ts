import type { ChatEvent } from "./types";

function text(value: unknown, limit = 20_000): string | null {
  if (typeof value !== "string") return null;
  if (value.length > limit) return null;
  return value;
}

export function parseChatEvent(value: unknown): ChatEvent | null {
  if (!value || typeof value !== "object") return null;
  const event = value as Record<string, unknown>;
  if (event.type === "status") {
    const body = text(event.text);
    if (body === null) return null;
    return typeof event.notice === "boolean" ? { type: "status", text: body, notice: event.notice } : { type: "status", text: body };
  }
  if (event.type === "delta") {
    const body = text(event.text);
    return body === null ? null : { type: "delta", text: body };
  }
  if (event.type === "approval") {
    const id = text(event.id, 200);
    const body = text(event.text);
    if (!id || body === null) return null;
    return { type: "approval", id, text: body };
  }
  if (event.type === "tool") {
    const name = text(event.name, 80);
    return name === null ? null : { type: "tool", name };
  }
  if (event.type === "step") {
    const tool = text(event.tool, 80);
    const input = text(event.input);
    const result = text(event.result);
    const state = event.state;
    if (tool === null || input === null || result === null) return null;
    if (state !== "running" && state !== "done" && state !== "denied") return null;
    return { type: "step", tool, input, result, state };
  }
  if (event.type === "done") {
    const body = text(event.text);
    return body === null ? null : { type: "done", text: body };
  }
  if (event.type === "error") {
    const body = text(event.text);
    return body === null ? null : { type: "error", text: body };
  }
  return null;
}

export function resultText(result: Record<string, unknown> | null): string {
  if (!result) return "";
  if (typeof result.text === "string") return result.text;
  if (typeof result.note === "string") return result.note;
  return "";
}
