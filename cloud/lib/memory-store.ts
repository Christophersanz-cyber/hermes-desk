import { randomUUID } from "node:crypto";
import { defaultBotFields } from "./default-bot";
import { SLUG } from "./limits";
import { decideEvents, finishStatus } from "./worker-protocol";
import type { AppendResult, CloudStore } from "./store";
import { ConflictError } from "./store";
import type {
  AuthUser,
  Bot,
  Chat,
  ChatEvent,
  Device,
  Job,
  JobStatus,
  LaptopBotInput,
  Message,
  MessagePatch,
  NewMessage,
  Profile,
  StoredEvent,
  UsageEntry,
  Worker,
} from "./types";

type LinkCode = {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
};

const ACTIVE: JobStatus[] = ["queued", "claimed", "running"];

export class MemoryStore implements CloudStore {
  profiles: Profile[] = [];
  bots: Bot[] = [];
  chats: Chat[] = [];
  messages: Message[] = [];
  devices: Device[] = [];
  workers: Worker[] = [];
  codes: LinkCode[] = [];
  jobs: Job[] = [];
  events: StoredEvent[] = [];
  usage: UsageEntry[] = [];

  async ensureProfile(user: AuthUser, now: Date): Promise<Profile> {
    const found = this.profiles.find((profile) => profile.id === user.id);
    if (found) {
      if (!found.displayName && user.displayName) {
        found.displayName = user.displayName.slice(0, 80);
        found.updatedAt = now.toISOString();
      }
      return found;
    }
    const profile: Profile = {
      id: user.id,
      displayName: (user.displayName || user.email.split("@")[0] || "My Bot").slice(0, 80),
      updatedAt: now.toISOString(),
      createdAt: now.toISOString(),
    };
    this.profiles.push(profile);
    return profile;
  }

  async listBots(userId: string): Promise<Bot[]> {
    return this.bots.filter((bot) => bot.userId === userId);
  }

  async ensureDefaultBot(userId: string, now: Date): Promise<void> {
    if (this.bots.some((bot) => bot.userId === userId && bot.slug === defaultBotFields().slug)) return;
    const fields = defaultBotFields();
    this.bots.push({
      id: randomUUID(),
      userId,
      ...fields,
      updatedAt: now.toISOString(),
      createdAt: now.toISOString(),
    });
  }

  async getBotBySlug(userId: string, slug: string): Promise<Bot | null> {
    return this.bots.find((bot) => bot.userId === userId && bot.slug === slug) ?? null;
  }

  async upsertLaptopBots(userId: string, bots: LaptopBotInput[], now: Date): Promise<void> {
    for (const input of bots) {
      if (!SLUG.test(input.slug)) continue;
      const existing = this.bots.find((bot) => bot.userId === userId && bot.slug === input.slug);
      if (existing?.source === "cloud") continue;
      if (existing) {
        existing.displayName = input.displayName.slice(0, 80);
        existing.title = input.title.slice(0, 120);
        existing.pinned = input.pinned;
        existing.protected = input.protected;
        existing.needsLaptop = true;
        existing.source = "laptop";
        existing.updatedAt = now.toISOString();
        continue;
      }
      this.bots.push({
        id: randomUUID(),
        userId,
        slug: input.slug,
        displayName: input.displayName.slice(0, 80),
        title: input.title.slice(0, 120),
        avatarUrl: "",
        systemPrompt: "",
        model: null,
        needsLaptop: true,
        pinned: input.pinned,
        protected: input.protected,
        source: "laptop",
        updatedAt: now.toISOString(),
        createdAt: now.toISOString(),
      });
    }
  }

  async findChat(userId: string, botId: string): Promise<Chat | null> {
    return this.chats.find((chat) => chat.userId === userId && chat.botId === botId) ?? null;
  }

  async getOrCreateChat(userId: string, botId: string, title: string, now: Date): Promise<Chat> {
    const found = await this.findChat(userId, botId);
    if (found) return found;
    const chat: Chat = {
      id: randomUUID(),
      userId,
      botId,
      title: title.slice(0, 120),
      updatedAt: now.toISOString(),
      createdAt: now.toISOString(),
    };
    this.chats.push(chat);
    return chat;
  }

