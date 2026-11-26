import { modelIdsFromCatalog } from "../shared/brain";
import { modelAllowed } from "../shared/models";
import { redact } from "./redact";

const CHAT = "https://api.openai.com/v1/chat/completions";

export async function listOpenAIModels(key: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const response = await fetchImpl("https://api.openai.com/v1/models", {
    method: "GET",
    headers: { authorization: `Bearer ${key}` },
  });
  if (!response.ok) return [];
  const ids = modelIdsFromCatalog(await response.json()).filter(modelAllowed);
  const chat = ids.filter((id) => /^(gpt|chatgpt|o[134])/i.test(id));
  return (chat.length ? chat : ids).slice(0, 24);
}

export function openAIModel(model: string): string {
  const name = model.trim();
  if (!name || name === "chatgpt" || name === "fast") return "gpt-4.1";
  if (!modelAllowed(name) || /grok|xai|x\.ai/i.test(name)) return "gpt-4.1";
  return name;
}

export async function openaiChat(options: {
  key: string;
  model: string;
  prompt: string;
  history?: { role: string; text: string }[];
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; text: string; model: string } | { ok: false; error: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const model = openAIModel(options.model);
  const prior = (options.history ?? []).filter((message) => message.role === "user" || message.role === "assistant").slice(-8).map((message) => ({
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.text.slice(0, 8000),
  }));
  let response: Response;
  try {
    response = await fetchImpl(CHAT, {
      method: "POST",
      headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [...prior, { role: "user", content: options.prompt.slice(0, 100_000) }],
      }),
    });
  } catch {
    return { ok: false, error: "ChatGPT could not be reached." };
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && typeof (body as { error?: { message?: unknown } }).error?.message === "string"
      ? (body as { error: { message: string } }).error.message
      : "ChatGPT rejected the request.";
    return { ok: false, error: redact(message) };
  }
  const text = body && typeof body === "object"
    ? (body as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content
    : "";
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "ChatGPT returned an empty reply." };
  return { ok: true, text: text.trim(), model };
}
