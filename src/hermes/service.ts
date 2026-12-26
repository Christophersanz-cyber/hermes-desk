import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import type {
  BotSummary,
  ComputerConfig,
  ComputerStatus,
  ScreenStatus,
  MemorySnapshot,
  ChatEvent,
  ClarifyQuestion,
  CronSnapshot,
  DeskMessage,
  DeskRoutine,
  VaultStatus,
  ChannelView,
  DeskSettings,
  GatewaySnapshot,
  NewBotInput,
  SaveResult,
  SkillSummary,
  UsageReport,
  WorkedSpan,
  AttachmentRef,
  BotAppearance,
} from "../shared/types";
import { accessDecision, cleanBrainAccess, extraReadRoots, hermesAccessHint, looksLikeShell } from "../shared/brain-access";
import { DEFAULT_CLAUDE_MODEL, pickClaudeModel, type BrainId } from "../shared/brain";
import { claudeModelForCli, readResolvedClaudeModels } from "./claude-model";
import { extractPageFence, pageFollowUp, pageIntent, pagePromptHint } from "../shared/page";
import { cleanFallback, Cooldowns, fallbackChain, fallbackNote, parseResetHint, runWithFallback, shouldAdvance, signInPrompt, skippedNote, type BrainFailure, type FailReason } from "../shared/fallback";
import { limitedWindow, parseClaudeRateLimit, unknownMeter, parseHermesPlanGauge, type MeterSnapshot } from "../shared/usage-meter";
import { UsageMeterService } from "./usage-meter";
import { brainForHermesProvider, syncHermesFallback, type FallbackSyncRow } from "./fallback-config";
import { answerRoute, chooseModel, choiceLabel, cleanModelChoice, cleanRouteTable, DEFAULT_MODEL_CHOICE, isAnswerRoute, modelGroups, type ModelAvailability, type ModelChoice, type ModelGroupView, type ModelProvider } from "../shared/models";
import { claudeBrainMcpConfig, codexLocalMcpArgs, type LocalMcpLaunch, type SessionMcpServer } from "../shared/session-mcp";
import { looksLikeTexting, PHONE_TOOL_RULES, PHONE_TURN_TIMEOUT_MS, phoneToolsState, TextingChats, type PhoneToolsState } from "../shared/phone-tools";
import { syncHermesMcp, type HermesMcpRow } from "./hermes-mcp";
import { HermesNotProcessedError, HermesRequestError, isBareProviderCode, readableHermesError } from "../shared/hermes-request";
import { mayRun, needsPlanner, riskIn, summarizeInput, wantsConnector, type PlanStep } from "../shared/planner";
import type { DeskCalendarWindow } from "../shared/desk-calendar-window";
import { createDeskBriefHost, loadDeskBrief, resolveDeskCalendarSnapshot } from "./desk-brief";
import { outgoingMail, outgoingRoute } from "../shared/outgoing";
import { reviewDecision } from "../shared/review";
import { wantsCursorCloud } from "../shared/cursor";
import { accountFromInput, connectorById } from "../shared/connectors";
import { ORCHESTRATOR_ID, assembleRegistry, connectionFor, customCapability, emptyLive, emptyProbe, type HostProbe, type LiveLinks, type RegistryTool } from "../shared/registry";
import { assistantAvatar, assistantDisplayName } from "../shared/brand";
import { programBase } from "../shared/subscription-auth";
import { attachmentNote, earlierAttachmentNote, prepareAttachments } from "./attachments";
import { collectReplyFiles, isImageTool } from "./reply-files";
import { claudeWithFallbackModel } from "./claude";
import { ollamaChat, ollamaModels } from "./ollama";
import { openaiChat } from "./openai";
import {
  earlierTranscript,
  missedTranscript,
  subscriptionInput,
  readSubscriptionSession,
  runSubscriptionTurn,
  spawnCli,
  subscriptionNotice,
  subscriptionOnlyEnv,
  writeSubscriptionSession,
  type CliRun,
} from "./subscription-cli";
import { orchestrate } from "./orchestrator";
import { gatewayStamp } from "./model-stamp";
import { asksForAudio, AUDIO_RULE } from "./voice-rule";
import { fileCheckNote, foundPaths, KEPT_MEDIA_FOLDER, mentionedFiles } from "./file-lookup";
import { addOrchestratorMemory, changeOrchestratorMemory, readOrchestratorMemory, readTasks, writeTasks, type TaskRecord } from "./orchestrator-store";
import { otherChatDigest } from "./chat-digest";
import { botContextBlock, contextSinceOwnReply, HISTORY_CHAR_BUDGET, PLANNER_HISTORY_BUDGET } from "./conversation";
import { createClaudeWarm } from "./claude-warm";
import { MEMORY_CAP, trimMemoryLines } from "./memory-trim";
import { callConnector } from "./connector-api";
import { looksLikeUnansweredFollowUp } from "../shared/calendar-answer";
import { callRemoteMcp, callX } from "./mcp-client";
import { cleanImagination } from "../shared/imagination";
import { cleanT3Settings, T3_ONLY_ON_ELEVATION, T3Fallback, unsupportedT3Status, type T3Job, type T3Status } from "../shared/t3";
import { isDashboardTool } from "../shared/tools";
import { runImagination } from "./imagination-client";
import { postTool, runCommand } from "./tool-run";
import { runCursorTurn } from "./cursor-cloud";
import { readCursorSession, writeCursorSession } from "./cursor-session";
import type { CursorWatch } from "../shared/cursor";
import { authFromStatus, authPresence, mergeAuth } from "./auth-presence";
import { HermesGuardError, assertProvider } from "./guard";
import { gatewayLooksUp, gatewayStatusCheck, gatewaySessionDropped, gatewayStatusDetail, runGatewayTurn, startGatewayIfNeeded, type Connector } from "./gateway";
import {
  type CommandRunner,
  type ComputerDraft,
  computerStatus as readComputerStatus,
  readComputer,
  resetContainer,
  saveComputer,
  spawnCommand,
  startContainer,
  stopContainer,
  terminalPlans,
} from "./computer";
import { inspectScreen } from "./screen";
import { deleteRoutine, listRoutines, matchingRoutines, routineNote, saveRoutine } from "./routines";
import { listVault, putVault, removeVault, vaultProtectionLabel, vaultRequest } from "./password-vault";
import { channelViews, clearChannelToken, saveChannelToken } from "./channels";
import type { Cipher } from "./secret-box";
import { addMemory, changeMemory, listMemories } from "./memory";
import { addSharedFact, editSharedFact, listSharedMemory, removeSharedFact, sharedMemoryBlock } from "./shared-memory";
import { clearChecklist, fileRequest, libraryFilePath, listLibrary, listPages, pageRequest, readPage, saveLibraryText, setChecklistItem, upsertPage, writePage } from "./library";
import { botColor, cleanBotColor } from "../shared/bot-color";
import { recordClearedChat } from "./backup-sync";
import { createGroup, groupIdFromSlug, listGroups, removeGroup } from "./groups";
import { parseTemplate, templateDocument } from "./templates";
import { createTtlCache, MODEL_CACHE_TTL_MS } from "./model-cache";
import { recordUsage, usageBreakdown } from "./usage-log";
import { fillMissingBotMeta, type SyncBotMeta } from "./backup-sync";
import { loadMessages, lastPreview, messagesRevision, saveMessages } from "./messages";
import { readModelConfig, readPersona, readProfileMeta } from "./model-config";
import { parseCronJobs, parseCronRuns, parseModelLine, parseUsage } from "./parse";
import { listProfileLocations, profileDirectory } from "./paths";
import { isProtectedProfile, assertWritableProfile, ProtectedProfileError } from "./protected";
import {
  MAIL_SLUG,
  collectMailRecaps,
  filingLogDirs,
  listLiveRunCsvs,
  listRecapFiles,
  loadRecapSeen,
  looksLikeSkillDump,
  mailCronOutputDirs,
  saveRecapSeen,
} from "./mail-recap";
import { PERSONA_READ_MS, PERSONA_TIMEOUT, withTimeout } from "../shared/deadline";
import { OLLAMA_BASE_URL, avatarAllowed, avatarRejection, cleanDisplayName, cleanTitle } from "../shared/profile";
import { redact, redactLog } from "./redact";
import { toolActivity } from "./activity";
import { createProcessRunner, type Runner } from "./runner";
import { loadSettings, patchSettings, saveSettings } from "./settings";
import { applyBotDefaults, botPersona } from "./bot-defaults";
import { holdsSecret, nextFreeSlug, parseBotRequest, type BotRequest } from "../shared/bot-request";
import { validateSkillMarkdown } from "./frontmatter";
import {
  createHelperFile,
  createSkill,
  listBackups,
  listSkills,
  personaPath,
  readSkillFile,
  removeHelperFile,
  removeSkill,
  renameSkill,
  restoreProfileFile,
  saveProfileFile,
  setSkillEnabled,
} from "./skills";

const DEFAULT_SOUL = "You are Hermes Agent, built by Nous Research.";
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

type ApprovalGate = {
  slug: string;
  parentId: string | null;
  requestId: string;
  signal: AbortSignal;
  push: (event: ChatEvent) => void;
  remember: (message: DeskMessage) => void;
};

function gatewaySessionPath(dataDir: string): string {
  return path.join(dataDir, "gateway-sessions.json");
}

function readGatewaySessions(dataDir: string): Record<string, string> {
  try {
    const parsed = JSON.parse(readFileSync(gatewaySessionPath(dataDir), "utf8")) as Record<string, unknown>;
    const sessions: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && SESSION_ID.test(value)) sessions[key] = value;
    }
    return sessions;
  } catch {
    return {};
  }
}

function writeGatewaySessions(dataDir: string, sessions: Record<string, string>): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(gatewaySessionPath(dataDir), `${JSON.stringify(sessions)}\n`, { mode: 0o600 });
}

function readGatewaySession(dataDir: string, key: string): string | null {
  return readGatewaySessions(dataDir)[key] ?? null;
}

function writeGatewaySession(dataDir: string, key: string, sessionId: string | null): void {
  const sessions = readGatewaySessions(dataDir);
  if (sessionId && SESSION_ID.test(sessionId)) sessions[key] = sessionId;
  else delete sessions[key];
  writeGatewaySessions(dataDir, sessions);
}

function forgetGatewaySessions(dataDir: string, slug: string): void {
  const sessions = readGatewaySessions(dataDir);
  let changed = false;
  for (const key of Object.keys(sessions)) {
    if (key === slug || key.startsWith(`${slug}:`)) {
      delete sessions[key];
      changed = true;
    }
  }
  if (changed) writeGatewaySessions(dataDir, sessions);
}

export type Desk = ReturnType<typeof createDesk>;

function missingConnectorAnswer(text: string, catalog: { id: string }[]): string {
  const ids = new Set(catalog.map((tool) => tool.id));
  if (/\bcalendar\b/i.test(text) && !/\boutlook\b/i.test(text) && !ids.has("gcalendar")) {
    return "Google Calendar is not connected. Open Settings, Connectors, and connect Google Calendar.";
  }
  if (/\boutlook calendar\b/i.test(text) && !ids.has("outlook-calendar")) {
    return "Outlook Calendar is not connected. Open Settings, Connectors, and connect Outlook Calendar.";
  }
  if (/\b(gmail|google mail|inbox|e-?mails?|mail)\b/i.test(text) && !/\boutlook\b/i.test(text) && !ids.has("gmail") && !ids.has("outlook")) {
    return "Mail is not connected. Open Settings, Connectors, and connect Gmail or Outlook.";
  }
  if (/\b(google drive|my drive)\b/i.test(text) && !ids.has("gdrive")) {
    return "Google Drive is not connected. Open Settings, Connectors, and connect Google Drive.";
  }
  return "";
}

function newestMessageAt(dataDir: string, slug: string): string {
  let newest = "";
  for (const message of loadMessages(dataDir, slug)) {
    if (message.createdAt > newest) newest = message.createdAt;
  }
  return newest || new Date().toISOString();
}

