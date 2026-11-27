import { requireUser } from "./auth";
import { estimateTokens, estimateUsd, monthStart } from "./cost";
import { isResponse, json, jsonError, readJson } from "./http";
import { APPROVAL_ID, cleanLabel, CLIENT_ID, JOB_TTL_MS, JSON_BYTES, LINK_TTL_MS, ONLINE_MS, SLUG, TEXT_LIMIT } from "./limits";
import { connectionState } from "./labels";
import { newPairingCode, normalizePairingCode } from "./pairing";
import { runProviderChain } from "./providers";
import type { Runtime } from "./runtime";
import { hashSecret } from "./secrets";
import { sleep } from "./sleep";
import { ConflictError, ConfigError } from "./store";
import { sseResponse } from "./sse";
import { resultText } from "./events";
import { APP_VERSION } from "./version";
import type { AuthUser, Bot, ChatEvent, Message, MessageStatus, Worker } from "./types";

type ChatInput = { slug: string; text: string; clientId: string | null };

function guard(error: unknown): Response {
  if (error instanceof ConfigError) return jsonError(503, "Not connected.");
  return jsonError(500, "My Bot could not do that.");
}

export function laptopOnline(worker: Worker | null, now: Date): boolean {
  if (!worker || worker.revokedAt) return false;
  return now.getTime() - Date.parse(worker.lastSeenAt) < ONLINE_MS;
}

function abortKey(userId: string, slug: string): string {
  return `${userId}:${slug}`;
}

function parseChatInput(body: Record<string, unknown>): ChatInput | Response {
  const slug = String(body.slug ?? "");
  const text = String(body.text ?? "");
  const clientId = body.clientId === undefined || body.clientId === null || body.clientId === "" ? null : String(body.clientId);
  if (!SLUG.test(slug)) return jsonError(400, "That bot was not found.");
  if (!text.trim()) return jsonError(400, "Write a message before sending.");
  if (text.length > TEXT_LIMIT) return jsonError(400, "That message is too long.");
  if (clientId !== null && !CLIENT_ID.test(clientId)) return jsonError(400, "That message could not be sent.");
  return { slug, text, clientId };
}

function accountName(user: AuthUser, displayName: string): string {
  return displayName.trim() || user.displayName.trim() || user.email.split("@")[0] || "My Bot";
}

export async function configResponse(runtime: Runtime): Promise<Response> {
  return json({
    supabaseUrl: runtime.env.supabaseUrl,
    supabaseAnonKey: runtime.env.supabaseAnonKey,
    googleEnabled: runtime.env.googleEnabled,
    version: APP_VERSION,
  });
}

export async function sessionResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const profile = await runtime.store.ensureProfile(user, runtime.now());
    const worker = await runtime.store.latestWorker(user.id);
    const online = laptopOnline(worker, runtime.now());
    return json({
      version: APP_VERSION,
      accountName: accountName(user, profile.displayName),
      laptop: {
        online,
        label: worker?.label ?? null,
        lastSeenAt: worker?.lastSeenAt ?? null,
      },
    });
  } catch (error) {
    return guard(error);
  }
}

export async function botsResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const now = runtime.now();
    await runtime.store.ensureProfile(user, now);
    await runtime.store.ensureDefaultBot(user.id, now);
    const worker = await runtime.store.latestWorker(user.id);
    const online = laptopOnline(worker, now);
    const bots = (await runtime.store.listBots(user.id)).map((bot) => ({
      slug: bot.slug,
      displayName: bot.displayName,
      title: bot.title,
      avatar: bot.avatarUrl,
      pinned: bot.pinned,
      protected: bot.protected,
      unread: 0,
      needsLaptop: bot.needsLaptop,
      available: !(bot.needsLaptop && !online),
    }));
    bots.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.displayName.localeCompare(b.displayName));
    return json({ bots });
  } catch (error) {
    return guard(error);
  }
}

export async function messagesResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const slug = new URL(request.url).searchParams.get("slug") ?? "";
    if (!SLUG.test(slug)) return jsonError(400, "That bot was not found.");
    const bot = await runtime.store.getBotBySlug(user.id, slug);
    if (!bot) return jsonError(400, "That bot was not found.");
    const chat = await runtime.store.findChat(user.id, bot.id);
    if (!chat) return json({ messages: [] });
    const messages = await runtime.store.listMessages(user.id, chat.id);
    return json({
      messages: messages.map((message) => ({
        id: message.id,
        role: message.role,
        text: message.text,
        createdAt: message.createdAt,
        status: message.status,
        approvalState: null,
        attachments: [],
      })),
    });
  } catch (error) {
    return guard(error);
  }
}

