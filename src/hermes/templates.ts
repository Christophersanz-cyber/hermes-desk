import type { ModelProvider } from "../shared/models";
import { MODEL_PROVIDERS } from "../shared/models";

export type BotTemplate = {
  kind: "my-bot-template";
  displayName: string;
  title: string;
  description: string;
  avatar: string;
  soul: string;
  provider: ModelProvider | "";
  model: string;
};

function text(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\0/g, "").slice(0, limit);
}

export function templateDocument(input: {
  displayName: string;
  title: string;
  description: string;
  avatar: string;
  soul: string;
  provider: string;
  model: string;
}): BotTemplate {
  const provider = MODEL_PROVIDERS.includes(input.provider as ModelProvider) ? input.provider as ModelProvider : "";
  return {
    kind: "my-bot-template",
    displayName: text(input.displayName, 80),
    title: text(input.title, 80),
    description: text(input.description, 240),
    avatar: text(input.avatar, 240),
    soul: text(input.soul, 20000),
    provider,
    model: text(input.model, 80).replace(/[\r\n]/g, ""),
  };
}

export function parseTemplate(raw: string): BotTemplate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("That file is not an Elevate OS template.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("That file is not an Elevate OS template.");
  const record = parsed as Record<string, unknown>;
  if (record.kind !== "my-bot-template") throw new Error("That file is not an Elevate OS template.");
  const template = templateDocument({
    displayName: text(record.displayName, 80),
    title: text(record.title, 80),
    description: text(record.description, 240),
    avatar: text(record.avatar, 240),
    soul: text(record.soul, 20000),
    provider: text(record.provider, 40),
    model: text(record.model, 80),
  });
  if (!template.displayName.trim()) throw new Error("The template needs a display name.");
  return template;
}
