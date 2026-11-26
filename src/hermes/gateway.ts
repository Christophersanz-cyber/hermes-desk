import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { HermesRequestError, isParameterError, promptSubmitParams, readableHermesError, rpcFailure, sessionCreateParams } from "../shared/hermes-request";
import type { ChatEvent } from "../shared/types";
import { assertLoopbackWs, parseAttach } from "./parse";
import { tokenCounts } from "./usage-log";
import { redact } from "./redact";
import type { Runner } from "./runner";

export type GatewaySocket = WebSocket;

export type Connector = (url: string, protocols: string[]) => Promise<GatewaySocket>;

export function connectWebSocket(url: string, protocols: string[]): Promise<GatewaySocket> {
  assertLoopbackWs(url);
  return new Promise((resolve, reject) => {
    const socket = protocols.length ? new WebSocket(url, protocols) : new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Could not reach the Hermes gateway on this computer."));
    }, 8000);
    socket.once("open", () => {
      clearTimeout(timer);
      if (socket.protocol !== "hermes-gateway-v1") {
        socket.close();
        reject(new Error("The gateway did not speak hermes-gateway-v1."));
        return;
      }
      resolve(socket);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      reject(new Error("Could not reach the Hermes gateway on this computer."));
    });
  });
}

type TurnOptions = {
  profile: string;
  text: string;
  runner: Runner;
  connect?: Connector;
  signal?: AbortSignal;
  timeoutMs?: number;
  provider?: string | null;
  onEvent: (event: ChatEvent) => void;
  onApproval: (card: { id: string; text: string }) => Promise<"once" | "deny">;
};

export function interruptFromDescribe(result: Record<string, unknown>): string | null {
  const known = ["session.interrupt", "prompt.cancel", "turn.interrupt"];
  const names = new Set<string>();
  for (const bucket of [result.methods, result.rpcs, result.capabilities]) {
    if (!Array.isArray(bucket)) continue;
    for (const item of bucket) {
      if (typeof item === "string") names.add(item);
    }
  }
  return known.find((name) => names.has(name)) ?? null;
}

function applyText(current: string, incoming: string, mode: "delta" | "snapshot"): string {
  if (!incoming) return current;
  if (mode === "delta") return current + incoming;
  if (!current || incoming.startsWith(current) || incoming.length >= current.length) return incoming;
  return current + incoming;
}

export async function runGatewayTurn(options: TurnOptions): Promise<{ text: string; inputTokens: number | null; outputTokens: number | null }> {
  const connect = options.connect ?? connectWebSocket;
  const attached = await options.runner.run(["-p", options.profile, "gateway", "attach", "--json"], 20000);
  const info = parseAttach(`${attached.stdout}\n${attached.stderr}`);
  if (!info.url) {
    throw new Error(info.message || "The Hermes gateway is not running. My Bot will not start one.");
  }
  assertLoopbackWs(info.url);
  const socket = await connect(info.url, info.protocols);
  let buffer = "";
  let settled = false;
  let sessionId = "";
  let interruptMethod: string | null = null;
  const rpc = { n: 1 };
  const waiters = new Map<string, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();

  const failWaiters = (error: Error) => {
    for (const waiter of waiters.values()) waiter.reject(error);
    waiters.clear();
  };

  const call = (method: string, params: Record<string, unknown>) => {
    const id = String(rpc.n);
    rpc.n += 1;
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      waiters.set(id, { resolve, reject });
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  };

  return new Promise<{ text: string; inputTokens: number | null; outputTokens: number | null }>((resolve, reject) => {
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.close();
      reject(new Error("Hermes did not finish the reply in time."));
    }, options.timeoutMs ?? 120000);

    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      resolve({ text, inputTokens, outputTokens });
    };

    const stop = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      reject(error);
    };

    options.signal?.addEventListener("abort", () => {
      if (interruptMethod && sessionId) {
        try {
          const id = String(rpc.n);
          rpc.n += 1;
          socket.send(JSON.stringify({
            jsonrpc: "2.0",
            id,
            method: interruptMethod,
            params: { session_id: sessionId },
          }));
        } catch {
          /* The socket is already closing. */
        }
      }
      stop(new Error("Stopped. The gateway was left running."));
    });

    socket.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const id = msg.id !== undefined ? String(msg.id) : "";
      if (id && waiters.has(id) && msg.method === undefined) {
        const waiter = waiters.get(id)!;
        waiters.delete(id);
        if (msg.error) {
          const err = msg.error as { code?: number; message?: string; data?: unknown };
          const failure = rpcFailure(err);
          waiter.reject(new HermesRequestError(redact(failure.message), failure.parameter));
        } else {
          waiter.resolve((msg.result as Record<string, unknown>) || {});
        }
        return;
      }
      const method = typeof msg.method === "string" ? msg.method : "";
      if ((method === "approval" || method === "approval.request" || method === "clarify") && id) {
        const params = (msg.params as Record<string, unknown>) || {};
        const text = redact(params.command || params.description || params.prompt || params.question || "Hermes is waiting.");
        void options.onApproval({ id, text }).then((choice) => {
          const allowed = choice === "once" ? "once" : "deny";
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: { choice: allowed } }));
        }).catch(() => {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: { choice: "deny" } }));
        });
        return;
      }
      if (method === "event") {
        const params = (msg.params as Record<string, unknown>) || {};
        const type = String(params.type || "event");
        const payload = (params.payload as Record<string, unknown>) || {};
        if (type === "message.delta") {
          const mode = typeof payload.delta === "string" || typeof payload.text_delta === "string" ? "delta" : "snapshot";
          const piece = String(payload.delta ?? payload.text_delta ?? payload.text ?? "");
          buffer = applyText(buffer, piece, mode);
          options.onEvent({ type: "delta", text: buffer });
          return;
        }
        if (type === "message.complete") {
          const counted = tokenCounts(payload);
          inputTokens = counted.inputTokens;
          outputTokens = counted.outputTokens;
          const finalText = String(payload.text ?? buffer);
          buffer = finalText || buffer;
          if (isParameterError(buffer) && !buffer.includes(" ")) {
            stop(new HermesRequestError(redact(readableHermesError(buffer)), true));
            return;
          }
          options.onEvent({ type: "delta", text: buffer });
          finish(buffer);
          return;
        }
        if (type === "error") {
          const raw = String(payload.error || payload.message || "Hermes reported an error.");
          const detail = String(payload.detail || "");
          const parameter = isParameterError(raw) || isParameterError(detail);
          stop(new HermesRequestError(redact(readableHermesError(raw, detail)), parameter));
          return;
        }
        if (type === "tool.start" || type === "tool.complete") {
          options.onEvent({ type: "tool", name: redact(payload.name || type) });
        }
      }
    });

    socket.on("close", () => {
      const error = new Error("The connection to Hermes closed.");
      failWaiters(error);
      if (!settled) stop(error);
    });

    socket.send(JSON.stringify({
      jsonrpc: "2.0",
      method: "client.capabilities",
      params: { server_requests: true },
    }));
    const submission = randomUUID();
    void (async () => {
      try {
        const described = await call("runtime.describe", {});
        interruptMethod = interruptFromDescribe(described);
      } catch {
        interruptMethod = null;
      }
      const created = await call("session.create", sessionCreateParams(options.profile, submission, options.provider));
      sessionId = String(created.session_id || created.id || "");
      if (!sessionId) throw new Error("Hermes did not return a session.");
      options.onEvent({ type: "status", text: "Hermes accepted the session." });
      await call("prompt.submit", promptSubmitParams(sessionId, options.text, submission));
    })().catch((error: Error) => stop(error));
  });
}
