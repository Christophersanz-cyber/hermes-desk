import type { CronJob, CronRun } from "../shared/types";
import { redact } from "./redact";

export function firstJson(text: string): unknown {
  const start = text.indexOf("{");
  const arrayStart = text.indexOf("[");
  const cut = start < 0 ? arrayStart : arrayStart < 0 ? start : Math.min(start, arrayStart);
  if (cut < 0) return null;
  const open = text[cut];
  const close = open === "{" ? "}" : "]";
  const end = text.lastIndexOf(close);
  if (end <= cut) return null;
  try {
    return JSON.parse(text.slice(cut, end + 1));
  } catch {
    return null;
  }
}

export type AttachInfo = {
  url: string | null;
  protocols: string[];
  message: string | null;
};

export function parseAttach(stdout: string): AttachInfo {
  const parsed = firstJson(stdout);
  if (!parsed || typeof parsed !== "object") {
    return { url: null, protocols: [], message: redact(stdout).slice(0, 300) || "Hermes did not return gateway details." };
  }
  const record = parsed as Record<string, unknown>;
  const url = typeof record.url === "string" ? record.url : null;
  const protocols = Array.isArray(record.protocols)
    ? record.protocols.filter((item): item is string => typeof item === "string")
    : typeof record.protocol === "string"
      ? [record.protocol]
      : [];
  const message = typeof record.message === "string" ? redact(record.message) : null;
  return { url, protocols, message };
}

export function assertLoopbackWs(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Hermes returned a gateway address this desk will not open.");
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new Error("Hermes returned a gateway address this desk will not open.");
  }
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
    throw new Error("Elevate OS only attaches to a gateway on this computer.");
  }
}

export function parseProfileList(text: string): { slug: string; active: boolean }[] {
  const found: { slug: string; active: boolean }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(\*?)\s*([a-z0-9][a-z0-9_-]{0,63})\b/i);
    if (!match) continue;
    const slug = match[2].toLowerCase();
    if (["profile", "name", "distribution", "model", "skills"].includes(slug)) continue;
    if (!found.some((item) => item.slug === slug)) {
      found.push({ slug, active: match[1] === "*" || line.trimStart().startsWith("*") });
    }
  }
  return found;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function jobFrom(value: unknown): CronJob | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = String(record.id ?? record.job_id ?? "").trim();
  if (!id) return null;
  const pausedRaw = record.paused ?? record.enabled;
  let paused: boolean | null = null;
  if (typeof record.paused === "boolean") paused = record.paused;
  else if (typeof record.enabled === "boolean") paused = !record.enabled;
  else if (typeof record.state === "string") paused = /pause/i.test(record.state);
  return {
    id,
    name: String(record.name ?? record.title ?? id),
    schedule: String(record.schedule ?? record.cron ?? ""),
    paused,
    nextRun: typeof record.next_run === "string" ? record.next_run : typeof record.nextRun === "string" ? record.nextRun : null,
    detail: redact(record.detail ?? record.prompt ?? pausedRaw ?? ""),
  };
}

export function parseCronJobs(text: string): CronJob[] {
  const json = firstJson(text);
  const list = Array.isArray(json)
    ? json
    : asRecord(json)?.jobs;
  if (Array.isArray(list)) {
    return list.map(jobFrom).filter((job): job is CronJob => Boolean(job));
  }
  if (/no scheduled jobs/i.test(text)) return [];
  const blocks = parseCronBlocks(text);
  if (blocks.length) return blocks;
  const jobs: CronJob[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[┌┐└┘│├┤┬┴┼─\s|]+$/.test(line)) continue;
    if (/scheduled jobs|^\s*id\s+/i.test(line)) continue;
    const parts = line.split(/\s{2,}|\s*\|\s*/).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    const id = parts[0].replace(/[│|]/g, "").trim();
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(id)) continue;
    const state = parts.find((part) => /pause|active|running|disabled/i.test(part)) ?? "";
    jobs.push({
      id,
      name: parts[1] ?? id,
      schedule: parts[2] ?? "",
      paused: state ? /pause|disabled/i.test(state) : null,
      nextRun: parts[3] && !/pause|active/i.test(parts[3]) ? parts[3] : null,
      detail: redact(line),
    });
  }
  return jobs;
}

const CRON_HEADER = /^([A-Za-z0-9_-]{4,80})\s+\[([A-Za-z _-]{2,30})\]\s*$/;
const CRON_FIELD = /^([A-Za-z][A-Za-z ]{0,30}):\s*(.*)$/;

/**
 * Hermes 0.23.x prints one block per job:
 *
 *   c5752dec7b7c [active]
 *     Name:      audit job
 *     Schedule:  0 9 * * *
 *     Next run:  2026-11-29T09:00:00-05:00
 *
 * Blocks end at a blank line or at the scheduler warning (⚠).
 */
