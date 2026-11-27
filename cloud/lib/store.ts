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
  Worker,
} from "./types";

export class ConfigError extends Error {
  constructor() {
    super("Not connected.");
    this.name = "ConfigError";
  }
}

export class ConflictError extends Error {
  constructor() {
    super("conflict");
    this.name = "ConflictError";
  }
}

export class StoreFailure extends Error {
  constructor() {
    super("store");
    this.name = "StoreFailure";
  }
}

export type AppendResult = "ok" | "conflict" | "missing" | "closed";

export interface CloudStore {
  ensureProfile(user: AuthUser, now: Date): Promise<Profile>;
  listBots(userId: string): Promise<Bot[]>;
  ensureDefaultBot(userId: string, now: Date): Promise<void>;
  getBotBySlug(userId: string, slug: string): Promise<Bot | null>;
  upsertLaptopBots(userId: string, bots: LaptopBotInput[], now: Date): Promise<void>;
  findChat(userId: string, botId: string): Promise<Chat | null>;
  getOrCreateChat(userId: string, botId: string, title: string, now: Date): Promise<Chat>;
  listMessages(userId: string, chatId: string): Promise<Message[]>;
  findUserMessageByClientId(userId: string, clientId: string): Promise<Message | null>;
  findFollowingAssistant(userId: string, userMessage: Message): Promise<Message | null>;
  getMessage(userId: string, id: string): Promise<Message | null>;
  insertMessage(input: NewMessage, now: Date): Promise<Message>;
  updateMessage(userId: string, id: string, patch: MessagePatch): Promise<void>;
  insertDevice(input: { userId: string; kind: "android" | "web"; label: string }, now: Date): Promise<Device>;
  revokeDevice(userId: string, id: string, now: Date): Promise<boolean>;
  createLinkCode(userId: string, codeHash: string, expiresAt: Date, now: Date): Promise<void>;
  consumeLinkCode(codeHash: string, now: Date): Promise<string | null>;
  insertWorker(input: { userId: string; label: string; tokenHash: string; capabilities: string[]; version: string }, now: Date): Promise<Worker>;
  findWorkerByTokenHash(tokenHash: string): Promise<Worker | null>;
  heartbeat(workerId: string, patch: { version: string; capabilities: string[] }, now: Date): Promise<void>;
  latestWorker(userId: string): Promise<Worker | null>;
  enqueueJob(input: { userId: string; kind: string; payload: Record<string, unknown>; expiresAt: Date }, now: Date): Promise<Job>;
  claimNextJob(workerId: string, userId: string, now: Date): Promise<Job | null>;
  getJob(userId: string, id: string): Promise<Job | null>;
  getJobForWorker(workerId: string, id: string): Promise<Job | null>;
  streamingJobIds(userId: string, slug: string): Promise<string[]>;
  cancelJobsForSlug(userId: string, slug: string, extraIds: string[], now: Date): Promise<void>;
  revokeLaptops(userId: string, now: Date): Promise<number>;
  finishJob(workerId: string, id: string, status: "done" | "error", result: Record<string, unknown>, now: Date): Promise<JobStatus | null>;
  markCancelledMessage(userId: string, jobId: string): Promise<void>;
  appendEvents(workerId: string, jobId: string, seq: number, events: ChatEvent[], now: Date): Promise<AppendResult>;
  listEventsAfter(userId: string, jobId: string, afterSeq: number): Promise<StoredEvent[]>;
  jobControl(userId: string, jobId: string, now: Date): Promise<{ cancel: boolean; approval: { id: string; approve: boolean } | null }>;
  recordApproval(userId: string, approvalId: string, approve: boolean): Promise<"new" | "same" | "missing">;
  monthSpend(userId: string, monthStart: Date): Promise<number>;
  logUsage(input: { userId: string; provider: string; model: string; tokensIn: number; tokensOut: number; estCostUsd: number }, now: Date): Promise<void>;
}

export function unavailableStore(): CloudStore {
  return new Proxy({} as CloudStore, {
    get(_target, prop) {
      if (prop === "then") return undefined;
      return () => {
        throw new ConfigError();
      };
    },
  });
}
