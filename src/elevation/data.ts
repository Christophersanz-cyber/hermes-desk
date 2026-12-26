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
import {
  APPROVAL_TABLES,
  CLIENT_TABLES,
  DOCUMENT_TABLES,
  ENGAGEMENT_TABLES,
  INBOX_TABLES,
  PORTAL_INVITATION_TABLES,
  UPLOAD_TABLES,
} from "./tables";
import { loadBusinessNames } from "./workspace";
import { invitationInboxStatus, invitationInboxTitle } from "../shared/inbox-nav";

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
    archived: mapped.archived,
    archivedAt: mapped.archivedAt,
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

export async function loadEngagements(
  client: SupabaseClient,
  cache: TableCache,
  limit = 50,
  workspaceId?: string,
  view: "active" | "archived" | "all" = "active",
): Promise<ElevationEngagement[]> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  let rows = await queryRows(client, table, "*", { order: "updated_at", ascending: false, limit });
  if (workspaceId && table === "deals") {
    rows = rows.filter((row) => String(row.workspace_id ?? "") === workspaceId);
  }
  const mapped = await mapDealEngagementRows(client, cache, rows);
  const engagements = mapped.map(toEngagementRow);
  if (view === "all") return engagements;
  if (view === "archived") return engagements.filter((row) => row.archived);
  return engagements.filter((row) => !row.archived);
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

export async function createEngagement(client: SupabaseClient, cache: TableCache, input: {
  name: string;
  workspaceId?: string;
  side?: string;
  summary?: string;
  value?: number | null;
  stage?: string;
}): Promise<ElevationEngagementDetail> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const stage = (input.stage ?? "Intake").trim().slice(0, 120) || "Intake";
  const summary = (input.summary ?? "").trim().slice(0, 4000);
  const side = (input.side ?? "").trim().slice(0, 40);
  const amountCents = input.value != null && Number.isFinite(input.value) ? Math.round(input.value * 100) : null;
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
    const payload: LooseRow = {
      workspace_id: input.workspaceId,
      business_entity_id: businessId,
      contact_name: "Primary contact",
      stage,
      amount_cents: amountCents,
      summary,
    };
    if (side) payload.side = side;
    let inserted = await client.from(table).insert(payload).select("*").single();
    if (inserted.error && side) {
      delete payload.side;
      inserted = await client.from(table).insert(payload).select("*").single();
    }
    if (inserted.error) throw inserted.error;
    const data = inserted.data;
    await client.from("deal_participants").insert({
      workspace_id: input.workspaceId,
      deal_id: String((data as LooseRow).id ?? ""),
      entity_id: contactId,
      role: "Primary contact",
    });
    const [mapped] = await mapDealEngagementRows(client, cache, [data as LooseRow]);
    return toEngagementDetail({ ...mapped, side: mapped.side || side }, { closingStatus: mapped.stage, milestones: "" });
  }
  const payload: LooseRow = {
    name: input.name.trim().slice(0, 200),
    stage: input.stage?.trim() || "Lead",
    status: "active",
    summary,
  };
  if (side) payload.side = side;
  const { data, error } = await client.from(table).insert(payload).select("*").single();
  if (error) throw error;
  const mapped = mapDealRow(data as LooseRow, input.name);
  return toEngagementDetail({ ...mapped, side: mapped.side || side }, { closingStatus: mapped.stage, milestones: "" });
}

