import type { AppEnv } from "./env";
import { estimateTokens } from "./cost";
import { readSseBlocks } from "./sse";
import type { ChatEvent } from "./types";

export const PROVIDER_ORDER = ["claude", "nous", "chatgpt", "ollama"] as const;
export type ProviderId = (typeof PROVIDER_ORDER)[number];
export type PaidProvider = Exclude<ProviderId, "ollama">;

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
export const DEFAULT_NOUS_MODEL = "Hermes-4-70B";
export const DEFAULT_CHATGPT_MODEL = "gpt-4.1";
export const DEFAULT_OLLAMA_MODEL = "llama3.2";

const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const NOUS_URL = "https://inference-api.nousresearch.com/v1/chat/completions";
const CHATGPT_URL = "https://api.openai.com/v1/chat/completions";
const BLOCKED_MODEL = /grok|xai|x\.ai/i;

export function blockedModel(model: string): boolean {
  return BLOCKED_MODEL.test(model);
}

export function selectProviders(input: {
  anthropicKey: string;
  nousKey: string;
  openaiKey: string;
  laptopOllama: boolean;
  capReached: boolean;
}): ProviderId[] {
  const selected: ProviderId[] = [];
  if (input.anthropicKey && !input.capReached) selected.push("claude");
  if (input.nousKey && !input.capReached) selected.push("nous");
  if (input.openaiKey && !input.capReached) selected.push("chatgpt");
  if (input.laptopOllama) selected.push("ollama");
  return selected;
}

export function defaultModel(provider: ProviderId, env: AppEnv): string {
  if (provider === "claude") {
    const wanted = env.brainModel.trim();
    return wanted && !blockedModel(wanted) ? wanted : DEFAULT_CLAUDE_MODEL;
  }
  if (provider === "nous") return DEFAULT_NOUS_MODEL;
  if (provider === "chatgpt") return DEFAULT_CHATGPT_MODEL;
  return DEFAULT_OLLAMA_MODEL;
}

export function safeModel(provider: ProviderId, requested: string | null, fallback: string): string {
  const model = (requested ?? "").trim();
  if (!model || blockedModel(model)) return fallback;
  if (provider === "claude" && !/^claude-/i.test(model)) return fallback;
  if (provider === "chatgpt" && !/^(gpt-|chatgpt-|o[1-9])/i.test(model)) return fallback;
  if (provider === "nous" && /^(gpt-|claude-|o[1-9])/i.test(model)) return fallback;
  if (provider === "ollama" && /^(gpt-|claude-|hermes-)/i.test(model)) return fallback;
  return model;
}

export type ChainResult =
  | { ok: true; provider: ProviderId; model: string; text: string; tokensIn: number; tokensOut: number; delegated: boolean }
  | { ok: false; reason: "cap" | "none" | "failed" | "stopped" };

type PaidResult =
  | { ok: true; text: string; model: string; tokensIn: number; tokensOut: number }
  | { ok: false; partial: boolean };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function providerLabel(provider: ProviderId): string {
  if (provider === "claude") return "Claude";
  if (provider === "nous") return "Nous";
  if (provider === "chatgpt") return "ChatGPT";
  return "Ollama";
}