  async listMessages(userId: string, chatId: string): Promise<Message[]> {
    return this.messages.filter((message) => message.userId === userId && message.chatId === chatId);
  }

  async findUserMessageByClientId(userId: string, clientId: string): Promise<Message | null> {
    return this.messages.find((message) => message.userId === userId && message.clientId === clientId && message.role === "user") ?? null;
  }

  async findFollowingAssistant(userId: string, userMessage: Message): Promise<Message | null> {
    const index = this.messages.findIndex((message) => message.id === userMessage.id);
    if (index < 0) return null;
    return this.messages.slice(index + 1).find((message) => message.userId === userId && message.chatId === userMessage.chatId && message.role === "assistant") ?? null;
  }

  async getMessage(userId: string, id: string): Promise<Message | null> {
    return this.messages.find((message) => message.userId === userId && message.id === id) ?? null;
  }

  async insertMessage(input: NewMessage, now: Date): Promise<Message> {
    if (input.clientId && this.messages.some((message) => message.userId === input.userId && message.clientId === input.clientId)) {
      throw new ConflictError();
    }
    let stamp = now.getTime();
    while (this.messages.some((message) => message.chatId === input.chatId && Date.parse(message.createdAt) === stamp)) stamp += 1;
    const message: Message = {
      id: randomUUID(),
      userId: input.userId,
      chatId: input.chatId,
      role: input.role,
      text: input.text,
      status: input.status,
      provider: input.provider ?? null,
      model: input.model ?? null,
      tokensIn: input.tokensIn ?? 0,
      tokensOut: input.tokensOut ?? 0,
      jobId: input.jobId ?? null,
      clientId: input.clientId ?? null,
      createdAt: new Date(stamp).toISOString(),
    };
    this.messages.push(message);
    return message;
  }

  async updateMessage(userId: string, id: string, patch: MessagePatch): Promise<void> {
    const message = this.messages.find((item) => item.userId === userId && item.id === id);
    if (!message) return;
    if (patch.text !== undefined) message.text = patch.text;
    if (patch.status !== undefined) message.status = patch.status;
    if (patch.provider !== undefined) message.provider = patch.provider;
    if (patch.model !== undefined) message.model = patch.model;
    if (patch.tokensIn !== undefined) message.tokensIn = patch.tokensIn;
    if (patch.tokensOut !== undefined) message.tokensOut = patch.tokensOut;
    if (patch.jobId !== undefined) message.jobId = patch.jobId;
  }

  async insertDevice(input: { userId: string; kind: "android" | "web"; label: string }, now: Date): Promise<Device> {
    const device: Device = {
      id: randomUUID(),
      userId: input.userId,
      kind: input.kind,
      label: input.label,
      lastSeenAt: now.toISOString(),
      pushToken: null,
      revokedAt: null,
      createdAt: now.toISOString(),
    };
    this.devices.push(device);
    return device;
  }

  async revokeDevice(userId: string, id: string, now: Date): Promise<boolean> {
    const device = this.devices.find((item) => item.userId === userId && item.id === id);
    if (!device) return false;
    device.revokedAt = now.toISOString();
    return true;
  }

  async createLinkCode(userId: string, codeHash: string, expiresAt: Date, now: Date): Promise<void> {
    if (this.codes.some((code) => code.codeHash === codeHash)) throw new ConflictError();
    this.codes.push({
      id: randomUUID(),
      userId,
      codeHash,
      expiresAt: expiresAt.toISOString(),
      usedAt: null,
      createdAt: now.toISOString(),
    });
  }

  async consumeLinkCode(codeHash: string, now: Date): Promise<string | null> {
    const code = this.codes.find((item) => item.codeHash === codeHash && !item.usedAt && Date.parse(item.expiresAt) > now.getTime());
    if (!code) return null;
    code.usedAt = now.toISOString();
    return code.userId;
  }

