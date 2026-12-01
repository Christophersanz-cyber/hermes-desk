import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { UsageRow } from "../shared/types";
import { atomicWrite } from "./atomic";

export type UsageEntry = {
  at: string;
  slug: string;
  provider: string;
  model: string;
  requests: 1;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Wall time of the turn, when the caller measured it. Null until then. */
  durationMs?: number | null;
  /** Time to the first reply token, when a stream reported one. Null until then. */
  firstTokenMs?: number | null;
};

type UsageFile = { entries: UsageEntry[] };

function fileFor(dataDir: string): string {
  return path.join(dataDir, "usage-log.json");
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function elapsed(value: unknown): number | null {
  const n = finite(value);
  if (n === null || n < 0) return null;
  return n;
}

function readEntries(dataDir: string): UsageEntry[] {
  const file = fileFor(dataDir);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as UsageFile;
    if (!Array.isArray(parsed.entries)) return [];
    return parsed.entries.flatMap((entry) => {
      if (!entry || typeof entry.slug !== "string" || typeof entry.provider !== "string") return [];
      return [{
        at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
        slug: entry.slug.slice(0, 40),
        provider: entry.provider.slice(0, 40),
        model: typeof entry.model === "string" ? entry.model.slice(0, 80) : "",
        requests: 1 as const,
        inputTokens: finite(entry.inputTokens),
        outputTokens: finite(entry.outputTokens),
        durationMs: elapsed(entry.durationMs),
        firstTokenMs: elapsed(entry.firstTokenMs),
      }];
    }).slice(-2000);
  } catch {
    return [];
  }
}

export function recordUsage(dataDir: string, entry: UsageEntry): void {
  const entries = [...readEntries(dataDir), {
    ...entry,
    requests: 1 as const,
    inputTokens: finite(entry.inputTokens),
    outputTokens: finite(entry.outputTokens),
    durationMs: elapsed(entry.durationMs),
    firstTokenMs: elapsed(entry.firstTokenMs),
  }].slice(-2000);
  mkdirSync(dataDir, { recursive: true });
  atomicWrite(fileFor(dataDir), `${JSON.stringify({ entries }, null, 2)}\n`);
}

function rollup(entries: UsageEntry[], key: "provider" | "slug"): UsageRow[] {
  const map = new Map<string, { requests: number; input: number; output: number; sawInput: boolean; sawOutput: boolean }>();
  for (const entry of entries) {
    const label = entry[key] || "unknown";
    const row = map.get(label) ?? { requests: 0, input: 0, output: 0, sawInput: false, sawOutput: false };
    row.requests += 1;
    if (entry.inputTokens !== null) {
      row.input += entry.inputTokens;
      row.sawInput = true;
    }
    if (entry.outputTokens !== null) {
      row.output += entry.outputTokens;
      row.sawOutput = true;
    }
    map.set(label, row);
  }
  return [...map.entries()].map(([label, row]) => ({
    label,
    requests: row.requests,
    inputTokens: row.sawInput ? row.input : null,
    outputTokens: row.sawOutput ? row.output : null,
  }));
}

export function usageBreakdown(dataDir: string): { byProvider: UsageRow[]; byBot: UsageRow[] } {
  const entries = readEntries(dataDir);
  return { byProvider: rollup(entries, "provider"), byBot: rollup(entries, "slug") };
}

export function tokenCounts(payload: Record<string, unknown>): { inputTokens: number | null; outputTokens: number | null } {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage as Record<string, unknown> : payload;
  return {
    // Hermes 0.23.x gateway sends usage as { input, output, prompt, completion, total }.
    inputTokens: finite(usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens ?? usage.input ?? usage.prompt),
    outputTokens: finite(usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens ?? usage.output ?? usage.completion),
  };
}