function parseCronBlocks(text: string): CronJob[] {
  const jobs: CronJob[] = [];
  let current: { id: string; state: string; fields: Record<string, string> } | null = null;
  const flush = () => {
    if (!current) return;
    const { id, state, fields } = current;
    const next = (fields["next run"] ?? "").trim();
    jobs.push({
      id,
      name: fields.name?.trim() || id,
      schedule: fields.schedule?.trim() ?? "",
      paused: /pause|disabled|completed/i.test(state) ? true : /active|running|scheduled/i.test(state) ? false : null,
      nextRun: next && !/^(none|null|-)$/i.test(next) ? next : null,
      detail: redact([`[${state}]`, fields.repeat ? `Repeat ${fields.repeat.trim()}` : "", fields.deliver ? `Deliver ${fields.deliver.trim()}` : ""].filter(Boolean).join(" · ")),
    });
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(CRON_HEADER);
    if (header) {
      flush();
      current = { id: header[1], state: header[2].trim().toLowerCase(), fields: {} };
      continue;
    }
    if (!current) continue;
    if (!line || line.startsWith("⚠")) {
      flush();
      continue;
    }
    const field = line.match(CRON_FIELD);
    if (field) current.fields[field[1].trim().toLowerCase()] = field[2];
  }
  flush();
  return jobs;
}

/** Plain-text lines Hermes prints when there is nothing to list. They are not runs. */
const NO_RUNS = /^(no runs|no cron (execution attempts|runs)|no execution attempts|nothing (has )?run)/i;

/**
 * Hermes 0.23.x text row:
 *   c39b584c2d3d43d18e31273ae6d35d5a  completed  job=d7ee946531b9  source=builtin  2026-11-28T21:00:56.209945-05:00
 */
const CRON_RUN_LINE = /^([A-Za-z0-9_-]{6,80})\s+([A-Za-z][A-Za-z_-]{1,30})\s+job=(\S+)(?:\s+source=(\S+))?(?:\s+(\d{4}-\d{2}-\d{2}T\S+))?\s*$/;

function cronRunFromLine(line: string, index: number): CronRun {
  const match = line.match(CRON_RUN_LINE);
  if (!match) return { id: `line-${index}`, jobId: null, at: null, status: null, detail: redact(line) };
  const [, id, status, jobId, source, at] = match;
  return { id, jobId, at: at ?? null, status: status.toLowerCase(), detail: source ? `source ${source}` : "" };
}

export function parseCronRuns(text: string): CronRun[] {
  const json = firstJson(text);
  const list = Array.isArray(json) ? json : asRecord(json)?.runs ?? asRecord(json)?.history;
  if (Array.isArray(list)) {
    return list.slice(0, 30).map((item, index) => {
      const record = asRecord(item);
      if (!record) return { id: `line-${index}`, jobId: null, at: null, status: null, detail: redact(item) };
      return {
        id: String(record.id ?? record.run_id ?? `run-${index}`),
        jobId: typeof record.job_id === "string" ? record.job_id : typeof record.jobId === "string" ? record.jobId : null,
        at: typeof record.at === "string" ? record.at : typeof record.started_at === "string" ? record.started_at : null,
        status: typeof record.status === "string" ? record.status : null,
        detail: redact(record.summary ?? record.error ?? record.output ?? ""),
      };
    });
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !NO_RUNS.test(line) && !/no runs|usage:/i.test(line))
    .slice(0, 20)
    .map((line, index) => cronRunFromLine(line, index));
}

export function parseModelLine(text: string): { provider: string | null; model: string | null } {
  const provider = text.match(/provider:\s*([A-Za-z0-9._-]+)/i)?.[1] ?? text.match(/Providers:\s*([A-Za-z0-9._-]+)/)?.[1] ?? null;
  const model = text.match(/Model:\s*([^\s(]+)/)?.[1] ?? text.match(/model:\s*([A-Za-z0-9._/-]+)/i)?.[1] ?? null;
  return {
    provider: provider ? redact(provider) : null,
    model: model ? redact(model) : null,
  };
}

export type UsageFields = {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  apiCalls: number | null;
  model: string | null;
  provider: string | null;
};

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseUsage(text: string): UsageFields | null {
  const json = asRecord(firstJson(text));
  if (!json) return null;
  const total = asRecord(json.total_including_auxiliary) ?? json;
  const inputTokens = num(json.input_tokens ?? total.input_tokens);
  const outputTokens = num(json.output_tokens ?? total.output_tokens);
  const totalTokens = num(json.total_tokens ?? total.total_tokens);
  const apiCalls = num(json.api_calls ?? total.api_calls);
  if (inputTokens === null && outputTokens === null && totalTokens === null && apiCalls === null) return null;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    apiCalls,
    model: typeof json.model === "string" ? json.model : null,
    provider: typeof json.provider === "string" ? json.provider : null,
  };
}