  async insertWorker(input: { userId: string; label: string; tokenHash: string; capabilities: string[]; version: string }, now: Date): Promise<Worker> {
    if (this.workers.some((worker) => worker.tokenHash === input.tokenHash)) throw new ConflictError();
    const worker: Worker = {
      id: randomUUID(),
      userId: input.userId,
      label: input.label,
      tokenHash: input.tokenHash,
      capabilities: input.capabilities,
      version: input.version,
      lastSeenAt: now.toISOString(),
      revokedAt: null,
      createdAt: now.toISOString(),
    };
    this.workers.push(worker);
    return worker;
  }

  async findWorkerByTokenHash(tokenHash: string): Promise<Worker | null> {
    return this.workers.find((worker) => worker.tokenHash === tokenHash) ?? null;
  }

  async heartbeat(workerId: string, patch: { version: string; capabilities: string[] }, now: Date): Promise<void> {
    const worker = this.workers.find((item) => item.id === workerId);
    if (!worker || worker.revokedAt) return;
    worker.version = patch.version;
    worker.capabilities = patch.capabilities;
    worker.lastSeenAt = now.toISOString();
  }

  async revokeLaptops(userId: string, now: Date): Promise<number> {
    const rows = this.workers.filter((worker) => worker.userId === userId && !worker.revokedAt);
    for (const worker of rows) worker.revokedAt = now.toISOString();
    return rows.length;
  }

  async latestWorker(userId: string): Promise<Worker | null> {
    const rows = this.workers.filter((worker) => worker.userId === userId && !worker.revokedAt);
    rows.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
    return rows[0] ?? null;
  }

  async enqueueJob(input: { userId: string; kind: string; payload: Record<string, unknown>; expiresAt: Date }, now: Date): Promise<Job> {
    const job: Job = {
      id: randomUUID(),
      userId: input.userId,
      workerId: null,
      kind: input.kind,
      payload: input.payload,
      status: "queued",
      result: null,
      approval: null,
      claimedAt: null,
      finishedAt: null,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    };
    this.jobs.push(job);
    return job;
  }

