import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GET as getConfig } from "../app/api/config/route";
import { POST as postChat } from "../app/api/chat/route";
import { GET as getBots } from "../app/api/bots/route";
import { GET as getConnectors } from "../app/api/connectors/route";
import { POST as postDevice, } from "../app/api/devices/route";
import { DELETE as deleteDevice } from "../app/api/devices/[id]/route";
import { POST as postLinkCode } from "../app/api/laptop/link-code/route";
import { POST as postRevokeLaptop } from "../app/api/laptop/revoke/route";
import { GET as getMessages } from "../app/api/messages/route";
import { GET as getSession } from "../app/api/session/route";
import { POST as postStop } from "../app/api/stop/route";
import { POST as postApproval } from "../app/api/approval/route";
import { POST as postHeartbeat } from "../app/api/worker/heartbeat/route";
import { POST as postWorkerLink } from "../app/api/worker/link/route";
import { GET as getJobs } from "../app/api/worker/jobs/route";
import { POST as postEvents } from "../app/api/worker/jobs/[id]/events/route";
import { POST as postFinish } from "../app/api/worker/jobs/[id]/finish/route";
import { hashSecret } from "../lib/secrets";
import { APP_VERSION } from "../lib/version";
import { setRuntime } from "../lib/runtime";
import { PAIRING_ALPHABET } from "../lib/pairing";
import { MemoryStore } from "../lib/memory-store";
import { USER_A, USER_B, anthropicStream, authed, jsonBody, openaiStream, readEvents, useMemory, workerRequest } from "./helpers";

async function waitForJob(store: MemoryStore, text: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (store.jobs.some((job) => job.payload.text === text && (job.status === "queued" || job.status === "claimed"))) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The job was not queued.");
}

