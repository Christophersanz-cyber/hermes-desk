import { readEnv, type AppEnv } from "../lib/env";
import { MemoryStore } from "../lib/memory-store";
import { setRuntime, type Runtime } from "../lib/runtime";
import type { ChatEvent } from "../lib/types";

export const USER_A = "11111111-1111-4111-8111-111111111111";
export const USER_B = "22222222-2222-4222-8222-222222222222";

export function baseEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    ...readEnv({} as NodeJS.ProcessEnv),
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-anon-key",
    workerPepper: "test-pepper",
    googleEnabled: true,
    ...overrides,
  };
}

export function useMemory(overrides: Partial<AppEnv> = {}) {
  const store = new MemoryStore();
  const clock = { now: new Date("2026-11-26T12:00:00.000Z") };
  const env = baseEnv(overrides);
  const runtime: Runtime = {
    env,
    store,
    fetchImpl: fetch,
    now: () => new Date(clock.now.getTime()),
    aborts: new Map(),
    linkHits: new Map(),
    verifyUser: async (token) => {
      if (!token.startsWith("test:")) return null;
      const id = token.slice("test:".length);
      if (id !== USER_A && id !== USER_B) return null;
      return { id, email: "user@example.com", displayName: "Cloud test" };
    },
  };
  setRuntime(runtime);
  return { runtime, store, clock, env };
}

export function authed(userId: string, path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer test:${userId}`);
  return new Request(`http://cloud.local${path}`, { ...init, headers });
}

export function workerRequest(token: string, path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Worker ${token}`);
  return new Request(`http://cloud.local${path}`, { ...init, headers });
}

export function jsonBody(value: unknown): RequestInit {
  return { body: JSON.stringify(value), headers: { "content-type": "application/json" } };
}

export function readEvents(text: string): ChatEvent[] {
  return text.split("\n\n").filter((block) => block.trim()).flatMap((block) => {
    const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    if (!data) return [];
    return [JSON.parse(data) as ChatEvent];
  });
}

export function anthropicStream(text: string, input = 4000, output = 600): Response {
  const events = [
    `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: input } } })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n\n`,
    `event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: output } })}\n\n`,
    `event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`,
  ];
  return new Response(events.join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}

export function openaiStream(text: string): Response {
  const events = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 50, completion_tokens: 10 } })}\n\n`,
    `data: [DONE]\n\n`,
  ];
  return new Response(events.join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}
