import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { HermesNotProcessedError, HermesRequestError, isNotProcessedCompletion, isParameterError, isRetryNotice, promptSubmitParams, readableHermesError, retryStatusText, rpcFailure, sessionCreateParams } from "../shared/hermes-request";
import type { ChatEvent, ClarifyQuestion } from "../shared/types";
import { assertLoopbackWs, parseAttach } from "./parse";
import { tokenCounts } from "./usage-log";
import { redact } from "./redact";
import { hermesFallbackText } from "./fallback-config";
import type { Runner, RunResult } from "./runner";
import { hermesActivity } from "./activity";

export const GATEWAY_DOWN =
  "The Hermes gateway is not running on this computer. Elevate OS tried to start the installed Hermes service and it did not come up. Start it with `hermes gateway run` (or install the service once with `hermes gateway install`), then send again.";

/** Hermes' own wording when nothing is listening: "gateway absent: not ready", "✗ Gateway is not running", ... */
export function gatewayDownText(text: string): boolean {
  return /gateway (is )?absent|absent: not ready|gateway is not running|not_running|no gateway serves/i.test(text);
}

export function gatewayStatusDetail(reachable: boolean, started: boolean, stdout: string, stderr: string): string {
  if (reachable) return started ? "The Hermes gateway is running." : "The existing Hermes gateway is running.";
  const text = redact(`${stdout}\n${stderr}`).trim();
  if (!text) return "The Hermes gateway is not running.";
  if (/took too long|timed? out/i.test(text)) return "The Hermes gateway did not respond in time.";
  if (gatewayDownText(text)) return GATEWAY_DOWN;
  return text.slice(0, 400);
}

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

export type GatewayApproval = { id: string; text: string };

export type GatewayClarify = { id: string; questions: ClarifyQuestion[] };

type TurnOptions = {
  profile: string;
  text: string;
  history?: string;
  /**
   * Turns since this Hermes session last answered (another brain answered them). A resumed session
   * remembers only its own turns, so these are sent ahead of the new message.
   */
  missed?: string;
  sessionId?: string | null;
  runner: Runner;
  connect?: Connector;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Hard cap on one turn, not counting time spent waiting on the user. Default 30 minutes. */
  turnTimeoutMs?: number;
  provider?: string | null;
  onEvent: (event: ChatEvent) => void;
  /** Each `session.usage` / `message.complete` payload, for the usage meter. */
  onUsage?: (payload: Record<string, unknown>) => void;
  onApproval: (card: GatewayApproval) => Promise<"once" | "deny">;
  onClarify: (card: GatewayClarify) => Promise<Record<string, string>>;
};

function clarifyQuestions(params: Record<string, unknown>): ClarifyQuestion[] {
  const raw = Array.isArray(params.questions) ? params.questions : [];
  const questions: ClarifyQuestion[] = [];
  for (const [index, item] of raw.entries()) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const question = String(row.question || row.prompt || "").trim();
    if (!question) continue;
    const qid = typeof row.qid === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(row.qid.trim()) ? row.qid.trim() : `q${index}`;
    const choices = Array.isArray(row.choices)
      ? row.choices.flatMap((choice) => typeof choice === "string" && choice.trim() ? [redact(choice.trim()).slice(0, 200)] : []).slice(0, 8)
      : [];
    questions.push({ qid, question: redact(question).slice(0, 2000), choices });
  }
  if (questions.length) return questions;
  const question = String(params.question || params.prompt || "Hermes has a question.").trim();
  return [{ qid: "q0", question: redact(question).slice(0, 2000), choices: [] }];
}

function clarifyAnswers(reply: Record<string, string>): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const [qid, value] of Object.entries(reply)) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(qid) || typeof value !== "string") continue;
    const text = value.trim().slice(0, 2000);
    if (text) answers[qid] = text;
  }
  return answers;
}

function describedNames(result: Record<string, unknown>): Set<string> {
  const names = new Set<string>();
  for (const bucket of [result.methods, result.rpcs, result.capabilities]) {
    if (!Array.isArray(bucket)) continue;
    for (const item of bucket) {
      if (typeof item === "string") names.add(item);
    }
  }
  return names;
}

export function interruptFromDescribe(result: Record<string, unknown>): string | null {
  const names = describedNames(result);
  return ["session.interrupt", "prompt.cancel", "turn.interrupt"].find((name) => names.has(name)) ?? null;
}

export function closeFromDescribe(result: Record<string, unknown>): string | null {
  const names = describedNames(result);
  return ["session.close", "session.end", "session.delete", "session.cancel"].find((name) => names.has(name)) ?? null;
}

export const GATEWAY_LEFT_RUNNING = "Stopped. The gateway was left running.";

