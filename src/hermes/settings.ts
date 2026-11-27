import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { brainAllowed, canonicalClaudeModel, claudeModelAllowed, DEFAULT_CLAUDE_MODEL } from "../shared/brain";
import { cleanChatModels, cleanModelChoice, cleanRouteTable, DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE } from "../shared/models";
import type { RegistryTool } from "../shared/registry";
import { commandAllowed, endpointAllowed } from "../shared/registry";
import type { BotAppearance, DeskSettings } from "../shared/types";
import { speechRateAllowed, voiceNameAllowed } from "../shared/voice";
import { cleanImagination, DEFAULT_IMAGINATION } from "../shared/imagination";
import { BUILTIN_TOOLS, normalizeToolList } from "../shared/tools";
import { atomicWrite } from "./atomic";
import { defaultHermesBin, defaultHermesHome } from "./paths";

export function defaultSettings(env: NodeJS.ProcessEnv = process.env): DeskSettings {
  return {
    schema: 1,
    theme: "dark",
    accent: "#116dd2",
    language: "en",
    notifications: true,
    headerIcon: "logo",
    sounds: true,
    hardwareAcceleration: true,
    openAtLogin: false,
    hermesBin: defaultHermesBin(env),
    hermesHome: defaultHermesHome(env),
    updateChannel: "stable",
    spellCheck: true,
    microphone: "system",
    speakReplies: false,
    speechEngine: "windows",
    speechVoice: "",
    speechRate: 1,
    whisperDevice: "cpu",
    timezone: "system",
    sendWithCtrlEnter: false,
    autoReview: "",
    pinned: [],
    pinnedTools: BUILTIN_TOOLS.map((tool) => tool.id),
    tools: [],
    hidden: [],
    sections: [],
    bots: {},
    drafts: {},
    readAt: {},
    window: { width: 1280, height: 840, maximized: false, rightOpen: true },
    lastProfile: null,
    brain: "claude",
    claudeModel: DEFAULT_CLAUDE_MODEL,
    useClaudeSubscription: true,
    useChatgptSubscription: true,
    modelDefault: DEFAULT_MODEL_CHOICE,
    chatModels: {},
    routeTable: DEFAULT_ROUTE_TABLE,
    disabledTools: [],
    customCapabilities: [],
    imagination: { ...DEFAULT_IMAGINATION },
  };
}

function cleanCapabilities(value: unknown): RegistryTool[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as RegistryTool;
    const invoke = row.invoke === "cli" || row.invoke === "http" || row.invoke === "mcp" ? row.invoke : "";
    if (!invoke || typeof row.id !== "string" || typeof row.name !== "string") return [];
    if (invoke === "cli" && !commandAllowed(row.command || "")) return [];
    if (invoke !== "cli" && !endpointAllowed(row.endpoint || "")) return [];
    return [{
      ...row,
      command: invoke === "cli" ? row.command : "",
      endpoint: invoke === "cli" ? "" : row.endpoint,
      custom: true,
      runnable: true,
      enabled: row.enabled !== false,
      risks: Array.isArray(row.risks) ? row.risks.filter((risk) => risk === "spend" || risk === "send" || risk === "delete" || risk === "deploy" || risk === "push") : [],
    }];
  }).slice(0, 24);
}

function cleanClientId(value: string): string {
  const text = value.trim();
  if (!/^[A-Za-z0-9._~-]{0,200}$/.test(text)) return "";
  return text;
}

function settingsPath(dataDir: string): string {
  return path.join(dataDir, "settings.json");
}

