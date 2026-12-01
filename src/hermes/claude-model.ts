import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  API_OPUS_MODEL,
  API_SONNET_MODEL,
  PREFERRED_OPUS_MODEL,
  PREFERRED_SONNET_MODEL,
} from "../shared/brain";
import { atomicWrite } from "./atomic";

export const CLAUDE_MODEL_TTL_MS = 24 * 60 * 60 * 1000;

export type ResolvedClaudeModels = {
  opus: string;
  sonnet: string;
  checkedAt: number;
};

type ModelFile = {
  opus?: unknown;
  sonnet?: unknown;
  checkedAt?: unknown;
};

function fileFor(dataDir: string): string {
  return path.join(dataDir, "claude-model.json");
}

function cleanId(value: unknown, fallback: string): string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value.trim()) ? value.trim() : fallback;
}

export function readResolvedClaudeModels(dataDir: string, now = Date.now()): ResolvedClaudeModels | null {
  const file = fileFor(dataDir);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as ModelFile;
    const checkedAt = typeof parsed.checkedAt === "string" ? Date.parse(parsed.checkedAt) : Number(parsed.checkedAt);
    if (!Number.isFinite(checkedAt) || now - checkedAt >= CLAUDE_MODEL_TTL_MS) return null;
    return {
      opus: cleanId(parsed.opus, PREFERRED_OPUS_MODEL),
      sonnet: cleanId(parsed.sonnet, PREFERRED_SONNET_MODEL),
      checkedAt,
    };
  } catch {
    return null;
  }
}

export function noteClaudeModel(dataDir: string, requested: string, used: string, now = Date.now()): void {
  if (requested !== PREFERRED_OPUS_MODEL && requested !== PREFERRED_SONNET_MODEL) return;
  const current = readResolvedClaudeModels(dataDir, now);
  writeResolvedClaudeModels(dataDir, {
    opus: requested === PREFERRED_OPUS_MODEL ? used : (current?.opus ?? PREFERRED_OPUS_MODEL),
    sonnet: requested === PREFERRED_SONNET_MODEL ? used : (current?.sonnet ?? PREFERRED_SONNET_MODEL),
  }, now);
}

export function writeResolvedClaudeModels(dataDir: string, models: { opus: string; sonnet: string }, now = Date.now()): void {
  mkdirSync(dataDir, { recursive: true });
  const current = readResolvedClaudeModels(dataDir, now);
  const next = {
    opus: cleanId(models.opus, current?.opus ?? PREFERRED_OPUS_MODEL),
    sonnet: cleanId(models.sonnet, current?.sonnet ?? PREFERRED_SONNET_MODEL),
    checkedAt: new Date(now).toISOString(),
  };
  atomicWrite(fileFor(dataDir), `${JSON.stringify(next, null, 2)}\n`);
}

/**
 * The id the subscription CLI should receive.
 * Empty and the preferred 5.5 ids follow the cached answer. An explicit other id is unchanged.
 */
export function claudeModelForCli(requested: string, resolved: ResolvedClaudeModels | null): string {
  const id = requested.trim();
  const opus = resolved?.opus || PREFERRED_OPUS_MODEL;
  const sonnet = resolved?.sonnet || PREFERRED_SONNET_MODEL;
  if (!id || id === PREFERRED_OPUS_MODEL) return opus;
  if (id === PREFERRED_SONNET_MODEL) return sonnet;
  return id;
}

export function claudeFallbackModel(model: string): string | null {
  if (model === PREFERRED_OPUS_MODEL) return API_OPUS_MODEL;
  if (model === PREFERRED_SONNET_MODEL) return API_SONNET_MODEL;
  return null;
}

/**
 * A model-not-found style failure. Signed-out text is not a model rejection.
 * Narrow on purpose: a limit, a network error, or a permission denial must not match.
 */
export function claudeModelRejected(text: string): boolean {
  if (/not logged in|not signed in|please (log|sign) in|please run \/login|authentication required|\/login/i.test(text)) return false;
  return /unknown model|invalid model|no such model|unrecognized model|model ['"][^'"]+['"] (?:is )?(?:not found|unknown|invalid|unsupported)|model[^\n]{0,60}(?:not found|does not exist|is not available|is unavailable|not supported)/i.test(text);
}

/** The CLI does not know `--include-partial-messages`. */
export function claudeRejectedPartialFlag(text: string): boolean {
  return /include-partial-messages/i.test(text)
    && /unknown option|unrecognized option|unexpected argument|unknown flag|flag provided but not defined|not supported|invalid option/i.test(text);
}

export function claudeHelpSupportsPartial(help: string): boolean {
  return /--include-partial-messages\b/.test(help);
}

type FlagFile = { includePartial?: unknown; checkedAt?: unknown };

function flagFile(dataDir: string): string {
  return path.join(dataDir, "claude-cli.json");
}

export function readPartialSupport(dataDir: string): boolean | null {
  try {
    const parsed = JSON.parse(readFileSync(flagFile(dataDir), "utf8")) as FlagFile;
    if (typeof parsed.includePartial !== "boolean") return null;
    return parsed.includePartial;
  } catch {
    return null;
  }
}

export function writePartialSupport(dataDir: string, includePartial: boolean, now = Date.now()): void {
  mkdirSync(dataDir, { recursive: true });
  atomicWrite(flagFile(dataDir), `${JSON.stringify({ includePartial, checkedAt: new Date(now).toISOString() }, null, 2)}\n`);
}
