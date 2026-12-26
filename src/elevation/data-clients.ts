import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ElevationAuditEntry,
  ElevationClient,
  ElevationClientDashboard,
  ElevationDocument,
  ElevationPortalAccess,
  ElevationPortalInvitation,
} from "../shared/elevation";
import { loadClients, loadEngagements } from "./data";
import { listAuditLog, listEngagementDocuments, mapPortalInvitation } from "./data-deal-room";
import { isMissingTableError } from "./errors";
import { mapClient, mapPortalAccess, type LooseRow } from "./row-map";
import {
  CLIENT_TABLES,
  ENGAGEMENT_TABLES,
  ENTITY_TABLES,
  PARTICIPANT_TABLES,
  PORTAL_ACCESS_TABLES,
  PORTAL_INVITATION_TABLES,
} from "./tables";

type TableCache = Partial<Record<string, string>>;

async function trySelectTable(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[]): Promise<string | null> {
  const hit = cache[key];
  if (hit) return hit;
  for (const name of names) {
    const { error } = await client.from(name).select("id").limit(1);
    if (!error) {
      cache[key] = name;
      return name;
    }
    if (!isMissingTableError(error)) throw error;
  }
  return null;
}

function emailsMatch(a: string, b: string): boolean {
  return Boolean(a.trim() && b.trim() && a.trim().toLowerCase() === b.trim().toLowerCase());
}

