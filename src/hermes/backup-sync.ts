/**
 * Backup sync: the laptop and the backup computer carry the same chats, groups, bots,
 * memories, skills, pages, routines, avatars, and attachments.
 *
 * Copies any existing file into <dataDir>/sync-backups/<timestamp>/ before changing it.
 * Honors deletion tombstones so cleared chats and deleted groups stay deleted across syncs.
 *
 * Only a whitelist travels: chat threads, groups, deletion tombstones, shared & bot memories,
 * skills, pages, routines, avatars, safe attachments, and for each named Hermes profile its
 * profile.yaml, SOUL.md and the look the owner gave it (name, title, picture, colour, Private).
 * Never .env, auth files, config.yaml, tokens, connector accounts or secrets.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { dump as dumpYaml, load as parseYaml } from "js-yaml";
import { cleanBotColor } from "../shared/bot-color";
import { holdsSecret } from "../shared/bot-request";
import { ORCHESTRATOR_ID } from "../shared/registry";
import type { BotAppearance, DeskGroup, DeskMessage, DeskRoutine, SharedFact } from "../shared/types";
import { atomicWrite, assertInside } from "./atomic";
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
const MAX_AVATAR_FILE_BYTES = 400_000;
const MAX_SKILL_FILES = 50;
const MAX_SKILL_TEXT = 100_000;
const MAX_MEMORY_TEXT = 120_000;
const MAX_PAGES = 100;
const MAX_PAGE_BYTES = 500_000;
const MAX_ROUTINES = 200;
const MAX_ATTACHMENT_FILES = 80;
const MAX_ATTACHMENT_BYTES = 4_000_000;
const MAX_ATTACHMENT_TOTAL_BYTES = 16_000_000;
const AVATAR_REL = /^avatars\/[a-z0-9][a-z0-9_-]{0,63}\.(png|webp)$/i;
const SAFE_SKILL_REL = /^[a-z0-9][a-z0-9._/-]{0,120}$/i;
const SAFE_ATTACH_REL = /^[a-z0-9][a-z0-9._/-]{0,180}$/i;
const ROLES = new Set(["user", "assistant", "status", "tool", "approval", "error"]);

export type SyncBotMeta = { displayName?: string; title?: string; avatar?: string; color?: string; privateChats?: boolean };
export type SyncBotMemories = { memoryMd?: string; userMd?: string };
export type SyncBot = {
  profileYaml?: string;
  soul?: string;
  soulUpdatedAt?: string;
  meta?: SyncBotMeta;
  memories?: SyncBotMemories;
  skills?: Record<string, string>;
};
export type SyncTombstones = {
  clearedChats: Record<string, string>;
  deletedGroups: Record<string, string>;
};
export type SyncOrchestratorMemory = { id: string; label: string; text: string };
export type SyncSnapshot = {
  schema: 1;
  exportedAt: string;
  version: string;
  messages: Record<string, DeskMessage[]>;
  groups: DeskGroup[];
  bots: Record<string, SyncBot>;
  tombstones?: SyncTombstones;
  avatars?: Record<string, string>;
  sharedMemory?: SharedFact[];
  orchestratorMemory?: SyncOrchestratorMemory[];
  pages?: Record<string, unknown>;
  routines?: DeskRoutine[];
  attachments?: Record<string, string>;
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

function tombstonesFile(dataDir: string): string {
  return path.join(dataDir, "sync-tombstones.json");
}

function cleanIsoMap(value: unknown, keyPattern: RegExp): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!keyPattern.test(key) || typeof raw !== "string" || Number.isNaN(Date.parse(raw))) continue;
    out[key] = raw;
  }
  return out;
}

export function readTombstones(dataDir: string): SyncTombstones {
  const parsed = readJson(tombstonesFile(dataDir));
  if (!isRecord(parsed)) return { clearedChats: {}, deletedGroups: {} };
  return {
    clearedChats: cleanIsoMap(parsed.clearedChats, SYNC_SLUG),
    deletedGroups: cleanIsoMap(parsed.deletedGroups, /^[a-z0-9]{8}$/),
  };
}

function writeTombstones(dataDir: string, tombstones: SyncTombstones): void {
  mkdirSync(dataDir, { recursive: true });
  atomicWrite(tombstonesFile(dataDir), `${JSON.stringify(tombstones, null, 2)}\n`);
}

export function recordClearedChat(dataDir: string, slug: string, at = new Date().toISOString()): void {
  if (!SYNC_SLUG.test(slug)) return;
  const current = readTombstones(dataDir);
  current.clearedChats[slug] = at;
  writeTombstones(dataDir, current);
}

export function recordDeletedGroup(dataDir: string, id: string, at = new Date().toISOString()): void {
  if (!/^[a-z0-9]{8}$/.test(id)) return;
  const current = readTombstones(dataDir);
  current.deletedGroups[id] = at;
  writeTombstones(dataDir, current);
}

function mergeTombstoneMaps(local: Record<string, string>, remote: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...local };
  for (const [key, at] of Object.entries(remote)) {
    if (!out[key] || Date.parse(at) > Date.parse(out[key])) out[key] = at;
  }
  return out;
}

function settingsBots(dataDir: string): Record<string, BotAppearance> {
  const parsed = readJson(path.join(dataDir, "settings.json"));
  if (!isRecord(parsed) || !isRecord(parsed.bots)) return {};
  return parsed.bots as Record<string, BotAppearance>;
}

function syncableAvatar(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (value.startsWith("data:")) return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value) && value.length <= MAX_AVATAR ? value : null;
  if (AVATAR_REL.test(value) && !value.includes("..")) return value;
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

function fileMtimeIso(file: string): string | undefined {
  try {
    return statSync(file).mtime.toISOString();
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

function collectSkills(profileDir: string): Record<string, string> | undefined {
  const root = path.join(profileDir, "skills");
  if (!existsSync(root)) return undefined;
  const out: Record<string, string> = {};
  const walk = (dir: string, relBase: string) => {
    let entries: string[];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (Object.keys(out).length >= MAX_SKILL_FILES) return;
      if (name.startsWith(".") || name === "node_modules") continue;
      const full = path.join(dir, name);
      const rel = relBase ? `${relBase}/${name}` : name;
      let info;
      try { info = statSync(full); } catch { continue; }
      if (info.isDirectory()) walk(full, rel);
      else if (info.isFile() && SAFE_SKILL_REL.test(rel) && !rel.includes("..")) {
        const text = readText(full, MAX_SKILL_TEXT);
        if (text) out[rel] = text;
      }
    }
  };
  walk(root, "");
  return Object.keys(out).length ? out : undefined;
}

function collectAvatars(dataDir: string): Record<string, string> | undefined {
  const dir = path.join(dataDir, "avatars");
  if (!existsSync(dir)) return undefined;
  const out: Record<string, string> = {};
  try {
    for (const name of readdirSync(dir)) {
      const rel = `avatars/${name}`;
      if (!AVATAR_REL.test(rel)) continue;
      const full = path.join(dir, name);
      const info = statSync(full);
      if (!info.isFile() || info.size < 16 || info.size > MAX_AVATAR_FILE_BYTES) continue;
      out[rel] = readFileSync(full).toString("base64");
    }
  } catch { /* ignore */ }
  return Object.keys(out).length ? out : undefined;
}

