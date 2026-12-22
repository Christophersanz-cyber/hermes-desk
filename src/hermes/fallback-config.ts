import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isMap, isScalar, parseDocument, type Document, type Scalar } from "yaml";
import type { BrainId } from "../shared/brain";
import { cleanFallbackOrder, type FallbackSettings } from "../shared/fallback";
import { atomicWrite, backupFile } from "./atomic";
import { readModelConfig } from "./model-config";
import { listProfileLocations } from "./paths";
import { isProtectedProfile } from "./protected";

/**
 * Hermes providers Elevate OS may put in a profile's `fallback_providers`. Each one is a
 * subscription login or a free local model. Paid API-key providers (anthropic with an API key,
 * openai-api, xai with a key, openrouter, ...) never appear here.
 */
export const SUBSCRIPTION_PROVIDERS: Record<Exclude<BrainId, "ollama">, string> = {
  claude: "anthropic",
  chatgpt: "openai-codex",
  grok: "xai-oauth",
  nous: "nous",
};

export const OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1";

/** Providers that only ever sign in with OAuth, so a stored login is a subscription login. */
const OAUTH_ONLY = new Set(["openai-codex", "xai-oauth", "nous"]);

const DEFAULT_MODELS: Record<string, string> = {
  "openai-codex": "gpt-5.5",
  "xai-oauth": "grok-4.6",
};

/**
 * The models Hermes last listed for a provider (provider_models_cache.json, newest first). A model not in
 * this list is not offered to this account: 2026-12-15 the saved default gpt-5.5 was rejected as "not
 * supported" by this ChatGPT login, so every fallback to it failed and a tiny local model answered.
 */
export function cachedProviderModels(hermesHome: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const store = readJson(path.join(hermesHome, "provider_models_cache.json"));
  if (!store) return out;
  for (const [provider, value] of Object.entries(store)) {
    const models = value && typeof value === "object" ? (value as { models?: unknown }).models : null;
    if (Array.isArray(models)) out[provider.toLowerCase()] = models.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  return out;
}

export type HermesFallbackEntry = { provider: string; model: string; base_url?: string };

export function brainForHermesProvider(provider: string | null | undefined, baseUrl = ""): BrainId | null {
  const id = String(provider || "").trim().toLowerCase();
  if (!id) return null;
  if (id === "anthropic" || id === "claude" || id === "claude-code") return "claude";
  if (id === "openai-codex" || id === "codex" || id === "chatgpt") return "chatgpt";
  if (id === "xai-oauth" || id === "grok-oauth" || id === "xai" || id === "grok") return "grok";
  if (id === "nous") return "nous";
  if (id === "ollama" || ((id === "custom" || id === "lmstudio") && /127\.0\.0\.1:11434|localhost:11434/.test(baseUrl))) return "ollama";
  return null;
}

/** Hermes's own fallback notice → a short chat note in brain names. */
export function hermesFallbackText(text: string): string {
  const clean = text.replace(/^[^A-Za-z]+/, "").trim();
  const match = /Model fallback:\s*(.+?)\s+via\s+(\S+)\s+could not respond\s*\((.+?)\);\s*using\s+(.+?)\s+via\s+([^\s.]+)\.?/i.exec(clean);
  if (!match) return clean.replace(/^Model fallback:\s*/i, "Hermes switched models: ");
  const [, , fromProvider, why, toModel, toProvider] = match;
  const from = brainForHermesProvider(fromProvider);
  const to = brainForHermesProvider(toProvider);
  const fromName = from ? ({ claude: "Claude", chatgpt: "ChatGPT", grok: "Grok", nous: "Nous", ollama: "Ollama" } as const)[from] : fromProvider;
  const toName = to ? ({ claude: "Claude", chatgpt: "ChatGPT", grok: "Grok", nous: "Nous", ollama: "Ollama" } as const)[to] : toProvider;
  const reason = /rate limit|429|quota|limit/i.test(why)
    ? "hit its limit"
    : /not logged in|not signed in|logged out|signed out|please (?:log|sign) in|\b401\b|unauthorized/i.test(why)
      ? "is signed out"
      : "could not answer";
  return `${fromName} ${reason}. Switched to ${toName} (${toModel}).`;
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    if (!existsSync(file) || statSync(file).size > 2_000_000) return null;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function filled(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).some((item) => (typeof item === "string" ? item.trim().length > 0 : Boolean(item)));
}

/**
 * Which providers have a subscription (OAuth) login in these Hermes auth files. Reads only the
 * section names and each pool entry's `auth_type`; token values are never read out or returned.
 */
export function subscriptionLogins(files: string[]): Set<string> {
  const found = new Set<string>();
  for (const file of files) {
    const store = readJson(file);
    if (!store) continue;
    const pool = store.credential_pool;
    if (pool && typeof pool === "object") {
      for (const [slug, entries] of Object.entries(pool as Record<string, unknown>)) {
        if (!Array.isArray(entries)) continue;
        const oauth = entries.some((entry) => entry && typeof entry === "object" && String((entry as { auth_type?: unknown }).auth_type || "").toLowerCase() === "oauth");
        if (oauth) found.add(slug.toLowerCase());
      }
    }
    const providers = store.providers;
    if (providers && typeof providers === "object") {
      for (const [slug, value] of Object.entries(providers as Record<string, unknown>)) {
        const id = slug.toLowerCase();
        if (OAUTH_ONLY.has(id) && filled(value)) found.add(id);
      }
    }
  }
  return found;
}

export function authFilesFor(hermesHome: string, profileDir: string): string[] {
  const files = [path.join(profileDir, "auth.json")];
  const root = path.join(hermesHome, "auth.json");
  if (!files.includes(root)) files.push(root);
  return files;
}

/** The model a provider already runs somewhere in this Hermes home, so a fallback reuses a known-good name. */
export function knownModels(hermesHome: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!hermesHome || !existsSync(hermesHome)) return out;
  for (const profile of listProfileLocations(hermesHome)) {
    const config = readModelConfig(profile.directory);
    if (config.provider && config.model && !out[config.provider]) out[config.provider] = config.model;
  }
  return out;
}