export async function updateEngagementRecord(
  client: SupabaseClient,
  cache: TableCache,
  id: string,
  patch: { summary?: string; side?: string; value?: number | null; stage?: string },
): Promise<void> {
  const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  const values: LooseRow = { updated_at: new Date().toISOString() };
  if (patch.summary !== undefined) values.summary = patch.summary.trim().slice(0, 4000);
  if (patch.stage !== undefined) values.stage = patch.stage.trim().slice(0, 120);
  if (patch.value !== undefined) values.amount_cents = patch.value == null ? null : Math.round(patch.value * 100);
  if (patch.side) values.side = patch.side.trim().slice(0, 40);
  const { error } = await client.from(table).update(values).eq("id", id);
  if (error && patch.side) {
    delete values.side;
    const retry = await client.from(table).update(values).eq("id", id);
    if (retry.error) throw retry.error;
    return;
  }
  if (error) throw error;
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
      const kind = mapped.kind || String(row.kind ?? "");
      return {
        ...mapped,
        kind,
        company: mapped.company || (kind === "business" ? mapped.name : kind),
        businessName: kind === "business" ? mapped.name : mapped.company,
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

async function trySelectTable(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[]): Promise<string | null> {
  try {
    return await selectTable(client, cache, key, names);
  } catch (error) {
    if (error && typeof error === "object" && isMissingTableError(error)) return null;
    throw error;
  }
}

function isPendingInboxStatus(status: string): boolean {
  const value = status.trim().toLowerCase();
  if (!value) return true;
  return /pending|awaiting|review|open|requested|submitted/.test(value) && !/approved|closed|done|rejected|consumed|resolved/.test(value);
}

async function loadEngagementNameMap(client: SupabaseClient, cache: TableCache, workspaceId: string, dealIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(dealIds.filter(Boolean))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  try {
    const table = await selectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
    if (table === "deals") {
      const { data, error } = await client
        .from(table)
        .select("id,business_entity_id,contact_name")
        .eq("workspace_id", workspaceId)
        .in("id", unique);
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      const names = await loadBusinessNames(client, cache, rows.map((row) => String((row as LooseRow).business_entity_id ?? "")));
      for (const row of rows) {
        const loose = row as LooseRow;
        const id = String(loose.id ?? "");
        if (!id) continue;
        const entityName = names.get(String(loose.business_entity_id ?? ""));
        const contactName = String(loose.contact_name ?? "").trim();
        map.set(id, entityName || contactName || "Engagement");
      }
      return map;
    }
    const { data, error } = await client.from(table).select("id,name,title").eq("workspace_id", workspaceId).in("id", unique);
    if (error) throw error;
    for (const row of Array.isArray(data) ? data : []) {
      const loose = row as LooseRow;
      const id = String(loose.id ?? "");
      const name = String(loose.name ?? loose.title ?? "Engagement");
      if (id) map.set(id, name);
    }
  } catch {
    return new Map();
  }
  return map;
}

async function loadCompositeInbox(client: SupabaseClient, cache: TableCache, workspaceId: string, limit: number): Promise<ElevationInboxItem[]> {
  const items: ElevationInboxItem[] = [];
  const dealIds: string[] = [];

  const documentsTable = await trySelectTable(client, cache, "inbox_documents", DOCUMENT_TABLES);
  if (documentsTable) {
    const docRows = await queryRows(client, documentsTable, "*", {
      order: "created_at",
      ascending: false,
      limit: Math.min(limit, 80),
      filters: [{ column: "workspace_id", value: workspaceId }],
    });
    for (const row of docRows) {
      const mapped = mapInboxFromTable("documents", row);
      if (mapped.engagementId) dealIds.push(mapped.engagementId);
      const folder = String(row.folder ?? "").trim();
      items.push({
        ...mapped,
        id: `doc:${mapped.id}`,
        source: "client_upload",
        subtitle: mapped.subtitle || (folder ? `Folder · ${folder}` : "Elevate Web OS file"),
      });
    }
  }

  const inviteTable = await trySelectTable(client, cache, "portal_invitations", PORTAL_INVITATION_TABLES);
  if (inviteTable) {
    const { data, error } = await client
      .from(inviteTable)
      .select("*")
      .eq("workspace_id", workspaceId)
      .is("consumed_at", null)
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) throw error;
    for (const row of Array.isArray(data) ? data : []) {
      const loose = row as LooseRow;
      const dealId = String(loose.deal_id ?? "") || null;
      if (dealId) dealIds.push(dealId);
      const email = String(loose.email ?? loose.invitee_email ?? "Client invite");
      const role = String(loose.role ?? "client");
      const contact = String(loose.contact_name ?? "").trim();
      const expiresAt = String(loose.expires_at ?? "") || null;
      const status = invitationInboxStatus(expiresAt);
      items.push({
        id: `invite:${String(loose.id ?? "")}`,
        title: invitationInboxTitle(role, status),
        subtitle: [contact, email, role].filter(Boolean).join(" · "),
        createdAt: String(loose.created_at ?? "") || null,
        status,
        source: "invitation",
        engagementId: dealId,
        engagementName: "",
      });
    }
  }

  const approvalTable = await trySelectTable(client, cache, "inbox_approvals", ["workflow_gate_decisions"]);
  if (approvalTable) {
    const gateRows = await queryRows(client, approvalTable, "*", {
      order: "created_at",
      ascending: false,
      limit: 60,
      filters: [{ column: "workspace_id", value: workspaceId }],
    });
    for (const row of gateRows) {
      const approval = mapApproval(row);
      if (!isPendingInboxStatus(approval.status)) continue;
      const dealId = String(row.deal_id ?? row.engagement_id ?? "") || null;
      if (dealId) dealIds.push(dealId);
      items.push({
        id: `gate:${approval.id}`,
        title: approval.title,
        subtitle: approval.clientName || "Workflow gate awaiting decision",
        createdAt: approval.createdAt,
        status: approval.status,
        source: "approval",
        engagementId: dealId,
        engagementName: "",
      });
    }
  }

  const nameMap = await loadEngagementNameMap(client, cache, workspaceId, dealIds);
  const enriched = items.map((item) => ({
    ...item,
    engagementName: item.engagementName || (item.engagementId ? nameMap.get(item.engagementId) ?? "" : ""),
    subtitle: item.engagementName
      ? item.subtitle
      : [item.engagementId ? nameMap.get(item.engagementId) : "", item.subtitle].filter(Boolean).join(" · "),
  }));

  return enriched
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, limit);
}

export async function loadInbox(client: SupabaseClient, cache: TableCache, workspaceId: string, limit = 40): Promise<ElevationInboxItem[]> {
  const table = await trySelectTable(client, cache, "inbox", INBOX_TABLES);
  if (table) {
    const orderColumn = table === "documents" ? "updated_at" : "created_at";
    const rows = await queryRows(client, table, "*", { order: orderColumn, ascending: false, limit });
    return rows.map((row) => mapInboxFromTable(table, row));
  }
  return loadCompositeInbox(client, cache, workspaceId, limit);
}

export async function loadApprovals(client: SupabaseClient, cache: TableCache, limit = 40): Promise<ElevationApproval[]> {
  const table = await selectTable(client, cache, "approvals", APPROVAL_TABLES);
  const rows = await queryRows(client, table, "*", { order: "created_at", ascending: false, limit });
  return rows.map((row) => mapApproval(row));
}

function buildKpis(engagements: ElevationEngagement[], uploads: ElevationUpload[], approvals: ElevationApproval[]): ElevationKpis {
  const active = engagements.filter((row) => !row.archived && !/closed|won|lost|archived/i.test(row.stage));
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
    loadEngagements(client, cache, 12, undefined, "active"),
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