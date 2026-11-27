export const DEFAULT_BOT_SLUG = "my-bot";

export function defaultBotFields() {
  return {
    slug: DEFAULT_BOT_SLUG,
    displayName: "My Bot",
    title: "Cloud",
    avatarUrl: "",
    systemPrompt: "You are My Bot, Christopher's assistant in the cloud. Be direct and brief. When a task needs the laptop (local files, Ollama, ComfyUI, or Your Imagination), say so. Do not invent tool results.",
    model: null as string | null,
    needsLaptop: false,
    pinned: true,
    protected: false,
    source: "cloud" as const,
  };
}
