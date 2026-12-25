import type { BrainAccessLevel } from "./brain-access";
import type { BrainId } from "./brain";
import type { FallbackSettings } from "./fallback";
import type { ImaginationSettings } from "./imagination";
import type { T3Settings } from "./t3";
import type { ElevationWorkspaceConfig } from "./elevation";
import type { DrivesSettings } from "./drives";
import type { DeskCalendarPrefs } from "./desk-calendar";
import type { ModelChoice, RouteTable } from "./models";
import type { RegistryTool } from "./registry";
import type { ThemeColorsId } from "./theme-colors";
import type { BackdropId } from "./backdrop";
import type { ToolSpec } from "./tools";

export const APP_VERSION = "0.16.19";

export type HeaderIconChoice = "logo" | "bell" | "mic";

export type ThemeChoice = "light" | "dark" | "system";
export type { ThemeColorsId } from "./theme-colors";
export type { BackdropId } from "./backdrop";

export type BotAppearance = {
  displayName?: string;
  title?: string;
  avatar?: string;
  notifications?: boolean;
  speakReplies?: boolean | null;
  privateChats?: boolean;
  connectorAccounts?: string[];
  /** "#RRGGBB" picked by the owner. Missing means the default from src/shared/bot-color.ts. A patch with null goes back to the default. */
  color?: string | null;
};

export type DeskSection = {
  id: string;
  name: string;
  profiles: string[];
};

export type WindowState = {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
  rightOpen: boolean;
  leftOpen?: boolean;
  compact?: boolean;
  leftRailWidth?: number;
  rightRailWidth?: number;
  rightRailOrder?: string[];
};

export type DeskSettings = {
  schema: number;
  theme: ThemeChoice;
  themeColors: ThemeColorsId;
  /** True once the owner picked a colour set in Settings. Never migrated after that. */
  themeColorsChosen?: boolean;
  /** Set when the 0.14.0 one-time switch to Cortana has been considered for this file. */
  themeColorsMigrated014?: boolean;
  /** Atmospheric background behind the shell. Default Clean Solid. */
  backdrop: BackdropId;
  /** Relative path of a copied custom photo, such as backdrop/custom.jpg. Empty when none is saved. */
  backdropImage: string;
  accent: string;
  language: "en";
  notifications: boolean;
  headerIcon?: HeaderIconChoice;
  sounds: boolean;
  hardwareAcceleration: boolean;
  openAtLogin: boolean;
  spellCheck: boolean;
  microphone: string;
  speakReplies: boolean;
  speechEngine: "windows" | "piper" | "edge";
  speechVoice: string;
  speechRate: number;
  whisperDevice: "cpu" | "gpu";
  timezone: string;
  sendWithCtrlEnter: boolean;
  autoReview: string;
  /** How far every brain may go on this computer without a prompt. Default Full access (no prompts). */
  brainAccess?: BrainAccessLevel;
  hermesBin: string;
  hermesHome: string;
  updateChannel: "stable";
  pinned: string[];
  pinnedTools: string[];
  tools: ToolSpec[];
  hidden: string[];
  sections: DeskSection[];
  bots: Record<string, BotAppearance>;
  drafts: Record<string, string>;
  readAt: Record<string, string>;
  window: WindowState;
  lastProfile: string | null;
  brain?: BrainId;
  claudeModel?: string;
  /** Plain Elevate OS messages skip the planner. Default on. Off restores the always-plan path. */
  fastMyBot?: boolean;
  /** Send every shared fact and the full other-chat digest. Default off. */
  sendAllMemory?: boolean;
  /** Keep one Claude process warm between turns. Experimental. Default off. */
  keepClaudeWarm?: boolean;
  useClaudeSubscription?: boolean;
  useChatgptSubscription?: boolean;
  useGrokSubscription?: boolean;
  /** Brain fallback: on a limit, missing CLI, or offline brain, try the next one. A real sign-out shows Sign in and stays. Never a paid API key. */
  fallback?: FallbackSettings;
  modelDefault?: ModelChoice;
  chatModels?: Record<string, ModelChoice>;
  routeTable?: RouteTable;
  disabledTools?: string[];
  customCapabilities?: RegistryTool[];
  imagination?: ImaginationSettings;
  t3?: T3Settings;
  googleClientId?: string;
  googleClientSecret?: string;
  microsoftClientId?: string;
  /** When false (default), standard Elevate OS is unchanged — no Workspaces rail item. */
  elevationWorkspaceEnabled?: boolean;
  elevation?: ElevationWorkspaceConfig;
  drives?: DrivesSettings;
  /** Side-rail calendar: hidden account ids and the main calendar account. */
  calendarRail?: DeskCalendarPrefs;
};

