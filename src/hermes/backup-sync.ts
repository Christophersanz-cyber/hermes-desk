/**
 * Backup sync: the laptop and the backup computer carry the same chats, groups and bots.
 *
 * Strictly additive. A merge never deletes a message, a group, a bot or a file, and it copies any
 * existing file into <dataDir>/sync-backups/<timestamp>/ before it changes it.
 *
 * Only a whitelist travels: chat threads, groups, and for each named Hermes profile its profile.yaml,
 * SOUL.md and the look the owner gave it (name, title, picture, colour, Private). Never .env, auth files,
 * config.yaml, memory databases, tokens, connector accounts or anything else.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { dump as dumpYaml, load as parseYaml } from "js-yaml";
import { cleanBotColor } from "../shared/bot-color";
import { holdsSecret } from "../shared/bot-request";
import { ORCHESTRATOR_ID } from "../shared/registry";
import type { BotAppearance, DeskGroup, DeskMessage } from "../shared/types";
import { atomicWrite } from "./atomic";
import { listGroups } from "./groups";
import { loadMessages, saveMessages } from "./messages";
import { isProfileDirectory, listProfileLocations, profileDirectory } from "./paths";
import { isProtectedProfile } from "./protected";

export const SYNC_SCHEMA = 1;
export const SYNC_SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export const MAX_IMPORT_BYTES = 40 * 1024 * 1024;

const MAX_THREADS = 400;
const MAX_MESSAGES = 20_000;
const MAX_TEXT = 500_000;
const MAX_BOTS = 200;
const MAX_GROUPS = 40;
const MAX_YAML = 20_000;
const MAX_SOUL = 100_000;
const MAX_AVATAR = 180_000;
const ROLES = new Set(["user", "assistant", "status", "tool", "approval", "error"]);

export type SyncBotMeta = { displayName?: string; title?: string; avatar?: string; color?: string; privateChats?: boolean };
export type SyncBot = { profileYaml?: string; soul?: string; meta?: SyncBotMeta };
export type SyncSnapshot = {
  schema: 1;
  exportedAt: string;
  version: string;
  messages: Record<string, DeskMessage[]>;
  groups: DeskGroup[];
  bots: Record<string, SyncBot>;
};

export type SyncSummary = {
  messagesAdded: number;
  messagesUpdated: number;
  threadsChanged: number;
  groupsAdded: number;
  botsCreated: number;
  botsMetaFilled: number;
  rejected: number;
  backupDir: string | null;
};

export type SyncMergeOptions = {
  dataDir: string;
  hermesHome: string;
  snapshot: unknown;
  /** Where files are copied before they change. Default: <dataDir>/sync-backups/<timestamp>. */
  backupDir?: string;
  /** Hand the bot looks that are missing locally to the desk so its in-memory settings stay consistent. Default: edit settings.json directly. */
  applyBotMeta?: (fills: Record<string, SyncBotMeta>) => void;
  /** The local bot looks, when the caller already holds them in memory. */
  localBots?: () => Record<string, BotAppearance>;
};

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function settingsBots(dataDir: string): Record<string, BotAppearance> {
  const parsed = readJson(path.join(dataDir, "settings.json"));
  if (!isRecord(parsed) || !isRecord(parsed.bots)) return {};
  return parsed.bots as Record<string, BotAppearance>;
}

function syncableAvatar(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (value.startsWith("data:")) return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value) && value.length <= MAX_AVATAR ? value : null;
  if (value.length > 32 || /[\\/]/.test(value)) return null;
  return value;
}

function metaFrom(entry: BotAppearance | undefined): SyncBotMeta | undefined {
  if (!entry || typeof entry !== "object") return undefined;
  const meta: SyncBotMeta = {};
  if (typeof entry.displayName === "string" && entry.displayName.trim()) meta.displayName = entry.displayName.slice(0, 80);
  if (typeof entry.title === "string" && entry.title.trim()) meta.title = entry.title.slice(0, 80);
  const avatar = syncableAvatar(entry.avatar);
  if (avatar) meta.avatar = avatar;
  const color = typeof entry.color === "string" ? cleanBotColor(entry.color) : null;
  if (color) meta.color = color;
  if (typeof entry.privateChats === "boolean") meta.privateChats = entry.privateChats;
  return Object.keys(meta).length ? meta : undefined;
}

