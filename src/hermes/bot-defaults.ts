/**
 * One place for what every new bot starts with, used by the New bot form and by
 * "create a new bot named …" in the Elevate OS chat. A bot made either way gets the
 * same rail entry, settings options, notifications, model default, and persona footer.
 */
import { AVATAR_CHOICES, type BotAppearance, type DeskSettings } from "../shared/types";
import { avatarAllowed } from "../shared/profile";
import { patchSettings } from "./settings";

/** The standard lines at the end of every bot persona that Elevate OS writes. */
export const PERSONA_FOOTER = [
  "You are a Hermes profile opened from Elevate OS.",
  "Speak plainly. Do not invent mail, money, or meetings.",
];

/** The form's wording when no description is given. Only the form uses it. */
export const FORM_DESCRIPTION_FALLBACK = "Help Christopher with this job.";

export type PersonaInput = {
  displayName: string;
  title: string;
  description: string;
  rules?: string[];
  /** The form keeps its old one-line job when the description is empty; the chat path does not invent one. */
  fillDescription?: boolean;
};

export function botPersona(input: PersonaInput): string {
  const name = input.displayName.trim();
  const title = input.title.trim() || (input.fillDescription ? name : "");
  const lines = [title ? `You are ${name}, ${title}.` : `You are ${name}.`, ""];
  const description = input.description.trim() || (input.fillDescription ? FORM_DESCRIPTION_FALLBACK : "");
  if (description) lines.push(description, "");
  const rules = (input.rules ?? []).map((rule) => rule.trim()).filter(Boolean);
  if (rules.length) {
    lines.push("Rules from Christopher:");
    for (const rule of rules) lines.push(`- ${rule}`);
    lines.push("");
  }
  lines.push(...PERSONA_FOOTER, "");
  return lines.join("\n");
}

/** The avatar a new bot gets: the one picked, or the first letter of its name. */
export function defaultAvatar(displayName: string, picked?: string): string {
  if (picked && avatarAllowed(picked)) return picked;
  const letter = displayName.trim().slice(0, 1).toUpperCase();
  return letter && avatarAllowed(letter) ? letter : AVATAR_CHOICES[0];
}

/**
 * The per-bot settings every new bot starts with. These match what an existing bot
 * shows when nothing was changed for it: notifications on, Private off, Speak replies
 * following the global switch, no extra connector accounts ticked, and the model
 * following Settings, Models, Default.
 */
export function botAppearanceDefaults(input: { displayName: string; title: string; avatar?: string }): BotAppearance & { speakReplies: null } {
  return {
    displayName: input.displayName.trim().slice(0, 80),
    title: input.title.trim().slice(0, 80),
    avatar: defaultAvatar(input.displayName, input.avatar),
    notifications: true,
    privateChats: false,
    speakReplies: null,
    connectorAccounts: [],
  };
}

/**
 * Settings for a just-created bot. Clears anything a removed bot with the same id
 * left behind (hidden from the rail, filed in a section, pinned, a model pick, a draft),
 * so the new bot lands on the rail like every other new bot, under Chats, and opens.
 */
export function applyBotDefaults(
  settings: DeskSettings,
  slug: string,
  input: { displayName: string; title: string; avatar?: string },
  now = new Date().toISOString(),
): DeskSettings {
  const next = patchSettings(settings, {
    bots: { [slug]: botAppearanceDefaults(input) as BotAppearance },
    hidden: settings.hidden.filter((item) => item !== slug),
    pinned: settings.pinned.filter((item) => item !== slug),
    sections: settings.sections.map((section) => ({ ...section, profiles: section.profiles.filter((item) => item !== slug) })),
    lastProfile: slug,
  });
  const chatModels = { ...next.chatModels };
  delete chatModels[slug];
  const drafts = { ...next.drafts };
  delete drafts[slug];
  // Unread starts at zero; only replies after this moment light the blue dot.
  const readAt = { ...next.readAt, [slug]: now };
  return { ...next, chatModels, drafts, readAt };
}
