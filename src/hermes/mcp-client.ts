import { endpointAllowed } from "../shared/registry";
import { APP_VERSION } from "../shared/types";
import { redact } from "./redact";

type FetchLike = typeof fetch;

export type RemoteTool = {
  name: string;
  description: string;
  schema: unknown;
};

function headers(token: string): Record<string, string> {
  return {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: `Bearer ${token}`,
  };
}

export function parseMcpBody(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  const lines = trimmed.split(/\r?\n/).filter((line) => line.startsWith("data:"));
  const last = lines.at(-1)?.slice(5).trim();
  if (!last) return null;
  try {
    return JSON.parse(last);
  } catch {
    return null;
  }
}

export function toolsFromList(body: unknown): RemoteTool[] {
  const result = body && typeof body === "object" && "result" in body ? (body as { result?: { tools?: unknown } }).result : null;
  const tools = result && Array.isArray(result.tools) ? result.tools : [];
  return tools.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { name?: unknown; description?: unknown; inputSchema?: unknown };
    if (typeof row.name !== "string" || !row.name.trim()) return [];
    return [{
      name: row.name.trim(),
      description: typeof row.description === "string" ? row.description.slice(0, 240) : "",
      schema: row.inputSchema ?? null,
    }];
  });
}

export function chooseTool(tools: RemoteTool[], input: string): RemoteTool | null {
  if (tools.length === 1) return tools[0];
  const words = input.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  let best: { tool: RemoteTool; score: number } | null = null;
  for (const tool of tools) {
    const hay = `${tool.name} ${tool.description}`.toLowerCase();
    const score = words.filter((word) => hay.includes(word)).length;
    if (!best || score > best.score) best = { tool, score };
  }
  if (!best || best.score === 0) return null;
  return best.tool;
}

export function argumentsFor(schema: unknown, input: string): Record<string, string> {
  const properties = schema && typeof schema === "object" && "properties" in schema
    ? (schema as { properties?: Record<string, { type?: string }> }).properties ?? {}
    : {};
  const key = Object.keys(properties).find((name) => properties[name]?.type === "string") ?? "input";
  return { [key]: input.slice(0, 2000) };
}

async function postJson(endpoint: string, token: string, body: unknown, fetchImpl: FetchLike, signal?: AbortSignal): Promise<unknown> {
  if (!endpointAllowed(endpoint)) throw new Error("That address is not allowed.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: headers(token),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await response.text();
    if (!response.ok) throw new Error("The service did not accept the request.");
    return parseMcpBody(raw);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function textFromCall(body: unknown): string {
  const result = body && typeof body === "object" && "result" in body ? (body as { result?: { content?: unknown } }).result : null;
  const content = result && Array.isArray(result.content) ? result.content : [];
  const text = content.map((item) => {
    if (!item || typeof item !== "object") return "";
    const row = item as { text?: unknown };
    return typeof row.text === "string" ? row.text : "";
  }).filter(Boolean).join("\n");
  return redact(text).slice(0, 2000);
}

export async function callRemoteMcp(options: {
  endpoint: string;
  token: string;
  input: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token.trim();
  if (!token) return "Connect that service in Settings, on the Connectors page.";
  await postJson(options.endpoint, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "My Bot", version: APP_VERSION } },
  }, fetchImpl, options.signal);
  const listed = await postJson(options.endpoint, token, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {},
  }, fetchImpl, options.signal);
  const tools = toolsFromList(listed);
  if (!tools.length) return "The service connected, and it did not list any tools.";
  const chosen = chooseTool(tools, options.input);
  if (!chosen) return `Connected. Tools: ${tools.map((tool) => tool.name).slice(0, 12).join(", ")}.`;
  const called = await postJson(options.endpoint, token, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: chosen.name, arguments: argumentsFor(chosen.schema, options.input) },
  }, fetchImpl, options.signal);
  return textFromCall(called) || `${chosen.name} finished.`;
}

export async function callX(options: {
  token: string;
  input: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token.trim();
  if (!token) return "Connect X in Settings, on the Connectors page. Elevate OS does not use an xAI key.";
  const sending = /\b(post|tweet|send)\b/i.test(options.input);
  const path = sending ? "/tweets" : "/users/me";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetchImpl(`https://api.x.com/2${path}`, {
      method: sending ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: sending ? JSON.stringify({ text: options.input.slice(0, 280) }) : undefined,
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) return "X did not accept the key.";
    if (!response.ok) return "X did not accept the request.";
    const body = await response.json() as { data?: { username?: string; id?: string } };
    if (sending) return body.data?.id ? "Posted on X." : "X accepted the post.";
    const username = body.data?.username?.replace(/[^\w]/g, "").slice(0, 20);
    return username ? `Signed in on X as @${username}.` : "X accepted the key.";
  } catch {
    return "X could not be reached.";
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