export type BotSummary = {
  slug: string;
  displayName: string;
  title: string;
  description: string;
  avatar: string;
  protected: boolean;
  pinned: boolean;
  hidden: boolean;
  sectionId: string | null;
  preview: string;
  previewAt: string | null;
  unread: number;
  model: string | null;
  provider: string | null;
  directory: string;
  /** The bot's accent colour, always filled in by the desk (saved or default). Optional for older stubs. */
  color?: string;
};

export type AttachmentRef = {
  name: string;
  path: string;
  /** Size on this computer, when it was known. */
  bytes?: number;
};

export type DeskDraft = {
  channel: string;
  account?: string;
  from?: string;
  recipients: string;
  subject: string;
  body: string;
  state: "pending" | "sent" | "discarded";
};

export type DeskQuestion = {
  prompt: string;
  options: string[];
  picked: string;
};

export type ClarifyQuestion = {
  qid: string;
  question: string;
  choices: string[];
};

export type DeskClarify = {
  state: "pending" | "answered";
  answer: string;
  questions: ClarifyQuestion[];
};

export type DeskMessage = {
  id: string;
  role: "user" | "assistant" | "status" | "tool" | "approval" | "error";
  text: string;
  createdAt: string;
  parentId: string | null;
  attachments: AttachmentRef[];
  reactions: string[];
  approvalState?: "pending" | "once" | "deny";
  step?: { tool: string; input: string; result: string; state: "running" | "done" | "denied" };
  model?: string;
  modelReason?: string;
  notice?: boolean;
  /** A brain-fallback note ("Claude hit its 5-hour limit… Switched to ChatGPT."). */
  fallback?: boolean;
  draft?: DeskDraft;
  question?: DeskQuestion;
  clarify?: DeskClarify;
  page?: { id: string; title: string };
  /** A bot that Elevate OS created from this chat, with an Open button. */
  bot?: { slug: string; displayName: string };
  secretForm?: { name: string; state: "open" | "saved" };
  /** Real start (the user's message) and end (the reply) of the work behind this reply. */
  worked?: WorkedSpan;
};

/** ISO timestamps; the "Worked for 34s" stamp is finishedAt minus startedAt. */
export type WorkedSpan = { startedAt: string; finishedAt: string };

export type SkillFile = {
  relativePath: string;
  binary: boolean;
};

export type SkillSummary = {
  folder: string;
  directory: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  essential: boolean;
  files: SkillFile[];
  frontmatterErrors: string[];
};

export type ComputerConfig = {
  mode: "laptop" | "container";
  backend: string;
  image: string;
  cpus: number;
  memoryMb: number;
  volume: string;
  sharedFolder: string;
  protected: boolean;
};

export type ComputerStatus = {
  installed: boolean;
  detail: string;
  installUrl: string | null;
  state: "missing" | "running" | "stopped";
  disk: string | null;
  volume: string;
};

export type DeskRoutine = {
  id: string;
  slug: string;
  name: string;
  match: string;
  prompt: string;
  enabled: boolean;
};

export type VaultEntry = { id: string; name: string };

export type VaultStatus = { protection: string; entries: VaultEntry[] };

export type ChannelView = {
  id: "slack" | "teams" | "email";
  name: string;
  state: "connected" | "not-connected";
  detail: string;
};

export type ScreenStatus = {
  available: boolean;
  detail: string;
  endpoint: string | null;
};

export type MemoryEntry = {
  id: string;
  file: string;
  label: string;
  text: string;
};

export type SharedFact = {
  id: string;
  text: string;
  updatedAt: string;
};

export type LibraryKind = "page" | "media" | "file";