export function loadSettings(dataDir: string, env: NodeJS.ProcessEnv = process.env): DeskSettings {
  const file = settingsPath(dataDir);
  const base = defaultSettings(env);
  if (!existsSync(file)) return base;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<DeskSettings>;
    return {
      ...base,
      ...parsed,
      schema: 1,
      language: "en",
      updateChannel: "stable",
      bots: { ...base.bots, ...(parsed.bots ?? {}) },
      drafts: { ...base.drafts, ...(parsed.drafts ?? {}) },
      readAt: { ...(parsed.readAt ?? {}) },
      headerIcon: parsed.headerIcon === "bell" || parsed.headerIcon === "mic" ? parsed.headerIcon : "logo",
      window: { ...base.window, ...(parsed.window ?? {}) },
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      pinned: Array.isArray(parsed.pinned) ? parsed.pinned.map(String) : [],
      pinnedTools: Array.isArray(parsed.pinnedTools)
        ? parsed.pinnedTools.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id))
        : base.pinnedTools,
      tools: normalizeToolList(parsed.tools),
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.map(String) : [],
      speakReplies: parsed.speakReplies === true,
      speechEngine: parsed.speechEngine === "piper" || parsed.speechEngine === "edge" ? parsed.speechEngine : "windows",
      speechVoice: typeof parsed.speechVoice === "string" && voiceNameAllowed(parsed.speechVoice) ? parsed.speechVoice : "",
      speechRate: typeof parsed.speechRate === "number" && speechRateAllowed(parsed.speechRate) ? parsed.speechRate : 1,
      whisperDevice: parsed.whisperDevice === "gpu" ? "gpu" : "cpu",
      brain: brainAllowed(String(parsed.brain ?? "")) ? parsed.brain : "claude",
      claudeModel: canonicalClaudeModel(typeof parsed.claudeModel === "string" && claudeModelAllowed(parsed.claudeModel) ? parsed.claudeModel.trim() : DEFAULT_CLAUDE_MODEL) || DEFAULT_CLAUDE_MODEL,
      useClaudeSubscription: parsed.useClaudeSubscription !== false,
      useChatgptSubscription: parsed.useChatgptSubscription !== false,
      modelDefault: cleanModelChoice(parsed.modelDefault) ?? DEFAULT_MODEL_CHOICE,
      chatModels: cleanChatModels(parsed.chatModels),
      routeTable: cleanRouteTable(parsed.routeTable),
      disabledTools: Array.isArray(parsed.disabledTools) ? parsed.disabledTools.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) : [],
      customCapabilities: cleanCapabilities(parsed.customCapabilities),
      imagination: cleanImagination(parsed.imagination),
    };
  } catch {
    return base;
  }
}

