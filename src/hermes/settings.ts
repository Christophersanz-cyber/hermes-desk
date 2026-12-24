import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { cleanBrainAccess, DEFAULT_BRAIN_ACCESS, type BrainAccessLevel } from "../shared/brain-access";
import { brainAllowed, claudeModelAllowed, DEFAULT_CLAUDE_MODEL, LEGACY_DEFAULT_CLAUDE_MODEL } from "../shared/brain";
import { timezoneAllowed } from "../shared/time";
import { cleanFallback, DEFAULT_FALLBACK } from "../shared/fallback";
import { accentAllowed, contrast } from "../shared/accent";

export { accentAllowed, contrast };
import { cleanChatModels, cleanModelChoice, cleanRouteTable, DEFAULT_MODEL_CHOICE, DEFAULT_ROUTE_TABLE } from "../shared/models";
import type { RegistryTool } from "../shared/registry";
import { commandAllowed, endpointAllowed } from "../shared/registry";
import { cleanThemeColors } from "../shared/theme-colors";
import { cleanBackdrop, cleanBackdropImage } from "../shared/backdrop";
import { cleanBotColor } from "../shared/bot-color";
import type { BotAppearance, DeskSettings } from "../shared/types";
import { speechRateAllowed, voiceNameAllowed } from "../shared/voice";
import { cleanImagination, DEFAULT_IMAGINATION } from "../shared/imagination";
import { cleanT3Settings, DEFAULT_T3 } from "../shared/t3";
import { cleanElevationWorkspaceConfig, cleanLocalFolder, defaultElevationWorkspaceConfig } from "../shared/elevation";
import { cleanDrivesSettings, DEFAULT_DRIVES } from "../shared/drives";
import { cleanCalendarPrefs, DEFAULT_CALENDAR_PREFS } from "../shared/desk-calendar";
import { RAIL_TOOL_IDS, normalizeToolList } from "../shared/tools";
import { clampLeftRailWidth, clampRightRailWidth, cleanRightRailOrder } from "../shared/rail-layout";
import { parseOAuthClientId, parseOAuthClientSecret } from "../shared/connectors";
import { atomicWrite } from "./atomic";
import { defaultHermesBin, defaultHermesHome } from "./paths";

/**
 * Bumped to 2 when Full access became the default. Schema 1's saved "standard" was the old factory default.
 * Bumped to 3 when the subscription default moved to Claude Opus 5.5. A stored claude-opus-4-6 from before
 * that was the old factory default, not a deliberate pick.
 */
export const SETTINGS_SCHEMA = 3;

/**
 * One-time upgrade: a settings file from before schema 2 stored "standard" because that was the
 * factory default, not because someone picked it. After this, Standard and Read-only stay as saved.
 */
/**
 * A stored model equal to the old default follows whatever the CLI accepts now.
 * An explicit different value is kept. After schema 3, claude-opus-4-6 is a deliberate choice.
 */
export function migrateClaudeModel(schema: number, value: unknown): string {
  const id = typeof value === "string" && claudeModelAllowed(value) ? value.trim() : "";
  if (!Number.isFinite(schema) || schema < 3) {
    if (!id || id === LEGACY_DEFAULT_CLAUDE_MODEL) return "";
    return id;
  }
  return id;
}

export function migrateBrainAccess(schema: number, value: unknown): BrainAccessLevel {
  // Schema 2 is the one-time full-access upgrade. Later schemas must not run it again.
  if (!Number.isFinite(schema) || schema < 2) {
    if (value === "readonly" || value === "full") return value;
    return "full";
  }
  return cleanBrainAccess(value);
}

