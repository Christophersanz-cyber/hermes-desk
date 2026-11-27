import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryCipher } from "../src/hermes/secret-box";
import {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  EVENT_BATCH_LIMIT_BYTES,
  backoffMs,
  cleanCloudUrl,
  cleanLinkCode,
  isLaptopOnline,
  type ChatEvent,
} from "../src/shared/cloud";
import { CloudWorker, WorkerStore, WORKER_FILE, allowedFile, readAllowedFile, splitEvent, takeBatch, type WorkerDesk } from "../src/worker";

const URL_BASE = "https://cloud.example.test";
const TOKEN = "worker-token-not-for-logs-123456";

type Posted = { path: string; method: string; auth: string | null; body: unknown };

/** In-memory stand-in for the section 4.3 routes. No network, no ports. */
class FakeCloud {
  requests: Posted[] = [];
  queue: { id: string; kind: string; payload: unknown }[] = [];
  events = new Map<string, { events: ChatEvent[]; seq: number }[]>();
  finished = new Map<string, { status: string; result: Record<string, unknown> }>();
  cancel = new Set<string>();
  revoked = false;
  offline = 0;
  linkCodes = new Set(["ABCD-EFGH"]);

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.offline > 0) {
      this.offline -= 1;
      throw new TypeError("fetch failed");
    }
    const parsed = new URL(url);
    expect(parsed.protocol).toBe("https:");
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const auth = headers.authorization ?? null;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as unknown : undefined;
    this.requests.push({ path: parsed.pathname, method: init?.method ?? "GET", auth, body });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (parsed.pathname === "/api/worker/link") {
      const code = (body as { code: string }).code;
      if (!this.linkCodes.has(code)) return json(400, { error: "That link code has expired." });
      this.linkCodes.delete(code);
      return json(200, { workerId: "worker-1", token: TOKEN });
    }
    if (auth !== `Worker ${TOKEN}` || this.revoked) return json(401, { error: "Not linked." });
    if (parsed.pathname === "/api/worker/heartbeat") return json(200, { ok: true });
    if (parsed.pathname === "/api/worker/jobs") {
      const started = Date.now();
      while (this.queue.length === 0 && Date.now() - started < 40) {
        if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const job = this.queue.shift();
      return job ? json(200, { job }) : new Response(null, { status: 204 });
    }
    const match = /^\/api\/worker\/jobs\/([^/]+)\/(events|finish)$/.exec(parsed.pathname);
    if (match) {
      const [, id, action] = match;
      if (action === "events") {
        const list = this.events.get(id) ?? [];
        list.push(body as { events: ChatEvent[]; seq: number });
        this.events.set(id, list);
        return json(200, { ok: true, cancel: this.cancel.has(id) });
      }
      this.finished.set(id, body as { status: string; result: Record<string, unknown> });
      return json(200, { ok: true });
    }
    return json(404, { error: "Not found." });
  };

  allEvents(id: string): ChatEvent[] {
    return (this.events.get(id) ?? []).flatMap((batch) => batch.events);
  }
}

function fakeDesk(overrides: Partial<WorkerDesk> = {}): WorkerDesk & { stopped: string[]; answered: [string, string][] } {
  const stopped: string[] = [];
  const answered: [string, string][] = [];
  return {
    stopped,
    answered,
    listBots: () => [
      { slug: "astra", displayName: "Astra", title: "Helper", pinned: true, hidden: false, protected: false },
      { slug: "mail", displayName: "Mail", title: "Mail", pinned: false, hidden: false, protected: true },
      { slug: "secret", displayName: "Hidden", title: "", pinned: false, hidden: true, protected: false },
    ],
    async *streamChat(_slug, text) {
      yield { type: "status", text: "Thinking" };
      yield { type: "delta", text: "Hi " };
      yield { type: "delta", text: text.toUpperCase() };
      yield { type: "done", text: `Hi ${text.toUpperCase()}` };
    },
    stop: (slug) => { stopped.push(slug); },
    answerApproval: (id, choice) => { answered.push([id, choice]); return true; },
    ...overrides,
  };
}

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mybot-worker-"));
  dirs.push(dir);
  return dir;
}