async function* streamPaid(options: {
  provider: PaidProvider;
  env: AppEnv;
  model: string;
  system: string;
  messages: { role: "user" | "assistant"; text: string }[];
  fetchImpl: typeof fetch;
  signal: AbortSignal;
}): AsyncGenerator<ChatEvent, PaidResult> {
  const url = options.provider === "claude" ? CLAUDE_URL : options.provider === "nous" ? NOUS_URL : CHATGPT_URL;
  const headers: Record<string, string> = { "content-type": "application/json" };
  let body: unknown;
  if (options.provider === "claude") {
    headers["x-api-key"] = options.env.anthropicKey;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model: options.model,
      max_tokens: 4096,
      stream: true,
      system: options.system,
      messages: options.messages.map((message) => ({ role: message.role, content: message.text })),
    };
  } else {
    headers.authorization = `Bearer ${options.provider === "nous" ? options.env.nousKey : options.env.openaiKey}`;
    body = {
      model: options.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: "system", content: options.system },
        ...options.messages.map((message) => ({ role: message.role, content: message.text })),
      ],
    };
  }

  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch {
    return { ok: false, partial: false };
  }
  if (!response.ok || !response.body) return { ok: false, partial: false };

  let text = "";
  let tokensIn = 0;
  let tokensOut = 0;
  let yielded = false;
  try {
    yield { type: "status", text: providerLabel(options.provider) };
    for await (const chunk of readSseBlocks(response.body)) {
      if (options.signal.aborted) return { ok: false, partial: yielded };
      if (chunk.data === "[DONE]") break;
      let parsed: unknown;
      try {
        parsed = JSON.parse(chunk.data);
      } catch {
        continue;
      }
      const record = asRecord(parsed);
      if (!record) continue;
      if (options.provider === "claude") {
        const message = asRecord(record.message);
        const startUsage = asRecord(message?.usage);
        if (typeof startUsage?.input_tokens === "number") tokensIn = startUsage.input_tokens;
        const delta = asRecord(record.delta);
        if (record.type === "content_block_delta" && typeof delta?.text === "string" && delta.text) {
          yielded = true;
          text += delta.text;
          yield { type: "delta", text: delta.text };
        }
        const usage = asRecord(record.usage);
        if (record.type === "message_delta" && typeof usage?.output_tokens === "number") tokensOut = usage.output_tokens;
      } else {
        const choice = Array.isArray(record.choices) ? asRecord(record.choices[0]) : null;
        const delta = asRecord(choice?.delta);
        if (typeof delta?.content === "string" && delta.content) {
          yielded = true;
          text += delta.content;
          yield { type: "delta", text: delta.content };
        }
        const usage = asRecord(record.usage);
        if (typeof usage?.prompt_tokens === "number") tokensIn = usage.prompt_tokens;
        if (typeof usage?.completion_tokens === "number") tokensOut = usage.completion_tokens;
      }
    }
  } catch {
    return { ok: false, partial: yielded };
  }
  if (!yielded) return { ok: false, partial: false };
  return {
    ok: true,
    text,
    model: options.model,
    tokensIn: tokensIn || estimateTokens(options.messages.map((message) => message.text).join("\n")),
    tokensOut: tokensOut || estimateTokens(text),
  };
}

export async function* runProviderChain(options: {
  env: AppEnv;
  system: string;
  messages: { role: "user" | "assistant"; text: string }[];
  requestedModel: string | null;
  laptopOllama: boolean;
  capReached: boolean;
  fetchImpl: typeof fetch;
  signal: AbortSignal;
  onOllama: (model: string) => AsyncGenerator<ChatEvent, void>;
}): AsyncGenerator<ChatEvent, ChainResult> {
  const plan = selectProviders({
    anthropicKey: options.env.anthropicKey,
    nousKey: options.env.nousKey,
    openaiKey: options.env.openaiKey,
    laptopOllama: options.laptopOllama,
    capReached: options.capReached,
  });
  const anyPaid = Boolean(options.env.anthropicKey || options.env.nousKey || options.env.openaiKey);
  if (!plan.length) {
    const reason = options.capReached && anyPaid ? "cap" : "none";
    yield { type: "error", text: reason === "cap" ? "The monthly spend cap has been reached." : "Not connected." };
    return { ok: false, reason };
  }
  if (options.capReached && plan[0] === "ollama" && anyPaid) {
    yield { type: "status", text: "Paid providers are paused for this month. Using Ollama." };
  }

  let attemptedPaid = false;
  for (const provider of plan) {
    if (options.signal.aborted) {
      yield { type: "status", text: "Stopped." };
      return { ok: false, reason: "stopped" };
    }
    if (provider === "ollama") {
      const model = safeModel("ollama", options.requestedModel, defaultModel("ollama", options.env));
      yield* options.onOllama(model);
      return { ok: true, provider, model, text: "", tokensIn: 0, tokensOut: 0, delegated: true };
    }
    attemptedPaid = true;
    const model = safeModel(provider, options.requestedModel, defaultModel(provider, options.env));
    const result = yield* streamPaid({
      provider,
      env: options.env,
      model,
      system: options.system,
      messages: options.messages,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    });
    if (options.signal.aborted) {
      yield { type: "status", text: "Stopped." };
      return { ok: false, reason: "stopped" };
    }
    if (result.ok) {
      yield { type: "done", text: result.text };
      return { ok: true, provider, model: result.model, text: result.text, tokensIn: result.tokensIn, tokensOut: result.tokensOut, delegated: false };
    }
    if (result.partial) break;
  }
  yield { type: "error", text: attemptedPaid ? "The provider did not answer." : "Not connected." };
  return { ok: false, reason: "failed" };
}