async function* replay(runtime: Runtime, userId: string, userMessage: Message): AsyncGenerator<ChatEvent> {
  const assistant = await runtime.store.findFollowingAssistant(userId, userMessage);
  if (!assistant) {
    yield { type: "error", text: "That message was already sent." };
    return;
  }
  if (assistant.status === "error") {
    yield { type: "error", text: assistant.text || "The provider did not answer." };
    return;
  }
  if (assistant.status === "stopped") {
    yield { type: "status", text: "Stopped." };
    return;
  }
  if (assistant.status === "done") {
    if (assistant.text) yield { type: "delta", text: assistant.text };
    yield { type: "done", text: assistant.text };
    return;
  }
  yield { type: "status", text: "Already sending." };
  const started = Date.now();
  let seen = assistant.text;
  while (Date.now() - started < 60_000) {
    await sleep(200);
    const current = await runtime.store.getMessage(userId, assistant.id);
    if (!current) return;
    if (current.text.startsWith(seen) && current.text.length > seen.length) {
      yield { type: "delta", text: current.text.slice(seen.length) };
      seen = current.text;
    }
    if (current.status === "done") {
      yield { type: "done", text: current.text };
      return;
    }
    if (current.status === "error") {
      yield { type: "error", text: current.text || "The provider did not answer." };
      return;
    }
    if (current.status === "stopped") {
      yield { type: "status", text: "Stopped." };
      return;
    }
  }
}

async function* followJob(runtime: Runtime, userId: string, jobId: string, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  let seq = 0;
  const deadline = Date.now() + JOB_TTL_MS;
  while (!signal.aborted && Date.now() < deadline) {
    const rows = await runtime.store.listEventsAfter(userId, jobId, seq);
    for (const row of rows) {
      seq = row.seq;
      yield row.event;
      if (row.event.type === "error" && row.event.text === "Stopped.") {
        yield { type: "status", text: "Stopped." };
        return;
      }
      if (row.event.type === "done" || row.event.type === "error") return;
    }
    const job = await runtime.store.getJob(userId, jobId);
    if (!job) {
      yield { type: "error", text: "That job expired." };
      return;
    }
    if (job.status === "cancelled" || signal.aborted) {
      yield { type: "status", text: "Stopped." };
      return;
    }
    if (job.status === "done") {
      yield { type: "done", text: resultText(job.result) };
      return;
    }
    if (job.status === "error" || job.status === "expired") {
      yield { type: "error", text: resultText(job.result) || (job.status === "expired" ? "That job expired." : "The laptop could not finish that.") };
      return;
    }
    if (Date.parse(job.expiresAt) <= runtime.now().getTime()) {
      yield { type: "error", text: "That job expired." };
      return;
    }
    await sleep(150, signal);
  }
  if (signal.aborted) yield { type: "status", text: "Stopped." };
}

function priorHistory(messages: Message[], exceptId: string): { role: "user" | "assistant"; text: string }[] {
  return messages
    .filter((message) => message.id !== exceptId && (message.role === "user" || message.role === "assistant") && message.status === "done" && message.text.trim())
    .slice(-12)
    .map((message) => ({ role: message.role as "user" | "assistant", text: message.text.slice(0, 4000) }));
}