const workers: CloudWorker[] = [];
function makeWorker(cloud: FakeCloud, desk: WorkerDesk = fakeDesk(), extra: Partial<ConstructorParameters<typeof CloudWorker>[0]> = {}) {
  const dataDir = tempDir();
  const store = new WorkerStore(dataDir, memoryCipher());
  const statuses: string[] = [];
  const worker = new CloudWorker({
    store,
    fetchImpl: cloud.fetch,
    version: "0.10.0",
    label: () => "Test laptop",
    desk,
    capabilities: () => ["hermes", "files"],
    imagine: async (prompt) => `Rendered: ${prompt}`,
    onStatus: (status) => statuses.push(status.state),
    random: () => 0,
    timing: { heartbeatMs: 40, flushMs: 5, pingMs: 15 },
    ...extra,
  });
  workers.push(worker);
  return { worker, store, dataDir, statuses };
}

async function until(check: () => boolean, ms = 4000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error("Timed out waiting.");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

afterEach(async () => {
  for (const worker of workers.splice(0)) await worker.stop();
  vi.restoreAllMocks();
});

describe("cloud contract helpers", () => {
  it("backs off from 1 s to 60 s", () => {
    expect(backoffMs(0, () => 1)).toBe(BACKOFF_MIN_MS);
    expect(backoffMs(0, () => 0)).toBe(BACKOFF_MIN_MS);
    expect(backoffMs(3, () => 1)).toBe(8000);
    expect(backoffMs(30, () => 1)).toBe(BACKOFF_MAX_MS);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const value = backoffMs(attempt);
      expect(value).toBeGreaterThanOrEqual(BACKOFF_MIN_MS);
      expect(value).toBeLessThanOrEqual(BACKOFF_MAX_MS);
    }
  });

  it("only accepts https cloud addresses", () => {
    expect(cleanCloudUrl("https://mybot.example.com/some/path")).toBe("https://mybot.example.com");
    expect(cleanCloudUrl("http://mybot.example.com")).toBeNull();
    expect(cleanCloudUrl("https://user:pw@mybot.example.com")).toBeNull();
    expect(cleanCloudUrl("not a url")).toBeNull();
  });

  it("formats link codes like the pairing codes", () => {
    expect(cleanLinkCode("abcd efgh")).toBe("ABCD-EFGH");
    expect(cleanLinkCode("ABCD-EFG")).toBeNull();
  });

  it("treats a laptop as online for 60 s after its last heartbeat", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    expect(isLaptopOnline("2026-11-26T11:59:30Z", now)).toBe(true);
    expect(isLaptopOnline("2026-11-26T11:58:59Z", now)).toBe(false);
    expect(isLaptopOnline(null, now)).toBe(false);
  });

  it("keeps every event batch under 64 KB", () => {
    const queue = Array.from({ length: 40 }, () => ({ type: "delta" as const, text: "x".repeat(10_000) }));
    const batch = takeBatch(queue);
    expect(Buffer.byteLength(JSON.stringify({ events: batch, seq: 0 }))).toBeLessThan(EVENT_BATCH_LIMIT_BYTES);
    expect(batch.length).toBeGreaterThan(0);
    expect(splitEvent({ type: "delta", text: "y".repeat(50_000) }).length).toBe(4);
  });
});

