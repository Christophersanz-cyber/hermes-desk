import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ElevationApproval,
  ElevationClient,
  ElevationCommandCenter,
  ElevationDataResult,
  ElevationEngagement,
  ElevationEngagementDetail,
  ElevationInboxItem,
  ElevationKpis,
  ElevationPipelineStage,
  ElevationUpload,
} from "../shared/elevation";
import { toElevationDataErr, isMissingTableError } from "./errors";
import { readClosingOverlay } from "./data-deal-room";
import { mapApproval, mapClient, mapDealRow, mapEngagement, mapInboxFromTable, mapUpload, type LooseRow } from "./row-map";
import { APPROVAL_TABLES, CLIENT_TABLES, ENGAGEMENT_TABLES, INBOX_TABLES, UPLOAD_TABLES } from "./tables";
import { loadBusinessNames } from "./workspace";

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

async function queryRows(client: SupabaseClient, table: string, columns: string, options: {
  order?: string;
  ascending?: boolean;
  limit?: number;
  filters?: Array<{ column: string; value: string }>;
} = {}): Promise<LooseRow[]> {
  let q = client.from(table).select(columns);
  for (const filter of options.filters ?? []) q = q.eq(filter.column, filter.value);
  if (options.order) q = q.order(options.order, { ascending: options.ascending !== false, nullsFirst: false });
  if (options.limit) q = q.limit(options.limit);
  const { data, error } = await q;
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as LooseRow[]) : [];
}

function toEngagementRow(mapped: ReturnType<typeof mapDealRow> | ReturnType<typeof mapEngagement>): ElevationEngagement {
  return {
    id: mapped.id,
    name: mapped.name,
    stage: mapped.stage,
    value: mapped.value,
    nextStep: mapped.nextStep,
    side: mapped.side,
  };
}

function toEngagementDetail(
  mapped: ReturnType<typeof mapDealRow>,
  closing: { closingStatus: string; milestones: string },
): ElevationEngagementDetail {
  return {
    ...toEngagementRow(mapped),
    summary: mapped.summary,
    clientName: mapped.clientName,
    updatedAt: mapped.updatedAt,
    workspaceId: mapped.workspaceId,
    contactPhone: mapped.contactPhone,
    contactEmail: mapped.contactEmail,
    closingDate: mapped.closingDate,
    closingStatus: closing.closingStatus || mapped.stage,
    milestones: closing.milestones,
  };
}

async function mapDealEngagementRows(client: SupabaseClient, cache: TableCache, rows: LooseRow[]): Promise<ReturnType<typeof mapDealRow>[]> {
  const isDeals = rows.some((row) => row.business_entity_id != null);
  if (!isDeals) return rows.map((row) => ({ ...mapDealRow(row, mapEngagement(row).name), businessEntityId: "" }));
  cache.entity = "entities";
  const names = await loadBusinessNames(client, cache, rows.map((row) => String(row.business_entity_id ?? "")));
  return rows.map((row) => mapDealRow(row, names.get(String(row.business_entity_id ?? "")) ?? mapEngagement(row).name));
}

export async function loadEngagements(client: SupabaseClient, cache: TableCache, limit = 50, workspaceId?: string): Promise<ElevationEngagement[]> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  let rows = await queryRows(client, table, "*", { order: "updated_at", ascending: false, limit });
  if (workspaceId && table === "deals") {
    rows = rows.filter((row) => String(row.workspace_id ?? "") === workspaceId);
  }
  const mapped = await mapDealEngagementRows(client, cache, rows);
  return mapped.map(toEngagementRow);
}

export async function loadEngagementDetail(client: SupabaseClient, cache: TableCache, id: string): Promise<ElevationEngagementDetail | null> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [mapped] = await mapDealEngagementRows(client, cache, [data as LooseRow]);
  const closing = mapped.workspaceId ? await readClosingOverlay(client, cache, mapped.workspaceId, mapped.id) : { closingStatus: "", milestones: "" };
  return toEngagementDetail(mapped, closing);
}

export async function createEngagement(client: SupabaseClient, cache: TableCache, input: { name: string; workspaceId?: string }): Promise<ElevationEngagementDetail> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  if (table === "deals" && input.workspaceId) {
    cache.entity = "entities";
    const business = await client.from("entities").insert({
      workspace_id: input.workspaceId,
      kind: "business",
      name: input.name.trim().slice(0, 200),
    }).select("*").single();
    if (business.error) throw business.error;
    const businessId = String((business.data as LooseRow).id ?? "");
    const contact = await client.from("entities").insert({
      workspace_id: input.workspaceId,
      kind: "owner",
      name: "Primary contact",
    }).select("*").single();
    if (contact.error) throw contact.error;
    const contactId = String((contact.data as LooseRow).id ?? "");
    const { data, error } = await client.from(table).insert({
      workspace_id: input.workspaceId,
      business_entity_id: businessId,
      contact_name: "Primary contact",
      stage: "Intake",
      amount_cents: null,
      summary: "",
    }).select("*").single();
    if (error) throw error;
    await client.from("deal_participants").insert({
      workspace_id: input.workspaceId,
      deal_id: String((data as LooseRow).id ?? ""),
      entity_id: contactId,
      role: "Primary contact",
    });
    const [mapped] = await mapDealEngagementRows(client, cache, [data as LooseRow]);
    return toEngagementDetail(mapped, { closingStatus: mapped.stage, milestones: "" });
  }
  const payload: LooseRow = {
    name: input.name.trim().slice(0, 200),
    stage: "Lead",
    status: "active",
  };
  const { data, error } = await client.from(table).insert(payload).select("*").single();
  if (error) throw error;
  const mapped = mapDealRow(data as LooseRow, input.name);
  return toEngagementDetail(mapped, { closingStatus: mapped.stage, milestones: "" });
}

