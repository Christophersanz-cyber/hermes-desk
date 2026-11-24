const SESSION_SOURCE = "gui";
const PROVIDERS = new Set(["nous", "openai-codex", "ollama"]);

export class HermesRequestError extends Error {
  readonly parameter: boolean;

  constructor(message: string, parameter: boolean) {
    super(message);
    this.name = "HermesRequestError";
    this.parameter = parameter;
  }
}

export function sessionCreateParams(profile: string, requestId: string, provider?: string | null): Record<string, string> {
  const params: Record<string, string> = {
    source: SESSION_SOURCE,
    request_id: requestId,
  };
  const name = profile.trim();
  if (name) params.profile = name;
  if (provider && PROVIDERS.has(provider)) params.provider = provider;
  return params;
}

export function promptSubmitParams(sessionId: string, text: string, submissionId: string): Record<string, string> {
  return {
    session_id: sessionId,
    text,
    submission_id: submissionId,
  };
}

export function isParameterError(value: string): boolean {
  const text = value.trim().toLowerCase();
  if (!text) return false;
  if (text === "invalid_params" || text === "invalid_request" || text === "invalid_request_error") return true;
  return text.includes("invalid_param") || text.includes("invalid parameter") || text.includes("missing required parameter");
}

export function isBareProviderCode(value: string): boolean {
  const text = value.trim();
  return isParameterError(text) && !text.includes(" ");
}

export function readableHermesError(raw: string, detail = ""): string {
  const text = raw.trim();
  const extra = detail.trim();
  const extraUseful = extra && extra.toLowerCase() !== text.toLowerCase() ? extra : "";
  if (isParameterError(text) || isParameterError(extra)) {
    return extraUseful
      ? `The model rejected a parameter in the request. ${extraUseful}`
      : "The model rejected a parameter in the request.";
  }
  if (/^[a-z][a-z0-9_]{2,48}$/.test(text)) {
    return extraUseful ? `Hermes could not answer. ${extraUseful}` : "Hermes could not answer. Try again.";
  }
  if (!text) return extraUseful || "Hermes could not answer. Try again.";
  return extraUseful && !text.includes(extraUseful) ? `${text} ${extraUseful}` : text;
}

function detailFrom(data: unknown): string {
  if (typeof data === "string") return data.trim();
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  return [record.message, record.error, record.detail, record.reason]
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .join(" ");
}

export function rpcFailure(error: { code?: number; message?: string; data?: unknown }): HermesRequestError {
  const message = typeof error.message === "string" ? error.message.trim() : "";
  const detail = detailFrom(error.data);
  const parameter = error.code === -32602 || isParameterError(message) || isParameterError(detail);
  return new HermesRequestError(readableHermesError(message || detail || "Hermes rejected the request.", detail), parameter);
}
