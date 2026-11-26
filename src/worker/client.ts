import {
  LONG_POLL_WAIT_S,
  cleanCloudUrl,
  type ChatEvent,
  type WorkerEventsResponse,
  type WorkerFinishRequest,
  type WorkerHeartbeatRequest,
  type WorkerLinkRequest,
  type WorkerLinkResponse,
} from "../shared/cloud";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** The cloud said the token is revoked or unknown. The worker stops until it is linked again. */
export class UnauthorizedError extends Error {
  constructor() {
    super("This laptop is no longer linked. Link it again with a new code.");
    this.name = "UnauthorizedError";
  }
}

/** Anything the worker should retry with backoff: network loss, timeouts, 5xx. */
export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

/** A 4xx the worker should not retry. The message is the cloud's plain sentence. */
export class RejectedError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RejectedError";
  }
}

export type PolledJob = { id: string; kind: string; payload: unknown };

const JOB_ID = /^[A-Za-z0-9-]{1,80}$/;

async function plainError(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: unknown };
    if (typeof body.error === "string") return body.error.replace(/[\r\n]+/g, " ").slice(0, 200);
  } catch {
    /* not JSON */
  }
  return `The cloud answered with status ${response.status}.`;
}

/**
 * Outbound-only HTTPS client for section 4.3. It never logs, and its errors
 * never contain the token or request headers.
 */
export class CloudClient {
  readonly origin: string;

  constructor(url: string, private readonly fetchImpl: FetchLike, private readonly token: () => string) {
    const origin = cleanCloudUrl(url);
    if (!origin) throw new Error("Use the https address of My Bot Cloud.");
    this.origin = origin;
  }

  private async call(pathname: string, init: { method: string; body?: unknown; auth: boolean; timeoutMs: number; signal?: AbortSignal }): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs);
    const onAbort = () => controller.abort();
    init.signal?.addEventListener("abort", onAbort, { once: true });
    const headers: Record<string, string> = { accept: "application/json" };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if (init.auth) {
      const token = this.token();
      if (!token) throw new UnauthorizedError();
      headers.authorization = `Worker ${token}`;
    }
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}${pathname}`, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
        redirect: "error",
      });
    } catch {
      if (init.signal?.aborted) throw new RetryableError("Stopped.");
      throw new RetryableError("My Bot Cloud could not be reached.");
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", onAbort);
    }
    if (response.status === 401) throw new UnauthorizedError();
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
      throw new RetryableError(await plainError(response));
    }
    if (response.status >= 400) throw new RejectedError(await plainError(response), response.status);
    return response;
  }

  private async json<T>(response: Response): Promise<T> {
    try {
      return await response.json() as T;
    } catch {
      throw new RetryableError("My Bot Cloud sent a reply the laptop could not read.");
    }
  }

  async link(body: WorkerLinkRequest): Promise<WorkerLinkResponse> {
    const response = await this.call("/api/worker/link", { method: "POST", body, auth: false, timeoutMs: 20_000 });
    const parsed = await this.json<Partial<WorkerLinkResponse>>(response);
    if (typeof parsed.workerId !== "string" || typeof parsed.token !== "string" || !parsed.token) {
      throw new RejectedError("My Bot Cloud did not return a link for this laptop.", 502);
    }
    return { workerId: parsed.workerId, token: parsed.token };
  }

  async heartbeat(body: WorkerHeartbeatRequest): Promise<void> {
    await this.call("/api/worker/heartbeat", { method: "POST", body, auth: true, timeoutMs: 20_000 });
  }

  /** Long-poll. Returns null on 204 (no job before the wait ran out). */
  async nextJob(signal?: AbortSignal): Promise<PolledJob | null> {
    const response = await this.call(`/api/worker/jobs?wait=${LONG_POLL_WAIT_S}`, {
      method: "GET",
      auth: true,
      timeoutMs: (LONG_POLL_WAIT_S + 15) * 1000,
      signal,
    });
    if (response.status === 204) return null;
    const parsed = await this.json<{ job?: { id?: unknown; kind?: unknown; payload?: unknown } | null }>(response);
    const job = parsed.job;
    if (!job || typeof job.id !== "string" || !JOB_ID.test(job.id) || typeof job.kind !== "string") return null;
    return { id: job.id, kind: job.kind.slice(0, 60), payload: job.payload ?? {} };
  }

  async events(jobId: string, events: ChatEvent[], seq: number): Promise<{ cancel: boolean }> {
    const response = await this.call(`/api/worker/jobs/${encodeURIComponent(jobId)}/events`, {
      method: "POST",
      body: { events, seq },
      auth: true,
      timeoutMs: 20_000,
    });
    const parsed = await this.json<Partial<WorkerEventsResponse>>(response);
    return { cancel: parsed.cancel === true };
  }

  async finish(jobId: string, body: WorkerFinishRequest): Promise<void> {
    await this.call(`/api/worker/jobs/${encodeURIComponent(jobId)}/finish`, { method: "POST", body, auth: true, timeoutMs: 20_000 });
  }
}
