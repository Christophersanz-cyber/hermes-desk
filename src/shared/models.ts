import { brainAllowed, DEFAULT_CLAUDE_MODEL, fallbackOrder, modelLabel } from "./brain";
import { looksLikeTexting, TEXTING_NEEDS_BRAIN } from "./phone-tools";

export const MODEL_PROVIDERS = ["claude", "chatgpt", "grok", "nous", "ollama"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export const ROUTE_TAGS = ["coding", "reasoning", "quick", "search", "long", "private"] as const;
export type RouteTag = (typeof ROUTE_TAGS)[number];

export type ModelChoice = {
  mode: "auto" | "manual";
  provider: ModelProvider;
  model: string;
};

export type RouteTarget = {
  provider: ModelProvider;
  model: string;
};

export type RouteTable = Record<RouteTag, RouteTarget>;

export type ModelAvailability = {
  claude: boolean;
  claudeModels: string[];
  chatgpt: boolean;
  chatgptModels: string[];
  grok: boolean;
  grokModels: string[];
  nous: boolean;
  ollama: boolean;
  ollamaModels: string[];
  /** The subscription CLI is installed (Claude Code / Codex). A saved API key alone is not a subscription. */
  claudeCli?: boolean;
  codexCli?: boolean;
};

export type ModelDecision = {
  provider: ModelProvider | null;
  model: string;
  label: string;
  reason: string;
  order: ModelProvider[];
};

export type ModelGroupView = {
  id: ModelProvider;
  label: string;
  connected: boolean;
  connect: "settings" | "ollama" | "nous";
  models: { id: string; label: string }[];
};

export const DEFAULT_MODEL_CHOICE: ModelChoice = {
  mode: "auto",
  provider: "claude",
  model: DEFAULT_CLAUDE_MODEL,
};

export const DEFAULT_ROUTE_TABLE: RouteTable = {
  coding: { provider: "claude", model: DEFAULT_CLAUDE_MODEL },
  reasoning: { provider: "claude", model: DEFAULT_CLAUDE_MODEL },
  quick: { provider: "claude", model: "fast" },
  search: { provider: "claude", model: "fast" },
  long: { provider: "claude", model: DEFAULT_CLAUDE_MODEL },
  private: { provider: "ollama", model: "local" },
};

const FALLBACK: ModelProvider[] = ["claude", "nous", "chatgpt", "grok", "ollama"];

export function modelAllowed(value: string): boolean {
  const id = value.trim();
  if (!id || id.length > 80) return false;
  if (id === "grok" || id === "grok-build") return true;
  if (/grok|xai|x\.ai/i.test(id)) return false;
  return /^[a-z0-9][a-z0-9._:-]{0,79}$/i.test(id);
}

export function providerAllowed(value: string): value is ModelProvider {
  return (MODEL_PROVIDERS as readonly string[]).includes(value);
}

export function cleanChatModels(value: unknown): Record<string, ModelChoice> {
  if (!value || typeof value !== "object") return {};
  const next: Record<string, ModelChoice> = {};
  for (const [slug, choice] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug)) continue;
    const clean = cleanModelChoice(choice);
    if (clean) next[slug] = clean;
  }
  return next;
}

export function cleanModelChoice(value: unknown): ModelChoice | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { mode?: unknown; provider?: unknown; model?: unknown };
  const mode = row.mode === "manual" ? "manual" : row.mode === "auto" ? "auto" : "";
  const provider = typeof row.provider === "string" && providerAllowed(row.provider) ? row.provider : "claude";
  const model = typeof row.model === "string" && modelAllowed(row.model) ? row.model.trim() : DEFAULT_CLAUDE_MODEL;
  if (!mode) return null;
  return { mode, provider, model };
}