  async claimNextJob(workerId: string, userId: string, now: Date): Promise<Job | null> {
    const worker = this.workers.find((item) => item.id === workerId && item.userId === userId && !item.revokedAt);
    if (!worker) return null;
    for (const job of this.jobs) {
      if (job.userId === userId && job.status === "queued" && Date.parse(job.expiresAt) <= now.getTime()) job.status = "expired";
    }
    const next = this.jobs
      .filter((job) => job.userId === userId && job.status === "queued")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!next) return null;
    next.status = "claimed";
    next.workerId = workerId;
    next.claimedAt = now.toISOString();
    return next;
  }

  async getJob(userId: string, id: string): Promise<Job | null> {
    return this.jobs.find((job) => job.userId === userId && job.id === id) ?? null;
  }

  async getJobForWorker(workerId: string, id: string): Promise<Job | null> {
    return this.jobs.find((job) => job.workerId === workerId && job.id === id) ?? null;
  }

  async streamingJobIds(userId: string, slug: string): Promise<string[]> {
    const bot = await this.getBotBySlug(userId, slug);
    if (!bot) return [];
    const chatIds = new Set(this.chats.filter((chat) => chat.userId === userId && chat.botId === bot.id).map((chat) => chat.id));
    return this.messages
      .filter((message) => message.userId === userId && chatIds.has(message.chatId) && message.status === "streaming" && message.jobId)
      .map((message) => message.jobId as string);
  }

  async cancelJobsForSlug(userId: string, slug: string, extraIds: string[], now: Date): Promise<void> {
    const extras = new Set(extraIds);
    for (const job of this.jobs) {
      if (job.userId !== userId || !ACTIVE.includes(job.status)) continue;
      const payloadSlug = typeof job.payload.slug === "string" ? job.payload.slug : "";
      if (payloadSlug === slug || extras.has(job.id)) {
        job.status = "cancelled";
        job.finishedAt = job.finishedAt ?? now.toISOString();
      }
    }
  }

  async finishJob(workerId: string, id: string, status: "done" | "error", result: Record<string, unknown>, now: Date): Promise<JobStatus | null> {
    const job = this.jobs.find((item) => item.id === id && item.workerId === workerId);
    if (!job) return null;
    const next = finishStatus(job.status, status, result);
    if (next !== job.status || job.status === "claimed" || job.status === "running" || job.status === "cancelled") {
      job.result = result;
      job.finishedAt = job.finishedAt ?? now.toISOString();
      job.status = next;
    }
    return job.status;
  }

  async markCancelledMessage(userId: string, jobId: string): Promise<void> {
    const message = this.messages.find((item) => item.userId === userId && item.jobId === jobId);
    if (!message || message.status === "done" || message.status === "stopped") return;
    message.status = "stopped";
    if (!message.text) message.text = "Stopped.";
  }

  async appendEvents(workerId: string, jobId: string, seq: number, events: ChatEvent[], now: Date): Promise<AppendResult> {
    const job = this.jobs.find((item) => item.id === jobId && item.workerId === workerId);
    if (!job) return "missing";
    const existing = this.events.filter((item) => item.jobId === jobId);
    const decision = decideEvents(job.status, existing, seq, events);
    if (decision.action === "closed") return "closed";
    if (decision.action === "conflict") return "conflict";
    if (decision.action === "append") {
      for (const row of decision.rows) {
        this.events.push({
          id: randomUUID(),
          userId: job.userId,
          jobId,
          seq: row.seq,
          event: row.event,
          createdAt: now.toISOString(),
        });
      }
    }
    if (decision.action === "append" || decision.action === "ping") {
      if (job.status === "claimed") job.status = "running";
    }
    return "ok";
  }

  async listEventsAfter(userId: string, jobId: string, afterSeq: number): Promise<StoredEvent[]> {
    return this.events
      .filter((item) => item.userId === userId && item.jobId === jobId && item.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq);
  }

  async jobControl(userId: string, jobId: string, now: Date): Promise<{ cancel: boolean; approval: { id: string; approve: boolean } | null }> {
    const job = this.jobs.find((item) => item.userId === userId && item.id === jobId);
    if (!job) return { cancel: true, approval: null };
    if ((job.status === "queued" || job.status === "claimed" || job.status === "running") && Date.parse(job.expiresAt) <= now.getTime()) {
      job.status = "expired";
    }
    const cancel = job.status === "cancelled" || job.status === "expired";
    let approval: { id: string; approve: boolean } | null = null;
    if (job.approval && !job.approval.delivered) {
      job.approval.delivered = true;
      approval = { id: job.approval.id, approve: job.approval.approve };
    }
    return { cancel, approval };
  }

  async recordApproval(userId: string, approvalId: string, approve: boolean): Promise<"new" | "same" | "missing"> {
    const stored = this.events.find((item) => {
      return item.userId === userId && item.event.type === "approval" && item.event.id === approvalId;
    });
    if (!stored) return "missing";
    const job = this.jobs.find((item) => item.id === stored.jobId && item.userId === userId);
    if (!job) return "missing";
    if (job.approval?.id === approvalId) return "same";
    job.approval = { id: approvalId, approve, delivered: false };
    return "new";
  }

  async monthSpend(userId: string, monthStart: Date): Promise<number> {
    return this.usage
      .filter((entry) => entry.userId === userId && Date.parse(entry.createdAt) >= monthStart.getTime())
      .reduce((sum, entry) => sum + entry.estCostUsd, 0);
  }

  async logUsage(input: { userId: string; provider: string; model: string; tokensIn: number; tokensOut: number; estCostUsd: number }, now: Date): Promise<void> {
    this.usage.push({
      id: randomUUID(),
      userId: input.userId,
      provider: input.provider,
      model: input.model,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      estCostUsd: input.estCostUsd,
      createdAt: now.toISOString(),
    });
  }
}