export type LibraryEntry = {
  id: string;
  slug: string;
  name: string;
  kind: LibraryKind;
  createdAt: string;
  pageId: string;
  relativePath: string;
};

export type PageSection =
  | { type: "markdown"; body: string }
  | { type: "table"; caption?: string; columns: string[]; rows: string[][] }
  | { type: "chart"; kind: "bar" | "line" | "pie"; title?: string; labels: string[]; series: { name: string; values: number[] }[] }
  | { type: "checklist"; title?: string; items: { id: string; text: string; done: boolean }[] }
  | { type: "callout"; tone: "info" | "warn" | "ok"; body: string }
  | { type: "stat"; label: string; value: string; hint?: string };

export type PageDocument = {
  title: string;
  sections: PageSection[];
};

export type DeskPage = {
  id: string;
  slug: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  document?: PageDocument;
};

export type MemorySnapshot = {
  entries: MemoryEntry[];
  untouched: string[];
  protected: boolean;
};

export type BackupEntry = {
  id: string;
  at: string;
  bytes: number;
};

export type SaveResult = {
  ok: boolean;
  errors: string[];
  backups: BackupEntry[];
};

export type CronJob = {
  id: string;
  name: string;
  schedule: string;
  paused: boolean | null;
  nextRun: string | null;
  detail: string;
};

export type CronRun = {
  id: string;
  jobId: string | null;
  at: string | null;
  status: string | null;
  detail: string;
};

export type CronSnapshot = {
  ok: boolean;
  error: string | null;
  jobs: CronJob[];
  runs: CronRun[];
};

export type UsageRow = {
  label: string;
  requests: number;
  inputTokens: number | null;
  outputTokens: number | null;
};

export type UsageReport = {
  available: boolean;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  apiCalls: number | null;
  model: string | null;
  provider: string | null;
  local: { byProvider: UsageRow[]; byBot: UsageRow[] };
};

export type DeskGroup = {
  id: string;
  name: string;
  members: string[];
};

export type BotTemplate = {
  kind: "my-bot-template";
  displayName: string;
  title: string;
  description: string;
  avatar: string;
  soul: string;
  provider: string;
  model: string;
};

export type GatewaySnapshot = {
  reachable: boolean;
  connecting?: boolean;
  detail: string;
  hermesVersion: string | null;
  binaryPath: string;
  binaryFound: boolean;
  home: string;
  homeFound: boolean;
  provider: string | null;
  model: string | null;
  nousAuth: "signed-in" | "not-found" | "not-reported";
  chatgptAuth: "signed-in" | "not-found" | "not-reported";
};

export type ChatEvent =
  | { type: "status"; text: string; notice?: boolean; fallback?: boolean }
  | { type: "delta"; text: string }
  | { type: "approval"; id: string; text: string }
  | { type: "clarify"; id: string; prompt: string; questions: ClarifyQuestion[] }
  | { type: "tool"; name: string }
  /** The live status line: the latest step the brain really reported (see src/hermes/activity.ts). */
  | { type: "activity"; text: string }
  | { type: "step"; tool: string; input: string; result: string; state: "running" | "done" | "denied" }
  /** Sent first on every turn: when the work really started (the user's message time). */
  | { type: "start"; startedAt: string }
  | { type: "done"; text: string; worked?: WorkedSpan; page?: { id: string; title: string }; bot?: { slug: string; displayName: string } }
  | { type: "error"; text: string };

export type NewBotInput = {
  displayName: string;
  title: string;
  description: string;
  avatar: string;
  slug: string;
};

export const ACCENT_PRESETS = [
  { id: "blue", label: "Blue", value: "#116dd2" },
  { id: "black", label: "Black", value: "#111111" },
  { id: "teal", label: "Teal", value: "#7ddec4" },
  { id: "amber", label: "Amber", value: "#ffd27a" },
  { id: "rose", label: "Rose", value: "#ffb0c2" },
  { id: "violet", label: "Violet", value: "#d4c4ff" },
] as const;

export const AVATAR_CHOICES = ["✦", "☀", "✎", "☎", "☰", "◆", "●", "▲", "♣", "☆", "⌘", "✉"];