afterEach(() => setRuntime(null));

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("phone and worker API", () => {
  it("publishes only the public config", async () => {
    useMemory();
    const response = await getConfig();
    const body = await response.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["googleEnabled", "supabaseAnonKey", "supabaseUrl", "version"]);
    expect(body.version).toBe(APP_VERSION);
    expect(body.version).toBe(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
    expect(JSON.stringify(body)).not.toMatch(/service|pepper|sk-/i);
  });

  it("requires a user and creates a cloud bot", async () => {
    useMemory();
    expect((await getBots(new Request("http://cloud.local/api/bots"))).status).toBe(401);
    const response = await getBots(authed(USER_A, "/api/bots"));
    const body = await response.json() as { bots: { slug: string; displayName: string; available: boolean }[] };
    expect(body.bots.map((bot) => bot.slug)).toEqual(["my-bot"]);
    expect(body.bots[0]?.available).toBe(true);
    const session = await (await getSession(authed(USER_A, "/api/session"))).json() as { accountName: string; laptop: { online: boolean } };
    expect(session.accountName).toBe("Cloud test");
    expect(session.laptop.online).toBe(false);
  });

  it("labels connectors only Connected or Not connected", async () => {
    const { runtime } = useMemory({ anthropicKey: "present" });
    const response = await getConnectors(authed(USER_A, "/api/connectors"));
    const body = await response.json() as { connectors: { id: string; state: string }[] };
    expect(body.connectors.every((item) => item.state === "Connected" || item.state === "Not connected")).toBe(true);
    expect(body.connectors.find((item) => item.id === "claude")?.state).toBe("Connected");
    expect(body.connectors.find((item) => item.id === "nous")?.state).toBe("Not connected");
    expect(body.connectors.map((item) => item.id)).not.toContain("xai");
    expect(runtime.env.anthropicKey).toBe("present");
  });

  it("streams a mocked Claude reply, logs the estimate, and ignores a resend", async () => {
    const { runtime, store } = useMemory({ anthropicKey: "claude-key" });
    const calls: string[] = [];
    runtime.fetchImpl = async (url) => {
      calls.push(String(url));
      return anthropicStream("Hello from Claude");
    };
    const first = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "my-bot", text: "Hi", clientId: "msg-1" }) }));
    const events = readEvents(await first.text());
    expect(events.some((event) => event.type === "delta" && event.text === "Hello from Claude")).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "done", text: "Hello from Claude" });
    expect(store.usage).toHaveLength(1);
    expect(store.usage[0]?.provider).toBe("claude");
    expect(store.usage[0]?.estCostUsd).toBeCloseTo(0.035, 6);

    const second = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "my-bot", text: "Hi", clientId: "msg-1" }) }));
    const replay = readEvents(await second.text());
    expect(replay.some((event) => event.type === "done")).toBe(true);
    expect(calls).toHaveLength(1);
    expect(store.messages.filter((message) => message.role === "user")).toHaveLength(1);
  });

  it("falls back from Claude to Nous", async () => {
    const { runtime, store } = useMemory({ anthropicKey: "claude-key", nousKey: "nous-key" });
    runtime.fetchImpl = async (url) => {
      if (String(url).includes("anthropic")) return new Response("no", { status: 503 });
      return openaiStream("Nous replied");
    };
    const response = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "my-bot", text: "Hi", clientId: "msg-2" }) }));
    const events = readEvents(await response.text());
    expect(events.some((event) => event.type === "delta" && event.text === "Nous replied")).toBe(true);
    expect(store.usage[0]?.provider).toBe("nous");
  });

  it("stops at the monthly cap", async () => {
    const { runtime } = useMemory({ anthropicKey: "claude-key", monthlyCapUsd: 0 });
    let called = false;
    runtime.fetchImpl = async () => {
      called = true;
      return anthropicStream("no");
    };
    const response = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "my-bot", text: "Hi" }) }));
    const events = readEvents(await response.text());
    expect(events).toContainEqual({ type: "error", text: "The monthly spend cap has been reached." });
    expect(called).toBe(false);
  });

  it("says Laptop offline for a laptop bot and streams a laptop chat when the worker is online", async () => {
    const { store, clock } = useMemory();
    await store.ensureProfile({ id: USER_A, email: "user@example.com", displayName: "Cloud test" }, clock.now);
    await store.upsertLaptopBots(USER_A, [{ slug: "desk", displayName: "Desk", title: "Local", pinned: false, protected: false }], clock.now);
    const offline = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "desk", text: "Hi" }) }));
    expect(readEvents(await offline.text())).toEqual([{ type: "error", text: "Laptop offline" }]);

    const codeResponse = await postLinkCode(authed(USER_A, "/api/laptop/link-code", { method: "POST" }));
    const codeBody = await codeResponse.json() as { code: string; expiresAt: string };
    expect(codeBody.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    expect(codeBody.code.split("").every((ch) => ch === "-" || PAIRING_ALPHABET.includes(ch))).toBe(true);

    const link = await postWorkerLink(new Request("http://cloud.local/api/worker/link", { method: "POST", ...jsonBody({ code: codeBody.code, label: "Laptop", version: "0.10.0", capabilities: ["ollama", "files"] }) }));
    const linked = await link.json() as { workerId: string; token: string };
    const worker = store.workers.find((item) => item.id === linked.workerId);
    expect(worker?.tokenHash).toBe(hashSecret(linked.token, "test-pepper"));
    expect(worker?.tokenHash).not.toBe(linked.token);
    expect(JSON.stringify(worker)).not.toContain(linked.token);
    const reused = await postWorkerLink(new Request("http://cloud.local/api/worker/link", { method: "POST", ...jsonBody({ code: codeBody.code, label: "Laptop", version: "0.10.0", capabilities: [] }) }));
    expect(reused.status).toBe(401);

    await postHeartbeat(workerRequest(linked.token, "/api/worker/heartbeat", { method: "POST", ...jsonBody({ version: "0.10.0", capabilities: ["ollama"], bots: [{ slug: "desk", displayName: "Desk", title: "Local", pinned: true, protected: false }] }) }));
    const session = await (await getSession(authed(USER_A, "/api/session"))).json() as { laptop: { online: boolean; label: string } };
    expect(session.laptop).toMatchObject({ online: true, label: "Laptop" });

    const pending = postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "desk", text: "Run locally", clientId: "desk-1" }) }));
    await waitForJob(store, "Run locally");
    const claimed = await getJobs(workerRequest(linked.token, "/api/worker/jobs?wait=0"));
    expect(claimed.status).toBe(200);
    const job = await claimed.json() as { job: { id: string; kind: string; payload: { slug: string; text: string } } };
    expect(job.job.kind).toBe("chat");
    expect(job.job.payload.text).toBe("Run locally");
    const again = await getJobs(workerRequest(linked.token, "/api/worker/jobs?wait=0"));
    expect(again.status).toBe(204);

    const ping = await postEvents(workerRequest(linked.token, `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 0, events: [] }) }), params(job.job.id));
    expect(await ping.json()).toEqual({ ok: true, cancel: false, approval: null });
    const approval = await postEvents(workerRequest(linked.token, `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 0, events: [{ type: "approval", id: "apr-1", text: "Allow this?" }] }) }), params(job.job.id));
    expect(await approval.json()).toEqual({ ok: true, cancel: false, approval: null });
    const replay = await postEvents(workerRequest(linked.token, `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 0, events: [{ type: "approval", id: "apr-1", text: "Allow this?" }] }) }), params(job.job.id));
    expect(await replay.json()).toMatchObject({ ok: true, cancel: false });
    expect(store.events.filter((item) => item.jobId === job.job.id)).toHaveLength(1);
    expect((await postApproval(authed(USER_A, "/api/approval", { method: "POST", ...jsonBody({ id: "apr-1", approve: true }) }))).status).toBe(200);
    expect(store.jobs.some((item) => item.kind === "approval" && item.payload.id === "apr-1" && item.payload.approve === true)).toBe(true);
    const next = await postEvents(workerRequest(linked.token, `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 1, events: [{ type: "delta", text: "Done locally" }, { type: "done", text: "Done locally" }] }) }), params(job.job.id));
    expect(await next.json()).toMatchObject({ ok: true, cancel: false, approval: { id: "apr-1", approve: true } });
    await postFinish(workerRequest(linked.token, `/api/worker/jobs/${job.job.id}/finish`, { method: "POST", ...jsonBody({ status: "done", result: { text: "Done locally" } }) }), params(job.job.id));

    const streamed = readEvents(await (await pending).text());
    expect(streamed.some((event) => event.type === "done" && event.text === "Done locally")).toBe(true);
    const messages = await (await getMessages(authed(USER_A, "/api/messages?slug=desk"))).json() as { messages: { role: string; text: string; status: string; approvalState: null; attachments: [] }[] };
    expect(messages.messages.map((message) => message.text)).toContain("Done locally");
    expect(messages.messages.every((message) => message.approvalState === null && Array.isArray(message.attachments))).toBe(true);

    clock.now = new Date(clock.now.getTime() + 60_000);
    const later = await (await getSession(authed(USER_A, "/api/session"))).json() as { laptop: { online: boolean } };
    expect(later.laptop.online).toBe(false);
  });

  it("claims one queued job when two polls race", async () => {
    const { store, clock } = useMemory();
    const worker = await store.insertWorker({ userId: USER_A, label: "Laptop", tokenHash: hashSecret("token-a", "test-pepper"), capabilities: [], version: "0" }, clock.now);
    await store.enqueueJob({ userId: USER_A, kind: "file_read", payload: { path: "notes.txt" }, expiresAt: new Date(clock.now.getTime() + 60_000) }, clock.now);
    const [first, second] = await Promise.all([
      store.claimNextJob(worker.id, USER_A, clock.now),
      store.claimNextJob(worker.id, USER_A, clock.now),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(store.jobs[0]?.status).toBe("claimed");
  });

  it("rate limits link attempts and stores no second use of a code", async () => {
    useMemory();
    const issued = await (await postLinkCode(authed(USER_A, "/api/laptop/link-code", { method: "POST" }))).json() as { code: string };
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await postWorkerLink(new Request("http://cloud.local/api/worker/link", { method: "POST", ...jsonBody({ code: "ZZZZ-ZZZZ", label: "Laptop", version: "1", capabilities: [] }) }));
      expect(response.status).toBe(401);
    }
    const blocked = await postWorkerLink(new Request("http://cloud.local/api/worker/link", { method: "POST", ...jsonBody({ code: issued.code, label: "Laptop", version: "1", capabilities: [] }) }));
    expect(blocked.status).toBe(429);
  });

  it("rejects another user's device and a protected bot", async () => {
    const { store, clock } = useMemory();
    const created = await postDevice(authed(USER_A, "/api/devices", { method: "POST", ...jsonBody({ kind: "android", label: "Phone" }) }));
    const { id } = await created.json() as { id: string };
    const foreign = await deleteDevice(authed(USER_B, `/api/devices/${id}`, { method: "DELETE" }), params(id));
    expect(foreign.status).toBe(404);
    const own = await deleteDevice(authed(USER_A, `/api/devices/${id}`, { method: "DELETE" }), params(id));
    expect(own.status).toBe(200);
    expect(store.devices[0]?.revokedAt).toBeTruthy();

    await store.ensureProfile({ id: USER_A, email: "user@example.com", displayName: "Cloud test" }, clock.now);
    store.bots.push({
      id: "33333333-3333-4333-8333-333333333333",
      userId: USER_A,
      slug: "mail",
      displayName: "Mail",
      title: "Read only",
      avatarUrl: "",
      systemPrompt: "",
      model: null,
      needsLaptop: false,
      pinned: false,
      protected: true,
      source: "laptop",
      updatedAt: clock.now.toISOString(),
      createdAt: clock.now.toISOString(),
    });
    const blocked = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "mail", text: "Hi" }) }));
    expect(blocked.status).toBe(403);
  });

  it("cancels a running job", async () => {
    const { runtime, store, clock } = useMemory();
    await store.ensureProfile({ id: USER_A, email: "user@example.com", displayName: "Cloud test" }, clock.now);
    await store.upsertLaptopBots(USER_A, [{ slug: "desk", displayName: "Desk", title: "", pinned: false, protected: false }], clock.now);
    const worker = await store.insertWorker({ userId: USER_A, label: "Laptop", tokenHash: hashSecret("token-b", "test-pepper"), capabilities: ["ollama"], version: "1" }, clock.now);
    const pending = postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "desk", text: "Go" }) }));
    await waitForJob(store, "Go");
    const claimed = await getJobs(workerRequest("token-b", "/api/worker/jobs?wait=0"));
    const job = await claimed.json() as { job: { id: string } };
    expect((await postStop(authed(USER_A, "/api/stop", { method: "POST", ...jsonBody({ slug: "desk" }) }))).status).toBe(200);
    const events = await postEvents(workerRequest("token-b", `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 0, events: [{ type: "status", text: "working" }] }) }), params(job.job.id));
    expect(await events.json()).toMatchObject({ ok: true, cancel: true });
    const streamed = readEvents(await (await pending).text());
    expect(streamed.some((event) => event.type === "status" && event.text === "Stopped.")).toBe(true);
    expect(worker.id).toBeTruthy();
    expect(runtime.env.workerPepper).toBe("test-pepper");
  });

  it("maps a cancelled finish onto a stopped message", async () => {
    const { store, clock } = useMemory();
    await store.ensureProfile({ id: USER_A, email: "user@example.com", displayName: "Cloud test" }, clock.now);
    await store.upsertLaptopBots(USER_A, [{ slug: "desk", displayName: "Desk", title: "", pinned: false, protected: false }], clock.now);
    await store.insertWorker({ userId: USER_A, label: "Laptop", tokenHash: hashSecret("token-c", "test-pepper"), capabilities: [], version: "0.10.0" }, clock.now);
    const pending = postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "desk", text: "Stop this" }) }));
    await waitForJob(store, "Stop this");
    const claimed = await getJobs(workerRequest("token-c", "/api/worker/jobs?wait=0"));
    const job = await claimed.json() as { job: { id: string } };
    await postEvents(workerRequest("token-c", `/api/worker/jobs/${job.job.id}/events`, { method: "POST", ...jsonBody({ seq: 0, events: [{ type: "error", text: "Stopped." }] }) }), params(job.job.id));
    const finished = await postFinish(workerRequest("token-c", `/api/worker/jobs/${job.job.id}/finish`, { method: "POST", ...jsonBody({ status: "error", result: { error: "Stopped.", cancelled: true } }) }), params(job.job.id));
    expect(finished.status).toBe(200);
    expect(store.jobs.find((item) => item.id === job.job.id)?.status).toBe("cancelled");
    const streamed = readEvents(await (await pending).text());
    expect(streamed).toContainEqual({ type: "status", text: "Stopped." });
    const messages = await (await getMessages(authed(USER_A, "/api/messages?slug=desk"))).json() as { messages: { role: string; status: string }[] };
    expect(messages.messages.find((message) => message.role === "assistant")?.status).toBe("stopped");
  });

  it("lets the signed-in user remove this laptop", async () => {
    const { store, clock } = useMemory();
    await store.insertWorker({ userId: USER_A, label: "Laptop", tokenHash: hashSecret("token-d", "test-pepper"), capabilities: [], version: "0.10.0" }, clock.now);
    expect((await postRevokeLaptop(authed(USER_B, "/api/laptop/revoke", { method: "POST" }))).status).toBe(404);
    expect((await postRevokeLaptop(authed(USER_A, "/api/laptop/revoke", { method: "POST" }))).status).toBe(200);
    expect(store.workers[0]?.revokedAt).toBeTruthy();
    expect((await postHeartbeat(workerRequest("token-d", "/api/worker/heartbeat", { method: "POST", ...jsonBody({ version: "0.10.0", capabilities: [], bots: [] }) }))).status).toBe(401);
  });

  it("rejects an oversized message and an unknown worker", async () => {
    useMemory();
    const huge = await postChat(authed(USER_A, "/api/chat", { method: "POST", ...jsonBody({ slug: "my-bot", text: "a".repeat(20_001) }) }));
    expect(huge.status).toBe(400);
    const unknown = await getJobs(workerRequest("missing", "/api/worker/jobs?wait=0"));
    expect(unknown.status).toBe(401);
  });
});