export function hermesFallbackEntries(options: {
  order: BrainId[];
  primaryProvider: string | null;
  logins: Set<string>;
  models: Record<string, string>;
  claudeModel: string;
  ollamaModel: string | null;
  /** Models Hermes lists per provider. Used to avoid a saved model this account cannot run. */
  cached?: Record<string, string[]>;
  primaryModel?: string | null;
}): HermesFallbackEntry[] {
  const primary = String(options.primaryProvider || "").toLowerCase();
  const entries: HermesFallbackEntry[] = [];
  const cached = options.cached ?? {};
  // A second model on the same subscription comes before anything small and local.
  const sameProvider = cached[primary] ?? [];
  if (OAUTH_ONLY.has(primary) && options.logins.has(primary)) {
    const other = sameProvider.find((name) => name !== options.primaryModel);
    if (other) entries.push({ provider: primary, model: other });
  }
  for (const brain of cleanFallbackOrder(options.order)) {
    if (brain === "ollama") {
      if (!options.ollamaModel || primary === "custom" || primary === "ollama") continue;
      entries.push({ provider: "custom", model: options.ollamaModel, base_url: OLLAMA_BASE_URL });
      continue;
    }
    const provider = SUBSCRIPTION_PROVIDERS[brain];
    if (provider === primary || !options.logins.has(provider)) continue;
    const listed = cached[provider] ?? [];
    const known = options.models[provider] || "";
    const usable = known && (!listed.length || listed.includes(known)) ? known : "";
    const model = provider === "anthropic"
      ? known || options.claudeModel
      : usable || listed[0] || DEFAULT_MODELS[provider] || "";
    if (!model) continue;
    entries.push({ provider, model });
  }
  return entries;
}

const WRITTEN_NOTE = " Written by Elevate OS: subscription and free brains only, never a paid API key.";

function markWritten(doc: Document): void {
  if (!isMap(doc.contents)) return;
  for (const pair of doc.contents.items) {
    const keyValue = isScalar(pair.key) ? pair.key.value : pair.key;
    if (keyValue !== "fallback_providers") continue;
    if (!isScalar(pair.key)) pair.key = doc.createNode("fallback_providers") as Scalar;
    (pair.key as Scalar).commentBefore = WRITTEN_NOTE;
  }
}

export type FallbackSyncRow = { slug: string; written: boolean; entries: HermesFallbackEntry[]; skipped?: string };

/** Write `fallback_providers` into each writable profile's config.yaml. A backup is kept. */
export function syncHermesFallback(options: {
  hermesHome: string;
  fallback: FallbackSettings;
  claudeModel: string;
  ollamaModel: string | null;
}): FallbackSyncRow[] {
  const home = options.hermesHome;
  if (!home || !existsSync(home)) return [];
  const models = knownModels(home);
  const rows: FallbackSyncRow[] = [];
  for (const profile of listProfileLocations(home)) {
    if (isProtectedProfile(profile.slug)) {
      rows.push({ slug: profile.slug, written: false, entries: [], skipped: "The mail profile is read-only." });
      continue;
    }
    const file = path.join(profile.directory, "config.yaml");
    const raw = existsSync(file) ? readFileSync(file, "utf8") : "";
    const doc = parseDocument(raw);
    if (doc.errors.length > 0) {
      rows.push({ slug: profile.slug, written: false, entries: [], skipped: "config.yaml could not be read." });
      continue;
    }
    const entries = options.fallback.enabled
      ? hermesFallbackEntries({
        order: options.fallback.order,
        primaryProvider: readModelConfig(profile.directory).provider,
        logins: subscriptionLogins(authFilesFor(home, profile.directory)),
        models,
        claudeModel: options.claudeModel,
        ollamaModel: options.ollamaModel,
        cached: cachedProviderModels(home),
        primaryModel: readModelConfig(profile.directory).model,
      })
      : [];
    const current = JSON.stringify(doc.get("fallback_providers") ? (doc.toJS() as Record<string, unknown>).fallback_providers : null);
    const legacy = doc.has("fallback_model");
    const unchanged = current === JSON.stringify(entries) || (current === "null" && entries.length === 0);
    if (unchanged && !legacy) {
      rows.push({ slug: profile.slug, written: false, entries });
      continue;
    }
    doc.set("fallback_providers", entries);
    // The legacy single fallback could name a paid API provider; Elevate OS owns the chain now.
    if (legacy) doc.delete("fallback_model");
    markWritten(doc);
    if (existsSync(file)) backupFile(profile.directory, "config.yaml", file);
    const next = doc.toString();
    atomicWrite(file, next.endsWith("\n") ? next : `${next}\n`);
    rows.push({ slug: profile.slug, written: true, entries });
  }
  return rows;
}