async function* liveChat(runtime: Runtime, user: AuthUser, bot: Bot, userMessage: Message, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const now = runtime.now();
  const worker = await runtime.store.latestWorker(user.id);
  const online = laptopOnline(worker, now);
  const onLaptop = bot.needsLaptop || bot.source === "laptop";
  if (onLaptop && !online) {
    yield { type: "error", text: "Laptop offline" };
    return;
  }
  const history = priorHistory(await runtime.store.listMessages(user.id, userMessage.chatId), userMessage.id);
  if (onLaptop) {
    const job = await runtime.store.enqueueJob({
      userId: user.id,
      kind: "chat",
      payload: { slug: bot.slug, text: userMessage.text, history },
      expiresAt: new Date(now.getTime() + JOB_TTL_MS),
    }, now);
    const assistant = await runtime.store.findFollowingAssistant(user.id, userMessage);
    if (assistant) await runtime.store.updateMessage(user.id, assistant.id, { jobId: job.id, provider: "laptop" });
    yield* followJob(runtime, user.id, job.id, signal);
    return;
  }

  const spend = await runtime.store.monthSpend(user.id, monthStart(now));
  const capReached = spend >= runtime.env.monthlyCapUsd;
  const laptopOllama = online && (worker?.capabilities.includes("ollama") ?? false);
  const transcript = [...history, { role: "user" as const, text: userMessage.text }];
  const assistant = await runtime.store.findFollowingAssistant(user.id, userMessage);
  const result = yield* runProviderChain({
    env: runtime.env,
    system: bot.systemPrompt,
    messages: transcript,
    requestedModel: bot.model,
    laptopOllama,
    capReached,
    fetchImpl: runtime.fetchImpl,
    signal,
    onOllama: async function* (model: string) {
      const content = [
        ...(bot.systemPrompt ? [{ role: "system", content: bot.systemPrompt }] : []),
        ...transcript.map((message) => ({ role: message.role, content: message.text })),
      ];
      const job = await runtime.store.enqueueJob({
        userId: user.id,
        kind: "ollama_chat",
        payload: { model, messages: content },
        expiresAt: new Date(runtime.now().getTime() + JOB_TTL_MS),
      }, runtime.now());
      if (assistant) await runtime.store.updateMessage(user.id, assistant.id, { jobId: job.id, provider: "ollama", model });
      let text = "";
      for await (const event of followJob(runtime, user.id, job.id, signal)) {
        if (event.type === "delta") text += event.text;
        if (event.type === "done") {
          text = event.text || text;
          await runtime.store.logUsage({
            userId: user.id,
            provider: "ollama",
            model,
            tokensIn: estimateTokens(transcript.map((message) => message.text).join("\n")),
            tokensOut: estimateTokens(text),
            estCostUsd: 0,
          }, runtime.now());
        }
        yield event;
      }
    },
  });
  if (result.ok && !result.delegated && assistant) {
    const tokensIn = result.tokensIn || estimateTokens(transcript.map((message) => message.text).join("\n"));
    const tokensOut = result.tokensOut || estimateTokens(result.text);
    await runtime.store.logUsage({
      userId: user.id,
      provider: result.provider,
      model: result.model,
      tokensIn,
      tokensOut,
      estCostUsd: estimateUsd(result.provider, tokensIn, tokensOut),
    }, runtime.now());
    await runtime.store.updateMessage(user.id, assistant.id, {
      provider: result.provider,
      model: result.model,
      tokensIn,
      tokensOut,
    });
  }
}

async function* pipe(runtime: Runtime, userId: string, assistantId: string | null, key: string | null, controller: AbortController | null, source: AsyncGenerator<ChatEvent>): AsyncGenerator<ChatEvent> {
  let text = "";
  let status: MessageStatus = "streaming";
  let lastWrite = 0;
  try {
    for await (const event of source) {
      if (event.type === "delta") text += event.text;
      else if (event.type === "done") {
        text = event.text || text;
        status = "done";
      } else if (event.type === "error") {
        status = "error";
        if (!text) text = event.text;
      } else if (event.type === "status" && event.text === "Stopped.") {
        status = "stopped";
      }
      if (assistantId && event.type === "delta" && Date.now() - lastWrite > 400) {
        lastWrite = Date.now();
        await runtime.store.updateMessage(userId, assistantId, { text, status: "streaming" });
      }
      yield event;
    }
  } catch {
    status = "error";
    if (!text) text = "My Bot could not finish that.";
    yield { type: "error", text: "My Bot could not finish that." };
  } finally {
    if (controller?.signal.aborted) status = "stopped";
    if (assistantId) await runtime.store.updateMessage(userId, assistantId, { text, status });
    if (key && controller && runtime.aborts.get(key) === controller) runtime.aborts.delete(key);
  }
}

export async function chatResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const body = await readJson(request, JSON_BYTES);
    if (isResponse(body)) return body;
    const input = parseChatInput(body);
    if (isResponse(input)) return input;
    await runtime.store.ensureProfile(user, runtime.now());
    await runtime.store.ensureDefaultBot(user.id, runtime.now());
    const bot = await runtime.store.getBotBySlug(user.id, input.slug);
    if (!bot) return jsonError(400, "That bot was not found.");
    if (bot.protected) return jsonError(403, "The mail profile is read-only.");

    if (input.clientId) {
      const existing = await runtime.store.findUserMessageByClientId(user.id, input.clientId);
      if (existing) return sseResponse(replay(runtime, user.id, existing));
    }

    const now = runtime.now();
    const chat = await runtime.store.getOrCreateChat(user.id, bot.id, bot.displayName, now);
    const key = abortKey(user.id, bot.slug);
    runtime.aborts.get(key)?.abort();
    const extra = await runtime.store.streamingJobIds(user.id, bot.slug);
    await runtime.store.cancelJobsForSlug(user.id, bot.slug, extra, now);

    let userMessage: Message;
    try {
      userMessage = await runtime.store.insertMessage({
        userId: user.id,
        chatId: chat.id,
        role: "user",
        text: input.text,
        status: "done",
        clientId: input.clientId,
      }, now);
    } catch (error) {
      if (error instanceof ConflictError && input.clientId) {
        const existing = await runtime.store.findUserMessageByClientId(user.id, input.clientId);
        if (existing) return sseResponse(replay(runtime, user.id, existing));
      }
      throw error;
    }
    const assistant = await runtime.store.insertMessage({
      userId: user.id,
      chatId: chat.id,
      role: "assistant",
      text: "",
      status: "streaming",
    }, new Date(now.getTime() + 1));
    const controller = new AbortController();
    runtime.aborts.set(key, controller);
    request.signal.addEventListener("abort", () => controller.abort());
    return sseResponse(pipe(runtime, user.id, assistant.id, key, controller, liveChat(runtime, user, bot, userMessage, controller.signal)));
  } catch (error) {
    return guard(error);
  }
}