export function gatewayLooksUp(code: number, stdout: string, stderr = ""): boolean {
  const text = `${stdout}\n${stderr}`;
  return code === 0 && !/not running|not_running|stopped|unreachable/i.test(text);
}

let startInflight: Promise<boolean> | null = null;

export function resetGatewayEnsure(): void {
  startInflight = null;
}

/** A slow Windows laptop can take ~6s for `hermes gateway status` when other Hermes commands run alongside it. */
export const GATEWAY_STATUS_TIMEOUT_MS = 25000;

/** `gateway status` with a long timeout; one retry when it timed out (code 124). */
export async function gatewayStatusCheck(runner: Runner): Promise<RunResult> {
  const first = await runner.run(["gateway", "status"], GATEWAY_STATUS_TIMEOUT_MS);
  if (first.code !== 124) return first;
  return runner.run(["gateway", "status"], GATEWAY_STATUS_TIMEOUT_MS);
}

export async function startGatewayIfNeeded(runner: Runner, alreadyUp: boolean): Promise<{ reachable: boolean; started: boolean }> {
  if (alreadyUp) return { reachable: true, started: false };
  if (!startInflight) {
    startInflight = (async () => {
      await runner.run(["gateway", "start"], 30000);
      const again = await gatewayStatusCheck(runner);
      return gatewayLooksUp(again.code, again.stdout, again.stderr);
    })().finally(() => {
      startInflight = null;
    });
  }
  return { reachable: await startInflight, started: true };
}

export async function ensureGatewayRunning(runner: Runner): Promise<{ reachable: boolean; started: boolean }> {
  const status = await gatewayStatusCheck(runner);
  return startGatewayIfNeeded(runner, gatewayLooksUp(status.code, status.stdout, status.stderr));
}

export async function attachGateway(runner: Runner, profile: string): Promise<ReturnType<typeof parseAttach>> {
  const first = await runner.run(["-p", profile, "gateway", "attach", "--json"], 20000);
  const info = parseAttach(`${first.stdout}\n${first.stderr}`);
  if (info.url) return info;
  const ensured = await ensureGatewayRunning(runner);
  if (!ensured.reachable) {
    const message = info.message && !gatewayDownText(info.message) ? info.message : GATEWAY_DOWN;
    return { url: null, protocols: [], message };
  }
  const second = await runner.run(["-p", profile, "gateway", "attach", "--json"], 6000);
  const again = parseAttach(`${second.stdout}\n${second.stderr}`);
  if (!again.url && (!again.message || gatewayDownText(again.message))) return { ...again, message: GATEWAY_DOWN };
  return again;
}

export function gatewaySessionDropped(error: Error): boolean {
  if (error instanceof HermesNotProcessedError) return true;
  return /Stopped|did not finish the reply|took longer than|connection to Hermes closed|gateway was left running|Could not reach the Hermes gateway/i.test(error.message);
}

export const DEFAULT_TURN_TIMEOUT_MS = 30 * 60_000;

/** Events that say Hermes is alive but not making progress on the reply. */
const IDLE_EVENTS = new Set(["sessions.changed", "platforms.changed", "session.info", "gateway.ready"]);

/** Text of a progress-free event (retry notice or blank thinking), or null when the event is real progress. */
export function heartbeatText(type: string, payload: Record<string, unknown>): string | null {
  if (IDLE_EVENTS.has(type)) return "";
  if (type === "thinking.delta" || type === "agent.print" || type === "status.update") {
    const text = String(payload.text ?? "").trim();
    if (!text) return type === "thinking.delta" ? "" : null;
    if (isRetryNotice(text)) return text;
  }
  return null;
}

function applyText(current: string, incoming: string, mode: "delta" | "snapshot"): string {
  if (!incoming) return current;
  if (mode === "delta") return current + incoming;
  if (!current || incoming.startsWith(current) || incoming.length >= current.length) return incoming;
  return current + incoming;
}

export type GatewayTurnResult = { text: string; inputTokens: number | null; outputTokens: number | null; sessionId: string; model: string | null };

/** The model Hermes says it actually ran this turn (its usage block names the live agent's model, after any fallback). */
export function usageModel(payload: Record<string, unknown>): string | null {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : payload;
  const model = typeof usage.model === "string" ? usage.model.trim() : "";
  return model && model.length <= 120 && !/\s/.test(model) ? model : null;
}

/**
 * What goes to Hermes for one turn. Earlier chat is background, fenced off and labelled, and the new
 * message comes last under its own heading. Without that, a small model answered the recap instead of
 * the question (2026-12-15: a question about an image got a summary of other bots' work).
 */