export function saveSettings(dataDir: string, settings: DeskSettings): DeskSettings {
  mkdirSync(dataDir, { recursive: true });
  const next: DeskSettings = { ...settings, schema: 1, language: "en", updateChannel: "stable" };
  atomicWrite(settingsPath(dataDir), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
}

function luminance(hex: string): number {
  const parts = [0, 1, 2].map((index) => {
    const value = channel(hex, index);
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}

export function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function accentAllowed(hex: string): boolean {
  if (!HEX.test(hex)) return false;
  const value = hex.toLowerCase();
  if (value === "#000000" || value === "#111111" || value === "#116dd2") return true;
  return contrast(hex, "#0e1014") >= 4.5 && contrast(hex, "#f7f8fb") >= 3;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.map(String).filter((item) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(item));
}

export function hermesBinAllowed(file: string): boolean {
  if (!file || file.includes("\0")) return false;
  const base = path.basename(file).toLowerCase();
  if (base !== "hermes" && base !== "hermes.exe") return false;
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function hermesHomeAllowed(dir: string): boolean {
  if (!dir || dir.includes("\0")) return false;
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function mergeBots(current: Record<string, BotAppearance>, patch: Record<string, BotAppearance>): Record<string, BotAppearance> {
  const next = { ...current };
  for (const [slug, value] of Object.entries(patch)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug) || !value || typeof value !== "object") continue;
    const merged: BotAppearance = { ...next[slug] };
    if (typeof value.displayName === "string") merged.displayName = value.displayName.slice(0, 80);
    if (typeof value.title === "string") merged.title = value.title.slice(0, 80);
    if (typeof value.avatar === "string") merged.avatar = value.avatar;
    if (typeof value.notifications === "boolean") merged.notifications = value.notifications;
    if (typeof value.privateChats === "boolean") merged.privateChats = value.privateChats;
    if (Array.isArray(value.connectorAccounts)) {
      merged.connectorAccounts = value.connectorAccounts.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id)).slice(0, 48);
    }
    if (value.speakReplies === null) delete merged.speakReplies;
    else if (typeof value.speakReplies === "boolean") merged.speakReplies = value.speakReplies;
    next[slug] = merged;
  }
  return next;
}

export function patchSettings(
  current: DeskSettings,
  patch: Partial<DeskSettings>,
  options: { allowPaths?: boolean } = {},
): DeskSettings {
  const next: DeskSettings = { ...current, schema: 1, language: "en", updateChannel: "stable" };
  if (patch.theme === "light" || patch.theme === "dark" || patch.theme === "system") next.theme = patch.theme;
  if (typeof patch.accent === "string") next.accent = patch.accent;
  if (typeof patch.notifications === "boolean") next.notifications = patch.notifications;
  if (patch.headerIcon === "logo" || patch.headerIcon === "bell" || patch.headerIcon === "mic") next.headerIcon = patch.headerIcon;
  if (typeof patch.sounds === "boolean") next.sounds = patch.sounds;
  if (typeof patch.hardwareAcceleration === "boolean") next.hardwareAcceleration = patch.hardwareAcceleration;
  if (typeof patch.openAtLogin === "boolean") next.openAtLogin = patch.openAtLogin;
  if (typeof patch.spellCheck === "boolean") next.spellCheck = patch.spellCheck;
  if (typeof patch.microphone === "string" && patch.microphone.length <= 200) next.microphone = patch.microphone;
  if (typeof patch.speakReplies === "boolean") next.speakReplies = patch.speakReplies;
  if (patch.speechEngine === "windows" || patch.speechEngine === "piper" || patch.speechEngine === "edge") next.speechEngine = patch.speechEngine;
  if (typeof patch.speechVoice === "string" && voiceNameAllowed(patch.speechVoice)) next.speechVoice = patch.speechVoice;
  if (typeof patch.speechRate === "number" && speechRateAllowed(patch.speechRate)) next.speechRate = patch.speechRate;
  if (patch.whisperDevice === "cpu" || patch.whisperDevice === "gpu") next.whisperDevice = patch.whisperDevice;
  if (typeof patch.timezone === "string" && /^(system|[A-Za-z0-9_+-]{1,64}(?:\/[A-Za-z0-9_+-]{1,64}){0,2})$/.test(patch.timezone)) {
    next.timezone = patch.timezone;
  }
  if (typeof patch.sendWithCtrlEnter === "boolean") next.sendWithCtrlEnter = patch.sendWithCtrlEnter;
  if (typeof patch.autoReview === "string") next.autoReview = patch.autoReview.slice(0, 4000);
  if (typeof patch.lastProfile === "string" || patch.lastProfile === null) next.lastProfile = patch.lastProfile;
  const pinned = stringList(patch.pinned);
  if (pinned) next.pinned = pinned;
  if (Array.isArray(patch.pinnedTools)) {
    next.pinnedTools = patch.pinnedTools.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id));
  }
  if (Array.isArray(patch.tools)) next.tools = normalizeToolList(patch.tools);
  const hidden = stringList(patch.hidden);
  if (hidden) next.hidden = hidden;
  if (Array.isArray(patch.sections)) next.sections = patch.sections;
  if (patch.bots && typeof patch.bots === "object") next.bots = mergeBots(current.bots, patch.bots);
  if (patch.drafts && typeof patch.drafts === "object") next.drafts = { ...current.drafts, ...patch.drafts };
  if (patch.readAt && typeof patch.readAt === "object") next.readAt = { ...current.readAt, ...patch.readAt };
  if (patch.window && typeof patch.window === "object") next.window = { ...current.window, ...patch.window };
  if (typeof patch.brain === "string" && brainAllowed(patch.brain)) next.brain = patch.brain;
  if (typeof patch.claudeModel === "string" && claudeModelAllowed(patch.claudeModel)) next.claudeModel = canonicalClaudeModel(patch.claudeModel) || DEFAULT_CLAUDE_MODEL;
  if (typeof patch.useClaudeSubscription === "boolean") next.useClaudeSubscription = patch.useClaudeSubscription;
  if (typeof patch.useChatgptSubscription === "boolean") next.useChatgptSubscription = patch.useChatgptSubscription;
  const modelDefault = cleanModelChoice(patch.modelDefault);
  if (modelDefault) next.modelDefault = modelDefault;
  if (patch.chatModels && typeof patch.chatModels === "object") {
    next.chatModels = { ...current.chatModels, ...cleanChatModels(patch.chatModels) };
  }
  if (patch.routeTable && typeof patch.routeTable === "object") next.routeTable = cleanRouteTable(patch.routeTable);
  if (Array.isArray(patch.disabledTools)) {
    next.disabledTools = patch.disabledTools.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id));
  }
  if (Array.isArray(patch.customCapabilities)) next.customCapabilities = cleanCapabilities(patch.customCapabilities);
  if (patch.imagination && typeof patch.imagination === "object") {
    next.imagination = cleanImagination({ ...current.imagination, ...patch.imagination });
  }
  if (typeof patch.googleClientId === "string") next.googleClientId = cleanClientId(patch.googleClientId);
  if (typeof patch.microsoftClientId === "string") next.microsoftClientId = cleanClientId(patch.microsoftClientId);
  if (options.allowPaths) {
    if (typeof patch.hermesBin === "string") {
      if (!hermesBinAllowed(patch.hermesBin)) throw new Error("hermes.exe was not found at that path.");
      next.hermesBin = patch.hermesBin;
    }
    if (typeof patch.hermesHome === "string") {
      if (!hermesHomeAllowed(patch.hermesHome)) throw new Error("That Hermes home is not a folder on this computer.");
      next.hermesHome = patch.hermesHome;
    }
  }
  if (patch.accent && !accentAllowed(next.accent)) {
    throw new Error("That accent is too faint to read. Pick one of the high-contrast colors.");
  }
  return next;
}