export async function updateEngagementStage(client: SupabaseClient, cache: TableCache, id: string, stage: string): Promise<void> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const { error } = await client.from(table).update({ stage: stage.trim().slice(0, 120) }).eq("id", id);
  if (error) throw error;
}

export async function loadClients(client: SupabaseClient, cache: TableCache, workspaceId?: string): Promise<ElevationClient[]> {
  const table = await selectTable(client, cache, "clients", CLIENT_TABLES);
  let rows = await queryRows(client, table, "*", { order: "name", limit: 200 });
  if (workspaceId && table === "entities") rows = rows.filter((row) => String(row.workspace_id ?? "") === workspaceId);
  return rows.map((row) => {
    const mapped = mapClient(row);
    if (table === "entities") {
      return {
        ...mapped,
        company: mapped.company || String(row.kind ?? ""),
      };
    }
    return mapped;
  });
}

export async function loadUploads(client: SupabaseClient, cache: TableCache, limit = 20): Promise<ElevationUpload[]> {
  const table = await selectTable(client, cache, "uploads", UPLOAD_TABLES);
  const rows = await queryRows(client, table, "*", { order: "created_at", ascending: false, limit });
  return rows.map((row) => mapUpload(row));
}

export async function loadInbox(client: SupabaseClient, cache: TableCache, limit = 40): Promise<ElevationInboxItem[]> {
  const table = await selectTable(client, cache, "inbox", INBOX_TABLES);
  const orderColumn = table === "documents" ? "updated_at" : "created_at";
  const rows = await queryRows(client, table, "*", { order: orderColumn, ascending: false, limit });
  return rows.map((row) => mapInboxFromTable(table, row));
}

export async function loadApprovals(client: SupabaseClient, cache: TableCache, limit = 40): Promise<ElevationApproval[]> {
  const table = await selectTable(client, cache, "approvals", APPROVAL_TABLES);
  const rows = await queryRows(client, table, "*", { order: "created_at", ascending: false, limit });
  return rows.map((row) => mapApproval(row));
}

function buildKpis(engagements: ElevationEngagement[], uploads: ElevationUpload[], approvals: ElevationApproval[]): ElevationKpis {
  const active = engagements.filter((row) => !/closed|won|lost|archived/i.test(row.stage));
  const pipelineValue = active.reduce((sum, row) => sum + (row.value ?? 0), 0);
  const dueDiligence = active.filter((row) => /due diligence|diligence|cim/i.test(row.stage)).length;
  const pendingApprovals = approvals.filter((row) => /pending|review|awaiting/i.test(row.status)).length;
  const sinceYesterday = uploads.filter((row) => {
    if (!row.createdAt) return false;
    const ts = Date.parse(row.createdAt);
    return Number.isFinite(ts) && ts >= Date.now() - 86_400_000;
  }).length;
  return {
    activeEngagements: active.length,
    activeEngagementsNote: dueDiligence ? `${dueDiligence} in due diligence` : "Active advisor deals",
    pipelineValue,
    pipelineOpportunities: active.length,
    newPortalUploads: sinceYesterday || uploads.length,
    awaitingApproval: pendingApprovals,
  };
}

export async function loadPipeline(client: SupabaseClient, cache: TableCache): Promise<ElevationPipelineStage[]> {
  const engagements = await loadEngagements(client, cache, 500);
  const map = new Map<string, ElevationPipelineStage>();
  for (const row of engagements) {
    const stage = row.stage || "Unstaged";
    const current = map.get(stage) ?? { stage, count: 0, value: 0 };
    current.count += 1;
    current.value += row.value ?? 0;
    map.set(stage, current);
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

export async function loadCommandCenter(client: SupabaseClient, cache: TableCache): Promise<ElevationCommandCenter> {
  const [engagements, uploads, approvals] = await Promise.all([
    loadEngagements(client, cache, 12),
    loadUploads(client, cache, 12),
    loadApprovals(client, cache, 50),
  ]);
  return {
    kpis: buildKpis(engagements, uploads, approvals),
    engagements: engagements.slice(0, 8),
    uploads: uploads.slice(0, 8),
  };
}

export async function wrapElevation<T>(fn: () => Promise<T>): Promise<ElevationDataResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof Error && error.message === "signed out") {
      return toElevationDataErr(error, true);
    }
    return toElevationDataErr(error);
  }
}