export async function loadClientRecord(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  clientId: string,
): Promise<ElevationClient | null> {
  const table = await trySelectTable(client, cache, "clients", CLIENT_TABLES);
  if (!table) return null;
  const { data, error } = await client.from(table).select("*").eq("id", clientId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as LooseRow;
  if (workspaceId && table === "entities" && String(row.workspace_id ?? "") !== workspaceId) return null;
  const mapped = mapClient(row);
  return {
    ...mapped,
    kind: mapped.kind || String(row.kind ?? ""),
    company: mapped.company || (String(row.kind ?? "") === "business" ? mapped.name : String(row.kind ?? "")),
    businessName: String(row.kind ?? "") === "business" ? mapped.name : mapped.company,
  };
}

async function linkedDealIds(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  record: ElevationClient,
): Promise<Set<string>> {
  const ids = new Set<string>();
  const engagementTable = await trySelectTable(client, cache, "engagements", ENGAGEMENT_TABLES);
  if (engagementTable === "deals") {
    const { data, error } = await client.from("deals").select("id,business_entity_id,contact_name,contact_email").eq("workspace_id", workspaceId);
    if (error) throw error;
    for (const row of Array.isArray(data) ? data : []) {
      const loose = row as LooseRow;
      const id = String(loose.id ?? "");
      if (!id) continue;
      if (String(loose.business_entity_id ?? "") === record.id) ids.add(id);
      if (emailsMatch(String(loose.contact_email ?? ""), record.email)) ids.add(id);
      if (record.name && String(loose.contact_name ?? "").trim().toLowerCase() === record.name.trim().toLowerCase()) ids.add(id);
    }
  }
  const participantTable = await trySelectTable(client, cache, "participants", PARTICIPANT_TABLES);
  if (participantTable) {
    const { data, error } = await client.from(participantTable).select("deal_id,entity_id").eq("workspace_id", workspaceId).eq("entity_id", record.id);
    if (error) throw error;
    for (const row of Array.isArray(data) ? data : []) {
      const id = String((row as LooseRow).deal_id ?? "");
      if (id) ids.add(id);
    }
  }
  return ids;
}

export async function loadClientDashboard(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  clientId: string,
): Promise<ElevationClientDashboard | null> {
  const record = await loadClientRecord(client, cache, workspaceId, clientId);
  if (!record) {
    const listed = await loadClients(client, cache, workspaceId);
    const fallback = listed.find((row) => row.id === clientId) ?? null;
    if (!fallback) return null;
    return loadClientDashboardFromRecord(client, cache, workspaceId, fallback);
  }
  return loadClientDashboardFromRecord(client, cache, workspaceId, record);
}

async function loadClientDashboardFromRecord(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  record: ElevationClient,
): Promise<ElevationClientDashboard> {
  const dealIds = await linkedDealIds(client, cache, workspaceId, record);
  const engagements = (await loadEngagements(client, cache, 500, workspaceId, "all")).filter((row) => dealIds.has(row.id));
  const documents: Array<ElevationDocument & { engagementId: string; engagementName: string }> = [];
  const invitations: ElevationPortalInvitation[] = [];
  const access: Array<ElevationPortalAccess & { engagementId: string; engagementName: string }> = [];
  const activity: ElevationAuditEntry[] = [];

  for (const engagement of engagements) {
    const docs = await listEngagementDocuments(client, cache, workspaceId, engagement.id);
    for (const doc of docs) documents.push({ ...doc, engagementId: engagement.id, engagementName: engagement.name });
    const inviteTable = await trySelectTable(client, cache, "portal_invitations", PORTAL_INVITATION_TABLES);
    if (inviteTable) {
      const { data, error } = await client.from(inviteTable).select("*").eq("workspace_id", workspaceId).eq("deal_id", engagement.id);
      if (error) throw error;
      for (const row of Array.isArray(data) ? data : []) invitations.push(mapPortalInvitation(row as LooseRow, engagement.id));
    }
    const accessTable = await trySelectTable(client, cache, "portal_access", PORTAL_ACCESS_TABLES);
    if (accessTable) {
      const { data, error } = await client.from(accessTable).select("*").eq("workspace_id", workspaceId).eq("deal_id", engagement.id);
      if (error) throw error;
      for (const row of Array.isArray(data) ? data : []) {
        const mapped = mapPortalAccess(row as LooseRow);
        access.push({
          id: mapped.id,
          email: mapped.email,
          organization: mapped.organization,
          contactName: mapped.contactName,
          tier: mapped.tier,
          role: mapped.role,
          revoked: mapped.revoked,
          ndaSignedAt: mapped.ndaSignedAt,
          engagementId: engagement.id,
          engagementName: engagement.name,
        });
      }
    }
    const dealActivity = await listAuditLog(client, cache, workspaceId, engagement.id).catch(() => [] as ElevationAuditEntry[]);
    activity.push(...dealActivity.map((row) => ({ ...row, engagementId: engagement.id, engagementName: engagement.name })));
  }

  activity.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return {
    client: record,
    engagements,
    documents,
    invitations,
    access,
    questions: [],
    activity: activity.slice(0, 40),
  };
}

export async function loadWorkspaceClients(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
): Promise<ElevationClient[]> {
  const rows = await loadClients(client, cache, workspaceId);
  const entityTable = await trySelectTable(client, cache, "entity", ENTITY_TABLES);
  if (!entityTable) return rows;
  return rows.filter((row) => (row.kind ?? "").toLowerCase() !== "advisor");
}

export function attachClientQuestions(
  dashboard: ElevationClientDashboard,
  threads: Array<{ id: string; dealId: string; businessName: string; contactName: string; clientEmail: string; needsReply: boolean; updatedAt: string | null; messages: Array<{ body: string }> }>,
): ElevationClientDashboard {
  const dealIds = new Set(dashboard.engagements.map((row) => row.id));
  const email = dashboard.client.email.trim().toLowerCase();
  const questions = threads
    .filter((thread) => dealIds.has(thread.dealId) || (email && thread.clientEmail.trim().toLowerCase() === email))
    .map((thread) => ({
      id: thread.id,
      dealId: thread.dealId,
      businessName: thread.businessName,
      contactName: thread.contactName,
      needsReply: thread.needsReply,
      updatedAt: thread.updatedAt,
      preview: thread.messages.at(-1)?.body ?? "",
    }));
  return { ...dashboard, questions };
}