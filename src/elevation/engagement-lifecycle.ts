import type { SupabaseClient } from "@supabase/supabase-js";
import type { ElevationEngagement, ElevationEngagementDetail } from "../shared/elevation";
import { isMissingTableError } from "./errors";
import { pickIso, pickString, type LooseRow } from "./row-map";
import { ENGAGEMENT_TABLES } from "./tables";
import { loadEngagementDetail } from "./data";

type TableCache = Partial<Record<string, string>>;

async function selectTable(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[]): Promise<string> {
  const hit = cache[key];
  if (hit) return hit;
  let lastError: unknown = null;
  for (const name of names) {
    const { error } = await client.from(name).select("id").limit(1);
    if (!error) {
      cache[key] = name;
      return name;
    }
    lastError = error;
    if (!isMissingTableError(error)) throw error;
  }
  throw lastError ?? new Error("No table found");
}

export function rowIsArchived(row: LooseRow): boolean {
  if (pickIso(row, ["archived_at", "archivedAt"])) return true;
  const status = pickString(row, ["status", "lifecycle", "state"], "").toLowerCase();
  if (status === "archived") return true;
  const stage = pickString(row, ["stage", "pipeline_stage"], "").toLowerCase();
  return stage === "archived";
}

export function engagementIsArchived(row: Pick<ElevationEngagement, "stage"> & { archived?: boolean; archivedAt?: string | null }): boolean {
  if (row.archived) return true;
  if (row.archivedAt) return true;
  return /archived/i.test(row.stage);
}

async function updateDeal(
  client: SupabaseClient,
  table: string,
  id: string,
  patch: LooseRow,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await client.from(table).update(patch).eq("id", id);
  if (error) return { ok: false, message: error.message };
  return { ok: true };
}

export async function archiveEngagementRecord(
  client: SupabaseClient,
  cache: TableCache,
  id: string,
): Promise<void> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Engagement not found.");
  const row = data as LooseRow;
  const previousStage = pickString(row, ["stage"], "Intake");
  const attempts: LooseRow[] = [
    { archived_at: new Date().toISOString(), status: "archived" },
    { archived_at: new Date().toISOString() },
    { status: "archived" },
    { stage: "Archived", summary: pickString(row, ["summary"], "") },
  ];
  let last = "Could not archive this engagement.";
  for (const patch of attempts) {
    const result = await updateDeal(client, table, id, patch);
    if (result.ok) {
      if (patch.stage === "Archived" && previousStage && previousStage !== "Archived") {
        try {
          await client.from("activity_events").insert({
            kind: "Archive",
            title: "Engagement archived",
            detail: JSON.stringify({ previousStage }),
            entity_type: "deal",
            entity_id: id,
            workspace_id: pickString(row, ["workspace_id"], "") || null,
          });
        } catch {
          /* activity log is optional */
        }
      }
      return;
    }
    last = result.message;
  }
  throw new Error(`Could not archive this engagement. ${last}`.slice(0, 280));
}

export async function restoreEngagementRecord(
  client: SupabaseClient,
  cache: TableCache,
  id: string,
): Promise<void> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Engagement not found.");
  const row = data as LooseRow;
  let previousStage = "Intake";
  try {
    const activity = await client
      .from("activity_events")
      .select("detail")
      .eq("kind", "Archive")
      .eq("entity_id", id)
      .order("created_at", { ascending: false })
      .limit(1);
    const detail = Array.isArray(activity.data) && activity.data[0] ? String((activity.data[0] as LooseRow).detail ?? "") : "";
    const parsed = detail ? JSON.parse(detail) as { previousStage?: string } : {};
    if (parsed.previousStage) previousStage = parsed.previousStage;
  } catch {
    /* keep Intake */
  }
  const attempts: LooseRow[] = [
    { archived_at: null, status: "active", stage: pickString(row, ["stage"], previousStage) === "Archived" ? previousStage : pickString(row, ["stage"], previousStage) },
    { archived_at: null, status: "active" },
    { status: "active" },
    { stage: previousStage },
  ];
  let last = "Could not restore this engagement.";
  for (const patch of attempts) {
    const result = await updateDeal(client, table, id, patch);
    if (result.ok) return;
    last = result.message;
  }
  throw new Error(`Could not restore this engagement. ${last}`.slice(0, 280));
}

export async function deleteEngagementRecord(
  client: SupabaseClient,
  cache: TableCache,
  id: string,
  confirmName: string,
): Promise<void> {
  const detail = await loadEngagementDetail(client, cache, id);
  if (!detail) throw new Error("Engagement not found.");
  if (confirmName.trim() !== detail.name.trim()) {
    throw new Error("Type the exact engagement name to confirm delete.");
  }
  const { data, error } = await client.rpc("admin_delete_engagement", {
    p_deal_id: id,
    p_confirm_name: confirmName.trim(),
  });
  if (error) {
    throw new Error(`Could not delete the engagement. ${error.message}`.slice(0, 280));
  }
  const payload = data && typeof data === "object" ? data as { storagePaths?: unknown } : {};
  const paths = Array.isArray(payload.storagePaths)
    ? payload.storagePaths.filter((path): path is string => typeof path === "string" && path.length > 0)
    : [];
  if (paths.length) {
    const removed = await client.storage.from("documents").remove(paths);
    if (removed.error) {
      throw new Error(`Engagement deleted, but stored copies could not be removed: ${removed.error.message}`.slice(0, 280));
    }
  }
}

export async function loadEngagementRowFlags(
  client: SupabaseClient,
  cache: TableCache,
  id: string,
): Promise<{ archived: boolean; detail: ElevationEngagementDetail | null }> {
  const detail = await loadEngagementDetail(client, cache, id);
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const { data } = await client.from(table).select("*").eq("id", id).maybeSingle();
  return { archived: data ? rowIsArchived(data as LooseRow) : false, detail };
}