export function defaultSettings(env: NodeJS.ProcessEnv = process.env): DeskSettings {
  return {
    schema: SETTINGS_SCHEMA,
    theme: "dark",
    themeColors: "cortana",
    themeColorsChosen: false,
    themeColorsMigrated014: true,
    backdrop: "solid",
    backdropImage: "",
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
    brainAccess: DEFAULT_BRAIN_ACCESS,
    pinned: [],
    pinnedTools: [...RAIL_TOOL_IDS],
    tools: [],
    hidden: [],
    sections: [],
    bots: {},
    drafts: {},
    readAt: {},
    window: {
      width: 1280,
      height: 840,
      maximized: false,
      rightOpen: true,
      leftOpen: true,
      compact: false,
      leftRailWidth: clampLeftRailWidth(undefined),
      rightRailWidth: clampRightRailWidth(undefined),
      rightRailOrder: cleanRightRailOrder(undefined),
    },
    lastProfile: null,
    brain: "claude",
    claudeModel: DEFAULT_CLAUDE_MODEL,
    useClaudeSubscription: true,
    useChatgptSubscription: true,
    useGrokSubscription: true,
    fallback: { ...DEFAULT_FALLBACK, order: [...DEFAULT_FALLBACK.order] },
    modelDefault: DEFAULT_MODEL_CHOICE,
    chatModels: {},
    routeTable: DEFAULT_ROUTE_TABLE,
    disabledTools: [],
    customCapabilities: [],
    imagination: { ...DEFAULT_IMAGINATION },
    t3: { ...DEFAULT_T3 },
    fastMyBot: true,
    sendAllMemory: false,
    keepClaudeWarm: false,
    elevationWorkspaceEnabled: false,
    elevation: defaultElevationWorkspaceConfig(),
    drives: { ...DEFAULT_DRIVES },
    calendarRail: { ...DEFAULT_CALENDAR_PREFS },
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
  return parseOAuthClientId(value);
}

function cleanClientSecret(value: string): string {
  return parseOAuthClientSecret(value);
}

function settingsPath(dataDir: string): string {
  return path.join(dataDir, "settings.json");
}

/**
 * 0.14.0 makes Cortana the default. A settings file from before that switches to Cortana once,
 * unless its owner had picked a colour set: an explicit choice is recorded (themeColorsChosen)
 * and always kept. Before 0.14 only the default was ever "mybot", so "desktop" or "cortana"
 * in an older file was a real pick and stays.
 */
export function themeColorsOnLoad(parsed: Partial<DeskSettings>): Pick<DeskSettings, "themeColors" | "themeColorsChosen" | "themeColorsMigrated014"> {
  const stored = cleanThemeColors(parsed.themeColors);
  const chosen = parsed.themeColorsChosen === true || (parsed.themeColorsMigrated014 !== true && (parsed.themeColors === "desktop" || parsed.themeColors === "cortana" || parsed.themeColors === "editorial"));
  if (parsed.themeColorsMigrated014 === true || chosen) return { themeColors: stored, themeColorsChosen: chosen, themeColorsMigrated014: true };
  return { themeColors: "cortana", themeColorsChosen: false, themeColorsMigrated014: true };
}

export function loadSettings(dataDir: string, env: NodeJS.ProcessEnv = process.env): DeskSettings {
  const file = settingsPath(dataDir);
  const base = defaultSettings(env);
  if (!existsSync(file)) return base;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<DeskSettings>;
    const storedSchema = typeof parsed.schema === "number" && Number.isFinite(parsed.schema) ? parsed.schema : 0;
    const next: DeskSettings = {
      ...base,
      ...parsed,
      schema: SETTINGS_SCHEMA,
      language: "en",
      updateChannel: "stable",
      bots: { ...base.bots, ...(parsed.bots ?? {}) },
      drafts: { ...base.drafts, ...(parsed.drafts ?? {}) },
      readAt: { ...(parsed.readAt ?? {}) },
      headerIcon: parsed.headerIcon === "bell" || parsed.headerIcon === "mic" ? parsed.headerIcon : "logo",
      window: {
        ...base.window,
        ...(parsed.window ?? {}),
        rightOpen: parsed.window?.rightOpen !== false,
        leftOpen: parsed.window?.leftOpen !== false,
        compact: parsed.window?.compact === true,
        leftRailWidth: clampLeftRailWidth(parsed.window?.leftRailWidth ?? base.window.leftRailWidth),
        rightRailWidth: clampRightRailWidth(parsed.window?.rightRailWidth ?? base.window.rightRailWidth),
        rightRailOrder: cleanRightRailOrder(parsed.window?.rightRailOrder ?? base.window.rightRailOrder),
      },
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
      brainAccess: migrateBrainAccess(storedSchema, parsed.brainAccess),
      brain: brainAllowed(String(parsed.brain ?? "")) ? parsed.brain : "claude",
      claudeModel: migrateClaudeModel(storedSchema, parsed.claudeModel),
      fastMyBot: parsed.fastMyBot !== false,
      sendAllMemory: parsed.sendAllMemory === true,
      keepClaudeWarm: parsed.keepClaudeWarm === true,
      useClaudeSubscription: parsed.useClaudeSubscription !== false,
      useChatgptSubscription: parsed.useChatgptSubscription !== false,
      useGrokSubscription: parsed.useGrokSubscription !== false,
      fallback: cleanFallback(parsed.fallback),
      modelDefault: cleanModelChoice(parsed.modelDefault) ?? DEFAULT_MODEL_CHOICE,
      chatModels: cleanChatModels(parsed.chatModels),
      routeTable: cleanRouteTable(parsed.routeTable),
      disabledTools: Array.isArray(parsed.disabledTools) ? parsed.disabledTools.map(String).filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) : [],
      customCapabilities: cleanCapabilities(parsed.customCapabilities),
      imagination: cleanImagination(parsed.imagination),
      t3: cleanT3Settings(parsed.t3),
      elevationWorkspaceEnabled: parsed.elevationWorkspaceEnabled === true,
      elevation: cleanElevationWorkspaceConfig(parsed.elevation ?? base.elevation),
      drives: cleanDrivesSettings(parsed.drives ?? base.drives),
      calendarRail: cleanCalendarPrefs(parsed.calendarRail ?? base.calendarRail),
      googleClientId: typeof parsed.googleClientId === "string" ? cleanClientId(parsed.googleClientId) : base.googleClientId,
      googleClientSecret: typeof parsed.googleClientSecret === "string" ? cleanClientSecret(parsed.googleClientSecret) : "",
      microsoftClientId: typeof parsed.microsoftClientId === "string" ? cleanClientId(parsed.microsoftClientId) : base.microsoftClientId,
      ...themeColorsOnLoad(parsed),
      backdrop: cleanBackdrop(parsed.backdrop),
      backdropImage: cleanBackdropImage(parsed.backdropImage),
    };
    if (storedSchema < SETTINGS_SCHEMA || parsed.themeColorsMigrated014 !== true) {
      try {
        return saveSettings(dataDir, next);
      } catch {
        return next;
      }
    }
    return next;
  } catch {
    return base;
  }
}

