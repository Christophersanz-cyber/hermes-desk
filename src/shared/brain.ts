/** Newest Opus and Sonnet ids the subscription CLI tries first. */
export const PREFERRED_OPUS_MODEL = "claude-opus-5-5";
export const PREFERRED_SONNET_MODEL = "claude-sonnet-5-5";

/**
 * Stable ids for the Anthropic API-key route. `canonicalClaudeModel` maps a 5.5 id onto these.
 * The subscription CLI does not use this map.
 */
export const API_OPUS_MODEL = "claude-opus-4-6";
export const API_SONNET_MODEL = "claude-sonnet-4-6";

/** What 0.11.x and 0.12.0 stored when the user had not picked a Claude model. */
export const LEGACY_DEFAULT_CLAUDE_MODEL = API_OPUS_MODEL;

/** The model Elevate OS asks the subscription CLI for, until a turn records that the CLI rejected it. */
export const DEFAULT_CLAUDE_MODEL = PREFERRED_OPUS_MODEL;
export const DEFAULT_SONNET_MODEL = PREFERRED_SONNET_MODEL;

const API_CLAUDE_MODELS: Record<string, string> = {
  [PREFERRED_OPUS_MODEL]: API_OPUS_MODEL,
  [PREFERRED_SONNET_MODEL]: API_SONNET_MODEL,
};

/** Anthropic API-key route only. The subscription CLI passes the chosen model through. */
export function canonicalClaudeModel(value: string): string {
  const id = value.trim();
  return API_CLAUDE_MODELS[id] ?? id;
}

export const BRAIN_ORDER = ["claude", "nous", "chatgpt", "grok", "ollama"] as const;
export type BrainId = (typeof BRAIN_ORDER)[number];

export function brainAllowed(value: string): value is BrainId {
  return (BRAIN_ORDER as readonly string[]).includes(value);
}

export function fallbackOrder(primary: BrainId): BrainId[] {
  return BRAIN_ORDER.slice(BRAIN_ORDER.indexOf(primary));
}

export function opusScore(id: string): number | null {
  const match = /^claude-opus-(\d+)(?:-(\d+))?(?:-\d{8})?$/.exec(id.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + (match[2] ? Number(match[2]) : 0);
}

export function modelLabel(id: string): string {
  const score = opusScore(id);
  if (score === null) return id;
  const major = Math.floor(score / 100);
  const minor = score % 100;
  return minor ? `Claude Opus ${major}.${minor}` : `Claude Opus ${major}`;
}

export function pickClaudeModel(preferred: string, available: readonly string[]): { id: string; label: string; substituted: boolean } {
  const want = preferred.trim() || DEFAULT_CLAUDE_MODEL;
  if (available.length === 0 || available.includes(want)) {
    return { id: want, label: modelLabel(want), substituted: false };
  }
  const ranked = available
    .map((id) => ({ id, score: opusScore(id) }))
    .filter((item): item is { id: string; score: number } => item.score !== null)
    .sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
  if (!ranked.length) return { id: want, label: modelLabel(want), substituted: false };
  return { id: ranked[0].id, label: modelLabel(ranked[0].id), substituted: ranked[0].id !== want };
}

export function modelIdsFromCatalog(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const data = (body as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const id = (item as { id?: unknown }).id;
    return typeof id === "string" && id.trim() ? [id.trim()] : [];
  });
}

export function claudeModelAllowed(value: string): boolean {
  const id = value.trim();
  return id.length > 0 && id.length <= 80 && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(id);
}
