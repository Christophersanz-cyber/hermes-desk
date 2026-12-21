import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import type { ElevationHaloSkillId, ElevationHaloSkillRow } from "../shared/elevation";
import { builtInHaloSkills } from "./halo";

const LOCAL_FILE = "halo-skills.json";

const SKILL_IDS = new Set<ElevationHaloSkillId>([
  "financial-extraction",
  "sde-ebitda-review",
  "cim-section-draft",
  "client-checklist-followup",
  "deal-readiness-red-flags",
]);

type LocalFile = { skills?: ElevationHaloSkillRow[]; updatedAt?: string };

function localPath(dataDir: string): string {
  const dir = path.join(dataDir, "elevation");
  mkdirSync(dir, { recursive: true });
  return path.join(dir, LOCAL_FILE);
}

export function readLocalHaloSkills(dataDir: string): ElevationHaloSkillRow[] {
  const file = localPath(dataDir);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as LocalFile;
    return normalizeRows(parsed.skills);
  } catch {
    return [];
  }
}

export function writeLocalHaloSkills(dataDir: string, rows: ElevationHaloSkillRow[]): void {
  const clean = normalizeRows(rows);
  writeFileSync(localPath(dataDir), `${JSON.stringify({ skills: clean, updatedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
}

function normalizeRows(value: unknown): ElevationHaloSkillRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as ElevationHaloSkillRow;
    if (typeof row.id !== "string" || !SKILL_IDS.has(row.id as ElevationHaloSkillId)) return [];
    return [{
      id: row.id as ElevationHaloSkillId,
      enabled: row.enabled !== false,
      systemPrompt: typeof row.systemPrompt === "string" ? row.systemPrompt.slice(0, 4000) : undefined,
      userPromptTemplate: typeof row.userPromptTemplate === "string" ? row.userPromptTemplate.slice(0, 4000) : undefined,
    }];
  });
}

function mapRemoteRow(row: Record<string, unknown>): ElevationHaloSkillRow | null {
  const id = String(row.skill_id ?? row.skill_key ?? row.skill ?? row.id ?? "").trim();
  if (!SKILL_IDS.has(id as ElevationHaloSkillId)) return null;
  const enabled = row.active !== false && row.enabled !== false && row.is_active !== false;
  return {
    id: id as ElevationHaloSkillId,
    enabled,
    systemPrompt: typeof row.system_prompt === "string" ? row.system_prompt : typeof row.prompt === "string" ? row.prompt : undefined,
    userPromptTemplate: typeof row.user_prompt_template === "string" ? row.user_prompt_template : undefined,
  };
}

export async function loadRemoteActiveSkills(client: SupabaseClient, userId: string): Promise<ElevationHaloSkillRow[] | null> {
  const { data, error } = await client
    .from("analysis_active_skills")
    .select("*")
    .eq("user_id", userId)
    .limit(200);
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const mapped = mapRemoteRow(row as Record<string, unknown>);
    return mapped ? [mapped] : [];
  });
}

export async function saveRemoteActiveSkills(
  client: SupabaseClient,
  userId: string,
  rows: ElevationHaloSkillRow[],
): Promise<boolean> {
  const clean = normalizeRows(rows);
  const payload = clean.map((row) => ({
    user_id: userId,
    skill_id: row.id,
    active: row.enabled,
    system_prompt: row.systemPrompt ?? null,
    user_prompt_template: row.userPromptTemplate ?? null,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await client.from("analysis_active_skills").upsert(payload, { onConflict: "user_id,skill_id" });
  if (error) {
    if (isMissingTableError(error)) return false;
    throw error;
  }
  return true;
}

/** Optional read of model_catalog for advisor hints; returns null when table is absent. */
export async function loadModelCatalogHints(client: SupabaseClient): Promise<string[] | null> {
  const { data, error } = await client.from("model_catalog").select("id,label,provider").limit(50);
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  if (!Array.isArray(data)) return [];
  return data.map((row) => {
    const item = row as Record<string, unknown>;
    const label = String(item.label ?? item.id ?? "").trim();
    const provider = String(item.provider ?? "").trim();
    return provider ? `${label} (${provider})` : label;
  }).filter(Boolean);
}

export function defaultHaloSkillRows(): ElevationHaloSkillRow[] {
  return builtInHaloSkills().map((row) => ({
    id: row.id,
    enabled: row.enabled,
    systemPrompt: row.systemPrompt,
    userPromptTemplate: row.userPromptTemplate,
  }));
}