import {
  HEARTBEAT_MS,
  JOB_EXPIRY_MS,
  ONLINE_WINDOW_MS,
  backoffMs,
  cleanCloudUrl,
  cleanLinkCode,
  connectionLabel,
  type CloudWorkerStatus,
  type WorkerCapability,
} from "../shared/cloud";
import { CloudClient, RejectedError, UnauthorizedError, type FetchLike, type PolledJob } from "./client";
import { EventPipe } from "./events";
import { readAllowedFile } from "./files";
import { runJob, type JobOutcome, type WorkerDesk } from "./jobs";
import type { WorkerStore } from "./store";

export type WorkerOptions = {
  store: WorkerStore;
  fetchImpl: FetchLike;
  /** Used only for the local Ollama call on 127.0.0.1. Defaults to fetchImpl. */
  ollamaFetch?: FetchLike;
  version: string;
  label: () => string;
  desk: WorkerDesk;
  capabilities: () => Promise<WorkerCapability[]> | WorkerCapability[];
  imagine: (prompt: string, options: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
  onStatus?: (status: CloudWorkerStatus) => void;
  now?: () => number;
  random?: () => number;
  maxJobs?: number;
  timing?: { heartbeatMs?: number; flushMs?: number; pingMs?: number; jobLimitMs?: number };
};

type Run = { controller: AbortController; client: CloudClient };

/**
 * The laptop worker. It dials out to My Bot Cloud over HTTPS only: heartbeat
 * every 30 s, long-poll for jobs, run them with the desk, stream events back.
 * It opens no listening port.
 */
export class CloudWorker {
  private run: Run | null = null;
  private readonly jobs = new Map<string, AbortController>();
  private wakers = new Set<() => void>();
  private slotWaiters = new Set<() => void>();
  private connected = false;
  private note = "";

  constructor(private readonly options: WorkerOptions) {}

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  status(): CloudWorkerStatus {
    const record = this.options.store.read();
    const linked = this.options.store.linked();
    const fresh = record.lastHeartbeatAt ? this.now() - Date.parse(record.lastHeartbeatAt) < ONLINE_WINDOW_MS : false;
    return {
      linked,
      state: connectionLabel(linked && this.connected && fresh),
      url: record.url,
      label: record.label,
      lastHeartbeatAt: record.lastHeartbeatAt,
      folders: record.folders,
      note: this.note,
    };
  }

  private emit(): void {
    this.options.onStatus?.(this.status());
  }

  private setConnected(value: boolean, note?: string): void {
    const changed = value !== this.connected || (note !== undefined && note !== this.note);
    this.connected = value;
    if (note !== undefined) this.note = note;
    if (changed) this.emit();
  }

  get running(): boolean {
    return this.run !== null;
  }

  get activeJobs(): number {
    return this.jobs.size;
  }

  /** Starts the loops if the laptop is linked. Safe to call more than once. */
  start(): void {
    if (this.run || !this.options.store.linked()) return;
    const record = this.options.store.read();
    let client: CloudClient;
    try {
      client = new CloudClient(record.url, this.options.fetchImpl, () => this.options.store.readToken());
    } catch {
      this.note = "The saved cloud address is not https. Link the laptop again.";
      this.emit();
      return;
    }
    const run: Run = { controller: new AbortController(), client };
    this.run = run;
    void this.heartbeatLoop(run);
    void this.pollLoop(run);
  }

  /** Stops the loops and any running jobs. Keeps the link. */
  async stop(): Promise<void> {
    const run = this.run;
    this.run = null;
    run?.controller.abort();
    for (const controller of this.jobs.values()) controller.abort();
    this.wakeAll();
    this.setConnected(false);
  }

  /** Called on wake from sleep or when the network comes back: retry now instead of waiting out the backoff. */
  nudge(): void {
    if (!this.run) {
      this.start();
      return;
    }
    this.wakeAll();
  }

  private wakeAll(): void {
    const wakers = [...this.wakers];
    this.wakers.clear();
    for (const wake of wakers) wake();
  }

  private sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        this.wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener("abort", done, { once: true });
      this.wakers.add(done);
    });
  }

  private async revoked(run: Run): Promise<void> {
    if (this.run !== run) return;
    this.run = null;
    run.controller.abort();
    for (const controller of this.jobs.values()) controller.abort();
    this.options.store.clearLink();
    this.wakeAll();
    this.setConnected(false, "This laptop is no longer linked. Link it again with a new code.");
  }

  private async heartbeatBody() {
    const bots = this.options.desk.listBots().filter((bot) => !bot.hidden).slice(0, 200).map((bot) => ({
      slug: bot.slug,
      displayName: bot.displayName,
      title: bot.title,
      pinned: bot.pinned,
      protected: bot.protected,
    }));
    return { version: this.options.version, capabilities: await this.capabilities(), bots };
  }

  private async capabilities(): Promise<WorkerCapability[]> {
    try {
      return [...new Set(await this.options.capabilities())];
    } catch {
      return ["hermes"];
    }
  }

  private async heartbeatLoop(run: Run): Promise<void> {
    let failures = 0;
    const signal = run.controller.signal;
    while (!signal.aborted) {
      try {
        await run.client.heartbeat(await this.heartbeatBody());
        if (signal.aborted) return;
        failures = 0;
        this.options.store.patch({ lastHeartbeatAt: new Date(this.now()).toISOString() });
        this.setConnected(true, "");
        this.emit();
        await this.sleep(this.options.timing?.heartbeatMs ?? HEARTBEAT_MS, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof UnauthorizedError) {
          await this.revoked(run);
          return;
        }
        this.setConnected(false, error instanceof RejectedError ? error.message : "My Bot Cloud could not be reached. Trying again.");
        await this.sleep(backoffMs(failures, this.options.random), signal);
        failures += 1;
      }
    }
  }

  private waitForSlot(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        this.slotWaiters.delete(done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      this.slotWaiters.add(done);
      signal.addEventListener("abort", done, { once: true });
    });
  }

  private async pollLoop(run: Run): Promise<void> {
    let failures = 0;
    const signal = run.controller.signal;
    const limit = Math.max(1, this.options.maxJobs ?? 3);
    while (!signal.aborted) {
      if (this.jobs.size >= limit) {
        await this.waitForSlot(signal);
        continue;
      }
      try {
        const job = await run.client.nextJob(signal);
        failures = 0;
        if (job && !signal.aborted) this.launch(run, job);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof UnauthorizedError) {
          await this.revoked(run);
          return;
        }
        await this.sleep(backoffMs(failures, this.options.random), signal);
        failures += 1;
      }
    }
  }

  private launch(run: Run, job: PolledJob): void {
    if (this.jobs.has(job.id)) return;
    const controller = new AbortController();
    this.jobs.set(job.id, controller);
    void this.execute(run, job, controller).finally(() => {
      this.jobs.delete(job.id);
      const waiters = [...this.slotWaiters];
      this.slotWaiters.clear();
      for (const wake of waiters) wake();
    });
  }

  private async execute(run: Run, job: PolledJob, controller: AbortController): Promise<void> {
    const limitTimer = setTimeout(() => controller.abort(), this.options.timing?.jobLimitMs ?? JOB_EXPIRY_MS);
    let revoked = false;
    const pipe = new EventPipe(
      (events, seq) => run.client.events(job.id, events, seq),
      () => controller.abort(),
      () => { revoked = true; controller.abort(); void this.revoked(run); },
      { flushMs: this.options.timing?.flushMs, pingMs: this.options.timing?.pingMs },
    );
    let outcome: JobOutcome;
    try {
      outcome = await runJob(job.kind, job.payload, {
        jobId: job.id,
        signal: controller.signal,
        emit: (event) => pipe.push(event),
        desk: this.options.desk,
        ollamaFetch: this.options.ollamaFetch ?? this.options.fetchImpl,
        imagine: this.options.imagine,
        readFile: (path) => readAllowedFile(path, this.options.store.read().folders),
      });
    } catch (error) {
      const text = error instanceof Error ? error.message.slice(0, 300) : "The laptop could not run that job.";
      pipe.push({ type: "error", text });
      outcome = { status: "error", result: { error: text } };
    } finally {
      clearTimeout(limitTimer);
    }
    await pipe.close();
    if (revoked) return;
    await this.finish(run, job.id, outcome);
  }

  private async finish(run: Run, jobId: string, outcome: JobOutcome): Promise<void> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await run.client.finish(jobId, outcome);
        return;
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          await this.revoked(run);
          return;
        }
        if (error instanceof RejectedError) return;
        if (run.controller.signal.aborted) return;
        await this.sleep(backoffMs(attempt, this.options.random), run.controller.signal);
      }
    }
  }

  /** Links this laptop with a one-time code from the phone or web app. */
  async link(url: string, code: string): Promise<CloudWorkerStatus> {
    const origin = cleanCloudUrl(url);
    if (!origin) throw new Error("Use the https address of My Bot Cloud.");
    const cleanCode = cleanLinkCode(code);
    if (!cleanCode) throw new Error("Type the 8-character link code from the phone or the web app.");
    await this.stop();
    const label = this.options.label().slice(0, 80) || "Laptop";
    const client = new CloudClient(origin, this.options.fetchImpl, () => "");
    const capabilities = await this.capabilities();
    let linked: { workerId: string; token: string };
    try {
      linked = await client.link({ code: cleanCode, label, version: this.options.version, capabilities });
    } catch (error) {
      if (error instanceof RejectedError) throw new Error(error.message, { cause: error });
      if (error instanceof UnauthorizedError) throw new Error("That link code did not work. Make a new one and try again.", { cause: error });
      throw new Error("My Bot Cloud could not be reached. Check the address and the internet connection.", { cause: error });
    }
    this.options.store.saveLink({ url: origin, workerId: linked.workerId, label, token: linked.token });
    this.note = "";
    this.start();
    this.emit();
    return this.status();
  }

  /** Forgets the token on this laptop and stops. Revoke the laptop from the phone or web app as well. */
  async unlink(): Promise<CloudWorkerStatus> {
    await this.stop();
    this.options.store.clearLink();
    this.note = "";
    this.emit();
    return this.status();
  }

  setFolders(folders: string[]): CloudWorkerStatus {
    this.options.store.patch({ folders });
    this.emit();
    return this.status();
  }
}
