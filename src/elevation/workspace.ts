import type { SupabaseClient } from "@supabase/supabase-js";
import { pickString, type LooseRow } from "./row-map";

type TableCache = Partial<Record<string, string>>;

export async function resolveWorkspaceId(client: SupabaseClient, cache: TableCache, userId: string): Promise<string | null> {
  const key = "workspace_members";
  let table = cache[key];
  if (!table) {
    const { error } = await client.from("workspace_members").select("id").limit(1);
    if (error) throw error;
    cache[key] = "workspace_members";
    table = "workspace_members";
  }
  const { data, error } = await client.from(table).select("workspace_id").eq("user_id", userId).order("created_at", { ascending: true }).limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  return row ? pickString(row, ["workspace_id"], "") || null : null;
}

export async function loadBusinessNames(client: SupabaseClient, cache: TableCache, entityIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(entityIds.filter(Boolean))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const table = cache.entity ?? "entities";
  const { data, error } = await client.from(table).select("id,name").in("id", unique);
  if (error) throw error;
  for (const row of Array.isArray(data) ? data : []) {
    const loose = row as LooseRow;
    map.set(pickString(loose, ["id"], ""), pickString(loose, ["name"], "Business"));
  }
  return map;
}