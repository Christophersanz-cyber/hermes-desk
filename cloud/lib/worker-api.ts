import { parseChatEvent } from "./events";
import { isResponse, json, jsonError, readJson } from "./http";
import { cleanLabel, cleanVersion, EVENT_BYTES, filterCapabilities, LINK_LIMIT, SLUG, waitSeconds } from "./limits";
import { normalizePairingCode } from "./pairing";
import type { Runtime } from "./runtime";
import { hashSecret, newToken } from "./secrets";
import { sleep } from "./sleep";
import { ConfigError } from "./store";
import type { ChatEvent, LaptopBotInput, Worker } from "./types";

function guard(error: unknown): Response {
  if (error instanceof ConfigError) return jsonError(503, "Not connected.");
  return jsonError(500, "My Bot could not do that.");
}

function clientKey(request: Request): string {
  return (request.headers.get("x-forwarded-for") || "local").split(",")[0]?.trim().slice(0, 80) || "local";
}

export function allowLink(runtime: Runtime, request: Request, now = Date.now()): boolean {
  const key = clientKey(request);
  const hit = runtime.linkHits.get(key);
  if (!hit || now >= hit.reset) {
    runtime.linkHits.set(key, { count: 1, reset: now + 60_000 });
    return true;
  }
  hit.count += 1;
  return hit.count <= LINK_LIMIT;
}

async function requireWorker(runtime: Runtime, request: Request): Promise<Worker | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Worker ") ? header.slice("Worker ".length).trim() : "";
  if (!token || !runtime.env.workerPepper) return jsonError(401, "This laptop is not linked.");
  const worker = await runtime.store.findWorkerByTokenHash(hashSecret(token, runtime.env.workerPepper));
  if (!worker || worker.revokedAt) return jsonError(401, "This laptop is not linked.");
  return worker;
}

function laptopBots(value: unknown): LaptopBotInput[] {
  if (!Array.isArray(value)) return [];
  const bots: LaptopBotInput[] = [];
  for (const item of value.slice(0, 100)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const slug = String(record.slug ?? "");
    if (!SLUG.test(slug)) continue;
    bots.push({
      slug,
      displayName: String(record.displayName ?? slug).slice(0, 80),
      title: String(record.title ?? "").slice(0, 120),
      pinned: record.pinned === true,
      protected: record.protected === true,
    });
  }
  return bots;
}

export async function linkWorkerResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    if (!allowLink(runtime, request)) return jsonError(429, "Too many pairing attempts. Wait a minute and try again.");
    if (!runtime.env.workerPepper) return jsonError(503, "Laptop linking is not configured.");
    const body = await readJson(request);
    if (isResponse(body)) return body;
    const code = normalizePairingCode(String(body.code ?? ""));
    if (!code) return jsonError(401, "That pairing code is not valid.");
    const now = runtime.now();
    const userId = await runtime.store.consumeLinkCode(hashSecret(code, runtime.env.workerPepper), now);
    if (!userId) return jsonError(401, "That pairing code is not valid.");
    const token = newToken();
    const worker = await runtime.store.insertWorker({
      userId,
      label: cleanLabel(body.label, "Laptop"),
      tokenHash: hashSecret(token, runtime.env.workerPepper),
      capabilities: filterCapabilities(body.capabilities),
      version: cleanVersion(body.version),
    }, now);
    return json({ workerId: worker.id, token });
  } catch (error) {
    return guard(error);
  }
}

export async function heartbeatResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const worker = await requireWorker(runtime, request);
    if (isResponse(worker)) return worker;
    const body = await readJson(request);
    if (isResponse(body)) return body;
    const now = runtime.now();
    await runtime.store.heartbeat(worker.id, {
      version: cleanVersion(body.version) || worker.version,
      capabilities: filterCapabilities(body.capabilities),
    }, now);
    await runtime.store.upsertLaptopBots(worker.userId, laptopBots(body.bots), now);
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}

export async function pollJobsResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const worker = await requireWorker(runtime, request);
    if (isResponse(worker)) return worker;
    const seconds = waitSeconds(new URL(request.url).searchParams.get("wait"));
    const started = Date.now();
    const limit = seconds * 1000;
    for (;;) {
      const job = await runtime.store.claimNextJob(worker.id, worker.userId, runtime.now());
      if (job) return json({ job: { id: job.id, kind: job.kind, payload: job.payload } });
      const elapsed = Date.now() - started;
      if (elapsed >= limit) {
        return new Response(null, {
          status: 204,
          headers: { "cache-control": "no-store" },
        });
      }
      await sleep(Math.min(400, limit - elapsed));
    }
  } catch (error) {
    return guard(error);
  }
}

export async function jobEventsResponse(runtime: Runtime, request: Request, jobId: string): Promise<Response> {
  try {
    const worker = await requireWorker(runtime, request);
    if (isResponse(worker)) return worker;
    const body = await readJson(request, EVENT_BYTES);
    if (isResponse(body)) return body;
    if (!Array.isArray(body.events)) return jsonError(400, "Those events could not be read.");
    const seq = body.seq;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0) return jsonError(400, "Those events could not be read.");
    const events: ChatEvent[] = [];
    for (const item of body.events) {
      const parsed = parseChatEvent(item);
      if (!parsed) return jsonError(400, "Those events could not be read.");
      events.push(parsed);
    }
    const appended = await runtime.store.appendEvents(worker.id, jobId, seq, events, runtime.now());
    if (appended === "missing") return jsonError(404, "That job was not found.");
    if (appended === "conflict") return jsonError(409, "Those events are out of order.");
    const control = await runtime.store.jobControl(worker.userId, jobId, runtime.now());
    return json({ ok: true, cancel: control.cancel, approval: control.approval });
  } catch (error) {
    return guard(error);
  }
}

export async function finishJobResponse(runtime: Runtime, request: Request, jobId: string): Promise<Response> {
  try {
    const worker = await requireWorker(runtime, request);
    if (isResponse(worker)) return worker;
    const body = await readJson(request, EVENT_BYTES);
    if (isResponse(body)) return body;
    if (body.status !== "done" && body.status !== "error") return jsonError(400, "That job could not be finished.");
    if (!body.result || typeof body.result !== "object" || Array.isArray(body.result)) return jsonError(400, "That job could not be finished.");
    const result = body.result as Record<string, unknown>;
    const finished = await runtime.store.finishJob(worker.id, jobId, body.status, result, runtime.now());
    if (!finished) return jsonError(404, "That job was not found.");
    if (finished === "cancelled" && result.cancelled === true) await runtime.store.markCancelledMessage(worker.userId, jobId);
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}