describe("laptop worker", () => {
  it("links with a code, seals the token, and heartbeats with the visible bots", async () => {
    const cloud = new FakeCloud();
    const { worker, dataDir } = makeWorker(cloud);
    const status = await worker.link(URL_BASE, "abcd-efgh");
    expect(status.linked).toBe(true);
    await until(() => worker.status().state === "Connected");
    const link = cloud.requests.find((item) => item.path === "/api/worker/link");
    expect(link?.auth).toBeNull();
    expect(link?.body).toEqual({ code: "ABCD-EFGH", label: "Test laptop", version: "0.10.0", capabilities: ["hermes", "files"] });
    const beat = cloud.requests.find((item) => item.path === "/api/worker/heartbeat");
    expect(beat?.auth).toBe(`Worker ${TOKEN}`);
    expect((beat?.body as { bots: { slug: string }[] }).bots.map((bot) => bot.slug)).toEqual(["astra", "mail"]);
    const saved = readFileSync(path.join(dataDir, WORKER_FILE), "utf8");
    expect(saved).not.toContain(TOKEN);
    expect(worker.status().lastHeartbeatAt).not.toBeNull();
  });

  it("refuses http addresses and bad codes before calling the cloud", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await expect(worker.link("http://cloud.example.test", "ABCD-EFGH")).rejects.toThrow(/https/);
    await expect(worker.link(URL_BASE, "ABC")).rejects.toThrow(/8-character/);
    await expect(worker.link(URL_BASE, "ZZZZ-ZZZZ")).rejects.toThrow(/expired/);
    expect(cloud.requests.filter((item) => item.path !== "/api/worker/link")).toEqual([]);
    expect(worker.status().state).toBe("Not connected");
  });

  it("runs a chat job with the desk and streams events in order", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-1", kind: "chat", payload: { slug: "astra", text: "there" } });
    await until(() => cloud.finished.has("job-1"));
    expect(cloud.finished.get("job-1")).toEqual({ status: "done", result: { text: "Hi THERE" } });
    const events = cloud.allEvents("job-1");
    expect(events.map((event) => event.type)).toEqual(["status", "delta", "delta", "done"]);
    let expected = 0;
    for (const batch of cloud.events.get("job-1") ?? []) {
      expect(batch.seq).toBe(expected);
      expected += batch.events.length;
    }
  });

  it("refuses hidden or unknown bots", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-h", kind: "chat", payload: { slug: "secret", text: "hi" } });
    await until(() => cloud.finished.has("job-h"));
    expect(cloud.finished.get("job-h")?.status).toBe("error");
  });

  it("stops a chat when the cloud says cancel", async () => {
    const cloud = new FakeCloud();
    let release: () => void = () => undefined;
    const desk = fakeDesk({
      async *streamChat() {
        yield { type: "delta", text: "Working" } as ChatEvent;
        await new Promise<void>((resolve) => { release = resolve; });
        yield { type: "done", text: "too late" } as ChatEvent;
      },
    });
    desk.stop = (slug) => { desk.stopped.push(slug); release(); };
    const { worker } = makeWorker(cloud, desk);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.cancel.add("job-2");
    cloud.queue.push({ id: "job-2", kind: "chat", payload: { slug: "astra", text: "long job" } });
    await until(() => cloud.finished.has("job-2"));
    expect(desk.stopped).toContain("astra");
    expect(cloud.finished.get("job-2")).toEqual({ status: "error", result: { error: "Stopped.", cancelled: true } });
  });

  it("finishes unknown job kinds with an error", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-3", kind: "format_disk", payload: {} });
    await until(() => cloud.finished.has("job-3"));
    expect(cloud.finished.get("job-3")?.status).toBe("error");
  });

  it("streams an ollama_chat job from the local Ollama only", async () => {
    const cloud = new FakeCloud();
    const seen: string[] = [];
    const ollamaFetch = async (url: string) => {
      seen.push(url);
      const lines = [
        JSON.stringify({ message: { content: "Hel" } }),
        JSON.stringify({ message: { content: "lo" } }),
        JSON.stringify({ done: true }),
      ].join("\n");
      return new Response(lines, { status: 200 });
    };
    const { worker } = makeWorker(cloud, fakeDesk(), { ollamaFetch });
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-4", kind: "ollama_chat", payload: { model: "llama3.2", messages: [{ role: "user", content: "hi" }] } });
    await until(() => cloud.finished.has("job-4"));
    expect(seen).toEqual(["http://127.0.0.1:11434/api/chat"]);
    expect(cloud.finished.get("job-4")).toEqual({ status: "done", result: { text: "Hello", model: "llama3.2" } });
  });

  it("runs imagination_render through the desk's renderer", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-5", kind: "imagination_render", payload: { prompt: "a red fox", options: {} } });
    await until(() => cloud.finished.has("job-5"));
    expect(cloud.finished.get("job-5")).toEqual({ status: "done", result: { note: "Rendered: a red fox" } });
  });

  it("reads files only inside allow-listed folders", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    const shared = tempDir();
    const other = tempDir();
    writeFileSync(path.join(shared, "notes.txt"), "hello file");
    writeFileSync(path.join(other, "private.txt"), "keep out");
    worker.setFolders([shared]);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-6", kind: "file_read", payload: { path: "notes.txt" } });
    cloud.queue.push({ id: "job-7", kind: "file_read", payload: { path: path.join(other, "private.txt") } });
    cloud.queue.push({ id: "job-8", kind: "file_read", payload: { path: "../" + path.basename(other) + "/private.txt" } });
    await until(() => cloud.finished.has("job-6") && cloud.finished.has("job-7") && cloud.finished.has("job-8"));
    expect(cloud.finished.get("job-6")?.result).toMatchObject({ name: "notes.txt", encoding: "utf8", content: "hello file", truncated: false });
    expect(cloud.finished.get("job-7")?.status).toBe("error");
    expect(cloud.finished.get("job-8")?.status).toBe("error");
    expect(JSON.stringify(cloud.finished.get("job-7"))).not.toContain("keep out");
  });

  it("checks the allow-list without the cloud", () => {
    const shared = tempDir();
    mkdirSync(path.join(shared, "sub"));
    writeFileSync(path.join(shared, "sub", "a.bin"), Buffer.from([0, 1, 2, 3]));
    expect(allowedFile("sub/a.bin", [shared])).toContain("a.bin");
    expect(readAllowedFile("sub/a.bin", [shared]).encoding).toBe("base64");
    expect(() => allowedFile("sub", [shared])).toThrow();
    expect(() => allowedFile("a.bin", [])).toThrow(/No folders/);
  });

  it("goes Not connected and stops polling when the token is revoked", async () => {
    const cloud = new FakeCloud();
    const { worker, store } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    await until(() => worker.status().state === "Connected");
    cloud.revoked = true;
    await until(() => !worker.running);
    expect(worker.status().state).toBe("Not connected");
    expect(worker.status().linked).toBe(false);
    expect(store.readToken()).toBe("");
    const count = cloud.requests.length;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(cloud.requests.length).toBe(count);
  });

  it("unlink only forgets the token here and never calls the revoke route", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    await worker.unlink();
    expect(cloud.requests.some((item) => item.path.includes("revoke"))).toBe(false);
    expect(cloud.requests.some((item) => item.path.startsWith("/api/laptop/"))).toBe(false);
    expect(worker.status().linked).toBe(false);
  });

  it("retries after network loss and recovers on nudge", async () => {
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    await until(() => worker.status().state === "Connected");
    await worker.stop();
    cloud.offline = 2;
    worker.start();
    await until(() => cloud.offline === 0);
    worker.nudge();
    await until(() => worker.status().state === "Connected", 6000);
  });

  it("never prints the token", async () => {
    const logs: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
    }
    const cloud = new FakeCloud();
    const { worker } = makeWorker(cloud);
    await worker.link(URL_BASE, "ABCD-EFGH");
    cloud.queue.push({ id: "job-9", kind: "chat", payload: { slug: "astra", text: "x" } });
    await until(() => cloud.finished.has("job-9"));
    cloud.revoked = true;
    await until(() => !worker.running);
    expect(logs.join("\n")).not.toContain(TOKEN);
    expect(JSON.stringify(worker.status())).not.toContain(TOKEN);
  });
});

describe("worker source", () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = path.join(dir, entry);
      return statSync(full).isDirectory() ? files(full) : [full];
    });
  }

  it("opens no listening port and never uses funnel or serve", () => {
    for (const file of files(path.resolve("src/worker"))) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/createServer|\.listen\(|node:net|node:http"|funnel|tailscale/i);
      expect(text).not.toMatch(/console\./);
      expect(text).not.toMatch(/xai|x\.ai|grok/i);
    }
  });
});
