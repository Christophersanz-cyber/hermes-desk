import { DEFAULT_CLAUDE_MODEL, modelIdsFromCatalog, pickClaudeModel } from "../shared/brain";
import { redact } from "./redact";

const ANTHROPIC_VERSION = "2026-10-21";
const MESSAGES = "https://api.anthropic.com/v1/messages";
const MODELS = "https://api.anthropic.com/v1/models";

export type ClaudeReply = { ok: true; text: string; model: string } | { ok: false; error: string; missingModel: boolean };

function textFrom(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const content = (body as { content?: unknown }).content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((block) => {
    if (!block || typeof block !== "object") return [];
    const row = block as { type?: unknown; text?: unknown };
    return row.type === "text" && typeof row.text === "string" ? [row.text] : [];
  }).join("\n").trim();
}

export async function listClaudeModels(key: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const response = await fetchImpl(MODELS, {
    method: "GET",
    headers: { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION },
  });
  if (!response.ok) return [];
  return modelIdsFromCatalog(await response.json());
}

export async function claudeMessages(options: {
  key: string;
  model: string;
  prompt: string;
  fetchImpl?: typeof fetch;
}): Promise<ClaudeReply> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const model = options.model.trim() || DEFAULT_CLAUDE_MODEL;
  let response: Response;
  try {
    response = await fetchImpl(MESSAGES, {
      method: "POST",
      headers: {
        "x-api-key": options.key,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{ role: "user", content: options.prompt.slice(0, 100_000) }],
        output_config: { effort: "medium" },
      }),
    });
  } catch {
    return { ok: false, error: "Claude could not be reached.", missingModel: false };
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && typeof (body as { error?: { message?: unknown } }).error?.message === "string"
      ? (body as { error: { message: string } }).error.message
      : "Claude rejected the request.";
    const missing = response.status === 404 || /model/i.test(message);
    return { ok: false, error: redact(message), missingModel: missing };
  }
  const text = textFrom(body);
  const used = body && typeof body === "object" && typeof (body as { model?: unknown }).model === "string"
    ? (body as { model: string }).model
    : model;
  if (!text) return { ok: false, error: "Claude returned an empty reply.", missingModel: false };
  return { ok: true, text, model: used };
}

export async function claudeWithFallbackModel(options: {
  key: string;
  preferred: string;
  prompt: string;
  fetchImpl?: typeof fetch;
  knownModels?: string[];
}): Promise<ClaudeReply> {
  const known = options.knownModels ?? [];
  const picked = pickClaudeModel(options.preferred, known);
  const first = await claudeMessages({ key: options.key, model: picked.id, prompt: options.prompt, fetchImpl: options.fetchImpl });
  if (first.ok || !first.missingModel || known.length > 0) return first;
  const listed = await listClaudeModels(options.key, options.fetchImpl).catch(() => []);
  const next = pickClaudeModel(options.preferred, listed);
  if (next.id === picked.id) return first;
  return claudeMessages({ key: options.key, model: next.id, prompt: options.prompt, fetchImpl: options.fetchImpl });
}