export function gatewayTurnText(input: { fresh: boolean; history?: string; missed?: string; text: string }): string {
  const background = input.fresh ? (input.history?.trim() || "") : (input.missed?.trim() || "");
  if (!background) return input.text;
  const label = input.fresh
    ? "Background: the earlier part of this chat. Do not answer it, summarize it or repeat it. Use it only if the new message refers to it."
    : "Background: messages in this chat since your last reply, which another model answered. Do not answer or summarize them. Use them only if the new message refers to them.";
  return [
    label,
    "<earlier-chat>",
    background,
    "</earlier-chat>",
    "",
    "New message from the user. Answer this message, and only this message:",
    input.text,
  ].join("\n");
}

export async function runGatewayTurn(options: TurnOptions): Promise<GatewayTurnResult> {
  const connect = options.connect ?? connectWebSocket;
  const info = await attachGateway(options.runner, options.profile);
  if (!info.url) {
    throw new Error(info.message || "The Hermes gateway is not running.");
  }
  assertLoopbackWs(info.url);
  const socket = await connect(info.url, info.protocols);
  let buffer = "";
  let settled = false;
  let sessionId = "";
  let interruptMethod: string | null = null;
  let closeMethod: string | null = null;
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

  return new Promise<GatewayTurnResult>((resolve, reject) => {
    let inputTokens: number | null = null;
    let usedModel: string | null = null;
    let outputTokens: number | null = null;
    const idleMs = options.timeoutMs ?? 120_000;
    const turnMs = options.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let turnTimer: ReturnType<typeof setTimeout> | undefined;
    let turnLeft = turnMs;
    let turnStarted = Date.now();
    let userWaits = 0;
    let lastRetry = "";
    let haltReason: Error | null = null;
    let toolsRunning = 0;
    let lastActivity = "";
    const clearIdle = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = undefined;
    };
    const pauseTurn = () => {
      if (!turnTimer) return;
      clearTimeout(turnTimer);
      turnTimer = undefined;
      turnLeft = Math.max(0, turnLeft - (Date.now() - turnStarted));
    };
    const armTurn = () => {
      if (turnTimer || settled) return;
      turnStarted = Date.now();
      turnTimer = setTimeout(() => {
        turnTimer = undefined;
        const minutes = Math.max(1, Math.round(turnMs / 60_000));
        haltReason = new Error(`Hermes took longer than ${minutes} minute${minutes === 1 ? "" : "s"} on this reply, so Elevate OS stopped waiting.`);
        haltTurn();
      }, turnLeft);
    };
    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      clearIdle();
      pauseTurn();
      socket.close();
      resolve({ text, inputTokens, outputTokens, sessionId, model: usedModel });
    };
    const stop = (error: Error) => {
      if (settled) return;
      settled = true;
      clearIdle();
      pauseTurn();
      failWaiters(error);
      try { socket.close(); } catch { /* already closed */ }
      reject(error);
    };
    const haltTurn = () => {
      if (settled) return;
      clearIdle();
      const methods = [interruptMethod, closeMethod, "session.interrupt", "session.close"].filter(
        (name, index, list): name is string => Boolean(name) && list.indexOf(name) === index,
      );
      let sent = false;
      if (sessionId) {
        for (const method of methods) {
          try {
            const id = String(rpc.n);
            rpc.n += 1;
            socket.send(JSON.stringify({
              jsonrpc: "2.0",
              id,
              method,
              params: { session_id: sessionId },
            }));
            sent = true;
          } catch {
            /* The socket is already closing. */
          }
        }
      }
      if (!sent) {
        stop(haltReason ?? new Error(GATEWAY_LEFT_RUNNING));
        return;
      }
      setTimeout(() => stop(haltReason ?? new Error("Stopped.")), 80);
    };
    const armIdle = () => {
      clearIdle();
      if (settled || userWaits > 0) return;
      // A running tool can be quiet for a long time; the turn cap still applies.
      if (toolsRunning > 0) return;
      idleTimer = setTimeout(() => {
        haltReason = new Error("Hermes did not finish the reply in time.");
        haltTurn();
      }, idleMs);
    };
    const holdForUser = () => {
      userWaits += 1;
      clearIdle();
      pauseTurn();
    };
    const releaseUser = () => {
      userWaits = Math.max(0, userWaits - 1);
      if (!settled) armIdle();
      if (!settled && userWaits === 0) armTurn();
    };
    armIdle();
    armTurn();

    if (options.signal?.aborted) haltTurn();
    else options.signal?.addEventListener("abort", () => haltTurn(), { once: true });

    socket.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      // Retry notices and blank thinking keep arriving while a provider is down.
      // They must not keep the idle timer alive, or a dead provider hangs the chat.
      const eventParams = msg.method === "event" ? (msg.params as Record<string, unknown>) || {} : null;
      // Hermes owns fallback on this path. Its switch notice is a status.update of kind "fallback":
      // show it in the chat instead of dropping it with the other status lines.
      if (eventParams && String(eventParams.type || "") === "status.update") {
        const payload = (eventParams.payload as Record<string, unknown>) || {};
        if (String(payload.kind || "") === "fallback" && String(payload.text || "").trim()) {
          armIdle();
          options.onEvent({ type: "status", text: redact(hermesFallbackText(String(payload.text))), notice: true, fallback: true });
          return;
        }
      }
      const beat = eventParams
        ? heartbeatText(String(eventParams.type || ""), (eventParams.payload as Record<string, unknown>) || {})
        : null;
      if (beat === null && userWaits === 0) armIdle();
      if (beat) {
        const status = retryStatusText(beat);
        if (status !== lastRetry) {
          lastRetry = status;
          options.onEvent({ type: "status", text: status });
        }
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
      if (method === "clarify" && id) {
        const params = (msg.params as Record<string, unknown>) || {};
        holdForUser();
        void options.onClarify({ id, questions: clarifyQuestions(params) }).then((reply) => {
          const answers = clarifyAnswers(reply);
          socket.send(JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: { answers, outcome: Object.keys(answers).length ? "submitted" : "cancelled" },
          }));
        }).catch(() => {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: { answers: {}, outcome: "cancelled" } }));
        }).finally(releaseUser);
        return;
      }
      if ((method === "approval" || method === "approval.request") && id) {
        const params = (msg.params as Record<string, unknown>) || {};
        const text = redact(String(params.command || params.description || params.prompt || params.question || "Hermes is waiting."));
        holdForUser();
        void options.onApproval({ id, text }).then((choice) => {
          const allowed = choice === "once" ? "once" : "deny";
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: { choice: allowed } }));
        }).catch(() => {
          socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: { choice: "deny" } }));
        }).finally(releaseUser);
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
        if (type === "session.usage" || type === "message.complete") {
          try { options.onUsage?.(payload); } catch { /* the meter never breaks a turn */ }
        }
        if (type === "session.usage") {
          usedModel = usageModel(payload) ?? usedModel;
          const counted = tokenCounts(payload);
          if (counted.inputTokens !== null) inputTokens = counted.inputTokens;
          if (counted.outputTokens !== null) outputTokens = counted.outputTokens;
          return;
        }
        if (type === "message.complete") {
          usedModel = usageModel(payload) ?? usedModel;
          const counted = tokenCounts(payload);
          if (counted.inputTokens !== null) inputTokens = counted.inputTokens;
          if (counted.outputTokens !== null) outputTokens = counted.outputTokens;
          const finalText = String(payload.text ?? buffer);
          buffer = finalText || buffer;
          if (isParameterError(buffer) && !buffer.includes(" ")) {
            stop(new HermesRequestError(redact(readableHermesError(buffer)), true));
            return;
          }
          if (isNotProcessedCompletion(payload, buffer)) {
            stop(new HermesNotProcessedError(redact(buffer.trim()) || "Hermes did not run that request."));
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
        if (type === "tool.start" || type === "tool.progress" || type === "tool.generating") {
          const line = hermesActivity(type, payload);
          if (line && line !== lastActivity) {
            lastActivity = line;
            options.onEvent({ type: "activity", text: line });
          }
        }
        if (type === "tool.start") toolsRunning += 1;
        if (type === "tool.complete") toolsRunning = Math.max(0, toolsRunning - 1);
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
        if (options.signal?.aborted || settled) throw new Error(GATEWAY_LEFT_RUNNING);
        const described = await call("runtime.describe", {});
        interruptMethod = interruptFromDescribe(described);
        closeMethod = closeFromDescribe(described);
      } catch {
        interruptMethod = null;
        closeMethod = null;
      }
      const known = options.sessionId?.trim() || "";
      let fresh = true;
      if (known) {
        try {
          const resumed = await call("session.resume", { session_id: known });
          const resumedId = String(resumed.session_id || resumed.id || known).trim();
          if (resumedId) {
            sessionId = resumedId;
            fresh = false;
          }
        } catch {
          sessionId = "";
        }
      }
      if (!sessionId) {
        const created = await call("session.create", sessionCreateParams(options.profile, submission, options.provider));
        sessionId = String(created.session_id || created.id || "").trim();
        fresh = true;
      }
      if (!sessionId) throw new Error("Hermes did not return a session.");
      const text = gatewayTurnText({ fresh, history: options.history, missed: options.missed, text: options.text });
      options.onEvent({ type: "status", text: "Hermes accepted the session." });
      await call("prompt.submit", promptSubmitParams(sessionId, text, submission));
    })().catch((error: Error) => stop(error));
  });
}
