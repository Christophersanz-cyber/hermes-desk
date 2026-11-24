import { ollamaModelName } from "../shared/profile";

const ORIGIN = "http://127.0.0.1:11434";

export type OllamaModel = { name: string; size: number | null };

async function local(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${ORIGIN}${path}`, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function ollamaModels(): Promise<{ installed: boolean; models: OllamaModel[] }> {
  try {
    const response = await local("/api/tags", { method: "GET" }, 2000);
    if (!response.ok) return { installed: false, models: [] };
    const body = await response.json() as { models?: { name?: unknown; size?: unknown }[] };
    const models = Array.isArray(body.models) ? body.models.flatMap((model) => {
      const name = typeof model.name === "string" && ollamaModelName(model.name) ? model.name : "";
      if (!name) return [];
      return [{ name, size: typeof model.size === "number" ? model.size : null }];
    }).slice(0, 40) : [];
    return { installed: true, models };
  } catch {
    return { installed: false, models: [] };
  }
}

export async function ollamaPull(name: string): Promise<{ ok: boolean; detail: string }> {
  if (!ollamaModelName(name)) return { ok: false, detail: "Use a plain model name, such as llama3.2." };
  try {
    const response = await local("/api/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, stream: false }),
    }, 120_000);
    if (!response.ok) return { ok: false, detail: "Ollama did not start that download." };
    const body = await response.json() as { status?: unknown };
    const detail = typeof body.status === "string" && body.status.length < 120 && !/[\\/]/.test(body.status)
      ? body.status
      : "Ollama finished the request.";
    return { ok: true, detail };
  } catch {
    return { ok: false, detail: "Ollama is not running on this computer." };
  }
}

export async function ollamaChat(model: string, text: string, limit = 2000): Promise<{ ok: boolean; text: string }> {
  const cap = Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 12_000) : 2000;
  const prompt = text.trim().slice(0, cap);
  if (!ollamaModelName(model) || !prompt) return { ok: false, text: "Choose a model and write a short test." };
  try {
    const response = await local("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], stream: false }),
    }, 60_000);
    if (!response.ok) return { ok: false, text: "Ollama did not answer." };
    const body = await response.json() as { message?: { content?: unknown } };
    const reply = typeof body.message?.content === "string" ? body.message.content.slice(0, 4000) : "";
    return { ok: true, text: reply || "Ollama returned an empty reply." };
  } catch {
    return { ok: false, text: "Ollama is not running on this computer." };
  }
}
