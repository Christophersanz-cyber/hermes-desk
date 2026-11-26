import { ollamaModelName } from "../shared/profile";
import { MESSAGE_TEXT_LIMIT, type ChatEvent, type FileReadResult } from "../shared/cloud";
import type { FetchLike } from "./client";

/** The slice of the desk the worker needs. Matches the companion server's view. */
export type WorkerDesk = {
  listBots(): { slug: string; displayName: string; title: string; pinned: boolean; hidden: boolean; protected: boolean }[];
  streamChat(slug: string, text: string, attachments: { name: string; path: string }[], parentId: string | null, requestId: string): AsyncGenerator<ChatEvent>;
  stop(slug: string): void;
  answerApproval(id: string, choice: "once" | "deny"): boolean;
};

export type JobContext = {
  jobId: string;
  signal: AbortSignal;
  emit: (event: ChatEvent) => void;
  desk: WorkerDesk;
  ollamaFetch: FetchLike;
  imagine: (prompt: string, options: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
  readFile: (path: string) => FileReadResult;
};

export type JobOutcome = { status: "done" | "error"; result: Record<string, unknown> };

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const OLLAMA_ORIGIN = "http://127.0.0.1:11434";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function failure(text: string, emit: (event: ChatEvent) => void, extra: Record<string, unknown> = {}): JobOutcome {
  emit({ type: "error", text });
  return { status: "error", result: { error: text, ...extra } };
}

function stopped(emit: (event: ChatEvent) => void): JobOutcome {
  return failure("Stopped.", emit, { cancelled: true });
}

async function chatJob(payload: Record<string, unknown>, ctx: JobContext): Promise<JobOutcome> {
  const slug = typeof payload.slug === "string" ? payload.slug : "";
  const text = typeof payload.text === "string" ? payload.text.slice(0, MESSAGE_TEXT_LIMIT) : "";
  if (!SLUG.test(slug)) return failure("That bot was not found on this laptop.", ctx.emit);
  const bot = ctx.desk.listBots().find((item) => item.slug === slug && !item.hidden);
  if (!bot) return failure("That bot was not found on this laptop.", ctx.emit);
  if (!text.trim()) return failure("Write a message before sending.", ctx.emit);
  const onAbort = () => ctx.desk.stop(slug);
  ctx.signal.addEventListener("abort", onAbort, { once: true });
  let reply = "";
  let failed = "";
  try {
    for await (const event of ctx.desk.streamChat(slug, text, [], null, `cloud-${ctx.jobId}`)) {
      if (ctx.signal.aborted) break;
      ctx.emit(event);
      if (event.type === "done") reply = event.text;
      if (event.type === "error") failed = event.text;
    }
  } catch (error) {
    if (ctx.signal.aborted) return stopped(ctx.emit);
    return failure(error instanceof Error ? error.message.slice(0, 300) : "The bot could not answer.", ctx.emit);
  } finally {
    ctx.signal.removeEventListener("abort", onAbort);
  }
  if (ctx.signal.aborted) return stopped(ctx.emit);
  if (failed && !reply) return { status: "error", result: { error: failed } };
  return { status: "done", result: { text: reply } };
}

function ollamaMessages(value: unknown): { role: string; content: string }[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) return null;
  const out: { role: string; content: string }[] = [];
  for (const item of value) {
    const row = record(item);
    const role = row.role;
    if (role !== "user" && role !== "assistant" && role !== "system") return null;
    if (typeof row.content !== "string") return null;
    out.push({ role, content: row.content.slice(0, MESSAGE_TEXT_LIMIT) });
  }
  return out;
}