export function saveSettings(dataDir: string, settings: DeskSettings): DeskSettings {
  mkdirSync(dataDir, { recursive: true });
  const next: DeskSettings = { ...settings, schema: SETTINGS_SCHEMA, language: "en", updateChannel: "stable" };
  atomicWrite(settingsPath(dataDir), `${JSON.stringify(next, null, 2)}\n`);
  return next;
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
    if (value.color === null) delete merged.color;
    else if (typeof value.color === "string") {
      const color = cleanBotColor(value.color);
      if (color) merged.color = color;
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
  const next: DeskSettings = { ...current, schema: SETTINGS_SCHEMA, language: "en", updateChannel: "stable" };
  if (patch.theme === "light" || patch.theme === "dark" || patch.theme === "system") next.theme = patch.theme;
  if (patch.themeColors === "mybot" || patch.themeColors === "desktop" || patch.themeColors === "cortana" || patch.themeColors === "editorial") {
    next.themeColors = patch.themeColors;
    // A pick in Settings is the owner's own choice; no later migration may change it.
    next.themeColorsChosen = true;
    next.themeColorsMigrated014 = true;
  }
  if (patch.backdrop !== undefined) next.backdrop = cleanBackdrop(patch.backdrop);
  if (typeof patch.backdropImage === "string") next.backdropImage = cleanBackdropImage(patch.backdropImage);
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
  if (typeof patch.timezone === "string") {
    const zone = patch.timezone.trim();
    if (!timezoneAllowed(zone)) throw new Error("Use a timezone such as America/New_York, or system.");
    next.timezone = zone;
  }
  if (typeof patch.sendWithCtrlEnter === "boolean") next.sendWithCtrlEnter = patch.sendWithCtrlEnter;
  if (typeof patch.autoReview === "string") next.autoReview = patch.autoReview.slice(0, 4000);
  if (typeof patch.brainAccess === "string") next.brainAccess = cleanBrainAccess(patch.brainAccess);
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
  if (patch.window && typeof patch.window === "object") {
    const merged = { ...current.window, ...patch.window };
    next.window = {
      ...merged,
      rightOpen: merged.rightOpen !== false,
      leftOpen: merged.leftOpen !== false,
      compact: merged.compact === true,
      leftRailWidth: clampLeftRailWidth(merged.leftRailWidth),
      rightRailWidth: clampRightRailWidth(merged.rightRailWidth),
      rightRailOrder: cleanRightRailOrder(merged.rightRailOrder),
    };
  }
  if (typeof patch.brain === "string" && brainAllowed(patch.brain)) next.brain = patch.brain;
  if (typeof patch.claudeModel === "string" && (patch.claudeModel === "" || claudeModelAllowed(patch.claudeModel))) next.claudeModel = patch.claudeModel.trim();
  if (typeof patch.fastMyBot === "boolean") next.fastMyBot = patch.fastMyBot;
  if (typeof patch.sendAllMemory === "boolean") next.sendAllMemory = patch.sendAllMemory;
  if (typeof patch.keepClaudeWarm === "boolean") next.keepClaudeWarm = patch.keepClaudeWarm;
  if (typeof patch.useClaudeSubscription === "boolean") next.useClaudeSubscription = patch.useClaudeSubscription;
  if (typeof patch.useChatgptSubscription === "boolean") next.useChatgptSubscription = patch.useChatgptSubscription;
  if (typeof patch.useGrokSubscription === "boolean") next.useGrokSubscription = patch.useGrokSubscription;
  if (patch.fallback && typeof patch.fallback === "object") next.fallback = cleanFallback({ ...cleanFallback(current.fallback), ...patch.fallback });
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
  if (patch.t3 && typeof patch.t3 === "object") {
    next.t3 = cleanT3Settings({ ...cleanT3Settings(current.t3), ...patch.t3 });
  }
  if (typeof patch.elevationWorkspaceEnabled === "boolean") next.elevationWorkspaceEnabled = patch.elevationWorkspaceEnabled;
  if (patch.elevation && typeof patch.elevation === "object") {
    const merged = { ...cleanElevationWorkspaceConfig(current.elevation), ...patch.elevation };
    if (typeof patch.elevation.localWorkingFolder === "string") {
      merged.localWorkingFolder = cleanLocalFolder(patch.elevation.localWorkingFolder, true);
    }
    next.elevation = cleanElevationWorkspaceConfig(merged);
  }
  if (patch.drives && typeof patch.drives === "object") {
    next.drives = cleanDrivesSettings({ ...cleanDrivesSettings(current.drives), ...patch.drives });
  }
  if (patch.calendarRail && typeof patch.calendarRail === "object") {
    next.calendarRail = cleanCalendarPrefs({ ...cleanCalendarPrefs(current.calendarRail), ...patch.calendarRail });
  }
  if (typeof patch.googleClientId === "string") next.googleClientId = cleanClientId(patch.googleClientId);
  if (typeof patch.googleClientSecret === "string") next.googleClientSecret = cleanClientSecret(patch.googleClientSecret);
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
  if ((patch.accent !== undefined || patch.theme !== undefined) && !accentAllowed(next.accent, next.theme)) {
    const black = next.accent.toLowerCase() === "#000000" || next.accent.toLowerCase() === "#111111";
    if (black && next.theme !== "light") throw new Error("Black disappears on the dark theme. Pick another accent.");
    throw new Error("That accent is too faint to read. Pick one of the high-contrast colors.");
  }
  return next;
}