function readText(file: string, limit: number): string | undefined {
  try {
    if (!existsSync(file) || statSync(file).size > limit * 4) return undefined;
    const text = readFileSync(file, "utf8");
    if (!text.trim() || text.length > limit || holdsSecret(text)) return undefined;
    return text;
  } catch {
    return undefined;
  }
}

function threadFiles(dataDir: string): string[] {
  const dir = path.join(dataDir, "messages");
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".json") && SYNC_SLUG.test(name.slice(0, -5))).map((name) => name.slice(0, -5));
  } catch {
    return [];
  }
}

export function buildSnapshot(input: { dataDir: string; hermesHome: string; version?: string }): SyncSnapshot {
  const messages: Record<string, DeskMessage[]> = {};
  for (const slug of threadFiles(input.dataDir)) {
    const rows = loadMessages(input.dataDir, slug);
    if (rows.length) messages[slug] = rows;
  }
  const looks = settingsBots(input.dataDir);
  const bots: Record<string, SyncBot> = {};
  const home = path.resolve(input.hermesHome);
  for (const profile of listProfileLocations(input.hermesHome)) {
    if (profile.slug === "default" || path.resolve(profile.directory) === home) continue;
    if (!SYNC_SLUG.test(profile.slug) || isProtectedProfile(profile.slug) || profile.slug === ORCHESTRATOR_ID) continue;
    if (Object.keys(bots).length >= MAX_BOTS) break;
    const bot: SyncBot = {};
    const yaml = readText(path.join(profile.directory, "profile.yaml"), MAX_YAML);
    const soul = readText(path.join(profile.directory, "SOUL.md"), MAX_SOUL);
    if (yaml) bot.profileYaml = yaml;
    if (soul) bot.soul = soul;
    const meta = metaFrom(looks[profile.slug]);
    if (meta) bot.meta = meta;
    bots[profile.slug] = bot;
  }
  return {
    schema: SYNC_SCHEMA,
    exportedAt: new Date().toISOString(),
    version: input.version ?? "",
    messages,
    groups: listGroups(input.dataDir),
    bots,
  };
}

/** A message that is safe to store, or null. Core fields are checked; the rest of a DeskMessage rides along. */
export function cleanSyncMessage(value: unknown): DeskMessage | null {
  if (!isRecord(value)) return null;
  const { id, role, text, createdAt } = value;
  if (typeof id !== "string" || !id || id.length > 200) return null;
  if (typeof role !== "string" || !ROLES.has(role)) return null;
  if (typeof text !== "string" || text.length > MAX_TEXT) return null;
  if (typeof createdAt !== "string" || createdAt.length > 64 || Number.isNaN(Date.parse(createdAt))) return null;
  if (value.parentId !== null && value.parentId !== undefined && typeof value.parentId !== "string") return null;
  const attachments = Array.isArray(value.attachments) ? value.attachments.filter(isRecord).slice(0, 50) : [];
  const reactions = Array.isArray(value.reactions) ? value.reactions.filter((item): item is string => typeof item === "string").slice(0, 50) : [];
  if (value.approvalState !== undefined && value.approvalState !== "pending" && value.approvalState !== "once" && value.approvalState !== "deny") return null;
  return { ...(value as unknown as DeskMessage), parentId: (value.parentId as string | null | undefined) ?? null, attachments: attachments as DeskMessage["attachments"], reactions };
}

export function cleanSyncGroup(value: unknown): DeskGroup | null {
  if (!isRecord(value)) return null;
  const { id, name, members } = value;
  if (typeof id !== "string" || !/^[a-z0-9]{8}$/.test(id) || typeof name !== "string" || !name.trim()) return null;
  if (!Array.isArray(members)) return null;
  const clean = [...new Set(members.filter((slug): slug is string => typeof slug === "string" && SYNC_SLUG.test(slug)))].slice(0, 8);
  if (!clean.length) return null;
  return { id, name: name.replace(/\s+/g, " ").trim().slice(0, 60), members: clean };
}