export function createDesk(options: {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  runner?: Runner;
  commands?: CommandRunner;
  connect?: Connector;
  readKey?: () => Promise<string | null>;
  readOpenAIKey?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  runCli?: CliRun;
  readCursorKey?: () => Promise<string | null>;
  readGithubToken?: () => Promise<string>;
  cursorFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  onCursorStarted?: (watch: CursorWatch) => void;
  onTaskDone?: (text: string) => void;
  onInbox?: (slug: string, preview: string) => void;
  /** A follow-up reply landed after the chat turn already closed. */
  onChatChanged?: (slug: string) => void;
  ensureImagination?: () => Promise<void>;
  prepareImagination?: (names: string[]) => Promise<void> | void;
  settleImagination?: () => Promise<void> | void;
  listConnectors?: (slug?: string) => RegistryTool[];
  readConnectorSecret?: (id: string) => Promise<string>;
  resolveConnectorAccount?: (connectorId: string, requested: string, slug?: string) => Promise<string>;
  listCalendarAccounts?: () => Promise<import("../shared/desk-calendar").DeskCalendarAccount[]>;
  onExternalApproval?: (pending: { id: string; title: string; detail: string }) => void;
  cipher?: Cipher;
  vaultPlatform?: string;
  modelAvailability?: () => Promise<ModelAvailability>;
  mcpServers?: () => Promise<SessionMcpServer[]>;
  /** The paired phone: whether it is connected, and the stdio bridge launch brains use to reach Elevate OS's phone tools. */
  phoneTools?: { connected: () => boolean; launch: () => LocalMcpLaunch };
  usageMeter?: UsageMeterService;
  t3?: { status: () => Promise<T3Status>; run: (job: T3Job) => Promise<string> };
}) {
  const env = options.env ?? process.env;
  let settings = loadSettings(options.dataDir, env);
  const modelCache = createTtlCache<ModelAvailability>(MODEL_CACHE_TTL_MS);
  let botListCache: { at: number; revision: number; settings: DeskSettings; profiles: string; bots: BotSummary[] } | null = null;
  const approvals = new Map<string, (choice: "once" | "deny") => void>();
  const clarifies = new Map<string, (answers: Record<string, string>) => void>();
  const notices = new Map<string, (text: string, extra?: { fallback?: boolean }) => void>();
  /** Live status line per chat: only real steps a brain reported (src/hermes/activity.ts). */
  const activities = new Map<string, (text: string) => void>();
  const deltas = new Map<string, (text: string) => void>();
  const thinkings = new Map<string, (text: string) => void>();
  const claudeWarm = createClaudeWarm();
  const turnClocks = new Map<string, { started: number; firstTokenMs: number | null }>();
  const liveActivity = new Map<string, { text: string; at: number; turn: object; startedAt: string }>();
  const meter = options.usageMeter ?? new UsageMeterService();
  const cooldowns = new Cooldowns();
  const stops = new Map<string, AbortController>();
  const taskStops = new Map<string, AbortController>();
  const chatEpoch = new Map<string, number>();
  let gatewayCache: { bin: string; home: string; at: number; snapshot: GatewaySnapshot } | null = null;
  let gatewayInflight: Promise<GatewaySnapshot> | null = null;
  let recapTimer: ReturnType<typeof setInterval> | null = null;
  let recapInflight: Promise<DeskMessage[]> | null = null;
  let mailJobIds: string[] | null = null;
  let cronJsonUnsupported = false;
  let mailJobAt = 0;

  const commands = (): CommandRunner => options.commands ?? spawnCommand;

  const runner = (): Runner => {
    if (options.runner) return options.runner;
    return createProcessRunner(settings.hermesBin, settings.hermesHome);
  };

  const connectedMailAccounts = async (slug?: string): Promise<string[]> => {
    const ids = ["gmail", "outlook", "resend"];
    if (options.listConnectors) {
      const listed = new Set(options.listConnectors(slug).map((tool) => tool.id));
      return ids.filter((id) => listed.has(id));
    }
    if (!options.resolveConnectorAccount) return [];
    const found: string[] = [];
    for (const id of ids) {
      const resolved = await options.resolveConnectorAccount(id, "", slug);
      if (resolved && !resolved.startsWith("ask:")) found.push(id);
    }
    return found;
  };

  const persist = (next: DeskSettings) => {
    settings = saveSettings(options.dataDir, next);
    botListCache = null;
    modelCache.invalidate();
    return settings;
  };

  const profilesStamp = (): string => {
    const dir = path.join(settings.hermesHome, "profiles");
    try {
      const info = statSync(dir);
      return `${info.mtimeMs}:${info.size}`;
    } catch {
      return "missing";
    }
  };

  const requireProfile = (slug: string) => {
    const directory = profileDirectory(settings.hermesHome, slug);
    if (!directory) throw new Error("That bot is not a Hermes profile on this computer.");
    return directory;
  };

  /** Files the bot made this turn, copied next to the chat's attachments. See reply-files.ts. */
  const replyFilesFor = (slug: string, text: string, since: number, tools: string[], extraPaths: string[] = [], skipMadeSpeech = false) => {
    const home = settings.hermesHome;
    const profile = profileDirectory(home, slug);
    const cacheDirs = [path.join(home, "cache"), ...(profile && profile !== home ? [path.join(profile, "cache")] : [])];
    return collectReplyFiles(options.dataDir, slug, {
      text,
      since: Number.isFinite(since) ? since : Date.now(),
      roots: [home, tmpdir(), path.join(options.dataDir, KEPT_MEDIA_FOLDER)],
      cacheDirs,
      imageToolRan: tools.some(isImageTool),
      extraPaths,
      skipMadeSpeech,
    });
  };

  const groupChat = (slug: string) => groupIdFromSlug(slug);

  const assertChat = (slug: string) => {
    if (slug === ORCHESTRATOR_ID || groupChat(slug)) return;
    requireProfile(slug);
  };

  const logTurn = (slug: string, provider: string, model: string, inputTokens: number | null, outputTokens: number | null) => {
    const clock = turnClocks.get(slug);
    recordUsage(options.dataDir, {
      at: new Date().toISOString(),
      slug,
      provider: provider || "hermes",
      model,
      requests: 1,
      inputTokens,
      outputTokens,
      durationMs: clock ? Date.now() - clock.started : null,
      firstTokenMs: clock?.firstTokenMs ?? null,
    });
  };

  const displayName = (slug: string) => {
    const custom = settings.bots[slug]?.displayName?.trim();
    if (slug === ORCHESTRATOR_ID) return assistantDisplayName(custom);
    if (custom) return custom;
    if (slug === "default") return "Hermes";
    return slug.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  };

  let t3Snap: T3Status = options.t3
    ? { ...unsupportedT3Status(), reason: "not-running", detail: "Checking T3 Code." }
    : unsupportedT3Status();
  const pullT3 = () => {
    if (!options.t3) return Promise.resolve(t3Snap);
    return options.t3.status().then((status) => {
      t3Snap = status;
      return status;
    }).catch(() => {
      t3Snap = { ...unsupportedT3Status(), reason: "error", detail: "T3 Code could not be checked." };
      return t3Snap;
    });
  };
  void pullT3();

  const t3Offered = () => {
    if (!options.t3 || cleanT3Settings(settings.t3).autoHandoff === false) return false;
    const reason = t3Snap.reason;
    return reason === "ok" || reason === "not-running" || reason === "no-token";
  };

  const capabilityList = (slug?: string) => {
    const base = assembleRegistry({
      disabled: settings.disabledTools,
      custom: settings.customCapabilities,
      profiles: existsSync(settings.hermesHome) ? listProfileLocations(settings.hermesHome).map((profile) => ({
        slug: profile.slug,
        name: displayName(profile.slug),
      })) : [],
    });
    const extras = (options.listConnectors?.(slug) ?? []).filter((tool) => tool.runnable && tool.enabled);
    const override = new Set(extras.map((tool) => tool.id));
    return [...base.filter((tool) => !override.has(tool.id)), ...extras].map((tool) => (
      tool.id === "t3" && !t3Offered() ? { ...tool, enabled: false } : tool
    ));
  };

  const orchestratorSummary = (): BotSummary => {
    const messages = loadMessages(options.dataDir, ORCHESTRATOR_ID);
    const preview = lastPreview(messages);
    const cursor = settings.readAt[ORCHESTRATOR_ID] ?? "";
    const chosen = pickClaudeModel(settings.claudeModel || DEFAULT_CLAUDE_MODEL, []);
    return {
      slug: ORCHESTRATOR_ID,
      displayName: assistantDisplayName(settings.bots[ORCHESTRATOR_ID]?.displayName),
      title: "Orchestrator",
      description: "Routes work across the tools on this computer.",
      avatar: assistantAvatar(settings.bots[ORCHESTRATOR_ID]?.avatar),
      protected: false,
      pinned: true,
      hidden: false,
      sectionId: null,
      preview: preview.text,
      previewAt: preview.at,
      unread: messages.filter((message) => message.role === "assistant" && message.createdAt > cursor).length,
      model: chosen.id,
      provider: settings.brain || "claude",
      directory: options.dataDir,
      color: botColor(ORCHESTRATOR_ID, settings.bots[ORCHESTRATOR_ID]?.color),
    };
  };

  const profileFor = (preferred: string): string | null => {
    const home = settings.hermesHome;
    if (!existsSync(home)) return null;
    const profiles = listProfileLocations(home).map((profile) => profile.slug);
    if (preferred && preferred !== ORCHESTRATOR_ID && profiles.includes(preferred)) return preferred;
    if (settings.lastProfile && profiles.includes(settings.lastProfile)) return settings.lastProfile;
    return profiles[0] ?? null;
  };

  const isXEndpoint = (endpoint: string) => {
    try {
      return new URL(endpoint).hostname === "api.x.com";
    } catch {
      return false;
    }
  };

  const accessLevel = () => cleanBrainAccess(settings.brainAccess);

  const lastPageFor = (slug: string): { id: string; title: string } | null => {
    const rows = loadMessages(options.dataDir, slug);
    for (let i = rows.length - 1; i >= 0; i--) {
      const page = rows[i]?.page;
      if (page?.id) return page;
    }
    return null;
  };

  /** This bot's persona and saved memory for a brain that is not Hermes. See conversation.ts. */
  const botPreamble = (slug: string, query: string): string => {
    if (slug === ORCHESTRATOR_ID) return "";
    try {
      return botContextBlock(profileDirectory(settings.hermesHome, slug), query, DEFAULT_SOUL);
    } catch {
      return "";
    }
  };

  const turnHints = (slug: string, userText: string): string => {
    const last = lastPageFor(slug);
    const follow = Boolean(last && pageFollowUp(userText));
    const wantPage = pageIntent(userText) || follow;
    if (!wantPage) return "";
    return pagePromptHint(follow ? last : null);
  };

  const saveStructuredPage = (slug: string, userText: string, replyText: string): { text: string; page?: { id: string; title: string } } => {
    const extracted = extractPageFence(replyText);
    if (!extracted) return { text: replyText };
    const last = lastPageFor(slug);
    const edit = Boolean(last && (pageFollowUp(userText) || extracted.document.title === last.title));
    const made = upsertPage(options.dataDir, slug, extracted.document, edit ? last?.id : undefined);
    return { text: extracted.rest.trim() || `Opened the page ${made.title}.`, page: { id: made.id, title: made.title } };
  };

  const waitApproval = (gate: ApprovalGate, card: { id: string; text: string }): Promise<"once" | "deny"> => {
    const key = `${gate.slug}:${gate.requestId}:${card.id}`;
    if (gate.slug === "mail") {
      gate.remember({
        id: key,
        role: "approval",
        text: card.text,
        createdAt: new Date().toISOString(),
        parentId: gate.parentId,
        attachments: [],
        reactions: [],
        approvalState: "deny",
      });
      gate.push({ type: "status", text: "Denied. The mail profile cannot approve an action." });
      return Promise.resolve("deny");
    }
    const review = reviewDecision(settings.autoReview, { name: card.text, action: "", input: card.text });
    const verdict = accessDecision(accessLevel(), card.text, review);
    if (verdict === "once") return Promise.resolve("once");
    if (verdict === "deny") {
      gate.remember({
        id: key,
        role: "approval",
        text: card.text,
        createdAt: new Date().toISOString(),
        parentId: gate.parentId,
        attachments: [],
        reactions: [],
        approvalState: "deny",
      });
      gate.push({ type: "status", text: "Denied. That command is blocked by Brain access." });
      return Promise.resolve("deny");
    }
    gate.remember({
      id: key,
      role: "approval",
      text: card.text,
      createdAt: new Date().toISOString(),
      parentId: gate.parentId,
      attachments: [],
      reactions: [],
      approvalState: "pending",
    });
    gate.push({ type: "approval", id: key, text: card.text });
    return new Promise((resolve) => {
      approvals.set(key, resolve);
      gate.signal.addEventListener("abort", () => {
        if (!approvals.has(key)) return;
        approvals.delete(key);
        resolve("deny");
      }, { once: true });
    });
  };

  const waitClarify = (gate: ApprovalGate, card: { id: string; questions: ClarifyQuestion[] }): Promise<Record<string, string>> => {
    const questions = card.questions.length ? card.questions : [{ qid: "q0", question: "Hermes has a question.", choices: [] }];
    const prompt = questions.map((item) => item.question).join("\n");
    const key = `${gate.slug}:${gate.requestId}:${card.id}`;
    gate.remember({
      id: key,
      role: "assistant",
      text: prompt,
      createdAt: new Date().toISOString(),
      parentId: gate.parentId,
      attachments: [],
      reactions: [],
      question: { prompt, options: questions.flatMap((item) => item.choices), picked: "" },
      clarify: { state: "pending", answer: "", questions },
    });
    gate.push({ type: "clarify", id: key, prompt, questions });
    return new Promise((resolve) => {
      clarifies.set(key, resolve);
      gate.signal.addEventListener("abort", () => {
        if (!clarifies.has(key)) return;
        clarifies.delete(key);
        resolve({});
      }, { once: true });
    });
  };

  const externalApproval = async (card: { id: string; text: string }): Promise<"once" | "deny"> => {
    const review = reviewDecision(settings.autoReview, { name: card.text, action: "", input: card.text });
    const verdict = accessDecision(accessLevel(), card.text, review);
    if (verdict === "once") return "once";
    if (verdict === "deny") return "deny";
    const allowed = await askApproval("Approval", card.text);
    return allowed ? "once" : "deny";
  };

  const gatewayTurn = async (input: {
    profile: string;
    sessionSlug: string;
    text: string;
    history?: string;
    /** Turns since this session last answered. See runGatewayTurn. */
    missed?: string;
    /** False for planner calls: a new session each time, never saved over the chat's own. */
    persist?: boolean;
    provider?: string | null;
    signal?: AbortSignal;
    timeoutMs?: number;
    onEvent: (event: ChatEvent) => void;
    onUsage?: (payload: Record<string, unknown>) => void;
    gate?: ApprovalGate;
  }) => {
    const provider = input.provider ?? null;
    const key = `${input.sessionSlug}:${provider || "default"}`;
    const persist = input.persist !== false;
    try {
      const result = await runGatewayTurn({
        profile: input.profile,
        text: input.text,
        history: input.history,
        missed: input.missed,
        sessionId: persist ? readGatewaySession(options.dataDir, key) : null,
        provider,
        runner: runner(),
        connect: options.connect,
        signal: input.signal,
        timeoutMs: input.timeoutMs,
        onEvent: input.onEvent,
        onUsage: input.onUsage,
        onApproval: (card) => input.gate ? waitApproval(input.gate, card) : externalApproval(card),
        onClarify: (card) => input.gate ? waitClarify(input.gate, card) : Promise.resolve({}),
      });
      if (persist && result.sessionId) writeGatewaySession(options.dataDir, key, result.sessionId);
      return result;
    } catch (error) {
      if (persist && error instanceof Error && gatewaySessionDropped(error)) writeGatewaySession(options.dataDir, key, null);
      throw error;
    }
  };

  const askApproval = async (title: string, detail: string): Promise<boolean> => {
    const key = `${ORCHESTRATOR_ID}:${randomUUID()}:approve`;
    const stored = loadMessages(options.dataDir, ORCHESTRATOR_ID);
    stored.push({
      id: key,
      role: "approval",
      text: `${title}. ${summarizeInput(detail)}`,
      createdAt: new Date().toISOString(),
      parentId: null,
      attachments: [],
      reactions: [],
      approvalState: "pending",
    });
    saveMessages(options.dataDir, ORCHESTRATOR_ID, stored);
    options.onExternalApproval?.({ id: key, title, detail: summarizeInput(detail) });
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 180_000);
      approvals.set(key, (choice) => {
        clearTimeout(timer);
        resolve(choice === "once");
      });
    });
  };

  const linkAbort = (outer: AbortSignal, inner?: AbortSignal): AbortSignal => {
    if (!inner || inner === outer) return outer;
    if (outer.aborted || inner.aborted) {
      const stopped = new AbortController();
      stopped.abort();
      return stopped.signal;
    }
    const both = new AbortController();
    const stop = () => both.abort();
    outer.addEventListener("abort", stop);
    inner.addEventListener("abort", stop);
    return both.signal;
  };

  const runTool = async (step: PlanStep, signal: AbortSignal, gate?: ApprovalGate, slug?: string): Promise<string> => {
    if (step.toolId === "t3" && !options.t3) return T3_ONLY_ON_ELEVATION;
    const tool = capabilityList(slug).find((item) => item.id === step.toolId);
    if (!tool || !tool.enabled || !tool.runnable) return "That tool is turned off.";
    if (tool.invoke === "webview") {
      const place = isDashboardTool(tool.id)
        ? "Settings, in Dashboards. Pin it there to keep it on the side rail"
        : "the side rail";
      return `${tool.name} opens in ${place}. Sign in there. Elevate OS does not call an API for it.`;
    }
    if (tool.invoke === "ollama") {
      const listed = await ollamaModels();
      const name = listed.models[0]?.name;
      if (!name) return "Ollama is not running on this computer.";
      const reply = await ollamaChat(name, step.input, 4000);
      return reply.text;
    }
    if (tool.invoke === "hermes") {
      const profile = profileFor(tool.profile);
      if (!profile) return "Hermes is not available for that step.";
      const provider = tool.id === "nous" ? "nous" : null;
      const result = await gatewayTurn({
        profile,
        sessionSlug: profile,
        text: step.input,
        provider,
        signal,
        timeoutMs: 90_000,
        onEvent: () => undefined,
        gate,
      });
      return result.text;
    }
    if (tool.invoke === "t3") {
      const say = (text: string) => {
        const clean = redact(text).trim();
        if (!clean || !gate) return;
        gate.remember({
          id: randomUUID(),
          role: "status",
          text: clean,
          createdAt: new Date().toISOString(),
          parentId: gate.parentId,
          attachments: [],
          reactions: [],
          notice: true,
        });
        gate.push({ type: "status", text: clean, notice: true });
      };
      try {
        return await options.t3!.run({
          request: step.input,
          task: step.input,
          access: accessLevel(),
          settings: cleanT3Settings(settings.t3),
          signal: linkAbort(signal, gate?.signal),
          requestId: gate?.requestId ?? step.id,
          stepId: step.id,
          chatId: gate?.slug ?? ORCHESTRATOR_ID,
          onProgress: say,
          onNote: say,
        });
      } catch (error) {
        if (!(error instanceof T3Fallback)) throw error;
        const line = redact(error.message);
        const next = capabilityList().find((item) => item.id === "claude" && item.enabled)
          ?? capabilityList().find((item) => item.id === "codex" && item.enabled);
        if (!next) return line;
        say(line);
        try {
          const rest = await runTool({ ...step, id: `${step.id}-fallback`, toolId: next.id, name: next.name }, signal, gate);
          return `${line}\n${rest}`;
        } catch (fallbackError) {
          const detail = fallbackError instanceof Error ? fallbackError.message : "That program is not installed.";
          return `${line}\n${detail}`;
        }
      }
    }
    if (tool.invoke === "cli") {
      const base = programBase(tool.command);
      if (base === "cursor-agent") {
        const key = (await options.readCursorKey?.())?.trim() || "";
        if (key) {
          const reply = await runCursorTurn({
            key,
            text: step.input,
            active: readCursorSession(options.dataDir),
            fetchImpl: options.cursorFetch,
            approveMerge: (prUrl) => askApproval("Merge pull request", prUrl),
            githubToken: () => options.readGithubToken?.() ?? Promise.resolve(""),
            onStarted: (watch) => {
              writeCursorSession(options.dataDir, { id: watch.agent.id, name: watch.agent.name, prUrl: watch.prUrl });
              options.onCursorStarted?.(watch);
            },
          });
          return reply.text;
        }
      }
      const share = base === "claude" || base === "codex" || base === "cursor-agent";
      const servers = share ? await (options.mcpServers?.() ?? Promise.resolve([])) : [];
      const model = base === "claude" ? (settings.claudeModel || DEFAULT_CLAUDE_MODEL) : "";
      return runCommand(tool.command, model, step.input, signal, servers, accessLevel());
    }
    if (tool.id === "imagine") {
      await options.ensureImagination?.().catch(() => undefined);
      const result = await runImagination({
        settings: cleanImagination(settings.imagination),
        action: step.action,
        input: step.input,
        signal,
        approved: true,
        prepareInputs: (names) => options.prepareImagination?.(names),
      });
      await Promise.resolve(options.settleImagination?.()).catch(() => undefined);
      return result;
    }
    if (connectorById(tool.id)) {
      const picked = accountFromInput(step.input);
      const resolved = options.resolveConnectorAccount
        ? await options.resolveConnectorAccount(tool.id, picked.account, slug)
        : tool.id;
      if (resolved.startsWith("ask:")) return resolved.slice(4);
      const secret = options.readConnectorSecret ? await options.readConnectorSecret(resolved) : "";
      const action = step.action === "ask" ? "search" : step.action;
      return callConnector({
        connectorId: tool.id,
        action,
        input: picked.text || step.input,
        token: secret,
        fetchImpl: options.fetchImpl,
        timezone: settings.timezone,
      });
    }
    if (tool.invoke === "http" || tool.invoke === "mcp") {
      const secret = options.readConnectorSecret ? await options.readConnectorSecret(tool.id) : "";
      if (tool.invoke === "mcp") {
        if (secret) return callRemoteMcp({ endpoint: tool.endpoint, token: secret, input: step.input, signal });
        if (tool.custom) return postTool(tool.endpoint, "mcp", step.input, signal);
        return "Connect that service in Settings, on the Connectors page.";
      }
      if (isXEndpoint(tool.endpoint)) {
        if (!secret) return "Connect X in Settings, on the Connectors page. Elevate OS does not use an xAI key.";
        return callX({ token: secret, input: step.input, signal });
      }
      return postTool(tool.endpoint, "http", step.input, signal);
    }
    return "That tool has no runner.";
  };

  const chatChoice = (slug: string): ModelChoice =>
    cleanModelChoice(settings.chatModels?.[slug]) ?? cleanModelChoice(settings.modelDefault) ?? DEFAULT_MODEL_CHOICE;

  const phoneConnected = (): boolean => options.phoneTools?.connected() ?? false;
  /** Chats that drafted a text a moment ago: the owner's "yes" goes back to the brain with the phone tools. */
  const textingChats = new TextingChats();

  /**
   * Elevate OS's phone tools for one Claude or Codex turn, only while the phone is connected (so ordinary
   * chats start no extra process). The bridge entry holds a command and arguments, never the token.
   */
  const brainMcp = (): { claudeConfig: string; codexArgs: string[] } | undefined => {
    if (!options.phoneTools || !phoneConnected()) return undefined;
    try {
      const launch = options.phoneTools.launch();
      const file = path.join(options.dataDir, "brain-mcp.json");
      writeFileSync(file, claudeBrainMcpConfig([], launch), { mode: 0o600 });
      return { claudeConfig: file, codexArgs: codexLocalMcpArgs(launch) };
    } catch {
      return undefined;
    }
  };

  /** Phone-tools state for the chat status line: connected now, and the chat's brain can use MCP. */
  const phoneToolsFor = (slug: string): PhoneToolsState => {
    // Auto picks a tool-capable brain for texting, and Hermes loads the tools for whatever model it runs.
    // Only a manual pick of a brain without MCP wiring (Grok Build, Ollama) loses them.
    const selection = chatChoice(slug);
    const brain = slug !== "mail" && selection.mode === "manual" ? selection.provider : null;
    return phoneToolsState({ connected: phoneConnected(), brain, brainName: brain ? choiceLabel(brain, "") : undefined });
  };

  const availability = (force = false): Promise<ModelAvailability> => modelCache.get(async () => {
    if (options.modelAvailability) return options.modelAvailability();
    const listed = await ollamaModels();
    return {
      claude: true,
      claudeModels: [settings.claudeModel || DEFAULT_CLAUDE_MODEL],
      chatgpt: true,
      chatgptModels: ["chatgpt"],
      grok: false,
      grokModels: [],
      nous: Boolean(profileFor("")),
      ollama: listed.installed,
      ollamaModels: listed.models.map((item) => item.name),
    };
  }, force);

  type BrainAnswer = { ok: true; text: string; model: string } | { ok: false; error: string; failure: BrainFailure };

  const fail = (brain: BrainId, reason: FailReason, error: string, extra: Partial<BrainFailure> = {}): BrainAnswer => {
    const failure: BrainFailure = { brain, reason, detail: error, ...extra };
    meter.noteFailure(failure);
    return { ok: false, error, failure };
  };

  const subscriptionFailure = (brain: "claude" | "chatgpt" | "grok", ran: { reason: string; raw: string }, error: string): BrainAnswer => {
    const reason: FailReason = ran.reason === "signed-out" ? "signed_out" : ran.reason === "limit" || ran.reason === "missing" || ran.reason === "offline" ? ran.reason : "failed";
    if (reason === "signed_out") return fail(brain, "signed_out", signInPrompt(brain), { signIn: true });
    if (reason !== "limit") return fail(brain, reason, error);
    const now = Date.now();
    let window: string | null = null;
    let resetsAt: number | null = null;
    if (brain === "claude") {
      const hit = limitedWindow(parseClaudeRateLimit(ran.raw, now));
      if (hit) ({ label: window, resetsAt } = hit);
    } else if (brain === "chatgpt") {
      const hit = limitedWindow(meter.get("chatgpt"));
      if (hit) ({ label: window, resetsAt } = hit);
    }
    return fail(brain, "limit", error, { window, resetsAt: resetsAt ?? parseResetHint(ran.raw, now) });
  };

  const classifyError = (brain: BrainId, error: string): BrainAnswer => {
    if (/usage limit|rate.?limit|quota|too many requests|\b429\b|plan limit|credits? (are )?(exhausted|used up)|insufficient credits/i.test(error)) {
      return fail(brain, "limit", error, { resetsAt: parseResetHint(error) });
    }
    const permissionDenial = /permission denied|not permitted|sandbox|blocked by|prompt timed out|approval required|workspace-write/i.test(error);
    if (!permissionDenial && /not (logged|signed) in|please (log|sign) in|authentication required|\b401\b|unauthori[sz]ed/i.test(error)) return fail(brain, "signed_out", error);
    if (/gateway is not running|not running on this computer|ECONNREFUSED|ENOTFOUND|offline|could not reach|timed? out/i.test(error)) return fail(brain, "offline", error);
    return fail(brain, "failed", error);
  };

  /**
   * One brain, one try. `fallback` is set when this brain is standing in for another: then only the
   * user's subscription or a free route may answer. There is no paid API-key fallback at all
   * (PAID_KEY_FALLBACK is false and has no setting); an API key answers only when the user picked
   * that brain with "Use my subscription" turned off.
   */
  const askBrain = async (
    brain: ModelProvider,
    model: string,
    prompt: string,
    signal: AbortSignal,
    slug: string,
    gate?: ApprovalGate,
    mode: { fallback?: boolean; purpose?: "answer" | "plan" | "summary"; sessionSlug?: string } = {},
  ): Promise<BrainAnswer> => {
    const sessionTarget = mode.sessionSlug || slug;
    if (signal.aborted) return { ok: false, error: "Stopped.", failure: { brain, reason: "stopped" } };
    const purpose = mode.purpose ?? "answer";
    const planning = purpose !== "answer";
    const stored = loadMessages(options.dataDir, slug);
    // Every call sees the chat so far. Planner and summary calls get a shorter recap: they never
    // resume a session, and without it "did you do that?" or "yes, send it" has nothing to refer to.
    const history = earlierTranscript(stored, planning ? PLANNER_HISTORY_BUDGET : HISTORY_CHAR_BUDGET);
    const withHistory = history ? `Earlier messages:\n${history}\n\n${prompt}` : prompt;
    // Hermes reads its own persona and memory. Every other brain gets this bot's, once per new session.
    const preamble = planning || brain === "nous" ? "" : botPreamble(slug, prompt);
    const fresh = preamble ? `${preamble}\n\n${withHistory}` : withHistory;
    // A resumed CLI session only knows the turns this brain answered. Hand it what other models said since.
    // The phone tools for this turn. sendSms waits up to 5 minutes for the owner's tap on the phone,
    // so a turn that has them may run past the usual 2-minute CLI limit.
    const turnMcp = planning || (brain !== "claude" && brain !== "chatgpt") ? undefined : brainMcp();
    const missed = planning || (brain !== "claude" && brain !== "chatgpt" && brain !== "grok")
      ? ""
      : missedTranscript(stored, [answerRoute(brain, "subscription"), answerRoute(brain, "api")]);
    const cliEnv = mode.fallback ? subscriptionOnlyEnv(env) : undefined;
    // Halo advisor runs use purpose "summary" so they do not resume a chat session, but they still
    // stream reply text. Planner and other summary calls stay silent.
    const haloStreaming = slug === "__elevation-halo__";
    const onText = planning && !haloStreaming ? undefined : (text: string) => deltas.get(slug)?.(text);
    const stopped = (): BrainAnswer => ({ ok: false, error: "Stopped.", failure: { brain, reason: "stopped" } });
    if (brain === "claude") {
      const requested = (model || settings.claudeModel || "").trim();
      const preferred = claudeModelForCli(requested, readResolvedClaudeModels(options.dataDir)) || DEFAULT_CLAUDE_MODEL;
      const sessionKey = planning ? `${sessionTarget}:claude:plan` : `${sessionTarget}:claude`;
      if (settings.useClaudeSubscription !== false) {
        if (!planning && settings.keepClaudeWarm === true && !phoneConnected()) {
          const saved = readSubscriptionSession(options.dataDir, sessionKey);
          const warm = await claudeWarm.run({
            slug: sessionTarget,
            model: preferred,
            access: accessLevel(),
            prompt: saved ? subscriptionInput(prompt, "", true, missed) : fresh,
            sessionId: saved,
            signal,
            env: cliEnv,
            extraDirs: extraReadRoots(env),
            onText,
          });
          if (signal.aborted) return stopped();
          if (warm.ok) {
            if (warm.sessionId) writeSubscriptionSession(options.dataDir, sessionKey, warm.sessionId);
            return { ok: true, text: warm.text, model: answerRoute("claude", "subscription") };
          }
        }
        const ran = await runSubscriptionTurn({
          provider: "claude",
          command: "claude",
          model: preferred,
          prompt,
          history,
          missed,
          preamble,
          sessionId: planning ? null : readSubscriptionSession(options.dataDir, sessionKey),
          signal,
          run: options.runCli ?? spawnCli,
          forgetSession: planning ? undefined : () => writeSubscriptionSession(options.dataDir, sessionKey, null),
          env: cliEnv,
          access: accessLevel(),
          extraDirs: extraReadRoots(env),
          onActivity: (text) => activities.get(slug)?.(text),
          onThinking: (text) => thinkings.get(slug)?.(text),
          onText,
          dataDir: options.dataDir,
          persist: !planning,
          mcp: turnMcp,
          ...(turnMcp ? { timeoutMs: PHONE_TURN_TIMEOUT_MS } : {}),
        });
        meter.observe(parseClaudeRateLimit(ran.raw));
        if (signal.aborted) return stopped();
        if (ran.ok) {
          if (!planning && ran.sessionId) writeSubscriptionSession(options.dataDir, sessionKey, ran.sessionId);
          return { ok: true, text: ran.text, model: answerRoute("claude", "subscription") };
        }
        const notice = ran.reason === "failed" ? "Claude Code did not answer." : subscriptionNotice("claude", ran.reason);
        return subscriptionFailure("claude", ran, notice);
      }
      if (mode.fallback) return fail("claude", "signed_out", "Use my Claude subscription is off, and fallback never uses a paid API key.");
      const key = (await options.readKey?.())?.trim() || "";
      if (!key) return fail("claude", "signed_out", "No Anthropic key is saved.");
      const reply = await claudeWithFallbackModel({ key, preferred, prompt: fresh, fetchImpl: options.fetchImpl });
      return reply.ok
        ? { ok: true, text: reply.text, model: answerRoute("claude", "api") }
        : classifyError("claude", reply.error);
    }
    if (brain === "chatgpt") {
      const preferred = model || "chatgpt";
      const sessionKey = planning ? `${sessionTarget}:chatgpt:plan` : `${sessionTarget}:chatgpt`;
      if (settings.useChatgptSubscription !== false) {
        const ran = await runSubscriptionTurn({
          provider: "chatgpt",
          command: "codex",
          model: preferred,
          prompt,
          history,
          missed,
          preamble,
          sessionId: planning ? null : readSubscriptionSession(options.dataDir, sessionKey),
          signal,
          run: options.runCli ?? spawnCli,
          forgetSession: planning ? undefined : () => writeSubscriptionSession(options.dataDir, sessionKey, null),
          env: cliEnv,
          access: accessLevel(),
          extraDirs: extraReadRoots(env),
          onActivity: (text) => activities.get(slug)?.(text),
          onThinking: (text) => thinkings.get(slug)?.(text),
          onText,
          persist: !planning,
          mcp: turnMcp,
          ...(turnMcp ? { timeoutMs: PHONE_TURN_TIMEOUT_MS } : {}),
        });
        meter.afterCodexTurn();
        if (signal.aborted) return stopped();
        if (ran.ok) {
          if (!planning && ran.sessionId) writeSubscriptionSession(options.dataDir, sessionKey, ran.sessionId);
          return { ok: true, text: ran.text, model: answerRoute("chatgpt", "subscription") };
        }
        const notice = ran.reason === "failed" ? "Codex did not answer." : subscriptionNotice("chatgpt", ran.reason);
        return subscriptionFailure("chatgpt", ran, notice);
      }
      if (mode.fallback) return fail("chatgpt", "signed_out", "Use my ChatGPT subscription is off, and fallback never uses a paid API key.");
      const key = (await options.readOpenAIKey?.())?.trim() || "";
      if (!key) return fail("chatgpt", "signed_out", "No OpenAI key is saved.");
      const reply = await openaiChat({ key, model: preferred, prompt: fresh, fetchImpl: options.fetchImpl });
      return reply.ok
        ? { ok: true, text: reply.text, model: answerRoute("chatgpt", "api") }
        : classifyError("chatgpt", reply.error);
    }
    if (brain === "grok") {
      const preferred = model || "grok";
      const sessionKey = planning ? `${sessionTarget}:grok:plan` : `${sessionTarget}:grok`;
      if (settings.useGrokSubscription === false) {
        return fail("grok", "signed_out", "Use my Grok subscription is off. Grok Build is how Grok answers.");
      }
      const ran = await runSubscriptionTurn({
        provider: "grok",
        command: "grok",
        model: preferred,
        prompt,
        history,
        missed,
        preamble,
        sessionId: planning ? null : readSubscriptionSession(options.dataDir, sessionKey),
        signal,
        run: options.runCli ?? spawnCli,
        forgetSession: planning ? undefined : () => writeSubscriptionSession(options.dataDir, sessionKey, null),
        env: cliEnv,
        access: accessLevel(),
        extraDirs: extraReadRoots(env),
        onText,
        onActivity: (text) => activities.get(slug)?.(text),
        persist: !planning,
      });
      if (signal.aborted) return stopped();
      if (ran.ok) {
        if (!planning && ran.sessionId) writeSubscriptionSession(options.dataDir, sessionKey, ran.sessionId);
        return { ok: true, text: ran.text, model: answerRoute("grok", "subscription") };
      }
      if (ran.reason === "missing") return subscriptionFailure("grok", ran, "Grok Build is not installed.");
      if (ran.reason === "signed-out") return subscriptionFailure("grok", ran, "Grok Build is not signed in.");
      if (ran.reason === "limit") return subscriptionFailure("grok", ran, "Grok Build hit its plan limit.");
      if (ran.reason === "offline") return subscriptionFailure("grok", ran, "Grok Build could not reach xAI.");
      return subscriptionFailure("grok", ran, "Grok Build did not answer.");
    }
    if (brain === "nous") {
      const profile = profileFor("");
      if (!profile) return fail("nous", "missing", "Hermes has no profile on this computer.");
      try {
        const reply = await gatewayTurn({
          profile,
          sessionSlug: sessionTarget,
          // A resumed Hermes session holds its own turns. It gets the recap only when it starts, and
          // afterwards only what another brain answered since (before, the whole recap was re-sent
          // into the same session on every message).
          text: `${prompt}\n\n${hermesAccessHint(accessLevel())}`,
          history,
          missed: planning ? "" : contextSinceOwnReply(stored, (label) => label === answerRoute("nous", "api")),
          persist: !planning,
          provider: "nous",
          signal,
          timeoutMs: 90_000,
          onEvent: (event) => {
            if (event.type === "status" && event.fallback) notices.get(slug)?.(event.text, { fallback: true });
            if (event.type === "activity") activities.get(slug)?.(event.text);
            if (event.type === "delta" && onText) onText(event.text);
          },
          onUsage: (payload) => meter.observe(parseHermesPlanGauge(payload, "nous")),
          gate,
        });
        return { ok: true, text: reply.text, model: answerRoute("nous", "api") };
      } catch (error) {
        if (signal.aborted) return stopped();
        return classifyError("nous", error instanceof Error ? error.message : "Hermes did not answer.");
      }
    }
    const listed = await ollamaModels();
    const name = model && listed.models.some((item) => item.name === model) ? model : listed.models[0]?.name;
    if (!name) return fail("ollama", "offline", "Ollama is not running on this computer.");
    const reply = await ollamaChat(name, `${fresh}\n\n${hermesAccessHint(accessLevel())}`, 8000);
    if (signal.aborted) return stopped();
    return reply.ok ? { ok: true, text: reply.text, model: answerRoute("ollama", "api") } : classifyError("ollama", reply.text);
  };

  /** Which brains may stand in for another: only subscriptions and free options, never a paid key. */
  const fallbackEligible = (availability: ModelAvailability) => (brain: BrainId): boolean => {
    if (brain === "claude") return settings.useClaudeSubscription !== false && (availability.claudeCli ?? availability.claude);
    if (brain === "chatgpt") return settings.useChatgptSubscription !== false && (availability.codexCli ?? availability.chatgpt);
    if (brain === "grok") return settings.useGrokSubscription !== false && availability.grok;
    if (brain === "nous") return availability.nous;
    return availability.ollama && availability.ollamaModels.length > 0;
  };

  const lastBrain = new Map<string, BrainId>();

  /** Ask `primary`, then the user's fallback order, with a note in the chat at each switch. */
  const askWithFallback = async (
    primary: BrainId,
    model: string,
    prompt: string,
    signal: AbortSignal,
    slug: string,
    gate?: ApprovalGate,
    purpose: "answer" | "plan" | "summary" = "answer",
    sessionSlug?: string,
  ): Promise<{ ok: true; text: string; model: string; brain: BrainId } | { ok: false; error: string; failures: BrainFailure[] }> => {
    const fallback = cleanFallback(settings.fallback);
    const known = await availability();
    const { chain, skipped } = fallbackChain(primary, fallback, fallbackEligible(known), cooldowns);
    const zone = settings.timezone;
    if (skipped.length && chain[0] && chain[0] !== primary) {
      const first = skipped.find((item) => item.brain === primary) ?? skipped[0];
      notices.get(slug)?.(skippedNote(first, chain[0], Date.now(), zone), { fallback: true });
    }
    let lastError = "";
    const result = await runWithFallback({
      chain,
      cooldowns,
      signal,
      attempt: async (brain) => {
        const reply = await askBrain(brain, brain === primary ? model : "", prompt, signal, slug, gate, { fallback: brain !== primary, purpose, sessionSlug });
        if (reply.ok) return { ok: true, value: reply };
        lastError = reply.error;
        return { ok: false, failure: reply.failure };
      },
      onSwitch: (failure, next) => notices.get(slug)?.(fallbackNote(failure, next, Date.now(), zone), { fallback: true }),
    });
    if (result.ok) {
      lastBrain.set(slug, result.brain);
      return { ...result.value, brain: result.brain };
    }
    const last = result.failures.at(-1);
    if (last?.signIn) return { ok: false, error: signInPrompt(last.brain), failures: result.failures };
    if (last && shouldAdvance(last.reason) && fallback.enabled) {
      notices.get(slug)?.(fallbackNote(last, null, Date.now(), zone), { fallback: true });
    }
    return { ok: false, error: lastError || "That model could not answer. Try again.", failures: result.failures };
  };

  const meterBrain = (slug: string): BrainId => {
    const selection = chatChoice(slug);
    if (slug !== "mail" && selection.mode === "manual") return selection.provider;
    if (slug !== ORCHESTRATOR_ID && !groupChat(slug)) {
      try {
        const provider = readModelConfig(requireProfile(slug)).provider;
        const brain = brainForHermesProvider(provider);
        if (brain) return brain;
      } catch {
        /* not a profile */
      }
    }
    return lastBrain.get(slug) ?? (settings.brain && ["claude", "chatgpt", "grok", "nous", "ollama"].includes(settings.brain) ? settings.brain : "claude");
  };

  let fallbackSync: { at: string; rows: FallbackSyncRow[]; error?: string } | null = null;

  const syncFallbackConfig = async (): Promise<{ at: string; rows: FallbackSyncRow[]; error?: string }> => {
    try {
      const local = await ollamaModels().catch(() => ({ installed: false, models: [] as { name: string }[] }));
      const rows = syncHermesFallback({
        hermesHome: settings.hermesHome,
        fallback: cleanFallback(settings.fallback),
        claudeModel: settings.claudeModel || DEFAULT_CLAUDE_MODEL,
        ollamaModel: local.installed ? local.models[0]?.name ?? null : null,
      });
      // Hermes loads mcp_servers when its gateway starts; a running gateway picks the entry up at its next start.
      syncHermesMcp({ hermesHome: settings.hermesHome, launch: options.phoneTools ? options.phoneTools.launch() : null });
      fallbackSync = { at: new Date().toISOString(), rows };
    } catch (error) {
      fallbackSync = { at: new Date().toISOString(), rows: [], error: error instanceof Error ? error.message : "Hermes fallback was not updated." };
    }
    return fallbackSync;
  };

  const collectBots = (): BotSummary[] => {
    const home = settings.hermesHome;
    const profiles = existsSync(home) ? listProfileLocations(home).filter((profile) => profile.slug !== ORCHESTRATOR_ID) : [];
    const mine = orchestratorSummary();
    return [mine, ...profiles.map((profile) => {
      const meta = readProfileMeta(profile.directory);
      const model = readModelConfig(profile.directory);
      const messages = loadMessages(options.dataDir, profile.slug);
      const preview = lastPreview(messages);
      const cursor = settings.readAt[profile.slug] ?? "";
      const unread = messages.filter((message) => message.role === "assistant" && message.createdAt > cursor).length;
      const section = settings.sections.find((item) => item.profiles.includes(profile.slug));
      return {
        slug: profile.slug,
        displayName: displayName(profile.slug),
        title: settings.bots[profile.slug]?.title || meta.title || "",
        description: meta.description,
        avatar: settings.bots[profile.slug]?.avatar || profile.slug.slice(0, 1).toUpperCase(),
        protected: isProtectedProfile(profile.slug),
        pinned: settings.pinned.includes(profile.slug),
        hidden: settings.hidden.includes(profile.slug),
        sectionId: section?.id ?? null,
        preview: preview.text,
        previewAt: preview.at,
        unread,
        model: model.model,
        provider: model.provider,
        directory: profile.directory,
        color: botColor(profile.slug, settings.bots[profile.slug]?.color),
      };
    })];
  };

  return {
    getSettings: () => settings,
    /** Backup sync: looks a bot lacks here (name, title, picture, colour). Never replaces one that is set. */
    applySyncedBotMeta(fills: Record<string, SyncBotMeta>): void {
      const missing = fillMissingBotMeta(settings.bots, fills);
      const patch: Record<string, BotAppearance> = {};
      for (const [slug, fill] of Object.entries(missing)) patch[slug] = fill as BotAppearance;
      if (Object.keys(patch).length) persist(patchSettings(settings, { bots: patch }));
    },
    updateSettings(patch: Partial<DeskSettings>, options: { allowPaths?: boolean } = {}) {
      const next = persist(patchSettings(settings, patch, options));
      claudeWarm.killAll();
      const touchesFallback = patch.fallback !== undefined || patch.useClaudeSubscription !== undefined
        || patch.useChatgptSubscription !== undefined || patch.useGrokSubscription !== undefined;
      if (touchesFallback) void syncFallbackConfig();
      return next;
    },
    /** The brain a chat's meter follows, and that brain's latest usage reading. */
    async usageMeter(slug: string, refresh = false): Promise<{ brain: BrainId; snapshot: MeterSnapshot; cooldownUntil: number | null }> {
      const brain = meterBrain(slug);
      const read = refresh ? await meter.refresh(brain) : meter.get(brain);
      // Each brain shows only its own reading; anything else becomes an honest "no usage data".
      const snapshot = read.brain === brain ? read : unknownMeter(brain, "No usage data for this brain yet.");
      const cooling = cooldowns.active(brain);
      return { brain, snapshot, cooldownUntil: cooling?.resetsAt ?? null };
    },
    usageMeters(): MeterSnapshot[] {
      return meter.all();
    },
    fallbackStatus() {
      return { settings: cleanFallback(settings.fallback), cooldowns: cooldowns.snapshot(), lastSync: fallbackSync };
    },
    syncFallbackConfig,
    /** Only the Elevate OS MCP entry in each Hermes profile (the headless node uses this; fallback_providers stays alone). */
    syncPhoneMcp: (): HermesMcpRow[] => syncHermesMcp({ hermesHome: settings.hermesHome, launch: options.phoneTools ? options.phoneTools.launch() : null }),
    /** Whether the phone's text tools can reach this chat's brain right now (for the chat status line). */
    phoneTools: (slug: string): PhoneToolsState => phoneToolsFor(slug),
    chatModel(slug: string): ModelChoice {
      return chatChoice(slug);
    },
    setChatModel(slug: string, choice: unknown): ModelChoice {
      const clean = cleanModelChoice(choice);
      if (!clean) throw new Error("That model is not valid.");
      persist(patchSettings(settings, { chatModels: { [slug]: clean } }));
      return clean;
    },
    async modelCatalog(): Promise<ModelGroupView[]> {
      return modelGroups(await availability());
    },
    invalidateModelCache() {
      modelCache.invalidate();
    },
    /** One-shot local advisor turn for Elevation Halo (no chat history, subscription-only). */
    async runHaloAdvisor(input: {
      brain: BrainId;
      prompt: string;
      onDelta?: (text: string) => void;
      onThinking?: (text: string) => void;
      onStep?: (text: string) => void;
    }): Promise<{ ok: true; text: string; provider: string } | { ok: false; message: string }> {
      const controller = new AbortController();
      const haloSlug = "__elevation-halo__";
      const priorDelta = deltas.get(haloSlug);
      const priorActivity = activities.get(haloSlug);
      const priorThinking = thinkings.get(haloSlug);
      if (input.onDelta) deltas.set(haloSlug, input.onDelta);
      if (input.onStep) activities.set(haloSlug, input.onStep);
      if (input.onThinking) thinkings.set(haloSlug, input.onThinking);
      try {
        const asking = input.brain === "chatgpt" ? "Asking Codex" : input.brain === "ollama" ? "Asking Ollama" : "Asking Claude Code";
        input.onStep?.(asking);
        const result = await askWithFallback(
          input.brain,
          "",
          input.prompt,
          controller.signal,
          haloSlug,
          undefined,
          "summary",
          haloSlug,
        );
        if (result.ok) return { ok: true, text: result.text, provider: result.model || result.brain };
        return { ok: false, message: result.error };
      } finally {
        if (input.onDelta) {
          if (priorDelta) deltas.set(haloSlug, priorDelta);
          else deltas.delete(haloSlug);
        }
        if (input.onStep) {
          if (priorActivity) activities.set(haloSlug, priorActivity);
          else activities.delete(haloSlug);
        }
        if (input.onThinking) {
          if (priorThinking) thinkings.set(haloSlug, priorThinking);
          else thinkings.delete(haloSlug);
        }
      }
    },
    /** Slug check, profile on disk, not hidden. Does not read chat files. */
    botVisible(slug: string): { slug: string; protected: boolean } | null {
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug)) return null;
      if (slug === ORCHESTRATOR_ID) return { slug, protected: false };
      if (settings.hidden.includes(slug)) return null;
      if (!profileDirectory(settings.hermesHome, slug)) return null;
      return { slug, protected: isProtectedProfile(slug) };
    },
    listBots(): BotSummary[] {
      const revision = messagesRevision();
      const profiles = profilesStamp();
      const now = Date.now();
      if (
        botListCache
        && now - botListCache.at < 2_000
        && botListCache.revision === revision
        && botListCache.settings === settings
        && botListCache.profiles === profiles
      ) {
        return botListCache.bots.map((bot) => ({ ...bot }));
      }
      const bots = collectBots();
      botListCache = { at: now, revision, settings, profiles, bots };
      return bots.map((bot) => ({ ...bot }));
    },
    async createBot(input: NewBotInput, extra: { rules?: string[]; fromChat?: boolean } = {}) {
      const slug = input.slug.trim().toLowerCase();
      if (!/^[a-z][a-z0-9_-]{0,31}$/.test(slug)) {
        throw new Error("Use a short lowercase name, such as front-desk.");
      }
      assertWritableProfile(slug);
      if (slug === ORCHESTRATOR_ID) throw new Error("my-bot is Elevate OS itself. Choose another name.");
      if (profileDirectory(settings.hermesHome, slug)) {
        throw new Error("That profile already exists. Elevate OS will not overwrite it.");
      }
      const args = ["profile", "create", slug, "--no-alias"];
      const description = input.description.trim().slice(0, 240);
      if (description) args.splice(3, 0, "--description", description);
      const created = await runner().run(args, 30000);
      if (created.code !== 0 && !/already exists/i.test(`${created.stdout}\n${created.stderr}`)) {
        throw new Error(redact(created.stderr || created.stdout) || "Hermes did not create the profile.");
      }
      const directory = profileDirectory(settings.hermesHome, slug);
      if (!directory) throw new Error("Hermes finished without a profile directory. Nothing was invented in its place.");
      const soulFile = path.join(directory, "SOUL.md");
      const existing = existsSync(soulFile) ? readFileSync(soulFile, "utf8") : "";
      if (!existing.trim() || existing.startsWith(DEFAULT_SOUL)) {
        const persona = botPersona({
          displayName: input.displayName,
          title: input.title,
          description,
          rules: extra.rules,
          fillDescription: !extra.fromChat,
        });
        saveProfileFile(directory, slug, "SOUL.md", persona, "persona");
      }
      // The same defaults for the form and the chat: rail entry, notifications, Private, model, unread.
      persist(applyBotDefaults(settings, slug, { displayName: input.displayName, title: input.title, avatar: input.avatar }));
      // Startup writes the brain fallback chain into every profile; a new one gets it now, not at the next restart.
      void syncFallbackConfig();
      return slug;
    },
    /** "Create a new bot named …" from the Elevate OS chat. Creates it right away; never overwrites. */
    async createBotFromRequest(request: BotRequest): Promise<{ slug: string; displayName: string; text: string }> {
      const everything = [request.displayName, request.title, request.description, ...request.rules, ...request.skills.flatMap((skill) => [skill.name, skill.instructions])].join("\n");
      if (holdsSecret(everything)) {
        throw new Error("That request has something that looks like a key, token, or password. Nothing was created. Save secrets in the vault, then ask again without them.");
      }
      const sameName = profileDirectory(settings.hermesHome, request.slug) ? null : this.listBots().find((bot) => bot.displayName.trim().toLowerCase() === request.displayName.trim().toLowerCase());
      if (sameName) {
        throw new Error(`I did not create it: you already have a bot named ${sameName.displayName} (profile id ${sameName.slug}). Nothing was changed. Try again with the name ${request.displayName} 2.`);
      }
      const taken = (candidate: string) => candidate === ORCHESTRATOR_ID || isProtectedProfile(candidate) || Boolean(profileDirectory(settings.hermesHome, candidate));
      if (taken(request.slug)) {
        const free = nextFreeSlug(request.slug, taken);
        const why = isProtectedProfile(request.slug)
          ? "mail is the read-only mail profile, and Elevate OS never changes it"
          : request.slug === ORCHESTRATOR_ID
            ? "my-bot is Elevate OS itself"
            : `a bot with the profile id ${request.slug} already exists`;
        const hint = free ? ` Try again with the name ${request.displayName} ${free.slice(request.slug.length + 1) || "2"} (profile id ${free}).` : " Choose a different name.";
        throw new Error(`I did not create it: ${why}. Nothing was changed.${hint}`);
      }
      const slug = await this.createBot(
        { slug: request.slug, displayName: request.displayName, title: request.title, description: request.description, avatar: "" },
        { rules: request.rules, fromChat: true },
      );
      const directory = requireProfile(slug);
      const made: Array<{ name: string; folder: string; steps: boolean }> = [];
      const failed: string[] = [];
      for (const skill of request.skills) {
        let folder = skill.folder;
        for (let n = 2; existsSync(path.join(directory, "skills", folder)) && n < 20; n += 1) folder = `${skill.folder}-${n}`;
        const description = (skill.instructions.split(/\n/)[0] || skill.name).trim().slice(0, 1000);
        const content = `---\nname: ${JSON.stringify(folder)}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${skill.name}\n\n${skill.instructions ? `${skill.instructions.trim()}\n` : ""}`;
        try {
          if (!validateSkillMarkdown(content).ok) throw new Error("invalid");
          if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(folder)) throw new Error("folder");
          // A brand-new file: no stub first, so the Skills tab shows no empty "previous version".
          mkdirSync(path.join(directory, "skills", folder), { recursive: true });
          saveProfileFile(directory, slug, path.join("skills", folder, "SKILL.md"), content, "skill");
          made.push({ name: skill.name, folder, steps: Boolean(skill.instructions) });
        } catch {
          failed.push(skill.name);
        }
      }
      const lines = [`Created ${request.displayName}${request.title ? `, ${request.title}` : ""} (profile id ${slug}). It is on the side rail with your other bots.`];
      if (request.description) lines.push("", `Job: ${request.description}`);
      lines.push("", request.rules.length ? `Rules (${request.rules.length}), written into its persona:` : "Rules: none given. It has the standard Elevate OS persona lines only.");
      for (const rule of request.rules) lines.push(`- ${rule}`);
      lines.push("", made.length ? `Skills (${made.length}):` : "Skills: none given.");
      for (const skill of made) lines.push(`- ${skill.name} (skills/${skill.folder})${skill.steps ? "" : ". No steps were given, so it holds only the name."}`);
      if (failed.length) lines.push("", `Not created: ${failed.join(", ")}. Add ${failed.length === 1 ? "it" : "them"} from the bot's Skills tab.`);
      lines.push("", "Settings match your other bots: notifications on, Private off, Speak replies follows Settings, model follows Settings, Models, Default, and the brain fallback order from Settings, Tools.");
      return { slug, displayName: request.displayName, text: lines.join("\n") };
    },
    groups() {
      return listGroups(options.dataDir);
    },
    addGroup(name: string, members: string[]) {
      const unique = [...new Set(members.map((slug) => slug.trim()))];
      if (!unique.length) throw new Error("Choose at least one bot.");
      for (const slug of unique) {
        if (slug !== ORCHESTRATOR_ID) requireProfile(slug);
      }
      return createGroup(options.dataDir, name, unique);
    },
    deleteGroup(id: string) {
      removeGroup(options.dataDir, id);
    },
    exportTemplate(slug: string) {
      const directory = requireProfile(slug);
      const meta = readProfileMeta(directory);
      const model = readModelConfig(directory);
      const choice = cleanModelChoice(settings.chatModels?.[slug]);
      const appearance = settings.bots[slug];
      const soulFile = path.join(directory, "SOUL.md");
      const soul = existsSync(soulFile) ? readFileSync(soulFile, "utf8") : "";
      return templateDocument({
        displayName: appearance?.displayName || displayName(slug),
        title: appearance?.title || meta.title,
        description: meta.description,
        avatar: appearance?.avatar || slug.slice(0, 1).toUpperCase(),
        soul,
        provider: choice?.provider || model.provider || "",
        model: choice?.model || model.model || "",
      });
    },
    async importTemplate(raw: string) {
      const template = parseTemplate(raw);
      const base = template.displayName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
      const stem = (/^[a-z]/.test(base) ? base : `bot${base ? `-${base}` : ""}`).slice(0, 24);
      let slug = stem;
      let n = 2;
      while (profileDirectory(settings.hermesHome, slug)) {
        slug = `${stem}-${n}`.slice(0, 32);
        n += 1;
        if (n > 20) throw new Error("Choose a different name. The imported names are already in use.");
      }
      await this.createBot({
        slug,
        displayName: template.displayName,
        title: template.title,
        description: template.description,
        avatar: template.avatar,
      });
      const directory = requireProfile(slug);
      if (template.soul.trim()) saveProfileFile(directory, slug, "SOUL.md", template.soul, "persona");
      if (template.provider) {
        const choice: ModelChoice = { mode: "manual", provider: template.provider, model: template.model };
        persist(patchSettings(settings, { chatModels: { [slug]: choice } }));
      }
      return slug;
    },
    setAppearance(slug: string, appearance: { displayName?: string; title?: string; avatar?: string; notifications?: boolean; connectorAccounts?: string[]; color?: string | null }) {
      if (slug !== ORCHESTRATOR_ID) requireProfile(slug);
      const current = { ...settings.bots[slug] };
      if (appearance.displayName !== undefined) {
        const name = cleanDisplayName(appearance.displayName);
        if (!name) throw new Error("Use a short display name.");
        current.displayName = name;
      }
      if (appearance.title !== undefined) {
        const title = cleanTitle(appearance.title);
        if (title === null) throw new Error("Use a shorter title.");
        current.title = title;
      }
      if (appearance.avatar !== undefined) {
        if (!avatarAllowed(appearance.avatar)) throw new Error(avatarRejection(appearance.avatar) ?? "That avatar cannot be saved.");
        current.avatar = appearance.avatar;
      }
      if (typeof appearance.notifications === "boolean") current.notifications = appearance.notifications;
      // null travels through patchSettings, whose merge then drops the stored colour.
      if (appearance.color === null) current.color = null;
      else if (appearance.color !== undefined) {
        const color = cleanBotColor(appearance.color);
        if (!color) throw new Error("Use a colour like #3DA5FF.");
        current.color = color;
      }
      if (Array.isArray(appearance.connectorAccounts)) {
        current.connectorAccounts = appearance.connectorAccounts.filter((id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id)).slice(0, 48);
      }
      persist(patchSettings(settings, { bots: { ...settings.bots, [slug]: current } }));
    },
    async setDescription(slug: string, description: string) {
      assertWritableProfile(slug);
      requireProfile(slug);
      const text = description.trim().slice(0, 240);
      const result = await runner().run(["-p", slug, "profile", "describe", slug, "--text", text], 20000);
      if (result.code !== 0) throw new Error(redact(result.stderr || result.stdout) || "Hermes did not save the description.");
    },
    async setModel(slug: string, provider: "nous" | "openai-codex" | "ollama", model: string | null) {
      assertWritableProfile(slug);
      requireProfile(slug);
      assertProvider(provider);
      const setProvider = await runner().run(["-p", slug, "config", "set", "model.provider", provider], 20000);
      if (setProvider.code !== 0) {
        throw new Error(redact(setProvider.stderr || setProvider.stdout) || "Hermes did not change the provider.");
      }
      if (provider === "ollama") {
        const setBase = await runner().run(["-p", slug, "config", "set", "model.base_url", OLLAMA_BASE_URL], 20000);
        if (setBase.code !== 0) {
          throw new Error(redact(setBase.stderr || setBase.stdout) || "Hermes did not save the local Ollama address.");
        }
      }
      if (model && model.trim()) {
        const setModel = await runner().run(["-p", slug, "config", "set", "model.default", model.trim()], 20000);
        if (setModel.code !== 0) {
          throw new Error(redact(setModel.stderr || setModel.stdout) || "Hermes did not change the model.");
        }
      }
    },
    persona(slug: string) {
      if (slug === ORCHESTRATOR_ID) return Promise.resolve("");
      return withTimeout(readPersona(requireProfile(slug)), PERSONA_READ_MS, PERSONA_TIMEOUT);
    },
    savePersona(slug: string, content: string): SaveResult {
      const directory = requireProfile(slug);
      try {
        const saved = saveProfileFile(directory, slug, personaPath(), content, "persona");
        return { ok: true, errors: [], backups: saved.backups };
      } catch (error) {
        const errors = (error as { errors?: string[] }).errors ?? [error instanceof Error ? error.message : "Could not save."];
        return { ok: false, errors, backups: listBackups(directory, personaPath()) };
      }
    },
    computer(slug: string): ComputerConfig {
      if (slug === ORCHESTRATOR_ID) {
        return { mode: "laptop", backend: "local", image: "", cpus: 0, memoryMb: 0, volume: "", sharedFolder: "", protected: true };
      }
      return { ...readComputer(requireProfile(slug), slug), protected: isProtectedProfile(slug) };
    },
    saveComputer(slug: string, draft: ComputerDraft): ComputerConfig {
      if (slug === ORCHESTRATOR_ID) throw new Error("Elevate OS runs on this computer. It does not use a Hermes container.");
      return { ...saveComputer(requireProfile(slug), slug, draft), protected: isProtectedProfile(slug) };
    },
    screenStatus(slug: string): Promise<ScreenStatus> {
      if (slug === ORCHESTRATOR_ID) {
        return Promise.resolve({
          available: false,
          detail: "Elevate OS does not run a container, so it has no remote screen.",
          endpoint: null,
        });
      }
      return inspectScreen(slug, requireProfile(slug), commands());
    },
    computerStatus(slug: string): Promise<ComputerStatus> {
      if (slug === ORCHESTRATOR_ID) {
        return Promise.resolve({
          installed: false,
          detail: "Elevate OS does not run a container.",
          installUrl: null,
          state: "missing",
          disk: null,
          volume: "",
        });
      }
      requireProfile(slug);
      return readComputerStatus(slug, commands());
    },
    startComputer(slug: string): Promise<ComputerStatus> {
      return startContainer(slug, requireProfile(slug), commands());
    },
    stopComputer(slug: string): Promise<ComputerStatus> {
      requireProfile(slug);
      return stopContainer(slug, commands());
    },
    resetComputer(slug: string, confirmation: string): Promise<ComputerStatus> {
      requireProfile(slug);
      return resetContainer(slug, confirmation, commands());
    },
    computerTerminal(slug: string) {
      assertWritableProfile(slug);
      requireProfile(slug);
      return terminalPlans(slug);
    },
    memories(slug: string): MemorySnapshot {
      if (slug === ORCHESTRATOR_ID) return readOrchestratorMemory(options.dataDir);
      return { ...listMemories(requireProfile(slug)), protected: false };
    },
    addMemory(slug: string, kind: "memory" | "user", text: string) {
      if (slug === ORCHESTRATOR_ID) {
        addOrchestratorMemory(options.dataDir, kind === "user" ? "user" : "memory", text);
        return;
      }
      addMemory(requireProfile(slug), slug, kind === "user" ? "user" : "memory", text);
    },
    editMemory(slug: string, id: string, text: string) {
      if (slug === ORCHESTRATOR_ID) {
        changeOrchestratorMemory(options.dataDir, id, text);
        return;
      }
      changeMemory(requireProfile(slug), slug, id, text);
    },
    removeMemory(slug: string, id: string) {
      if (slug === ORCHESTRATOR_ID) {
        changeOrchestratorMemory(options.dataDir, id, null);
        return;
      }
      changeMemory(requireProfile(slug), slug, id, null);
    },
    sharedMemories() {
      return listSharedMemory(options.dataDir);
    },
    addSharedMemory(text: string) {
      return addSharedFact(options.dataDir, text);
    },
    editSharedMemory(id: string, text: string) {
      editSharedFact(options.dataDir, id, text);
    },
    removeSharedMemory(id: string) {
      removeSharedFact(options.dataDir, id);
    },
    library(slug: string) {
      if (slug !== ORCHESTRATOR_ID) requireProfile(slug);
      return listLibrary(options.dataDir, slug);
    },
    openableFile(slug: string, target: string): string {
      const raw = target.trim();
      if (!raw || raw.includes("\0")) throw new Error("That file is not on this computer.");
      const resolved = path.resolve(raw);
      const attachments = loadMessages(options.dataDir, slug).flatMap((message) => message.attachments);
      if (attachments.some((file) => path.resolve(file.path) === resolved) && existsSync(resolved) && statSync(resolved).isFile()) return resolved;
      for (const entry of listLibrary(options.dataDir, slug)) {
        const full = libraryFilePath(options.dataDir, entry);
        if (!full) continue;
        if (raw === entry.relativePath || resolved === full) return full;
      }
      throw new Error("That file is not on this computer.");
    },
    page(id: string) {
      const found = readPage(options.dataDir, id);
      if (!found) throw new Error("That page is not on this computer.");
      return found;
    },
    pages() {
      return listPages(options.dataDir);
    },
    checkPage(id: string, itemId: string, done: boolean) {
      return setChecklistItem(options.dataDir, id, itemId, done === true);
    },
    clearPage(id: string) {
      return clearChecklist(options.dataDir, id);
    },
    writePage(slug: string, title: string, body: string) {
      if (slug !== ORCHESTRATOR_ID) requireProfile(slug);
      return writePage(options.dataDir, slug, title, body);
    },
    saveOutput(slug: string, name: string, body: string) {
      if (slug !== ORCHESTRATOR_ID) requireProfile(slug);
      return saveLibraryText(options.dataDir, slug, name, body);
    },
    tasks(): TaskRecord[] {
      return readTasks(options.dataDir);
    },
    deskBriefCalendar(window?: DeskCalendarWindow) {
      const tokenForConnector = async (connectorId: "gcalendar" | "outlook-calendar") => {
        if (!options.resolveConnectorAccount || !options.readConnectorSecret) return "";
        const accountId = await options.resolveConnectorAccount(connectorId, "", ORCHESTRATOR_ID);
        if (!accountId || accountId.startsWith("ask:")) return "";
        return options.readConnectorSecret(accountId);
      };
      return resolveDeskCalendarSnapshot({
        tokenForConnector,
        listAccounts: options.listCalendarAccounts,
        tokenForAccount: options.readConnectorSecret,
        prefs: settings.calendarRail,
      }, window);
    },
    deskBrief() {
      const mailDir = profileDirectory(settings.hermesHome, MAIL_SLUG) ?? "";
      const host = createDeskBriefHost({
        dataDir: options.dataDir,
        hermesHome: settings.hermesHome,
        mailDir,
        tokenForConnector: async (connectorId) => {
          if (!options.resolveConnectorAccount || !options.readConnectorSecret) return "";
          const accountId = await options.resolveConnectorAccount(connectorId, "", ORCHESTRATOR_ID);
          if (!accountId || accountId.startsWith("ask:")) return "";
          return options.readConnectorSecret(accountId);
        },
      });
      return loadDeskBrief(host, readTasks(options.dataDir));
    },
    cancelTask(id: string) {
      taskStops.get(id)?.abort();
      const tasks = readTasks(options.dataDir).map((task) => (
        task.id === id && task.status === "running"
          ? { ...task, status: "cancelled" as const, finishedAt: new Date().toISOString(), logs: [...task.logs, "Cancelled."] }
          : task
      ));
      writeTasks(options.dataDir, tasks);
      return tasks;
    },
    capabilities() {
      return capabilityList();
    },
    async registry(probe: HostProbe = emptyProbe(), live: LiveLinks = emptyLive(), availability?: ModelAvailability) {
      const choice = cleanModelChoice(settings.modelDefault) ?? DEFAULT_MODEL_CHOICE;
      const known: ModelAvailability = availability ?? {
        claude: Boolean(probe.claudeCli || probe.anthropicKey),
        claudeModels: [settings.claudeModel || DEFAULT_CLAUDE_MODEL],
        chatgpt: probe.codexCli,
        chatgptModels: probe.codexCli ? ["chatgpt"] : [],
        grok: probe.grokCli,
        grokModels: probe.grokCli ? ["grok"] : [],
        nous: probe.hermes,
        ollama: probe.ollama,
        ollamaModels: [],
      };
      const home = settings.hermesHome;
      const nousState = probe.nousAuth === undefined ? authPresence(home).nous : null;
      const checked: HostProbe = {
        ...probe,
        nousAuth: probe.nousAuth ?? (nousState === "signed-in" ? true : nousState === "not-found" ? false : undefined),
        profiles: probe.profiles ?? (home && existsSync(home) ? listProfileLocations(home).map((item) => item.slug) : undefined),
      };
      const decision = chooseModel("hello", choice, cleanRouteTable(settings.routeTable), known, settings.brain);
      const claudePick = decision.provider === "claude"
        ? pickClaudeModel(decision.model, known.claudeModels)
        : { id: decision.model, label: decision.label, substituted: false };
      return {
        brain: settings.brain || "claude",
        model: decision.provider === "claude" ? claudePick.id : decision.model,
        label: decision.provider === "claude" ? claudePick.label : decision.label,
        substituted: decision.provider === "claude" ? claudePick.substituted : false,
        preferred: decision.provider === "claude" ? (settings.claudeModel || DEFAULT_CLAUDE_MODEL) : decision.model,
        tools: capabilityList().map((tool) => ({ ...tool, connection: connectionFor(tool, checked, live) })),
      };
    },
    addCapability(input: { name?: string; kind?: string; invoke?: string; target?: string; risks?: string[] }) {
      const taken = new Set(capabilityList().map((tool) => tool.id));
      const next = customCapability(input, taken);
      if (!next) throw new Error("Check the name, how it runs, and the address. Local HTTP stays on this computer.");
      persist(patchSettings(settings, { customCapabilities: [...(settings.customCapabilities ?? []), next] }));
      return next;
    },
    removeCapability(id: string) {
      persist(patchSettings(settings, {
        customCapabilities: (settings.customCapabilities ?? []).filter((tool) => tool.id !== id),
      }));
    },
    skills(slug: string): { skills: SkillSummary[]; configError: string | null; protected: boolean } {
      if (slug === ORCHESTRATOR_ID) return { skills: [], configError: null, protected: false };
      const directory = requireProfile(slug);
      const listed = listSkills(directory);
      return { ...listed, protected: isProtectedProfile(slug) };
    },
    readSkill(slug: string, folder: string, relativePath: string) {
      return readSkillFile(requireProfile(slug), folder, relativePath);
    },
    saveSkill(slug: string, folder: string, content: string): SaveResult {
      const directory = requireProfile(slug);
      const relativePath = path.join("skills", folder, "SKILL.md");
      try {
        const saved = saveProfileFile(directory, slug, relativePath, content, "skill");
        return { ok: true, errors: [], backups: saved.backups };
      } catch (error) {
        const errors = (error as { errors?: string[] }).errors ?? [error instanceof Error ? error.message : "Could not save."];
        return { ok: false, errors, backups: listBackups(directory, relativePath) };
      }
    },
    saveHelper(slug: string, folder: string, relativePath: string, content: string): SaveResult {
      const directory = requireProfile(slug);
      const full = path.join("skills", folder, relativePath);
      try {
        const saved = saveProfileFile(directory, slug, full, content, "persona");
        return { ok: true, errors: [], backups: saved.backups };
      } catch (error) {
        return {
          ok: false,
          errors: [error instanceof Error ? error.message : "Could not save."],
          backups: [],
        };
      }
    },
    restoreFile(slug: string, relativePath: string, backupId: string): SaveResult {
      const directory = requireProfile(slug);
      try {
        const saved = restoreProfileFile(directory, slug, relativePath, backupId);
        return { ok: true, errors: [], backups: saved.backups };
      } catch (error) {
        return { ok: false, errors: [error instanceof Error ? error.message : "Could not restore."], backups: listBackups(directory, relativePath) };
      }
    },
    backups(slug: string, relativePath: string) {
      return listBackups(requireProfile(slug), relativePath);
    },
    createSkill(slug: string, folder: string, description: string) {
      createSkill(requireProfile(slug), slug, folder, description);
    },
    renameSkill(slug: string, folder: string, nextFolder: string) {
      renameSkill(requireProfile(slug), slug, folder, nextFolder);
    },
    setSkillEnabled(slug: string, skillName: string, enabled: boolean) {
      setSkillEnabled(requireProfile(slug), slug, skillName, enabled);
    },
    removeSkill(slug: string, folder: string) {
      return removeSkill(requireProfile(slug), slug, folder);
    },
    createHelper(slug: string, folder: string, relativePath: string, content: string) {
      createHelperFile(requireProfile(slug), slug, folder, relativePath, content);
    },
    removeHelper(slug: string, folder: string, relativePath: string) {
      return removeHelperFile(requireProfile(slug), slug, folder, relativePath);
    },
    async cron(slug: string): Promise<CronSnapshot> {
      if (slug === ORCHESTRATOR_ID) return { ok: true, error: null, jobs: [], runs: [] };
      requireProfile(slug);
      // Hermes 0.23.x has no `cron list --json`; remember that and go straight to the text list.
      const listed = cronJsonUnsupported
        ? { code: 2, stdout: "", stderr: "" }
        : await runner().run(["-p", slug, "cron", "list", "--json"], 20000);
      if (listed.code !== 0 && /unrecognized arguments:.*--json/i.test(`${listed.stdout}\n${listed.stderr}`)) cronJsonUnsupported = true;
      let jobs = parseCronJobs(`${listed.stdout}\n${listed.stderr}`);
      let error: string | null = null;
      if (jobs.length === 0 && listed.code !== 0) {
        const plain = await runner().run(["-p", slug, "cron", "list"], 20000);
        jobs = parseCronJobs(`${plain.stdout}\n${plain.stderr}`);
        if (plain.code !== 0 && jobs.length === 0) {
          error = redact(plain.stderr || plain.stdout || listed.stderr || "Hermes did not list jobs.");
        }
      }
      const runs = await runner().run(["-p", slug, "cron", "runs"], 20000);
      if (slug === MAIL_SLUG) {
        mailJobIds = jobs.map((job) => job.id);
        mailJobAt = Date.now();
      }
      return {
        ok: !error,
        error,
        jobs,
        runs: runs.code === 0 || parseCronRuns(runs.stdout).length > 0 ? parseCronRuns(`${runs.stdout}\n${runs.stderr}`) : [],
      };
    },
    async createCron(slug: string, input: { name: string; schedule: string; prompt: string }) {
      assertWritableProfile(slug);
      requireProfile(slug);
      const field = (value: unknown) => (typeof value === "string" ? value.trim() : "");
      const name = field(input?.name).slice(0, 80);
      const schedule = field(input?.schedule);
      const prompt = field(input?.prompt).slice(0, 2000);
      if (!name || !schedule || !prompt || /[\r\n]/.test(schedule) || schedule.startsWith("-") || prompt.startsWith("-") || name.startsWith("-")) {
        throw new Error("A job needs a name, a schedule, and a prompt.");
      }
      const result = await runner().run(
        ["-p", slug, "cron", "create", "--name", name, "--deliver", "origin", "--", schedule, prompt],
        30000,
      );
      if (result.code !== 0) throw new Error(redact(result.stderr || result.stdout) || "Hermes did not create the job.");
    },
    async setCronPaused(slug: string, jobId: string, paused: boolean) {
      assertWritableProfile(slug);
      requireProfile(slug);
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(jobId)) throw new Error("That job id is not valid.");
      const verb = paused ? "pause" : "resume";
      const result = await runner().run(["-p", slug, "cron", verb, jobId], 20000);
      if (result.code !== 0) throw new Error(redact(result.stderr || result.stdout) || "Hermes did not update the job.");
    },
    async ingestMailRecaps(nowMs = Date.now()): Promise<DeskMessage[]> {
      if (recapInflight) return recapInflight;
      recapInflight = (async () => {
        const mailDir = profileDirectory(settings.hermesHome, MAIL_SLUG);
        if (!mailDir) return [];
        const roots = mailCronOutputDirs(settings.hermesHome, mailDir);
        const needJobIds = roots.some((root) => !root.scoped && existsSync(root.dir));
        if (needJobIds && (!mailJobIds || Date.now() - mailJobAt > 10 * 60_000)) {
          try {
            const listed = await runner().run(["-p", MAIL_SLUG, "cron", "list", ...(cronJsonUnsupported ? [] : ["--json"])], 8000);
            let jobs = parseCronJobs(`${listed.stdout}\n${listed.stderr}`);
            if (!jobs.length && listed.code !== 0 && /unrecognized arguments:.*--json/i.test(`${listed.stdout}\n${listed.stderr}`)) {
              cronJsonUnsupported = true;
              const plain = await runner().run(["-p", MAIL_SLUG, "cron", "list"], 8000);
              jobs = parseCronJobs(`${plain.stdout}\n${plain.stderr}`);
            }
            if (jobs.length) {
              mailJobIds = jobs.map((job) => job.id);
              mailJobAt = Date.now();
            }
          } catch {
            /* Profile-scoped output still ingest without job ids. */
          }
        }
        const files = listRecapFiles(roots, mailJobIds);
        const csvFiles = listLiveRunCsvs(filingLogDirs(env));
        const stored = loadMessages(options.dataDir, MAIL_SLUG);
        const existingIds = new Set(stored.map((message) => message.id));
        const collected = collectMailRecaps({
          files,
          csvFiles,
          existingIds,
          existingTexts: stored.map((message) => message.text),
          seen: loadRecapSeen(options.dataDir),
          nowMs,
        });
        saveRecapSeen(options.dataDir, collected.seen);
        if (!collected.messages.length) return [];
        saveMessages(options.dataDir, MAIL_SLUG, [...stored, ...collected.messages]);
        const preview = collected.messages[collected.messages.length - 1]?.text ?? "";
        options.onInbox?.(MAIL_SLUG, preview);
        return collected.messages;
      })().finally(() => {
        recapInflight = null;
      });
      return recapInflight;
    },
    watchMailRecaps(intervalMs = 20_000) {
      if (recapTimer) return;
      void this.ingestMailRecaps();
      recapTimer = setInterval(() => {
        void this.ingestMailRecaps();
      }, intervalMs);
      recapTimer.unref?.();
    },
    stopMailRecaps() {
      if (recapTimer) clearInterval(recapTimer);
      recapTimer = null;
    },
    routines(slug: string): DeskRoutine[] {
      assertChat(slug);
      return listRoutines(options.dataDir, slug);
    },
    saveRoutine(slug: string, input: { id?: string; name: string; match: string; prompt: string; enabled?: boolean }) {
      assertChat(slug);
      return saveRoutine(options.dataDir, slug, input);
    },
    deleteRoutine(slug: string, id: string) {
      assertChat(slug);
      deleteRoutine(options.dataDir, slug, id);
    },
    vaultStatus(): VaultStatus {
      return {
        protection: vaultProtectionLabel(options.vaultPlatform ?? process.platform, Boolean(options.cipher)),
        entries: listVault(options.dataDir),
      };
    },
    saveVault(name: string, secret: string): VaultStatus {
      if (!options.cipher) throw new Error("This computer cannot encrypt secrets. Nothing was saved.");
      putVault(options.dataDir, options.cipher, name, secret);
      return this.vaultStatus();
    },
    removeVault(id: string): VaultStatus {
      removeVault(options.dataDir, id);
      return this.vaultStatus();
    },
    submitVault(slug: string, messageId: string, secret: string) {
      assertChat(slug);
      const current = loadMessages(options.dataDir, slug).find((message) => message.id === messageId);
      if (!current?.secretForm || current.secretForm.state !== "open") throw new Error("That vault form is not open.");
      if (!options.cipher) throw new Error("This computer cannot encrypt secrets. Nothing was saved.");
      putVault(options.dataDir, options.cipher, current.secretForm.name, secret);
      this.updateMessage(slug, messageId, {
        text: `Saved in the vault as ${current.secretForm.name}. The value is not shown here.`,
        secretForm: { name: current.secretForm.name, state: "saved" },
      });
    },
    channels(): Promise<ChannelView[]> {
      return channelViews(options.dataDir, options.cipher ?? null, options.fetchImpl ?? fetch);
    },
    async saveChannel(id: string, token: string): Promise<ChannelView[]> {
      if (id !== "slack" && id !== "teams") throw new Error("That channel is not signed in.");
      if (!options.cipher) throw new Error("This computer cannot encrypt secrets. Nothing was saved.");
      saveChannelToken(options.dataDir, options.cipher, id, token);
      return this.channels();
    },
    async clearChannel(id: string): Promise<ChannelView[]> {
      if (id !== "slack" && id !== "teams") throw new Error("That channel is not signed in.");
      clearChannelToken(options.dataDir, id);
      return this.channels();
    },
    messages(slug: string) {
      assertChat(slug);
      return loadMessages(options.dataDir, slug);
    },
    markRead(slug: string) {
      assertChat(slug);
      persist(patchSettings(settings, { readAt: { [slug]: newestMessageAt(options.dataDir, slug) }, lastProfile: slug }));
    },
    markAllRead() {
      const readAt: Record<string, string> = { ...settings.readAt, [ORCHESTRATOR_ID]: newestMessageAt(options.dataDir, ORCHESTRATOR_ID) };
      if (existsSync(settings.hermesHome)) {
        for (const profile of listProfileLocations(settings.hermesHome)) {
          readAt[profile.slug] = newestMessageAt(options.dataDir, profile.slug);
        }
      }
      persist(patchSettings(settings, { readAt }));
    },
    setDraft(slug: string, draft: string) {
      assertChat(slug);
      persist(patchSettings(settings, { drafts: { [slug]: draft } }));
    },
    updateMessage(slug: string, messageId: string, patch: Partial<DeskMessage>): DeskMessage | null {
      assertChat(slug);
      const messages = loadMessages(options.dataDir, slug);
      const index = messages.findIndex((message) => message.id === messageId);
      if (index < 0) return null;
      const next = { ...messages[index], ...patch, id: messages[index].id, role: messages[index].role };
      messages[index] = next;
      saveMessages(options.dataDir, slug, messages);
      return next;
    },
    async sendOutgoing(slug: string, messageId: string, fields: { recipients: string; subject: string; body: string; from?: string }) {
      const current = loadMessages(options.dataDir, slug).find((message) => message.id === messageId);
      if (!current?.draft || current.draft.state !== "pending") throw new Error("That draft is not waiting to send.");
      const recipients = fields.recipients.replace(/[\r\n]/g, " ").trim().slice(0, 500);
      const subject = fields.subject.replace(/[\r\n]/g, " ").trim().slice(0, 200);
      const body = fields.body.trim().slice(0, 8000);
      const from = (fields.from ?? current.draft.from ?? "").replace(/[\r\n]/g, " ").trim().slice(0, 200);
      if (!recipients) throw new Error("Add at least one recipient.");
      const connected = await connectedMailAccounts(slug);
      const route = outgoingRoute({ channel: current.draft.channel || "mail", from }, connected);
      if ("error" in route) return { ok: false, message: route.error };
      const requestedAccount = current.draft.account?.trim() ?? "";
      const resolved = options.resolveConnectorAccount ? await options.resolveConnectorAccount(route.connectorId, requestedAccount, slug) : "";
      if (!resolved || resolved.startsWith("ask:")) {
        return { ok: false, message: resolved.startsWith("ask:") ? resolved.slice(4) : "Mail is not connected. The draft was not sent." };
      }
      const secret = options.readConnectorSecret ? await options.readConnectorSecret(resolved) : "";
      if (!secret.trim()) return { ok: false, message: "Mail is not connected. The draft was not sent." };
      const input = [`to: ${recipients}`, `subject: ${subject || "Note"}`, from ? `from: ${from}` : "", `body: ${body}`].filter(Boolean).join("\n");
      const result = await callConnector({
        connectorId: route.connectorId,
        action: "send",
        input,
        token: secret,
        fetchImpl: options.fetchImpl,
      });
      const sent = /^Sent the message\./.test(result);
      this.updateMessage(slug, messageId, {
        draft: {
          ...current.draft,
          recipients,
          subject: subject || "Note",
          body,
          ...(from ? { from } : {}),
          state: sent ? "sent" : "pending",
        },
        text: sent ? `Sent the draft with ${route.honest}.` : result,
      });
      return { ok: sent, message: sent ? `Sent the draft with ${route.honest}.` : result };
    },
    discardOutgoing(slug: string, messageId: string) {
      const current = loadMessages(options.dataDir, slug).find((message) => message.id === messageId);
      if (!current?.draft) return;
      this.updateMessage(slug, messageId, {
        draft: { ...current.draft, state: "discarded" },
        text: "Discarded the draft. It was not sent.",
      });
    },
    pickQuestion(slug: string, messageId: string, option: string) {
      const current = loadMessages(options.dataDir, slug).find((message) => message.id === messageId);
      if (!current?.question) return;
      const picked = option.trim().slice(0, 200);
      if (!current.question.options.includes(picked)) return;
      this.updateMessage(slug, messageId, { question: { ...current.question, picked } });
    },
    setReaction(slug: string, messageId: string, emoji: string) {
      assertChat(slug);
      const allowed = ["👍", "👎", "♥", "✔", "?"];
      if (!allowed.includes(emoji)) throw new Error("That reaction is not available.");
      const messages = loadMessages(options.dataDir, slug).map((message) => {
        if (message.id !== messageId) return message;
        const reactions = message.reactions.includes(emoji)
          ? message.reactions.filter((item) => item !== emoji)
          : [...message.reactions, emoji];
        return { ...message, reactions };
      });
      saveMessages(options.dataDir, slug, messages);
      return messages;
    },
    /** Whether a chat is working right now and the latest real step it reported ("" when none yet). */
    liveActivity(slug: string): { busy: boolean; text: string; startedAt: string | null } {
      const live = liveActivity.get(slug);
      return live ? { busy: true, text: live.text, startedAt: live.startedAt } : { busy: false, text: "", startedAt: null };
    },
    async *streamChat(
      slug: string,
      text: string,
      attachments: { name: string; path: string; bytes?: number }[],
      parentId: string | null = null,
      requestId: string = randomUUID(),
    ): AsyncGenerator<ChatEvent> {
      assertChat(slug);
      const startedEpoch = chatEpoch.get(slug) ?? 0;
      turnClocks.set(slug, { started: Date.now(), firstTokenMs: null });
      const live = () => (chatEpoch.get(slug) ?? 0) === startedEpoch;
      const body = text.trim();
      if (!body && attachments.length === 0) throw new Error("Write a message before sending.");
      const vault = vaultRequest(body);
      const stored = loadMessages(options.dataDir, slug);
      const prior = parentId ? stored.find((message) => message.id === parentId) : null;
      const quoted = prior ? `Replying to:\n${prior.text.slice(0, 1200)}\n\n` : "";
      const prepared = prepareAttachments(attachments);
      const currentPaths = new Set(prepared.map((file) => path.resolve(file.path)));
      const earlierFiles = stored
        .filter((message) => message.role === "user")
        .flatMap((message) => message.attachments)
        .filter((file) => file.path && !currentPaths.has(path.resolve(file.path)));
      const messages = stored;
      const userMessage: DeskMessage = {
        id: randomUUID(),
        role: "user",
        text: vault ? `Save a vault entry named ${vault.name}.` : (body || "(attachment)"),
        createdAt: new Date().toISOString(),
        parentId,
        attachments: prepared,
        reactions: [],
      };
      messages.push(userMessage);
      saveMessages(options.dataDir, slug, messages);
      const attached = await attachmentNote(prepared);
      const earlier = await earlierAttachmentNote(earlierFiles);
      const note = `${quoted}${body}${attached ? `\n\n${attached}` : ""}${earlier ? `\n\n${earlier}` : ""}`;
      // Files the owner names (a MEDIA: path from another computer, a file Hermes already cleaned out).
      const mentioned = mentionedFiles(body, { hermesHome: settings.hermesHome, dataDir: options.dataDir });
      const fileCheck = fileCheckNote(mentioned);
      const mentionedPaths = foundPaths(mentioned);
      const queue: ChatEvent[] = [];
      let waiting: ((value: ChatEvent | null) => void) | null = null;
      let ended = false;
      const startedAt = userMessage.createdAt;
      const toolsUsed: string[] = [];
      /**
       * Stamp a finished reply with its real start and end, and carry any file the bot made this
       * turn (an image, a PDF) as an attachment, so the phone gets the file and not just its path
       * on this computer.
       */
      const stampWorked = (event: Extract<ChatEvent, { type: "done" }>): ChatEvent => {
        const worked: WorkedSpan = { startedAt, finishedAt: new Date().toISOString() };
        let text = event.text;
        if (live()) {
          try {
            const stored = loadMessages(options.dataDir, slug);
            for (let index = stored.length - 1; index >= 0; index -= 1) {
              const message = stored[index];
              if (message.role === "assistant" && message.parentId === userMessage.id && !message.worked) {
                const files = replyFilesFor(slug, message.text || event.text, Date.parse(startedAt), toolsUsed, mentionedPaths, !asksForAudio(body));
                const attachments: AttachmentRef[] = files.attachments;
                if (attachments.length) text = files.text;
                stored[index] = {
                  ...message,
                  worked,
                  ...(attachments.length ? { text: files.text, attachments: [...message.attachments, ...attachments] } : {}),
                };
                saveMessages(options.dataDir, slug, stored);
                break;
              }
            }
          } catch {
            /* The stamp never breaks a reply. */
          }
        }
        return { ...event, text, worked };
      };
      const push = (raw: ChatEvent) => {
        if (raw.type === "tool" && raw.name) toolsUsed.push(raw.name);
        if (raw.type === "step" && raw.tool && raw.state === "running") toolsUsed.push(raw.tool);
        const event = raw.type === "done" ? stampWorked(raw) : raw;
        if (waiting) {
          const resolve = waiting;
          waiting = null;
          resolve(event);
        } else queue.push(event);
      };
      const liveTurn = {};
      let deltaTimer: ReturnType<typeof setTimeout> | null = null;
      let lastDeltaAt = 0;
      let holdLive = false;
      const finishQueue = () => {
        notices.delete(slug);
        deltas.delete(slug);
        if (deltaTimer) clearTimeout(deltaTimer);
        if (liveActivity.get(slug)?.turn === liveTurn) {
          if (holdLive) {
            liveActivity.set(slug, { text: "Finishing the task…", at: Date.now(), turn: liveTurn, startedAt });
          } else {
            liveActivity.delete(slug);
            activities.delete(slug);
          }
        }
        ended = true;
        if (waiting) {
          const resolve = waiting;
          waiting = null;
          resolve(null);
        }
      };
      const controller = new AbortController();
      const previous = stops.get(slug);
      stops.set(slug, controller);
      previous?.abort();
      const stillThisTurn = () => live() && stops.get(slug) === controller;
      const assistantId = randomUUID();
      let assistant = "";
      const remember = (message: DeskMessage) => {
        if (!stillThisTurn()) return;
        const stored = loadMessages(options.dataDir, slug);
        stored.push(message);
        saveMessages(options.dataDir, slug, stored);
      };
      liveActivity.set(slug, { text: "", at: Date.now(), turn: liveTurn, startedAt });
      push({ type: "start", startedAt });
      activities.set(slug, (line) => {
        const text = line.trim();
        if (!text || !stillThisTurn()) return;
        const current = liveActivity.get(slug);
        if (current?.turn === liveTurn && current.text === text) return;
        liveActivity.set(slug, { text, at: Date.now(), turn: liveTurn, startedAt });
        push({ type: "activity", text });
      });
      const emitDelta = (text: string) => {
        if (!stillThisTurn()) return;
        const clock = turnClocks.get(slug);
        if (clock && clock.firstTokenMs === null) clock.firstTokenMs = Date.now() - clock.started;
        lastDeltaAt = Date.now();
        push({ type: "delta", text });
      };
      deltas.set(slug, (text) => {
        if (!stillThisTurn()) return;
        const clean = redact(text);
        const now = Date.now();
        if (lastDeltaAt === 0 || now - lastDeltaAt >= 80) {
          if (deltaTimer) {
            clearTimeout(deltaTimer);
            deltaTimer = null;
          }
          emitDelta(clean);
          return;
        }
        if (deltaTimer) clearTimeout(deltaTimer);
        deltaTimer = setTimeout(() => {
          deltaTimer = null;
          emitDelta(clean);
        }, 80 - (now - lastDeltaAt));
      });
      const seenNotices = new Set<string>();
      notices.set(slug, (text, extra = {}) => {
        if (seenNotices.has(text)) return;
        seenNotices.add(text);
        remember({
          id: randomUUID(),
          role: "status",
          text,
          createdAt: new Date().toISOString(),
          parentId: userMessage.id,
          attachments: [],
          reactions: [],
          notice: true,
          ...(extra.fallback ? { fallback: true } : {}),
        });
        push({ type: "status", text, notice: true, ...(extra.fallback ? { fallback: true } : {}) });
      });
      const primary = slug === ORCHESTRATOR_ID || groupChat(slug) ? null : readModelConfig(requireProfile(slug)).provider;
      const providers: Array<string | null> = [null];
      if (primary !== "openai-codex") providers.push("openai-codex");
      const gate: ApprovalGate = {
        slug,
        parentId: userMessage.id,
        requestId,
        signal: controller.signal,
        push,
        remember,
      };
      const executeTool = (step: PlanStep, signal: AbortSignal) => {
        notices.get(slug)?.(`${step.name} is working. ${summarizeInput(step.input)}`);
        activities.get(slug)?.(toolActivity(step.name, step.input));
        return runTool(step, signal, gate, slug);
      };
      const answerGroup = async () => {
        const id = groupChat(slug);
        const group = id ? listGroups(options.dataDir).find((item) => item.id === id) : null;
        if (!group) throw new Error("That group is not on this computer.");
        const history = loadMessages(options.dataDir, slug).slice(-12).map((message) => `${message.model || message.role}: ${message.text}`).join("\n");
        const prompt = `Group ${group.name}. Members: ${group.members.join(", ")}.\nReply only as yourself. Do not invent replies for anyone else.\n\n${history}\n\nNew message:\n${body}`;
        const shared = sharedMemoryBlock(listSharedMemory(options.dataDir), { query: body, all: settings.sendAllMemory === true });
        const modelNote = [shared, prompt].filter(Boolean).join("\n\n");
        let lastReply = "";
        for (const member of group.members) {
          if (controller.signal.aborted) break;
          const name = displayName(member);
          const memberSession = `${slug}:${member}`;
          push({ type: "status", text: `${name} is working.` });
          try {
            if (member === ORCHESTRATOR_ID) {
              const selection = chatChoice(member);
              const decision = chooseModel(note, selection, cleanRouteTable(settings.routeTable), await availability(), settings.brain);
              if (!decision.provider) throw new Error(decision.reason || "No connected model can answer that.");
              const reply = await askWithFallback(decision.provider, decision.model, modelNote, controller.signal, slug, gate, "answer", memberSession);
              if (!reply.ok) throw new Error(reply.error);
              logTurn(member, reply.brain, reply.model, null, null);
              remember({
                id: randomUUID(),
                role: "assistant",
                text: reply.text,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                model: name,
              });
              lastReply = reply.text;
              push({ type: "status", text: `${name} replied.` });
            } else {
              const configured = readModelConfig(requireProfile(member));
              let replyText = "";
              try {
                const result = await gatewayTurn({
                  profile: member,
                  sessionSlug: memberSession,
                  text: modelNote,
                  provider: configured.provider,
                  signal: controller.signal,
                  onEvent: (event) => {
                    if (event.type === "tool") push({ type: "status", text: `${name} is working on ${event.name}.` });
                    if (event.type === "activity") activities.get(slug)?.(`${name}: ${event.text}`);
                  },
                  gate,
                });
                logTurn(member, configured.provider || "hermes", configured.model || "hermes", result.inputTokens, result.outputTokens);
                replyText = result.text;
              } catch (primaryError) {
                if (controller.signal.aborted) throw primaryError;
                const primaryBrain = brainForHermesProvider(configured.provider) ?? "nous";
                const fallbackReply = await askWithFallback(primaryBrain, configured.model || "", modelNote, controller.signal, slug, gate, "answer", memberSession);
                if (!fallbackReply.ok) throw primaryError;
                logTurn(member, fallbackReply.brain, fallbackReply.model, null, null);
                replyText = fallbackReply.text;
              }
              remember({
                id: randomUUID(),
                role: "assistant",
                text: replyText,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                model: name,
              });
              lastReply = replyText;
              push({ type: "status", text: `${name} replied.` });
            }
          } catch (error) {
            if (controller.signal.aborted) break;
            const message = error instanceof Error ? readableHermesError(redact(error.message)) : "That bot could not answer.";
            remember({
              id: randomUUID(),
              role: "error",
              text: `${name}: ${message}`,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              model: name,
            });
            push({ type: "error", text: `${name}: ${message}` });
          }
        }
        push({ type: "done", text: lastReply });
      };
      void (async () => {
        if (groupChat(slug)) {
          try {
            await answerGroup();
          } catch (error) {
            const message = error instanceof Error ? readableHermesError(redact(error.message)) : "That group could not answer.";
            remember({
              id: randomUUID(),
              role: "error",
              text: message,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
            });
            push({ type: "error", text: message });
          }
          finishQueue();
          return;
        }
        const botAsk = slug === ORCHESTRATOR_ID && !vault ? parseBotRequest(body) : null;
        if (botAsk) {
          // Christopher asked for no confirmation step: the bot is created right away.
          let textOut: string;
          let made: { slug: string; displayName: string } | null = null;
          if (!botAsk.ok) textOut = botAsk.error;
          else {
            activities.get(slug)?.(`Creating the bot ${botAsk.request.displayName}…`);
            try {
              const result = await this.createBotFromRequest(botAsk.request);
              textOut = result.text;
              made = { slug: result.slug, displayName: result.displayName };
            } catch (error) {
              textOut = error instanceof Error ? readableHermesError(redact(error.message)) : "The bot could not be created. Nothing was changed.";
            }
          }
          if (live()) {
            remember({
              id: assistantId,
              role: "assistant",
              text: textOut,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              ...(made ? { bot: made } : {}),
            });
            push({ type: "done", text: textOut, ...(made ? { bot: made } : {}) });
          }
          finishQueue();
          return;
        }
        const activeCursor = readCursorSession(options.dataDir);
        if (wantsCursorCloud(body, activeCursor?.id ?? "")) {
          const key = (await options.readCursorKey?.())?.trim() || "";
          const reply = key
            ? await runCursorTurn({
              key,
              text: body,
              active: activeCursor,
              fetchImpl: options.cursorFetch,
              approveMerge: (prUrl) => new Promise((resolve) => {
                const approvalKey = `${slug}:${requestId}:merge`;
                remember({
                  id: approvalKey,
                  role: "approval",
                  text: `Merge pull request ${prUrl}`,
                  createdAt: new Date().toISOString(),
                  parentId: userMessage.id,
                  attachments: [],
                  reactions: [],
                  approvalState: "pending",
                });
                push({ type: "approval", id: approvalKey, text: `Merge pull request ${prUrl}` });
                approvals.set(approvalKey, (choice) => resolve(choice === "once"));
                controller.signal.addEventListener("abort", () => resolve(false));
              }),
              githubToken: () => options.readGithubToken?.() ?? Promise.resolve(""),
              onStarted: (watch) => {
                writeCursorSession(options.dataDir, { id: watch.agent.id, name: watch.agent.name, prUrl: watch.prUrl });
                options.onCursorStarted?.(watch);
              },
            })
            : { text: "Cursor is not connected. Add the API key in Settings, Connectors." };
          if (live()) {
            remember({
              id: assistantId,
              role: "assistant",
              text: reply.text,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              question: reply.question ? { prompt: reply.question.prompt, options: reply.question.options, picked: "" } : undefined,
            });
            push({ type: "done", text: reply.text });
          }
          finishQueue();
          return;
        }
        if (vault) {
          let textOut = `Enter the value for ${vault.name}. It is not shown in the chat.`;
          let form: DeskMessage["secretForm"] = { name: vault.name, state: "open" };
          if (vault.secret) {
            if (!options.cipher) textOut = "This computer cannot encrypt secrets. Nothing was saved.";
            else {
              putVault(options.dataDir, options.cipher, vault.name, vault.secret);
              textOut = `Saved in the vault as ${vault.name}. The value is not shown here.`;
              form = { name: vault.name, state: "saved" };
            }
          }
          if (live()) {
            remember({
              id: assistantId,
              role: "assistant",
              text: textOut,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              secretForm: form,
            });
            push({ type: "done", text: textOut });
          }
          finishQueue();
          return;
        }
        const mailDraft = outgoingMail(body);
        if (mailDraft) {
          if (live()) {
            remember({
              id: assistantId,
              role: "assistant",
              text: "Review this draft before it is sent.",
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              draft: mailDraft,
            });
            push({ type: "done", text: "Review this draft before it is sent." });
          }
          finishQueue();
          return;
        }
        const page = pageRequest(body);
        const file = fileRequest(body);
        if (page || file) {
          let textOut = page ? "Add the page text after the title." : "Add the file text after the name.";
          try {
            if (page?.body) {
              const made = writePage(options.dataDir, slug, page.title, page.body);
              textOut = `Wrote the page ${made.title}. Open it from Library, Pages.`;
              if (live()) {
                remember({
                  id: assistantId,
                  role: "assistant",
                  text: textOut,
                  createdAt: new Date().toISOString(),
                  parentId: userMessage.id,
                  attachments: [],
                  reactions: [],
                  page: { id: made.id, title: made.title },
                });
                push({ type: "done", text: textOut, page: { id: made.id, title: made.title } });
              }
              finishQueue();
              return;
            } else if (file?.body) {
              const made = saveLibraryText(options.dataDir, slug, file.name, file.body);
              textOut = `Saved ${made.name} in this bot’s library.`;
            }
          } catch (error) {
            textOut = error instanceof Error ? error.message : "That could not be saved.";
          }
          if (live()) {
            remember({
              id: assistantId,
              role: "assistant",
              text: textOut,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
            });
            push({ type: "done", text: textOut });
          }
          finishQueue();
          return;
        }
        const shared = sharedMemoryBlock(listSharedMemory(options.dataDir), { query: body, all: settings.sendAllMemory === true });
        const matched = matchingRoutines(listRoutines(options.dataDir, slug), body);
        const routine = routineNote(matched);
        const hints = turnHints(slug, body);
        if (matched.length && live()) {
          const names = matched.map((item) => item.name).join(", ");
          remember({
            id: randomUUID(),
            role: "status",
            text: `Routine ${names} matched.`,
            createdAt: new Date().toISOString(),
            parentId: userMessage.id,
            attachments: [],
            reactions: [],
            notice: true,
          });
        }
        const phoneOn = slug !== "mail" && phoneConnected();
        const modelNote = [shared, routine, note, fileCheck, hints, asksForAudio(body) ? "" : AUDIO_RULE, phoneOn ? PHONE_TOOL_RULES : ""].filter(Boolean).join("\n\n");
        const selection = chatChoice(slug);
        const catalog = capabilityList();
        const useOrchestrator = slug === ORCHESTRATOR_ID || wantsConnector(body, catalog);
        const texting = slug !== "mail" && looksLikeTexting(body);
        if (texting) {
          const state = phoneToolsFor(slug);
          if (!state.available) notices.get(slug)?.(state.reason);
        }
        // The brain drafts first and sends only after the owner says yes, in a later turn ("yes", "send it",
        // "make it shorter"). That reply does not look like texting, so it follows the chat's last texting turn.
        const textingFollowUp = !texting && slug !== "mail" && phoneOn && textingChats.active(slug);
        if ((texting || textingFollowUp) && phoneOn) textingChats.mark(slug);
        // A bot on Auto would answer through its own Hermes model, often a free one that cannot use tools.
        const textingAuto = (texting || textingFollowUp) && phoneOn && selection.mode === "auto" && !groupChat(slug);
        if (!useOrchestrator && slug !== "mail" && (selection.mode === "manual" || textingAuto)) {
          try {
            const decision = chooseModel(note, selection, cleanRouteTable(settings.routeTable), await availability(), settings.brain, cleanFallback(settings.fallback).order, phoneConnected(), textingFollowUp);
            if (!decision.provider) throw new Error(decision.reason);
            const reply = await askWithFallback(decision.provider, decision.model, modelNote, controller.signal, slug, gate);
            if (!reply.ok) throw new Error(reply.error);
            logTurn(slug, reply.brain, reply.model, null, null);
            const saved = saveStructuredPage(slug, body, reply.text);
            remember({
              id: assistantId,
              role: "assistant",
              text: saved.text,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              model: reply.model,
              modelReason: decision.reason,
              ...(saved.page ? { page: saved.page } : {}),
            });
            push({ type: "done", text: saved.text, ...(saved.page ? { page: saved.page } : {}) });
          } catch (error) {
            const message = error instanceof Error ? readableHermesError(redact(error.message)) : "That model could not answer. Try again.";
            remember({
              id: randomUUID(),
              role: "error",
              text: message,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
            });
            push({ type: "error", text: message });
          }
          finishQueue();
          return;
        }
        if (useOrchestrator) {
          try {
            const known = await availability();
            const decision = chooseModel(note, selection, cleanRouteTable(settings.routeTable), known, settings.brain, cleanFallback(settings.fallback).order, phoneConnected(), textingFollowUp);
            if (!decision.provider || !decision.order.length) {
              const offline = decision.reason.includes("computer");
              const textOut = offline
                ? "Ollama is not running, and this request stays on this computer."
                : decision.reason || "No connected model can answer that.";
              remember({
                id: assistantId,
                role: "assistant",
                text: textOut,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                model: decision.label,
                modelReason: decision.reason,
              });
              push({ type: "done", text: textOut });
              finishQueue();
              return;
            }
            const planned = fallbackChain(decision.provider, cleanFallback(settings.fallback), fallbackEligible(known), cooldowns);
            const orchestratorChain = planned.chain;
            if (planned.skipped.length && orchestratorChain[0] && orchestratorChain[0] !== decision.provider) {
              const first = planned.skipped.find((item) => item.brain === decision.provider) ?? planned.skipped[0];
              notices.get(slug)?.(skippedNote(first, orchestratorChain[0], Date.now(), settings.timezone), { fallback: true });
            }
            const savedLines = readOrchestratorMemory(options.dataDir).entries.map((entry) => `${entry.label}: ${entry.text}`);
            const savedFull = savedLines.join("\n");
            const saved = settings.sendAllMemory === true || savedFull.length <= MEMORY_CAP
              ? savedFull
              : trimMemoryLines(savedLines, body, MEMORY_CAP);
            const digest = otherChatDigest(options.dataDir, settings, { query: body, all: settings.sendAllMemory === true });
            const memory = [saved, digest ? `Other chats:\n${digest}` : ""].filter(Boolean).join("\n");
            const missing = missingConnectorAnswer(body, catalog);
            if (missing) {
              remember({
                id: assistantId,
                role: "assistant",
                text: missing,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                model: decision.label,
                modelReason: decision.reason,
              });
              push({ type: "done", text: missing });
              finishQueue();
              return;
            }
            const fast = settings.fastMyBot !== false && !needsPlanner(body, catalog, matched.map((item) => item.match));
            if (fast) {
              const directPrompt = memory ? `${modelNote}\n\nMemory:\n${memory}` : modelNote;
              const reply = await askWithFallback(decision.provider, decision.model, directPrompt, controller.signal, slug, gate, "answer");
              if (!reply.ok) throw new Error(reply.error);
              logTurn(slug, reply.brain, reply.model, null, null);
              const pageReply = saveStructuredPage(slug, body, reply.text);
              remember({
                id: assistantId,
                role: "assistant",
                text: pageReply.text,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                model: reply.model,
                modelReason: decision.reason,
                ...(pageReply.page ? { page: pageReply.page } : {}),
              });
              push({ type: "done", text: pageReply.text, ...(pageReply.page ? { page: pageReply.page } : {}) });
              finishQueue();
              return;
            }
            type BackgroundJob = {
              name: string;
              done: boolean;
              text: string;
              failed: boolean;
              promise: Promise<string>;
            };
            const backgroundJobs: BackgroundJob[] = [];
            let replyClosed = false;
            const appendFollowUp = (text: string, role: "assistant" | "error" = "assistant") => {
              const clean = redact(text).trim();
              if (!clean) return;
              const stored = loadMessages(options.dataDir, slug);
              stored.push({
                id: randomUUID(),
                role,
                text: clean,
                createdAt: new Date().toISOString(),
                parentId: userMessage.id,
                attachments: [],
                reactions: [],
                ...(role === "assistant" ? { model: decision.label, modelReason: decision.reason } : {}),
              });
              saveMessages(options.dataDir, slug, stored);
              options.onChatChanged?.(slug);
            };
            const delivered = new Set<BackgroundJob>();
            const settleBackground = () => {
              if (backgroundJobs.some((job) => !job.done)) {
                holdLive = true;
                liveActivity.set(slug, { text: "Finishing the task…", at: Date.now(), turn: liveTurn, startedAt });
                return;
              }
              holdLive = false;
              if (liveActivity.get(slug)?.turn === liveTurn) {
                liveActivity.delete(slug);
                activities.delete(slug);
              }
            };
            const deliverJob = (job: BackgroundJob) => {
              if (!job.done || delivered.has(job)) return;
              delivered.add(job);
              appendFollowUp(job.text || `${job.name} finished with no result.`, job.failed ? "error" : "assistant");
            };
            const result = await orchestrate({
              text: modelNote,
              memory,
              tools: catalog,
              order: orchestratorChain,
              ask: async (brain, prompt, purpose = "plan") => {
                const lead = brain === decision.provider;
                const cooling = cooldowns.active(brain);
                if (cooling && brain !== orchestratorChain.at(-1)) return { ok: false, error: cooling.detail || "That brain is at its limit." };
                const reply = await askBrain(brain, lead ? decision.model : "", prompt, controller.signal, slug, gate, { fallback: !lead, purpose });
                if (reply.ok) {
                  cooldowns.clear(brain);
                  lastBrain.set(slug, brain);
                  return reply;
                }
                if (reply.failure.signIn || !shouldAdvance(reply.failure.reason)) {
                  return { ok: false, error: reply.failure.signIn ? signInPrompt(reply.failure.brain) : reply.error, stop: true };
                }
                if (reply.failure.reason === "limit" || reply.failure.reason === "offline") cooldowns.note(reply.failure);
                const next = orchestratorChain[orchestratorChain.indexOf(brain) + 1] ?? null;
                notices.get(slug)?.(fallbackNote(reply.failure, next, Date.now(), settings.timezone), { fallback: true });
                return reply;
              },
              requiresAsk: (step) => reviewDecision(settings.autoReview, step) === "ask",
              invoke: (step) => executeTool(step, controller.signal),
              approve: (step) => {
                const text = `${step.name} ${step.action} ${step.input}`;
                const review = reviewDecision(settings.autoReview, step);
                const verdict = accessDecision(accessLevel(), text, review);
                if (verdict === "deny") return Promise.resolve(false);
                if (looksLikeShell(text) && verdict === "once") return Promise.resolve(true);
                if (review === "allow") return Promise.resolve(true);
                return new Promise<boolean>((resolve) => {
                const key = `${slug}:${requestId}:${step.id}`;
                remember({
                  id: key,
                  role: "approval",
                  text: `${step.name} wants to ${step.action}. ${summarizeInput(step.input)}`,
                  createdAt: new Date().toISOString(),
                  parentId: userMessage.id,
                  attachments: [],
                  reactions: [],
                  approvalState: "pending",
                });
                push({ type: "approval", id: key, text: `${step.name} wants to ${step.action}. ${summarizeInput(step.input)}` });
                approvals.set(key, (choice) => resolve(choice === "once"));
                controller.signal.addEventListener("abort", () => resolve(false));
              });
              },
              onStep: (step) => {
                remember({
                  id: randomUUID(),
                  role: "tool",
                  text: `${step.tool}: ${step.result}`,
                  createdAt: new Date().toISOString(),
                  parentId: userMessage.id,
                  attachments: [],
                  reactions: [],
                  step,
                });
                push({ type: "step", ...step });
              },
              onBackground: (step) => {
                const id = randomUUID();
                const task: TaskRecord = {
                  id,
                  title: summarizeInput(step.input) || step.name,
                  tool: step.name,
                  status: "running",
                  logs: ["Started."],
                  createdAt: new Date().toISOString(),
                  finishedAt: null,
                };
                writeTasks(options.dataDir, [task, ...readTasks(options.dataDir)]);
                const abort = new AbortController();
                taskStops.set(id, abort);
                const job: BackgroundJob = {
                  name: step.name,
                  done: false,
                  text: "",
                  failed: false,
                  promise: Promise.resolve(""),
                };
                job.promise = executeTool(step, abort.signal).then((output) => {
                  const clean = redact(output);
                  const logs = [redactLog(output)];
                  const tasks = readTasks(options.dataDir).map((item) => item.id === id ? { ...item, status: "done" as const, logs, finishedAt: new Date().toISOString() } : item);
                  writeTasks(options.dataDir, tasks);
                  job.done = true;
                  job.text = clean;
                  if (replyClosed) {
                    deliverJob(job);
                    settleBackground();
                  } else {
                    remember({
                      id: randomUUID(),
                      role: "status",
                      text: `${step.name} finished. ${summarizeInput(clean)}`,
                      createdAt: new Date().toISOString(),
                      parentId: userMessage.id,
                      attachments: [],
                      reactions: [],
                    });
                  }
                  options.onTaskDone?.(`${step.name} finished.`);
                  return clean;
                }).catch((error: Error) => {
                  const message = abort.signal.aborted
                    ? `${step.name} was stopped before it finished.`
                    : `${step.name} could not finish. ${error.message || "Try again."}`;
                  const tasks = readTasks(options.dataDir).map((item) => item.id === id ? { ...item, status: abort.signal.aborted ? "cancelled" as const : "failed" as const, logs: [error.message], finishedAt: new Date().toISOString() } : item);
                  writeTasks(options.dataDir, tasks);
                  job.done = true;
                  job.failed = true;
                  job.text = message;
                  if (replyClosed) {
                    deliverJob(job);
                    settleBackground();
                  } else {
                    remember({
                      id: randomUUID(),
                      role: "error",
                      text: message,
                      createdAt: new Date().toISOString(),
                      parentId: userMessage.id,
                      attachments: [],
                      reactions: [],
                    });
                  }
                  return message;
                }).finally(() => taskStops.delete(id));
                backgroundJobs.push(job);
                return job.promise;
              },
            });
            logTurn(slug, decision.provider || "hermes", result.model || decision.label, null, null);
            const finishedJobs = backgroundJobs.filter((job) => job.done);
            const pendingJobs = backgroundJobs.filter((job) => !job.done);
            let answer = result.text;
            if (finishedJobs.length && !pendingJobs.length) {
              const facts = finishedJobs.map((job) => job.text).filter(Boolean).join("\n\n");
              if (facts && (looksLikeUnansweredFollowUp(answer) || finishedJobs.some((job) => job.failed))) {
                answer = facts;
              } else if (facts && !answer.includes(facts.slice(0, 40))) {
                answer = `${answer.trim()}\n\n${facts}`.trim();
              }
            } else if (pendingJobs.length && looksLikeUnansweredFollowUp(answer)) {
              answer = `${pendingJobs.map((job) => job.name).join(" and ")} ${pendingJobs.length === 1 ? "is" : "are"} still working. The result will appear in this chat.`;
            } else if (finishedJobs.some((job) => job.failed) && looksLikeUnansweredFollowUp(answer)) {
              answer = finishedJobs.map((job) => job.text).join("\n");
            }
            const pageReply = saveStructuredPage(slug, body, answer);
            remember({
              id: assistantId,
              role: "assistant",
              text: pageReply.text,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              model: result.model || decision.label,
              modelReason: decision.reason,
              ...(pageReply.page ? { page: pageReply.page } : {}),
            });
            push({ type: "done", text: pageReply.text, ...(pageReply.page ? { page: pageReply.page } : {}) });
            replyClosed = true;
            for (const job of backgroundJobs) {
              if (!job.done) continue;
              if (!job.failed && pageReply.text.includes(job.text.slice(0, Math.min(40, job.text.length)))) {
                delivered.add(job);
                continue;
              }
              if (job.failed && pageReply.text.includes(job.text.slice(0, Math.min(40, job.text.length)))) {
                delivered.add(job);
                continue;
              }
              deliverJob(job);
            }
            if (backgroundJobs.some((job) => !job.done)) settleBackground();
          } catch (error) {
            const message = error instanceof Error ? readableHermesError(redact(error.message)) : "Elevate OS could not answer. Try again.";
            remember({
              id: randomUUID(),
              role: "error",
              text: message,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
            });
            push({ type: "error", text: message });
          }
          finishQueue();
          return;
        }
        let last: Error = new Error("Hermes could not answer. Try again.");
        let hermesSwitched = false;
        for (let attempt = 0; attempt < providers.length; attempt += 1) {
          assistant = "";
          try {
            const result = await gatewayTurn({
              profile: slug,
              sessionSlug: slug,
              text: modelNote,
              history: earlierTranscript(loadMessages(options.dataDir, slug)),
              // Replies from Claude, ChatGPT, Grok or Ollama in this chat (texting turns, a manual pick)
              // never reached this Hermes session. Hermes' own replies carry its model name instead.
              missed: contextSinceOwnReply(loadMessages(options.dataDir, slug), (label) => !isAnswerRoute(label)),
              provider: providers[attempt],
              signal: controller.signal,
              onUsage: (payload) => {
                // Hermes's plan gauge is the Nous Portal plan; never file it under another brain.
                if (brainForHermesProvider(providers[attempt] || primary) === "nous") meter.observe(parseHermesPlanGauge(payload, "nous"));
              },
              onEvent: (event) => {
                if (event.type === "status" && event.fallback) {
                  // Hermes switched brains inside this turn (its own fallback_providers chain).
                  hermesSwitched = true;
                  notices.get(slug)?.(event.text, { fallback: true });
                  return;
                }
                if (event.type === "activity") {
                  activities.get(slug)?.(event.text);
                  return;
                }
                if (event.type === "delta") assistant = event.text;
                if (event.type === "tool") {
                  notices.get(slug)?.(`Working on ${event.name}.`);
                  remember({
                    id: randomUUID(),
                    role: "tool",
                    text: event.name,
                    createdAt: new Date().toISOString(),
                    parentId: userMessage.id,
                    attachments: [],
                    reactions: [],
                  });
                }
                push(event);
              },
              gate,
            });
            if (!stillThisTurn()) {
              finishQueue();
              return;
            }
            const stored = loadMessages(options.dataDir, slug);
            const stamp = gatewayStamp({ configured: readModelConfig(requireProfile(slug)).model || "", actual: result.model, switched: hermesSwitched });
            const spoken = stamp?.model || "";
            logTurn(slug, providers[attempt] || "hermes", spoken || "hermes", result.inputTokens, result.outputTokens);
            const saved = saveStructuredPage(slug, body, result.text);
            stored.push({
              id: assistantId,
              role: "assistant",
              text: saved.text,
              createdAt: new Date().toISOString(),
              parentId: userMessage.id,
              attachments: [],
              reactions: [],
              model: spoken || undefined,
              modelReason: stamp?.reason,
              ...(saved.page ? { page: saved.page } : {}),
            });
            saveMessages(options.dataDir, slug, stored);
            push({ type: "done", text: saved.text, ...(saved.page ? { page: saved.page } : {}) });
            finishQueue();
            return;
          } catch (error) {
            last = error instanceof Error ? error : new Error("Hermes could not answer. Try again.");
            const parameter = last instanceof HermesRequestError && last.parameter;
            if (parameter && attempt === 0 && providers.length > 1) {
              push({ type: "status", text: "The model rejected a parameter. Trying ChatGPT." });
              continue;
            }
            break;
          }
        }
        const message = last instanceof ProtectedProfileError || last instanceof HermesGuardError || last instanceof HermesRequestError
          ? last.message
          : readableHermesError(redact(last.message));
        if (!stillThisTurn()) {
          finishQueue();
          return;
        }
        const stored = loadMessages(options.dataDir, slug);
        // A "not processed" notice is Hermes' error text, not a reply. Keep it out of history.
        if (assistant.trim() && !(last instanceof HermesNotProcessedError) && !isBareProviderCode(assistant) && !looksLikeSkillDump(assistant)) {
          stored.push({
            id: assistantId,
            role: "assistant",
            text: assistant,
            createdAt: new Date().toISOString(),
            parentId: userMessage.id,
            attachments: [],
            reactions: [],
          });
        }
        stored.push({
          id: randomUUID(),
          role: "error",
          text: message,
          createdAt: new Date().toISOString(),
          parentId: userMessage.id,
          attachments: [],
          reactions: [],
        });
        saveMessages(options.dataDir, slug, stored);
        push({ type: "error", text: message });
        finishQueue();
      })().finally(() => {
        if (stops.get(slug) === controller) stops.delete(slug);
      });

      while (!ended || queue.length) {
        if (queue.length === 0) {
          const next = await new Promise<ChatEvent | null>((resolve) => { waiting = resolve; });
          if (next) yield next;
          continue;
        }
        yield queue.shift()!;
      }
    },
    stop(slug: string) {
      stops.get(slug)?.abort();
      claudeWarm.killSlug(slug);
    },
    releaseWarm() {
      claudeWarm.killAll();
    },
    clearChat(slug: string) {
      assertChat(slug);
      chatEpoch.set(slug, (chatEpoch.get(slug) ?? 0) + 1);
      stops.get(slug)?.abort();
      for (const [id, resolve] of [...approvals]) {
        if (!id.startsWith(`${slug}:`)) continue;
        approvals.delete(id);
        resolve("deny");
      }
      for (const [id, resolve] of [...clarifies]) {
        if (!id.startsWith(`${slug}:`)) continue;
        clarifies.delete(id);
        resolve({});
      }
      writeSubscriptionSession(options.dataDir, `${slug}:claude`, null);
      writeSubscriptionSession(options.dataDir, `${slug}:chatgpt`, null);
      claudeWarm.killSlug(slug);
      writeSubscriptionSession(options.dataDir, `${slug}:grok`, null);
      forgetGatewaySessions(options.dataDir, slug);
      saveMessages(options.dataDir, slug, []);
      recordClearedChat(options.dataDir, slug);
      return [];
    },
    answerClarify(id: string, answers: Record<string, string>) {
      const resolve = clarifies.get(id);
      if (!resolve) return false;
      clarifies.delete(id);
      const clean: Record<string, string> = {};
      for (const [qid, value] of Object.entries(answers || {})) {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(qid) || typeof value !== "string") continue;
        const text = value.trim().slice(0, 2000);
        if (text) clean[qid] = text;
      }
      const answer = Object.values(clean).join("\n");
      const slug = id.split(":")[0] || "";
      if (slug) {
        const stored = loadMessages(options.dataDir, slug).map((message) => (
          message.id === id && message.clarify
            ? {
              ...message,
              clarify: { ...message.clarify, state: "answered" as const, answer },
              question: message.question ? { ...message.question, picked: answer } : message.question,
            }
            : message
        ));
        saveMessages(options.dataDir, slug, stored);
      }
      resolve(clean);
      return true;
    },
    answerApproval(id: string, choice: "once" | "deny") {
      const resolve = approvals.get(id);
      if (!resolve) return false;
      approvals.delete(id);
      const decided: "once" | "deny" = choice === "once" ? "once" : "deny";
      const slug = id.split(":")[0];
      if (slug) {
        const stored = loadMessages(options.dataDir, slug).map((message) => (
          message.id === id ? { ...message, approvalState: decided } : message
        ));
        saveMessages(options.dataDir, slug, stored);
      }
      resolve(decided);
      return true;
    },
    async gateway(): Promise<GatewaySnapshot> {
      if (
        gatewayCache
        && gatewayCache.bin === settings.hermesBin
        && gatewayCache.home === settings.hermesHome
        && Date.now() - gatewayCache.at < 4000
      ) {
        return gatewayCache.snapshot;
      }
      if (gatewayInflight) return gatewayInflight;
      gatewayInflight = (async () => {
        const binaryFound = existsSync(settings.hermesBin);
        const homeFound = existsSync(settings.hermesHome);
        let hermesVersion: string | null = null;
        let detail: string;
        let reachable = false;
        const connecting = false;
        let started = false;
        let provider: string | null = null;
        let model: string | null = null;
        let statusText = "";
        if (binaryFound) {
          const run = runner();
          const [version, status, gatewayStatus] = await Promise.all([
            run.run(["--version"], 10000),
            run.run(["status"], 20000),
            gatewayStatusCheck(run),
          ]);
          hermesVersion = redact(version.stdout || version.stderr).split(/\r?\n/)[0] || null;
          statusText = `${status.stdout}\n${status.stderr}`;
          const parsed = parseModelLine(statusText);
          provider = parsed.provider;
          model = parsed.model;
          reachable = gatewayLooksUp(gatewayStatus.code, gatewayStatus.stdout, gatewayStatus.stderr);
          if (!reachable && gatewayStatus.code === 124) {
            // Still timing out after a retry: the status is unknown, so do not start anything.
            const before = gatewayCache && gatewayCache.bin === settings.hermesBin && gatewayCache.home === settings.hermesHome ? gatewayCache.snapshot : null;
            if (before?.reachable) {
              reachable = true;
              detail = "The Hermes gateway is running (slow to answer).";
            } else {
              detail = gatewayStatusDetail(false, false, gatewayStatus.stdout, gatewayStatus.stderr);
            }
          } else {
            if (!reachable) {
              const ensured = await startGatewayIfNeeded(run, false);
              reachable = ensured.reachable;
              started = ensured.started;
            }
            detail = gatewayStatusDetail(reachable, started, gatewayStatus.stdout, gatewayStatus.stderr);
          }
        } else {
          detail = "Hermes was not found at the path in Settings.";
        }
        const fallback = listProfileLocations(settings.hermesHome)[0];
        if (fallback && !provider && !model) {
          const fromFile = readModelConfig(fallback.directory);
          provider = fromFile.provider;
          model = fromFile.model;
        }
        const auth = mergeAuth(authPresence(settings.hermesHome), authFromStatus(statusText));
        const snapshot: GatewaySnapshot = {
          reachable,
          connecting,
          detail,
          hermesVersion,
          binaryPath: settings.hermesBin,
          binaryFound,
          home: settings.hermesHome,
          homeFound,
          provider,
          model,
          nousAuth: auth.nous,
          chatgptAuth: auth.chatgpt,
        };
        gatewayCache = { bin: settings.hermesBin, home: settings.hermesHome, at: Date.now(), snapshot };
        return snapshot;
      })().finally(() => {
        gatewayInflight = null;
      });
      return gatewayInflight;
    },
    async connections() {
      const gateway = await this.gateway();
      const version = gateway.hermesVersion && !/[\\/]/.test(gateway.hermesVersion) ? gateway.hermesVersion : null;
      return {
        reachable: gateway.reachable,
        hermesVersion: version,
        nousAuth: gateway.nousAuth,
        chatgptAuth: gateway.chatgptAuth,
        bots: this.listBots().filter((bot) => !bot.hidden).map((bot) => {
          const last = bot.slug === ORCHESTRATOR_ID
            ? [...loadMessages(options.dataDir, ORCHESTRATOR_ID)].reverse().find((message) => message.role === "assistant" && isAnswerRoute(message.model))
            : undefined;
          return {
            slug: bot.slug,
            displayName: bot.displayName,
            provider: last?.model ?? bot.provider,
            model: last ? null : bot.model,
            protected: bot.protected,
          };
        }),
      };
    },
    async requestApproval(title: string, detail: string): Promise<boolean> {
      return askApproval(title.slice(0, 80), detail.slice(0, 500));
    },
    note(text: string): void {
      const clean = redactLog(text).trim();
      if (!clean) return;
      const stored = loadMessages(options.dataDir, ORCHESTRATOR_ID);
      stored.push({
        id: randomUUID(),
        role: "assistant",
        text: clean,
        createdAt: new Date().toISOString(),
        parentId: null,
        attachments: [],
        reactions: [],
      });
      saveMessages(options.dataDir, ORCHESTRATOR_ID, stored);
    },
    async externalCall(toolId: string, task: string): Promise<string> {
      if (toolId === "t3" && !options.t3) return T3_ONLY_ON_ELEVATION;
      const tool = capabilityList().find((item) => item.id === toolId && item.enabled && item.runnable);
      if (!tool) return "That tool is not connected.";
      const input = task.trim().slice(0, 2000);
      if (!input) return "The request was empty.";
      const risk = riskIn(input, tool);
      const step: PlanStep = {
        id: randomUUID(),
        toolId: tool.id,
        name: tool.name,
        action: risk ?? "ask",
        input,
        risky: risk !== null,
        risk,
        background: false,
      };
      if (!mayRun(step, false)) {
        const key = `${ORCHESTRATOR_ID}:${randomUUID()}:${step.id}`;
        const text = `${step.name} wants to ${step.action}. ${summarizeInput(step.input)}`;
        const stored = loadMessages(options.dataDir, ORCHESTRATOR_ID);
        stored.push({
          id: key,
          role: "approval",
          text,
          createdAt: new Date().toISOString(),
          parentId: null,
          attachments: [],
          reactions: [],
          approvalState: "pending",
        });
        saveMessages(options.dataDir, ORCHESTRATOR_ID, stored);
        options.onExternalApproval?.({ id: key, title: step.name, detail: summarizeInput(step.input) });
        const approved = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), 180_000);
          approvals.set(key, (choice) => {
            clearTimeout(timer);
            resolve(choice === "once");
          });
        });
        if (!mayRun(step, approved)) return "Denied. This step did not run.";
      }
      return redact(await runTool(step, AbortSignal.timeout(120_000)));
    },
    async usage(): Promise<UsageReport> {
      const local = usageBreakdown(options.dataDir);
      let result: { code: number; stdout: string; stderr: string };
      try {
        result = await runner().run(["usage", "--json"], 20000);
      } catch (error) {
        return {
          available: false,
          error: error instanceof Error ? redact(error.message) : "Hermes did not report usage.",
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          apiCalls: null,
          model: null,
          provider: null,
          local,
        };
      }
      const parsed = parseUsage(result.stdout);
      if (!parsed) {
        return {
          available: false,
          error: result.code === 0 ? "Hermes did not report usage counts." : redact(result.stderr || result.stdout || "Hermes did not report usage."),
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          apiCalls: null,
          model: null,
          provider: null,
          local,
        };
      }
      return { available: true, error: null, ...parsed, local };
    },
  };
}