function collectPages(dataDir: string): Record<string, unknown> | undefined {
  const dir = path.join(dataDir, "pages");
  if (!existsSync(dir)) return undefined;
  const out: Record<string, unknown> = {};
  try {
    for (const name of readdirSync(dir)) {
      if (Object.keys(out).length >= MAX_PAGES) break;
      if (!name.endsWith(".json") || !SYNC_SLUG.test(name.slice(0, -5))) continue;
      const full = path.join(dir, name);
      const info = statSync(full);
      if (!info.isFile() || info.size > MAX_PAGE_BYTES) continue;
      const parsed = readJson(full);
      if (isRecord(parsed)) out[name.slice(0, -5)] = parsed;
    }
  } catch { /* ignore */ }
  return Object.keys(out).length ? out : undefined;
}

function collectAttachments(dataDir: string, messages: Record<string, DeskMessage[]>): Record<string, string> | undefined {
  const root = path.resolve(path.join(dataDir, "attachments"));
  if (!existsSync(root)) return undefined;
  const out: Record<string, string> = {};
  let total = 0;
  for (const rows of Object.values(messages)) {
    for (const msg of rows) {
      for (const att of msg.attachments ?? []) {
        if (Object.keys(out).length >= MAX_ATTACHMENT_FILES) return Object.keys(out).length ? out : undefined;
        if (!att?.path || typeof att.path !== "string") continue;
        const resolved = path.resolve(att.path);
        const rel = path.relative(root, resolved).replace(/\\/g, "/");
        if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !SAFE_ATTACH_REL.test(rel) || rel.includes("..")) continue;
        if (out[rel]) continue;
        try {
          const info = statSync(resolved);
          if (!info.isFile() || info.size <= 0 || info.size > MAX_ATTACHMENT_BYTES) continue;
          if (total + info.size > MAX_ATTACHMENT_TOTAL_BYTES) continue;
          out[rel] = readFileSync(resolved).toString("base64");
          total += info.size;
        } catch { /* missing file */ }
      }
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export function buildSnapshot(input: { dataDir: string; hermesHome: string; version?: string }): SyncSnapshot {
  const tombstones = readTombstones(input.dataDir);
  const messages: Record<string, DeskMessage[]> = {};
  for (const slug of threadFiles(input.dataDir)) {
    const clearedAt = tombstones.clearedChats[slug] ? Date.parse(tombstones.clearedChats[slug]) : NaN;
    const rows = loadMessages(input.dataDir, slug).filter((msg) => Number.isNaN(clearedAt) || Date.parse(msg.createdAt) > clearedAt);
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
    const soulFile = path.join(profile.directory, "SOUL.md");
    const soul = readText(soulFile, MAX_SOUL);
    if (yaml) bot.profileYaml = yaml;
    if (soul) {
      bot.soul = soul;
      bot.soulUpdatedAt = fileMtimeIso(soulFile);
    }
    const meta = metaFrom(looks[profile.slug]);
    if (meta) bot.meta = meta;
    const memoryMd = readText(path.join(profile.directory, "memories", "MEMORY.md"), MAX_MEMORY_TEXT)
      ?? readText(path.join(profile.directory, "MEMORY.md"), MAX_MEMORY_TEXT);
    const userMd = readText(path.join(profile.directory, "memories", "USER.md"), MAX_MEMORY_TEXT)
      ?? readText(path.join(profile.directory, "USER.md"), MAX_MEMORY_TEXT);
    if (memoryMd || userMd) bot.memories = { ...(memoryMd ? { memoryMd } : {}), ...(userMd ? { userMd } : {}) };
    const skills = collectSkills(profile.directory);
    if (skills) bot.skills = skills;
    bots[profile.slug] = bot;
  }
  const sharedRaw = readJson(path.join(input.dataDir, "shared-memory.json"));
  const sharedMemory = isRecord(sharedRaw) && Array.isArray(sharedRaw.facts) ? (sharedRaw.facts as SharedFact[]).slice(0, 200) : undefined;
  const orchRaw = readJson(path.join(input.dataDir, "orchestrator-memory.json"));
  const orchestratorMemory = isRecord(orchRaw) && Array.isArray(orchRaw.entries) ? (orchRaw.entries as SyncOrchestratorMemory[]).slice(0, 200) : undefined;
  const routinesRaw = readJson(path.join(input.dataDir, "routines.json"));
  const routines = isRecord(routinesRaw) && Array.isArray(routinesRaw.routines) ? (routinesRaw.routines as DeskRoutine[]).slice(0, MAX_ROUTINES) : undefined;
  const avatars = collectAvatars(input.dataDir);
  const pages = collectPages(input.dataDir);
  const attachments = collectAttachments(input.dataDir, messages);
  const hasTombstones = Object.keys(tombstones.clearedChats).length > 0 || Object.keys(tombstones.deletedGroups).length > 0;
  return {
    schema: SYNC_SCHEMA,
    exportedAt: new Date().toISOString(),
    version: input.version ?? "",
    messages,
    groups: listGroups(input.dataDir).filter((group) => !tombstones.deletedGroups[group.id]),
    bots,
    ...(hasTombstones ? { tombstones } : {}),
    ...(avatars ? { avatars } : {}),
    ...(sharedMemory?.length ? { sharedMemory } : {}),
    ...(orchestratorMemory?.length ? { orchestratorMemory } : {}),
    ...(pages ? { pages } : {}),
    ...(routines?.length ? { routines } : {}),
    ...(attachments ? { attachments } : {}),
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

/** The looks in `incoming` that the local entry lacks. Never weakens `privateChats: true`. */
export function fillMissingBotMeta(local: Record<string, BotAppearance>, incoming: Record<string, SyncBotMeta>): Record<string, SyncBotMeta> {
  const fills: Record<string, SyncBotMeta> = {};
  for (const [slug, meta] of Object.entries(incoming)) {
    const have = local[slug] ?? {};
    const fill: SyncBotMeta = {};
    if (meta.displayName && !have.displayName?.trim()) fill.displayName = meta.displayName;
    if (meta.title && !have.title?.trim()) fill.title = meta.title;
    if (meta.avatar && !have.avatar) fill.avatar = meta.avatar;
    if (meta.color && !have.color) fill.color = meta.color;
    if (meta.privateChats === true && !have.privateChats) fill.privateChats = true;
    else if (typeof meta.privateChats === "boolean" && have.privateChats === undefined) fill.privateChats = meta.privateChats;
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
  if (typeof value.privateChats === "boolean") meta.privateChats = value.privateChats;
  return Object.keys(meta).length ? meta : undefined;
}

export function mergeSnapshot(options: SyncMergeOptions): SyncSummary {
  const { dataDir, hermesHome } = options;
  const summary: SyncSummary = { messagesAdded: 0, messagesUpdated: 0, threadsChanged: 0, groupsAdded: 0, botsCreated: 0, botsMetaFilled: 0, rejected: 0, backupDir: null };
  const snapshot = options.snapshot;
  if (!isRecord(snapshot) || snapshot.schema !== SYNC_SCHEMA) throw new Error("That is not an Elevate OS sync snapshot.");
  const backups = new Backups(options.backupDir ?? path.join(dataDir, "sync-backups", stamp()));

  // Tombstones (cleared chats & deleted groups).
  const localTombstones = readTombstones(dataDir);
  const incomingTombstones: SyncTombstones = isRecord(snapshot.tombstones)
    ? {
        clearedChats: cleanIsoMap(snapshot.tombstones.clearedChats, SYNC_SLUG),
        deletedGroups: cleanIsoMap(snapshot.tombstones.deletedGroups, /^[a-z0-9]{8}$/),
      }
    : { clearedChats: {}, deletedGroups: {} };
  const mergedTombstones: SyncTombstones = {
    clearedChats: mergeTombstoneMaps(localTombstones.clearedChats, incomingTombstones.clearedChats),
    deletedGroups: mergeTombstoneMaps(localTombstones.deletedGroups, incomingTombstones.deletedGroups),
  };
  if (
    JSON.stringify(mergedTombstones) !== JSON.stringify(localTombstones)
    && (Object.keys(mergedTombstones.clearedChats).length > 0 || Object.keys(mergedTombstones.deletedGroups).length > 0)
  ) {
    backups.copy(tombstonesFile(dataDir), "sync-tombstones.json");
    writeTombstones(dataDir, mergedTombstones);
  }

  // Chats (respecting clearedChats tombstones).
  const threads = isRecord(snapshot.messages) ? Object.entries(snapshot.messages) : [];
  const handledSlugs = new Set<string>();
  for (const [slug, rows] of threads.slice(0, MAX_THREADS)) {
    if (!SYNC_SLUG.test(slug) || !Array.isArray(rows)) { summary.rejected += 1; continue; }
    handledSlugs.add(slug);
    const clearedAt = mergedTombstones.clearedChats[slug] ? Date.parse(mergedTombstones.clearedChats[slug]) : NaN;
    const incoming: DeskMessage[] = [];
    for (const row of rows.slice(0, MAX_MESSAGES)) {
      const clean = cleanSyncMessage(row);
      if (!clean) { summary.rejected += 1; continue; }
      if (!Number.isNaN(clearedAt) && Date.parse(clean.createdAt) <= clearedAt) continue;
      incoming.push(clean);
    }
    const rawLocal = loadMessages(dataDir, slug);
    const local = Number.isNaN(clearedAt)
      ? rawLocal
      : rawLocal.filter((msg) => Date.parse(msg.createdAt) > clearedAt);
    const prunedLocal = local.length !== rawLocal.length;
    if (!incoming.length && !prunedLocal) continue;
    const result = mergeThread(local, incoming);
    const changed = prunedLocal || result.added > 0 || result.updated > 0 || result.messages.some((message, index) => message.id !== local[index]?.id);
    if (!changed) continue;
    backups.copy(path.join(dataDir, "messages", `${slug}.json`), path.join("messages", `${slug}.json`));
    saveMessages(dataDir, slug, result.messages);
    summary.messagesAdded += result.added;
    summary.messagesUpdated += result.updated;
    summary.threadsChanged += 1;
  }
  // Apply remote clear tombstones even for threads absent from snapshot.messages.
  for (const [slug, clearedIso] of Object.entries(incomingTombstones.clearedChats)) {
    if (handledSlugs.has(slug)) continue;
    const clearedAt = Date.parse(clearedIso);
    const rawLocal = loadMessages(dataDir, slug);
    const kept = rawLocal.filter((msg) => Date.parse(msg.createdAt) > clearedAt);
    if (kept.length !== rawLocal.length) {
      backups.copy(path.join(dataDir, "messages", `${slug}.json`), path.join("messages", `${slug}.json`));
      saveMessages(dataDir, slug, kept);
      summary.threadsChanged += 1;
    }
  }

  // Groups (respecting deletedGroups tombstones).
  const localGroups = listGroups(dataDir);
  const keptLocalGroups = localGroups.filter((group) => !mergedTombstones.deletedGroups[group.id]);
  const removedGroups = keptLocalGroups.length !== localGroups.length;
  const known = new Set(keptLocalGroups.map((group) => group.id));
  const fresh: DeskGroup[] = [];
  if (Array.isArray(snapshot.groups)) {
    for (const row of snapshot.groups.slice(0, MAX_GROUPS)) {
      const group = cleanSyncGroup(row);
      if (!group) { summary.rejected += 1; continue; }
      if (mergedTombstones.deletedGroups[group.id]) continue;
      if (known.has(group.id) || keptLocalGroups.length + fresh.length >= MAX_GROUPS) continue;
      known.add(group.id);
      fresh.push(group);
    }
  }
  if (fresh.length || removedGroups) {
    const file = path.join(dataDir, "groups.json");
    backups.copy(file, "groups.json");
    atomicWrite(file, `${JSON.stringify({ groups: [...keptLocalGroups, ...fresh] }, null, 2)}\n`);
    summary.groupsAdded = fresh.length;
  }

  // Bots (create missing, update newer SOUL.md edits, merge memories & skills).
  const bots = isRecord(snapshot.bots) ? Object.entries(snapshot.bots) : [];
  const looks: Record<string, SyncBotMeta> = {};
  for (const [slug, raw] of bots.slice(0, MAX_BOTS)) {
    if (!SYNC_SLUG.test(slug) || !isRecord(raw)) { summary.rejected += 1; continue; }
    if (isProtectedProfile(slug) || slug === "default" || slug === ORCHESTRATOR_ID) continue;
    const yaml = typeof raw.profileYaml === "string" && raw.profileYaml.length <= MAX_YAML && !holdsSecret(raw.profileYaml) ? raw.profileYaml : undefined;
    const soul = typeof raw.soul === "string" && raw.soul.length <= MAX_SOUL && !holdsSecret(raw.soul) ? raw.soul : undefined;
    const soulUpdatedAt = typeof raw.soulUpdatedAt === "string" && !Number.isNaN(Date.parse(raw.soulUpdatedAt)) ? Date.parse(raw.soulUpdatedAt) : NaN;
    let dir = profileDirectory(hermesHome, slug);
    if (!dir) {
      if (!yaml?.trim() && !soul?.trim()) continue;
      const target = path.join(path.resolve(hermesHome), "profiles", slug);
      if (path.dirname(target) !== path.join(path.resolve(hermesHome), "profiles") || existsSync(target)) { summary.rejected += 1; continue; }
      mkdirSync(target, { recursive: true });
      if (yaml?.trim()) atomicWrite(path.join(target, "profile.yaml"), yaml.endsWith("\n") ? yaml : `${yaml}\n`);
      if (soul?.trim()) atomicWrite(path.join(target, "SOUL.md"), soul.endsWith("\n") ? soul : `${soul}\n`);
      const model = safeModelBlock(hermesHome);
      if (model !== null && !existsSync(path.join(target, "config.yaml"))) atomicWrite(path.join(target, "config.yaml"), dumpYaml({ model }));
      if (!isProfileDirectory(target)) continue;
      dir = target;
      summary.botsCreated += 1;
    } else if (soul?.trim()) {
      const soulPath = path.join(dir, "SOUL.md");
      const existingSoul = readText(soulPath, MAX_SOUL);
      const localMtime = existsSync(soulPath) ? statSync(soulPath).mtimeMs : 0;
      const incomingNewer = !existsSync(soulPath) || (!Number.isNaN(soulUpdatedAt) && soulUpdatedAt > localMtime + 1000);
      if (incomingNewer && existingSoul?.trim() !== soul.trim()) {
        backups.copy(soulPath, path.join("profiles", slug, "SOUL.md"));
        atomicWrite(soulPath, soul.endsWith("\n") ? soul : `${soul}\n`);
      }
    }
    // Sync per-bot memories (MEMORY.md / USER.md) when missing locally.
    if (dir && isRecord(raw.memories)) {
      const memDir = path.join(dir, "memories");
      for (const [field, fileName] of [["memoryMd", "MEMORY.md"], ["userMd", "USER.md"]] as const) {
        const text = raw.memories[field];
        if (typeof text !== "string" || !text.trim() || text.length > MAX_MEMORY_TEXT || holdsSecret(text)) continue;
        const target = path.join(memDir, fileName);
        if (!existsSync(target)) {
          mkdirSync(memDir, { recursive: true });
          atomicWrite(target, text.endsWith("\n") ? text : `${text}\n`);
        }
      }
    }
    // Sync per-bot skills (missing skill files).
    if (dir && isRecord(raw.skills)) {
      const skillsRoot = path.join(dir, "skills");
      for (const [rel, text] of Object.entries(raw.skills).slice(0, MAX_SKILL_FILES)) {
        if (!SAFE_SKILL_REL.test(rel) || rel.includes("..") || typeof text !== "string" || !text.trim() || text.length > MAX_SKILL_TEXT || holdsSecret(text)) continue;
        mkdirSync(skillsRoot, { recursive: true });
        const target = assertInside(skillsRoot, path.join(skillsRoot, rel));
        if (!existsSync(target)) {
          mkdirSync(path.dirname(target), { recursive: true });
          atomicWrite(target, text);
        }
      }
    }
    const meta = cleanMeta(raw.meta);
    if (meta) looks[slug] = meta;
  }

  // Avatars (uploaded relative avatar files).
  if (isRecord(snapshot.avatars)) {
    const avatarDir = path.join(dataDir, "avatars");
    for (const [rel, b64] of Object.entries(snapshot.avatars).slice(0, MAX_BOTS)) {
      if (!AVATAR_REL.test(rel) || rel.includes("..") || typeof b64 !== "string" || b64.length > MAX_AVATAR_FILE_BYTES * 2) continue;
      const bytes = Buffer.from(b64, "base64");
      if (bytes.length < 16 || bytes.length > MAX_AVATAR_FILE_BYTES) continue;
      mkdirSync(avatarDir, { recursive: true });
      const target = assertInside(avatarDir, path.join(dataDir, rel));
      if (!existsSync(target)) atomicWrite(target, bytes);
    }
  }

  // Shared memory.
  if (Array.isArray(snapshot.sharedMemory)) {
    const file = path.join(dataDir, "shared-memory.json");
    const existingRaw = readJson(file);
    const localFacts: SharedFact[] = isRecord(existingRaw) && Array.isArray(existingRaw.facts) ? (existingRaw.facts as SharedFact[]) : [];
    const byId = new Map(localFacts.map((f) => [f.id, f]));
    let added = false;
    for (const item of snapshot.sharedMemory.slice(0, 200)) {
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.text !== "string" || !item.text.trim() || holdsSecret(item.text)) continue;
      if (!byId.has(item.id)) {
        byId.set(item.id, {
          id: item.id,
          text: item.text.trim().slice(0, 2000),
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
        });
        added = true;
      }
    }
    if (added) {
      backups.copy(file, "shared-memory.json");
      atomicWrite(file, `${JSON.stringify({ facts: [...byId.values()].slice(0, 200) }, null, 2)}\n`);
    }
  }

  // Orchestrator memory.
  if (Array.isArray(snapshot.orchestratorMemory)) {
    const file = path.join(dataDir, "orchestrator-memory.json");
    const existingRaw = readJson(file);
    const localEntries: SyncOrchestratorMemory[] = isRecord(existingRaw) && Array.isArray(existingRaw.entries) ? (existingRaw.entries as SyncOrchestratorMemory[]) : [];
    const byId = new Map(localEntries.map((e) => [e.id, e]));
    let added = false;
    for (const item of snapshot.orchestratorMemory.slice(0, 200)) {
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.text !== "string" || !item.text.trim() || holdsSecret(item.text)) continue;
      if (!byId.has(item.id)) {
        byId.set(item.id, {
          id: item.id,
          label: typeof item.label === "string" ? item.label.slice(0, 80) : "Note",
          text: item.text.trim().slice(0, 2000),
        });
        added = true;
      }
    }
    if (added) {
      backups.copy(file, "orchestrator-memory.json");
      atomicWrite(file, `${JSON.stringify({ entries: [...byId.values()].slice(0, 200) }, null, 2)}\n`);
    }
  }

  // Pages.
  if (isRecord(snapshot.pages)) {
    const pagesDir = path.join(dataDir, "pages");
    for (const [pageId, pageBody] of Object.entries(snapshot.pages).slice(0, MAX_PAGES)) {
      if (!SYNC_SLUG.test(pageId) || !isRecord(pageBody)) continue;
      const serialized = `${JSON.stringify(pageBody, null, 2)}\n`;
      if (serialized.length > MAX_PAGE_BYTES || holdsSecret(serialized)) continue;
      mkdirSync(pagesDir, { recursive: true });
      const target = assertInside(pagesDir, path.join(pagesDir, `${pageId}.json`));
      if (!existsSync(target)) atomicWrite(target, serialized);
    }
  }

  // Routines.
  if (Array.isArray(snapshot.routines)) {
    const file = path.join(dataDir, "routines.json");
    const existingRaw = readJson(file);
    const localRoutines: DeskRoutine[] = isRecord(existingRaw) && Array.isArray(existingRaw.routines) ? (existingRaw.routines as DeskRoutine[]) : [];
    const byId = new Map(localRoutines.map((r) => [r.id, r]));
    let added = false;
    for (const item of snapshot.routines.slice(0, MAX_ROUTINES)) {
      if (
        !isRecord(item)
        || typeof item.id !== "string" || !/^[a-f0-9]{8}$/.test(item.id)
        || typeof item.slug !== "string" || !SYNC_SLUG.test(item.slug)
        || typeof item.name !== "string" || !item.name.trim()
        || typeof item.match !== "string" || !item.match.trim()
        || typeof item.prompt !== "string" || !item.prompt.trim()
        || holdsSecret(item.prompt)
      ) continue;
      if (!byId.has(item.id)) {
        byId.set(item.id, {
          id: item.id,
          slug: item.slug,
          name: item.name.trim().slice(0, 80),
          match: item.match.trim().slice(0, 120),
          prompt: item.prompt.trim().slice(0, 2000),
          enabled: item.enabled !== false,
        });
        added = true;
      }
    }
    if (added) {
      backups.copy(file, "routines.json");
      atomicWrite(file, JSON.stringify({ routines: [...byId.values()].slice(0, MAX_ROUTINES) }, null, 2));
    }
  }

  // Attachments.
  if (isRecord(snapshot.attachments)) {
    const attachDir = path.join(dataDir, "attachments");
    let total = 0;
    for (const [rel, b64] of Object.entries(snapshot.attachments).slice(0, MAX_ATTACHMENT_FILES)) {
      if (!SAFE_ATTACH_REL.test(rel) || rel.includes("..") || typeof b64 !== "string" || b64.length > MAX_ATTACHMENT_BYTES * 2) continue;
      const bytes = Buffer.from(b64, "base64");
      if (bytes.length <= 0 || bytes.length > MAX_ATTACHMENT_BYTES || total + bytes.length > MAX_ATTACHMENT_TOTAL_BYTES) continue;
      mkdirSync(attachDir, { recursive: true });
      const target = assertInside(attachDir, path.join(attachDir, rel));
      if (!existsSync(target)) {
        mkdirSync(path.dirname(target), { recursive: true });
        atomicWrite(target, bytes);
        total += bytes.length;
      }
    }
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
