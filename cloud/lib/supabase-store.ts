import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { defaultBotFields } from "./default-bot";
import type { AppEnv } from "./env";
import { parseChatEvent } from "./events";
import { SLUG } from "./limits";
import { decideEvents, finishStatus } from "./worker-protocol";
import {
  asRow,
  botFromRow,
  chatFromRow,
  deviceFromRow,
  eventFromRow,
  jobFromRow,
  messageFromRow,
  profileFromRow,
  resultWithApproval,
  rowsOf,
  workerFromRow,
  type Row,
} from "./rows";
import { ConflictError, StoreFailure, type AppendResult, type CloudStore } from "./store";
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

const ACTIVE = ["queued", "claimed", "running"];

export function createAdmin(env: AppEnv): SupabaseClient {
  return createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export class SupabaseStore implements CloudStore {
  constructor(private readonly client: SupabaseClient) {}

  private assert(error: unknown): void {
    if (!error || typeof error !== "object") return;
    const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
    if (code === "23505") throw new ConflictError();
    throw new StoreFailure();
  }

  private async one(result: { data: unknown; error: unknown }): Promise<Row | null> {
    this.assert(result.error);
    return asRow(result.data);
  }

  private async many(result: { data: unknown; error: unknown }): Promise<Row[]> {
    this.assert(result.error);
    return rowsOf(result.data);
  }

  async ensureProfile(user: AuthUser, now: Date): Promise<Profile> {
    const existing = await this.one(await this.client.from("profiles").select("*").eq("id", user.id).maybeSingle());
    if (!existing) {
      const created = await this.one(await this.client.from("profiles").insert({
        id: user.id,
        display_name: (user.displayName || user.email.split("@")[0] || "My Bot").slice(0, 80),
        updated_at: now.toISOString(),
      }).select("*").single());
      return profileFromRow(created ?? { id: user.id, display_name: user.displayName });
    }
    const profile = profileFromRow(existing);
    if (!profile.displayName && user.displayName) {
      const updated = await this.one(await this.client.from("profiles").update({
        display_name: user.displayName.slice(0, 80),
      }).eq("id", user.id).select("*").single());
      return profileFromRow(updated ?? existing);
    }
    return profile;
  }

  async listBots(userId: string): Promise<Bot[]> {
    const rows = await this.many(await this.client.from("bots").select("*").eq("user_id", userId));
    return rows.map(botFromRow);
  }

  async ensureDefaultBot(userId: string, now: Date): Promise<void> {
    const fields = defaultBotFields();
    const existing = await this.one(await this.client.from("bots").select("id").eq("user_id", userId).eq("slug", fields.slug).maybeSingle());
    if (existing) return;
    try {
      this.assert((await this.client.from("bots").insert({
        user_id: userId,
        slug: fields.slug,
        display_name: fields.displayName,
        title: fields.title,
        avatar_url: fields.avatarUrl,
        system_prompt: fields.systemPrompt,
        model: fields.model,
        needs_laptop: fields.needsLaptop,
        pinned: fields.pinned,
        protected: fields.protected,
        source: fields.source,
        updated_at: now.toISOString(),
      })).error);
    } catch (error) {
      if (error instanceof ConflictError) return;
      throw error;
    }
  }

  async getBotBySlug(userId: string, slug: string): Promise<Bot | null> {
    const row = await this.one(await this.client.from("bots").select("*").eq("user_id", userId).eq("slug", slug).maybeSingle());
    return row ? botFromRow(row) : null;
  }

  async upsertLaptopBots(userId: string, bots: LaptopBotInput[], now: Date): Promise<void> {
    for (const input of bots) {
      if (!SLUG.test(input.slug)) continue;
      const existing = await this.getBotBySlug(userId, input.slug);
      if (existing?.source === "cloud") continue;
      const fields = {
        display_name: input.displayName.slice(0, 80),
        title: input.title.slice(0, 120),
        pinned: input.pinned,
        protected: input.protected,
        needs_laptop: true,
        source: "laptop",
        updated_at: now.toISOString(),
      };
      if (existing) {
        this.assert((await this.client.from("bots").update(fields).eq("id", existing.id).eq("user_id", userId)).error);
      } else {
        this.assert((await this.client.from("bots").insert({ ...fields, user_id: userId, slug: input.slug })).error);
      }
    }
  }

  async findChat(userId: string, botId: string): Promise<Chat | null> {
    const row = await this.one(await this.client.from("chats").select("*").eq("user_id", userId).eq("bot_id", botId).order("created_at").limit(1).maybeSingle());
    return row ? chatFromRow(row) : null;
  }

  async getOrCreateChat(userId: string, botId: string, title: string, now: Date): Promise<Chat> {
    const found = await this.findChat(userId, botId);
    if (found) return found;
    const row = await this.one(await this.client.from("chats").insert({
      user_id: userId,
      bot_id: botId,
      title: title.slice(0, 120),
      updated_at: now.toISOString(),
    }).select("*").single());
    if (!row) throw new StoreFailure();
    return chatFromRow(row);
  }

  async listMessages(userId: string, chatId: string): Promise<Message[]> {
    const rows = await this.many(await this.client.from("messages").select("*").eq("user_id", userId).eq("chat_id", chatId).order("created_at").order("id"));
    return rows.map(messageFromRow);
  }

  async findUserMessageByClientId(userId: string, clientId: string): Promise<Message | null> {
    const row = await this.one(await this.client.from("messages").select("*").eq("user_id", userId).eq("client_id", clientId).eq("role", "user").maybeSingle());
    return row ? messageFromRow(row) : null;
  }

  async findFollowingAssistant(userId: string, userMessage: Message): Promise<Message | null> {
    const rows = await this.many(await this.client.from("messages").select("*").eq("user_id", userId).eq("chat_id", userMessage.chatId).eq("role", "assistant").gte("created_at", userMessage.createdAt).order("created_at").order("id"));
    const assistant = rows.map(messageFromRow).find((message) => message.id !== userMessage.id);
    return assistant ?? null;
  }

  async getMessage(userId: string, id: string): Promise<Message | null> {
    const row = await this.one(await this.client.from("messages").select("*").eq("user_id", userId).eq("id", id).maybeSingle());
    return row ? messageFromRow(row) : null;
  }

  async insertMessage(input: NewMessage, now: Date): Promise<Message> {
    const row = await this.one(await this.client.from("messages").insert({
      user_id: input.userId,
      chat_id: input.chatId,
      role: input.role,
      text: input.text,
      status: input.status,
      provider: input.provider ?? null,
      model: input.model ?? null,
      tokens_in: input.tokensIn ?? 0,
      tokens_out: input.tokensOut ?? 0,
      job_id: input.jobId ?? null,
      client_id: input.clientId ?? null,
      created_at: now.toISOString(),
    }).select("*").single());
    if (!row) throw new StoreFailure();
    return messageFromRow(row);
  }

  async updateMessage(userId: string, id: string, patch: MessagePatch): Promise<void> {
    const fields: Row = {};
    if (patch.text !== undefined) fields.text = patch.text;
    if (patch.status !== undefined) fields.status = patch.status;
    if (patch.provider !== undefined) fields.provider = patch.provider;
    if (patch.model !== undefined) fields.model = patch.model;
    if (patch.tokensIn !== undefined) fields.tokens_in = patch.tokensIn;
    if (patch.tokensOut !== undefined) fields.tokens_out = patch.tokensOut;
    if (patch.jobId !== undefined) fields.job_id = patch.jobId;
    if (!Object.keys(fields).length) return;
    this.assert((await this.client.from("messages").update(fields).eq("user_id", userId).eq("id", id)).error);
  }

  async insertDevice(input: { userId: string; kind: "android" | "web"; label: string }, now: Date): Promise<Device> {
    const row = await this.one(await this.client.from("devices").insert({
      user_id: input.userId,
      kind: input.kind,
      label: input.label,
      last_seen_at: now.toISOString(),
    }).select("*").single());
    if (!row) throw new StoreFailure();
    return deviceFromRow(row);
  }

  async revokeDevice(userId: string, id: string, now: Date): Promise<boolean> {
    const rows = await this.many(await this.client.from("devices").update({ revoked_at: now.toISOString() }).eq("user_id", userId).eq("id", id).select("id"));
    return rows.length > 0;
  }

  async createLinkCode(userId: string, codeHash: string, expiresAt: Date, now: Date): Promise<void> {
    this.assert((await this.client.from("worker_link_codes").insert({
      user_id: userId,
      code_hash: codeHash,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
    })).error);
  }

  async consumeLinkCode(codeHash: string, now: Date): Promise<string | null> {
    const row = await this.one(await this.client.from("worker_link_codes").update({ used_at: now.toISOString() }).eq("code_hash", codeHash).is("used_at", null).gt("expires_at", now.toISOString()).select("user_id").maybeSingle());
    return row ? String(row.user_id) : null;
  }

  async insertWorker(input: { userId: string; label: string; tokenHash: string; capabilities: string[]; version: string }, now: Date): Promise<Worker> {
    const row = await this.one(await this.client.from("laptop_workers").insert({
      user_id: input.userId,
      label: input.label,
      token_hash: input.tokenHash,
      capabilities: input.capabilities,
      version: input.version,
      last_seen_at: now.toISOString(),
    }).select("*").single());
    if (!row) throw new StoreFailure();
    return workerFromRow(row);
  }

  async findWorkerByTokenHash(tokenHash: string): Promise<Worker | null> {
    const row = await this.one(await this.client.from("laptop_workers").select("*").eq("token_hash", tokenHash).maybeSingle());
    return row ? workerFromRow(row) : null;
  }

  async heartbeat(workerId: string, patch: { version: string; capabilities: string[] }, now: Date): Promise<void> {
    this.assert((await this.client.from("laptop_workers").update({
      version: patch.version,
      capabilities: patch.capabilities,
      last_seen_at: now.toISOString(),
    }).eq("id", workerId).is("revoked_at", null)).error);
  }

  async revokeLaptops(userId: string, now: Date): Promise<number> {
    const rows = await this.many(await this.client.from("laptop_workers").update({ revoked_at: now.toISOString() }).eq("user_id", userId).is("revoked_at", null).select("id"));
    return rows.length;
  }

  async latestWorker(userId: string): Promise<Worker | null> {
    const row = await this.one(await this.client.from("laptop_workers").select("*").eq("user_id", userId).is("revoked_at", null).order("last_seen_at", { ascending: false }).limit(1).maybeSingle());
    return row ? workerFromRow(row) : null;
  }

  async enqueueJob(input: { userId: string; kind: string; payload: Record<string, unknown>; expiresAt: Date }, now: Date): Promise<Job> {
    const row = await this.one(await this.client.from("jobs").insert({
      user_id: input.userId,
      kind: input.kind,
      payload: input.payload,
      status: "queued",
      expires_at: input.expiresAt.toISOString(),
      created_at: now.toISOString(),
    }).select("*").single());
    if (!row) throw new StoreFailure();
    return jobFromRow(row);
  }

  async claimNextJob(workerId: string, userId: string, _now: Date): Promise<Job | null> {
    const result = await this.client.rpc("claim_next_job", { p_worker: workerId, p_user: userId });
    this.assert(result.error);
    const row = asRow(result.data);
    return row ? jobFromRow(row) : null;
  }

  async getJob(userId: string, id: string): Promise<Job | null> {
    const row = await this.one(await this.client.from("jobs").select("*").eq("user_id", userId).eq("id", id).maybeSingle());
    return row ? jobFromRow(row) : null;
  }

  async getJobForWorker(workerId: string, id: string): Promise<Job | null> {
    const row = await this.one(await this.client.from("jobs").select("*").eq("worker_id", workerId).eq("id", id).maybeSingle());
    return row ? jobFromRow(row) : null;
  }

  async streamingJobIds(userId: string, slug: string): Promise<string[]> {
    const bot = await this.getBotBySlug(userId, slug);
    if (!bot) return [];
    const chats = await this.many(await this.client.from("chats").select("id").eq("user_id", userId).eq("bot_id", bot.id));
    const ids = chats.map((row) => String(row.id));
    if (!ids.length) return [];
    const messages = await this.many(await this.client.from("messages").select("job_id").eq("user_id", userId).eq("status", "streaming").in("chat_id", ids).not("job_id", "is", null));
    return messages.map((row) => String(row.job_id)).filter(Boolean);
  }

  async cancelJobsForSlug(userId: string, slug: string, extraIds: string[], now: Date): Promise<void> {
    const rows = await this.many(await this.client.from("jobs").select("*").eq("user_id", userId).in("status", ACTIVE));
    const ids = rows.map(jobFromRow).filter((job) => job.payload.slug === slug || extraIds.includes(job.id)).map((job) => job.id);
    if (!ids.length) return;
    this.assert((await this.client.from("jobs").update({ status: "cancelled", finished_at: now.toISOString() }).eq("user_id", userId).in("id", ids)).error);
  }

  async finishJob(workerId: string, id: string, status: "done" | "error", result: Record<string, unknown>, now: Date): Promise<JobStatus | null> {
    const job = await this.getJobForWorker(workerId, id);
    if (!job) return null;
    const next = finishStatus(job.status, status, result);
    if (job.status === "done" || job.status === "error" || job.status === "expired") return job.status;
    const rows = await this.many(await this.client.from("jobs").update({
      status: next,
      result,
      finished_at: job.finishedAt ?? now.toISOString(),
    }).eq("id", id).eq("worker_id", workerId).select("id"));
    return rows.length > 0 ? next : null;
  }

  async markCancelledMessage(userId: string, jobId: string): Promise<void> {
    const row = await this.one(await this.client.from("messages").select("id, text, status").eq("user_id", userId).eq("job_id", jobId).maybeSingle());
    if (!row) return;
    const status = String(row.status);
    if (status === "done" || status === "stopped") return;
    this.assert((await this.client.from("messages").update({
      status: "stopped",
      text: String(row.text ?? "") || "Stopped.",
    }).eq("id", row.id).eq("user_id", userId)).error);
  }

  async appendEvents(workerId: string, jobId: string, seq: number, events: ChatEvent[], now: Date): Promise<AppendResult> {
    const job = await this.getJobForWorker(workerId, jobId);
    if (!job) return "missing";
    const existing = await this.listEventsAfter(job.userId, jobId, 0);
    const decision = decideEvents(job.status, existing, seq, events);
    if (decision.action === "closed") return "closed";
    if (decision.action === "conflict") return "conflict";
    if (decision.action === "append") {
      const rows = decision.rows.map((row) => ({
        user_id: job.userId,
        job_id: jobId,
        seq: row.seq,
        event: row.event,
        created_at: now.toISOString(),
      }));
      try {
        this.assert((await this.client.from("job_events").insert(rows)).error);
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
        const again = await this.listEventsAfter(job.userId, jobId, 0);
        const retry = decideEvents(job.status, again, seq, events);
        return retry.action === "replay" || retry.action === "closed" ? "ok" : "conflict";
      }
    }
    if ((decision.action === "append" || decision.action === "ping") && job.status === "claimed") {
      this.assert((await this.client.from("jobs").update({ status: "running" }).eq("id", jobId).eq("worker_id", workerId).eq("status", "claimed")).error);
    }
    return "ok";
  }

  async listEventsAfter(userId: string, jobId: string, afterSeq: number): Promise<StoredEvent[]> {
    const rows = await this.many(await this.client.from("job_events").select("*").eq("user_id", userId).eq("job_id", jobId).gt("seq", afterSeq).order("seq"));
    return rows.map((row) => eventFromRow(row, parseChatEvent)).filter((item): item is StoredEvent => item !== null);
  }

  async jobControl(userId: string, jobId: string, now: Date): Promise<{ cancel: boolean; approval: { id: string; approve: boolean } | null }> {
    const job = await this.getJob(userId, jobId);
    if (!job) return { cancel: true, approval: null };
    if ((job.status === "queued" || job.status === "claimed" || job.status === "running") && Date.parse(job.expiresAt) <= now.getTime()) {
      this.assert((await this.client.from("jobs").update({ status: "expired" }).eq("id", jobId).eq("user_id", userId)).error);
      job.status = "expired";
    }
    let approval: { id: string; approve: boolean } | null = null;
    if (job.approval && !job.approval.delivered) {
      const delivered = { ...job.approval, delivered: true };
      this.assert((await this.client.from("jobs").update({
        result: resultWithApproval(job.result, delivered),
      }).eq("id", jobId).eq("user_id", userId)).error);
      approval = { id: job.approval.id, approve: job.approval.approve };
    }
    return { cancel: job.status === "cancelled" || job.status === "expired", approval };
  }

  async recordApproval(userId: string, approvalId: string, approve: boolean): Promise<"new" | "same" | "missing"> {
    const rows = await this.many(await this.client.from("job_events").select("job_id, event").eq("user_id", userId).contains("event", { type: "approval", id: approvalId }).limit(1));
    const row = rows[0];
    if (!row) return "missing";
    const job = await this.getJob(userId, String(row.job_id));
    if (!job) return "missing";
    if (job.approval?.id === approvalId) return "same";
    this.assert((await this.client.from("jobs").update({
      result: resultWithApproval(job.result, { id: approvalId, approve, delivered: false }),
    }).eq("id", job.id).eq("user_id", userId)).error);
    return "new";
  }

  async monthSpend(userId: string, monthStart: Date): Promise<number> {
    const rows = await this.many(await this.client.from("usage_log").select("est_cost_usd").eq("user_id", userId).gte("created_at", monthStart.toISOString()));
    return rows.reduce((sum, row) => sum + (Number(row.est_cost_usd) || 0), 0);
  }

  async logUsage(input: { userId: string; provider: string; model: string; tokensIn: number; tokensOut: number; estCostUsd: number }, now: Date): Promise<void> {
    this.assert((await this.client.from("usage_log").insert({
      user_id: input.userId,
      provider: input.provider,
      model: input.model,
      tokens_in: input.tokensIn,
      tokens_out: input.tokensOut,
      est_cost_usd: input.estCostUsd,
      created_at: now.toISOString(),
    })).error);
  }
}