function byTime(a: DeskMessage, b: DeskMessage): number {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

/** Union by id. The local copy wins, unless the remote text is longer or a local approval is still pending and the remote one is settled. */
export function mergeThread(local: DeskMessage[], remote: DeskMessage[]): { messages: DeskMessage[]; added: number; updated: number } {
  const merged = new Map<string, DeskMessage>();
  for (const message of local) if (!merged.has(message.id)) merged.set(message.id, message);
  let added = 0;
  let updated = 0;
  for (const incoming of remote) {
    const have = merged.get(incoming.id);
    if (!have) {
      merged.set(incoming.id, incoming);
      added += 1;
    } else if (incoming.text.length > have.text.length || (have.approvalState === "pending" && incoming.approvalState !== "pending")) {
      merged.set(incoming.id, incoming);
      updated += 1;
    }
  }
  // Array.prototype.sort is stable, so equal timestamps keep the local order first.
  const messages = [...merged.values()].sort(byTime);
  return { messages, added, updated };
}

class Backups {
  private made: string | null = null;
  constructor(private readonly dir: string) {}
  get used(): string | null {
    return this.made;
  }
  copy(source: string, relative: string): void {
    if (!existsSync(source)) return;
    const dest = path.join(this.dir, relative);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(source, dest);
    this.made = this.dir;
  }
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

/** A model block from the local default profile that holds no key or token, or null. */
function safeModelBlock(hermesHome: string): unknown | null {
  try {
    const file = path.join(hermesHome, "config.yaml");
    if (!existsSync(file) || statSync(file).size > 400_000) return null;
    const parsed = parseYaml(readFileSync(file, "utf8"));
    if (!isRecord(parsed) || parsed.model === undefined || parsed.model === null) return null;
    const block = parsed.model;
    if (typeof block !== "string" && !isRecord(block)) return null;
    const text = JSON.stringify(block);
    if (text.length > 2000 || holdsSecret(text) || /key|token|secret|password|credential/i.test(text.replace(/"(?:default|model|provider|base_url)"/gi, ""))) return null;
    return block;
  } catch {
    return null;
  }
}

function applyMetaToFile(dataDir: string, fills: Record<string, SyncBotMeta>): void {
  const file = path.join(dataDir, "settings.json");
  const read = readJson(file);
  // A missing file starts a new one; a file that cannot be read is left exactly as it is.
  if (existsSync(file) && !isRecord(read)) return;
  const parsed = isRecord(read) ? read : {};
  const bots = isRecord(parsed.bots) ? { ...parsed.bots } : {};
  for (const [slug, fill] of Object.entries(fills)) {
    bots[slug] = { ...(isRecord(bots[slug]) ? bots[slug] : {}), ...fill };
  }
  atomicWrite(file, `${JSON.stringify({ ...parsed, bots }, null, 2)}\n`);
}

/** The looks in `incoming` that the local entry lacks. Never overrides a field that is already set. */
export function fillMissingBotMeta(local: Record<string, BotAppearance>, incoming: Record<string, SyncBotMeta>): Record<string, SyncBotMeta> {
  const fills: Record<string, SyncBotMeta> = {};
  for (const [slug, meta] of Object.entries(incoming)) {
    const have = local[slug] ?? {};
    const fill: SyncBotMeta = {};
    if (meta.displayName && !have.displayName?.trim()) fill.displayName = meta.displayName;
    if (meta.title && !have.title?.trim()) fill.title = meta.title;
    if (meta.avatar && !have.avatar) fill.avatar = meta.avatar;
    if (meta.color && !have.color) fill.color = meta.color;
    if (Object.keys(fill).length) fills[slug] = fill;
  }
  return fills;
}

function cleanMeta(value: unknown): SyncBotMeta | undefined {
  if (!isRecord(value)) return undefined;
  const meta: SyncBotMeta = {};
  if (typeof value.displayName === "string" && value.displayName.trim()) meta.displayName = value.displayName.trim().slice(0, 80);
  if (typeof value.title === "string" && value.title.trim()) meta.title = value.title.trim().slice(0, 80);
  const avatar = syncableAvatar(value.avatar);
  if (avatar) meta.avatar = avatar;
  const color = typeof value.color === "string" ? cleanBotColor(value.color) : null;
  if (color) meta.color = color;
  return Object.keys(meta).length ? meta : undefined;
}

export function mergeSnapshot(options: SyncMergeOptions): SyncSummary {
  const { dataDir, hermesHome } = options;
  const summary: SyncSummary = { messagesAdded: 0, messagesUpdated: 0, threadsChanged: 0, groupsAdded: 0, botsCreated: 0, botsMetaFilled: 0, rejected: 0, backupDir: null };
  const snapshot = options.snapshot;
  if (!isRecord(snapshot) || snapshot.schema !== SYNC_SCHEMA) throw new Error("That is not a My Bot sync snapshot.");
  const backups = new Backups(options.backupDir ?? path.join(dataDir, "sync-backups", stamp()));

  // Chats.
  const threads = isRecord(snapshot.messages) ? Object.entries(snapshot.messages) : [];
  for (const [slug, rows] of threads.slice(0, MAX_THREADS)) {
    if (!SYNC_SLUG.test(slug) || !Array.isArray(rows)) { summary.rejected += 1; continue; }
    const incoming: DeskMessage[] = [];
    for (const row of rows.slice(0, MAX_MESSAGES)) {
      const clean = cleanSyncMessage(row);
      if (clean) incoming.push(clean); else summary.rejected += 1;
    }
    if (!incoming.length) continue;
    const local = loadMessages(dataDir, slug);
    const result = mergeThread(local, incoming);
    const changed = result.added > 0 || result.updated > 0 || result.messages.some((message, index) => message.id !== local[index]?.id);
    if (!changed) continue;
    backups.copy(path.join(dataDir, "messages", `${slug}.json`), path.join("messages", `${slug}.json`));
    saveMessages(dataDir, slug, result.messages);
    summary.messagesAdded += result.added;
    summary.messagesUpdated += result.updated;
    summary.threadsChanged += 1;
  }

  // Groups.
  if (Array.isArray(snapshot.groups)) {
    const local = listGroups(dataDir);
    const known = new Set(local.map((group) => group.id));
    const fresh: DeskGroup[] = [];
    for (const row of snapshot.groups.slice(0, MAX_GROUPS)) {
      const group = cleanSyncGroup(row);
      if (!group) { summary.rejected += 1; continue; }
      if (known.has(group.id) || local.length + fresh.length >= MAX_GROUPS) continue;
      known.add(group.id);
      fresh.push(group);
    }
    if (fresh.length) {
      const file = path.join(dataDir, "groups.json");
      backups.copy(file, "groups.json");
      atomicWrite(file, `${JSON.stringify({ groups: [...local, ...fresh] }, null, 2)}\n`);
      summary.groupsAdded = fresh.length;
    }
  }

  // Bots.
  const bots = isRecord(snapshot.bots) ? Object.entries(snapshot.bots) : [];
  const looks: Record<string, SyncBotMeta> = {};
  for (const [slug, raw] of bots.slice(0, MAX_BOTS)) {
    if (!SYNC_SLUG.test(slug) || !isRecord(raw)) { summary.rejected += 1; continue; }
    if (isProtectedProfile(slug) || slug === "default" || slug === ORCHESTRATOR_ID) continue;
    const yaml = typeof raw.profileYaml === "string" && raw.profileYaml.length <= MAX_YAML && !holdsSecret(raw.profileYaml) ? raw.profileYaml : undefined;
    const soul = typeof raw.soul === "string" && raw.soul.length <= MAX_SOUL && !holdsSecret(raw.soul) ? raw.soul : undefined;
    if (!profileDirectory(hermesHome, slug)) {
      if (!yaml?.trim() && !soul?.trim()) continue;
      const dir = path.join(path.resolve(hermesHome), "profiles", slug);
      if (path.dirname(dir) !== path.join(path.resolve(hermesHome), "profiles") || existsSync(dir)) { summary.rejected += 1; continue; }
      mkdirSync(dir, { recursive: true });
      if (yaml?.trim()) atomicWrite(path.join(dir, "profile.yaml"), yaml.endsWith("\n") ? yaml : `${yaml}\n`);
      if (soul?.trim()) atomicWrite(path.join(dir, "SOUL.md"), soul.endsWith("\n") ? soul : `${soul}\n`);
      const model = safeModelBlock(hermesHome);
      if (model !== null && !existsSync(path.join(dir, "config.yaml"))) atomicWrite(path.join(dir, "config.yaml"), dumpYaml({ model }));
      if (!isProfileDirectory(dir)) continue;
      summary.botsCreated += 1;
    }
    const meta = cleanMeta(raw.meta);
    if (meta) looks[slug] = meta;
  }
  const fills = fillMissingBotMeta((options.localBots ?? (() => settingsBots(dataDir)))(), looks);
  const fillSlugs = Object.keys(fills);
  if (fillSlugs.length) {
    backups.copy(path.join(dataDir, "settings.json"), "settings.json");
    if (options.applyBotMeta) options.applyBotMeta(fills);
    else applyMetaToFile(dataDir, fills);
    summary.botsMetaFilled = fillSlugs.length;
  }
  summary.backupDir = backups.used;
  return summary;
}