export async function stopResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const body = await readJson(request);
    if (isResponse(body)) return body;
    const slug = String(body.slug ?? "");
    if (!SLUG.test(slug)) return jsonError(400, "That bot was not found.");
    const bot = await runtime.store.getBotBySlug(user.id, slug);
    if (!bot) return jsonError(400, "That bot was not found.");
    runtime.aborts.get(abortKey(user.id, slug))?.abort();
    const extra = await runtime.store.streamingJobIds(user.id, slug);
    await runtime.store.cancelJobsForSlug(user.id, slug, extra, runtime.now());
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}

export async function approvalResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const body = await readJson(request);
    if (isResponse(body)) return body;
    const id = String(body.id ?? "");
    if (!APPROVAL_ID.test(id) || typeof body.approve !== "boolean") return jsonError(400, "That approval is not waiting.");
    const saved = await runtime.store.recordApproval(user.id, id, body.approve === true);
    if (saved === "missing") return jsonError(400, "That approval is not waiting.");
    if (saved === "new") {
      await runtime.store.enqueueJob({
        userId: user.id,
        kind: "approval",
        payload: { id, approve: body.approve === true },
        expiresAt: new Date(runtime.now().getTime() + JOB_TTL_MS),
      }, runtime.now());
    }
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}

export async function connectorsResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const worker = await runtime.store.latestWorker(user.id);
    const online = laptopOnline(worker, runtime.now());
    const caps = new Set(online ? worker?.capabilities ?? [] : []);
    const connectors = [
      { id: "claude", name: "Claude", state: connectionState(Boolean(runtime.env.anthropicKey)) },
      { id: "nous", name: "Nous", state: connectionState(Boolean(runtime.env.nousKey)) },
      { id: "chatgpt", name: "ChatGPT", state: connectionState(Boolean(runtime.env.openaiKey)) },
      { id: "ollama", name: "Ollama", state: connectionState(caps.has("ollama")) },
      { id: "comfyui", name: "ComfyUI", state: connectionState(caps.has("comfyui")) },
      { id: "imagination", name: "Your Imagination", state: connectionState(caps.has("imagination")) },
      { id: "files", name: "Files", state: connectionState(caps.has("files")) },
      { id: "hermes", name: "Hermes", state: connectionState(caps.has("hermes")) },
    ];
    return json({ connectors });
  } catch (error) {
    return guard(error);
  }
}

export async function createDeviceResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const body = await readJson(request);
    if (isResponse(body)) return body;
    if (body.kind !== "android" && body.kind !== "web") return jsonError(400, "That device could not be saved.");
    const label = cleanLabel(body.label, body.kind === "android" ? "Android" : "Web");
    const device = await runtime.store.insertDevice({ userId: user.id, kind: body.kind, label }, runtime.now());
    return json({ id: device.id });
  } catch (error) {
    return guard(error);
  }
}

export async function revokeDeviceResponse(runtime: Runtime, request: Request, id: string): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const revoked = await runtime.store.revokeDevice(user.id, id, runtime.now());
    if (!revoked) return jsonError(404, "That device was not found.");
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}

export async function revokeLaptopResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    const removed = await runtime.store.revokeLaptops(user.id, runtime.now());
    if (!removed) return jsonError(404, "This laptop is not linked.");
    return json({ ok: true });
  } catch (error) {
    return guard(error);
  }
}

export async function linkCodeResponse(runtime: Runtime, request: Request): Promise<Response> {
  try {
    const user = await requireUser(request, (token) => runtime.verifyUser(token));
    if (isResponse(user)) return user;
    if (!runtime.env.workerPepper) return jsonError(503, "Laptop linking is not configured.");
    const now = runtime.now();
    const expires = new Date(now.getTime() + LINK_TTL_MS);
    let code = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      code = newPairingCode();
      try {
        await runtime.store.createLinkCode(user.id, hashSecret(normalizePairingCode(code), runtime.env.workerPepper), expires, now);
        break;
      } catch (error) {
        if (error instanceof ConflictError && attempt < 4) continue;
        throw error;
      }
    }
    return json({ code, expiresAt: expires.toISOString() });
  } catch (error) {
    return guard(error);
  }
}