async function ollamaJob(payload: Record<string, unknown>, ctx: JobContext): Promise<JobOutcome> {
  const model = typeof payload.model === "string" ? payload.model : "";
  const messages = ollamaMessages(payload.messages);
  if (!ollamaModelName(model)) return failure("Choose an Ollama model by its plain name.", ctx.emit);
  if (!messages) return failure("The Ollama request had no messages.", ctx.emit);
  ctx.emit({ type: "status", text: "Ollama on the laptop is answering." });
  let response: Response;
  try {
    response = await ctx.ollamaFetch(`${OLLAMA_ORIGIN}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: ctx.signal,
    });
  } catch {
    if (ctx.signal.aborted) return stopped(ctx.emit);
    return failure("Ollama is not running on this computer.", ctx.emit);
  }
  if (!response.ok || !response.body) return failure("Ollama did not answer.", ctx.emit);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let reply = "";
  const take = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const row = JSON.parse(trimmed) as { message?: { content?: unknown }; error?: unknown };
      const piece = typeof row.message?.content === "string" ? row.message.content : "";
      if (piece) {
        reply += piece;
        ctx.emit({ type: "delta", text: piece });
      }
    } catch {
      /* a partial or odd line; skip it */
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true });
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      lines.forEach(take);
      if (reply.length > 200_000) break;
    }
    take(buffered);
  } catch {
    if (ctx.signal.aborted) return stopped(ctx.emit);
    return failure("Ollama stopped before it finished.", ctx.emit);
  }
  if (ctx.signal.aborted) return stopped(ctx.emit);
  const text = reply || "Ollama returned an empty reply.";
  ctx.emit({ type: "done", text });
  return { status: "done", result: { text, model } };
}

async function imaginationJob(payload: Record<string, unknown>, ctx: JobContext): Promise<JobOutcome> {
  const prompt = typeof payload.prompt === "string" ? payload.prompt.trim().slice(0, 2000) : "";
  if (!prompt) return failure("Describe the picture before sending.", ctx.emit);
  ctx.emit({ type: "status", text: "Your Imagination is rendering on the laptop." });
  let note: string;
  try {
    note = await ctx.imagine(prompt, record(payload.options), ctx.signal);
  } catch (error) {
    if (ctx.signal.aborted) return stopped(ctx.emit);
    return failure(error instanceof Error ? error.message.slice(0, 200) : "Your Imagination did not answer.", ctx.emit);
  }
  if (ctx.signal.aborted) return stopped(ctx.emit);
  const clipped = note.slice(0, 4000);
  ctx.emit({ type: "done", text: clipped });
  // fileUrl is left out on purpose: the laptop does not publish files, and the render stays on this computer.
  return { status: "done", result: { note: clipped } };
}

async function fileJob(payload: Record<string, unknown>, ctx: JobContext): Promise<JobOutcome> {
  const requested = typeof payload.path === "string" ? payload.path : "";
  try {
    const file = ctx.readFile(requested);
    ctx.emit({ type: "done", text: `Read ${file.name}${file.truncated ? " (first part only)" : ""}.` });
    return { status: "done", result: file };
  } catch (error) {
    return failure(error instanceof Error ? error.message.slice(0, 200) : "That file could not be read.", ctx.emit);
  }
}

/**
 * Proposed in docs/CLAUDE_NOTES.md: the cloud forwards a phone approval as an
 * `approval` job. Harmless if the cloud never sends one.
 */
function approvalJob(payload: Record<string, unknown>, ctx: JobContext): JobOutcome {
  const id = typeof payload.id === "string" ? payload.id.slice(0, 200) : "";
  if (!id) return failure("That approval was not found.", ctx.emit);
  const ok = ctx.desk.answerApproval(id, payload.approve === true ? "once" : "deny");
  if (!ok) return failure("That approval was not found.", ctx.emit);
  ctx.emit({ type: "done", text: payload.approve === true ? "Approved." : "Denied." });
  return { status: "done", result: { ok: true } };
}

export async function runJob(kind: string, payload: unknown, ctx: JobContext): Promise<JobOutcome> {
  const body = record(payload);
  if (kind === "chat") return chatJob(body, ctx);
  if (kind === "ollama_chat") return ollamaJob(body, ctx);
  if (kind === "imagination_render") return imaginationJob(body, ctx);
  if (kind === "file_read") return fileJob(body, ctx);
  if (kind === "approval") return approvalJob(body, ctx);
  return failure("This laptop does not know that kind of job.", ctx.emit, { kind });
}