export function cleanRouteTable(value: unknown): RouteTable {
  const next: RouteTable = { ...DEFAULT_ROUTE_TABLE };
  if (!value || typeof value !== "object") return next;
  for (const tag of ROUTE_TAGS) {
    const row = (value as Record<string, unknown>)[tag];
    if (!row || typeof row !== "object") continue;
    const provider = (row as { provider?: unknown }).provider;
    const model = (row as { model?: unknown }).model;
    if (typeof provider === "string" && providerAllowed(provider)) next[tag] = { ...next[tag], provider };
    if (typeof model === "string" && modelAllowed(model)) next[tag] = { ...next[tag], model: model.trim() };
  }
  next.private = { provider: "ollama", model: "local" };
  return next;
}

const PRIVATE_INTENT = /\b(?:keep\s+(?:this\s+|it\s+)?(?:local|private)|do\s+not\s+send|don't\s+send|don’t\s+send|stay\s+on\s+this\s+computer|offline|on\s+this\s+computer)\b/i;
const SEARCH_INTENT = /\b(?:search\s+(?:the\s+)?(?:web|for|online)|look\s+up|web\s+search)\b/i;

function codingIntent(value: string): boolean {
  if (/\b(?:implement|refactor|coding)\b/i.test(value)) return true;
  if (/\bfix(?:ing)?\b/i.test(value) && /\bbugs?\b/i.test(value)) return true;
  if (/\bwrite\b/i.test(value) && /\bfunctions?\b/i.test(value)) return true;
  if (/\bcompil(?:e|ing)\b/i.test(value) && /\btests?\b/i.test(value)) return true;
  if (/\b(?:typescript|python)\b/i.test(value) && /\b(?:fix|write|bugs?|functions?|code|implement|refactor|compil(?:e|ing))\b/i.test(value)) return true;
  return false;
}

export function classifyRequest(text: string): { tag: RouteTag; reason: string } {
  const value = text.trim();
  if (PRIVATE_INTENT.test(value)) {
    return { tag: "private", reason: "This stays on this computer." };
  }
  if (SEARCH_INTENT.test(value)) {
    return { tag: "search", reason: "This looks like a web search." };
  }
  if (value.length > 4000 || /\b(long document|this paper|this transcript|this document)\b/i.test(value)) {
    return { tag: "long", reason: "This is a long document." };
  }
  if (codingIntent(value)) {
    return { tag: "coding", reason: "This looks like coding." };
  }
  if (/\b(why|prove|design|compare|analyze|reason|trade-?off)\b/i.test(value) || value.length > 280) {
    return { tag: "reasoning", reason: "This looks like reasoning." };
  }
  return { tag: "quick", reason: "This looks like a quick question." };
}

export function fastClaude(ids: readonly string[]): string {
  const models = ids.map((id) => id.trim()).filter(modelAllowed);
  const haiku = models.find((id) => /haiku/i.test(id));
  if (haiku) return haiku;
  const sonnet = models.find((id) => /sonnet/i.test(id));
  if (sonnet) return sonnet;
  const other = models.find((id) => !/opus/i.test(id));
  if (other) return other;
  return models.find((id) => /opus/i.test(id)) || DEFAULT_CLAUDE_MODEL;
}

function connected(provider: ModelProvider, availability: ModelAvailability): boolean {
  if (provider === "claude") return availability.claude;
  if (provider === "chatgpt") return availability.chatgpt;
  if (provider === "grok") return availability.grok;
  if (provider === "nous") return availability.nous;
  return availability.ollama && availability.ollamaModels.length > 0;
}

function modelFor(provider: ModelProvider, requested: string, availability: ModelAvailability): string {
  if (provider === "claude") {
    const models = availability.claudeModels.filter(modelAllowed);
    if (requested === "fast") return fastClaude(models);
    if (requested && models.includes(requested)) return requested;
    if (models.includes(DEFAULT_CLAUDE_MODEL) || models.length === 0) return DEFAULT_CLAUDE_MODEL;
    return models[0] || DEFAULT_CLAUDE_MODEL;
  }
  if (provider === "chatgpt") {
    const models = availability.chatgptModels.filter(modelAllowed);
    if (requested && requested !== "fast" && models.includes(requested)) return requested;
    return models[0] || "chatgpt";
  }
  if (provider === "grok") {
    const models = availability.grokModels.filter(modelAllowed);
    if (requested && requested !== "fast" && models.includes(requested)) return requested;
    return models[0] || "grok";
  }
  if (provider === "nous") return "nous";
  const local = availability.ollamaModels.filter(modelAllowed);
  if (requested && requested !== "local" && requested !== "fast" && local.includes(requested)) return requested;
  return local[0] || "";
}

export function answerRoute(provider: ModelProvider, via: "subscription" | "api"): string {
  if (provider === "claude") return via === "subscription" ? "Claude, your subscription" : "Claude, API key";
  if (provider === "chatgpt") return via === "subscription" ? "ChatGPT, your subscription" : "ChatGPT, API key";
  if (provider === "grok") return "Grok, your subscription";
  if (provider === "nous") return "Nous";
  return "Ollama";
}

/**
 * The brain a chat will use, worded like the reply stamps ("Claude, your subscription").
 * Auto follows the preferred brain in Settings; a picked model names its own provider.
 */
export function brainRouteLabel(
  choice: ModelChoice,
  settings: { brain?: string; useClaudeSubscription?: boolean; useChatgptSubscription?: boolean; useGrokSubscription?: boolean },
): string {
  const preferred = settings.brain === "chatgpt" || settings.brain === "grok" || settings.brain === "nous" || settings.brain === "ollama" ? settings.brain : "claude";
  const provider: ModelProvider = choice.mode === "manual" ? choice.provider : preferred;
  const subscription = provider === "claude" ? settings.useClaudeSubscription !== false
    : provider === "chatgpt" ? settings.useChatgptSubscription !== false
      : settings.useGrokSubscription !== false;
  return answerRoute(provider, subscription ? "subscription" : "api");
}

/**
 * The route line under a chat's name. Auto on an ordinary bot answers through that bot's own Hermes
 * model (the one in its profile), not through the preferred brain, so it says that. The brain wording
 * ("Claude, your subscription") is only for a picked model, or for Elevate OS, which routes by task.
 */
export function chatRouteLabel(
  choice: ModelChoice,
  settings: Parameters<typeof brainRouteLabel>[1],
  bot: { slug: string; model?: string | null },
): string {
  if (choice.mode === "auto" && bot.slug !== "my-bot") {
    return "Own model";
  }
  return brainRouteLabel(choice, settings);
}

export function isAnswerRoute(text: string | null | undefined): boolean {
  return text === "Claude, your subscription"
    || text === "Claude, API key"
    || text === "ChatGPT, your subscription"
    || text === "ChatGPT, API key"
    || text === "Grok, your subscription"
    || text === "Nous"
    || text === "Ollama";
}

export function choiceLabel(provider: ModelProvider, model: string): string {
  if (provider === "claude") return modelLabel(model);
  if (provider === "chatgpt") return model === "chatgpt" ? "ChatGPT" : model;
  if (provider === "grok") return model === "grok" || model === "grok-build" || !model ? "Grok Build" : model;
  if (provider === "nous") return "Nous";
  return model || "Ollama";
}

export function chooseModel(
  text: string,
  selection: ModelChoice,
  table: RouteTable,
  availability: ModelAvailability,
  brain?: ModelProvider,
  userOrder?: readonly ModelProvider[],
  /** True while the paired phone is connected: texting then needs a tool-capable brain (Claude, then ChatGPT). */
  phoneConnected = false,
  /** True when this chat drafted a text a moment ago: the owner's "yes" must reach the same tool-capable brain. */
  textingFollowUp = false,
): ModelDecision {
  if (selection.mode === "manual") {
    if (!connected(selection.provider, availability)) {
      return {
        provider: null,
        model: "",
        label: choiceLabel(selection.provider, selection.model),
        reason: "That model is not connected.",
        order: [],
      };
    }
    const model = modelFor(selection.provider, selection.model, availability);
    return {
      provider: selection.provider,
      model,
      label: choiceLabel(selection.provider, model),
      reason: "Selected for this chat.",
      order: [selection.provider],
    };
  }
  const kind = classifyRequest(text);
  const target = table[kind.tag] ?? DEFAULT_ROUTE_TABLE[kind.tag];
  if (kind.tag === "private") {
    if (!connected("ollama", availability)) {
      return { provider: null, model: "", label: "Ollama", reason: kind.reason, order: [] };
    }
    const model = modelFor("ollama", "local", availability);
    return { provider: "ollama", model, label: choiceLabel("ollama", model), reason: kind.reason, order: ["ollama"] };
  }
  if (phoneConnected && (textingFollowUp || looksLikeTexting(text))) {
    const capable = (["claude", "chatgpt"] as const).filter((provider) => connected(provider, availability));
    const first = capable[0];
    if (!first) return { provider: null, model: "", label: "Auto", reason: TEXTING_NEEDS_BRAIN, order: [] };
    const model = modelFor(first, first === target.provider ? target.model : first === "claude" ? "fast" : "", availability);
    return { provider: first, model, label: choiceLabel(first, model), reason: "Texting needs a model that can use the phone's tools.", order: [...capable] };
  }
  const tail = userOrder?.length ? [...userOrder] : brain && brainAllowed(brain) ? fallbackOrder(brain) : FALLBACK;
  const order = [target.provider, ...tail.filter((provider) => provider !== target.provider)].filter((provider) => connected(provider, availability));
  const provider = order[0] ?? null;
  if (!provider) {
    return { provider: null, model: "", label: "Auto", reason: kind.reason, order: [] };
  }
  const requested = provider === target.provider ? target.model : provider === "claude" ? "fast" : "";
  const model = modelFor(provider, requested, availability);
  return { provider, model, label: choiceLabel(provider, model), reason: kind.reason, order };
}

export function modelGroups(availability: ModelAvailability): ModelGroupView[] {
  const claudeModels = (availability.claudeModels.length ? availability.claudeModels : [DEFAULT_CLAUDE_MODEL]).filter(modelAllowed);
  const chatModels = (availability.chatgptModels.length ? availability.chatgptModels : ["chatgpt"]).filter(modelAllowed);
  return [
    {
      id: "claude",
      label: "Claude",
      connected: availability.claude,
      connect: "settings",
      models: claudeModels.map((id) => ({ id, label: modelLabel(id) })),
    },
    {
      id: "chatgpt",
      label: "ChatGPT",
      connected: availability.chatgpt,
      connect: "settings",
      models: chatModels.map((id) => ({ id, label: id === "chatgpt" ? "ChatGPT" : id })),
    },
    {
      id: "grok",
      label: "Grok Build",
      connected: availability.grok,
      connect: "settings",
      models: (availability.grokModels.length ? availability.grokModels : ["grok"]).filter(modelAllowed).map((id) => ({
        id,
        label: id === "grok" || id === "grok-build" ? "Grok Build" : id,
      })),
    },
    {
      id: "nous",
      label: "Nous",
      connected: availability.nous,
      connect: "nous",
      models: [{ id: "nous", label: "Nous" }],
    },
    {
      id: "ollama",
      label: "Ollama",
      connected: availability.ollama && availability.ollamaModels.length > 0,
      connect: "ollama",
      models: availability.ollamaModels.filter(modelAllowed).map((id) => ({ id, label: id })),
    },
  ];
}

export function activeModelText(label: string, model: string, substituted = false, preferred = ""): string {
  const name = label.trim();
  const id = model.trim();
  if (!name && !id) return "No connected model is selected.";
  const core = id && id !== name ? `${name} (${id})` : (name || id);
  if (substituted && preferred && preferred !== id) return `${core}. ${preferred} is not available on this account.`;
  return core;
}

export function selectionLabel(choice: ModelChoice): string {
  if (choice.mode === "auto") return "Auto";
  return choiceLabel(choice.provider, choice.model);
}
