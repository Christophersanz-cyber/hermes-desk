import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ElevationApprovalAction,
  ElevationApprovalGate,
  ElevationAuditEntry,
  ElevationChecklistItem,
  ElevationChecklistStatus,
  ElevationClosingPatch,
  ElevationContact,
  ElevationDocument,
  ElevationLibraryItem,
  ElevationPortalAccess,
  ElevationPortalInvitation,
  ElevationPortalState,
} from "../shared/elevation";
import { invitationInboxStatus } from "../shared/inbox-nav";
import { ELEVATION_CLIENT_PORTAL_URL } from "../shared/elevation";
import {
  applyChecklistPatch,
  buildChecklist,
  mergeFilings,
  parseApproved,
  parseFilings,
  parseOverrides,
  type ChecklistOverrides,
} from "./checklist";
import {
  mapActivity,
  mapDocument,
  mapLibraryItem,
  mapPortalAccess,
  pickIso,
  pickString,
  type LooseRow,
} from "./row-map";
import {
  ACTIVITY_TABLES,
  DOCUMENT_TABLES,
  ENTITY_TABLES,
  LIBRARY_TABLES,
  PARTICIPANT_TABLES,
  PORTAL_ACCESS_TABLES,
  PORTAL_EVENT_TABLES,
  PORTAL_INVITATION_TABLES,
  WORKFLOW_TABLES,
  WORKFLOW_VERSION_TABLES,
  APPROVAL_TABLES,
} from "./tables";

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
  }
  throw lastError ?? new Error("No table found");
}

export async function latestDealActivity(client: SupabaseClient, cache: TableCache, workspaceId: string, kind: string, entityId: string): Promise<string | null> {
  return latestActivityDetail(client, cache, workspaceId, kind, entityId);
}

export async function appendDealActivity(client: SupabaseClient, cache: TableCache, input: {
  workspaceId: string;
  actorId: string | null;
  kind: string;
  title: string;
  detail: string;
  entityType: string;
  entityId: string;
}): Promise<void> {
  await upsertActivity(client, cache, input);
}

async function latestActivityDetail(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  kind: string,
  entityId: string,
  entityType?: string,
): Promise<string | null> {
  const table = await selectTable(client, cache, "activity", ACTIVITY_TABLES);
  let query = client
    .from(table)
    .select("detail,created_at")
    .eq("workspace_id", workspaceId)
    .eq("kind", kind)
    .eq("entity_id", entityId);
  if (entityType) query = query.eq("entity_type", entityType);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  return row ? String(row.detail ?? "") : null;
}

export async function listDealActivity(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  kind: string,
  dealId: string,
): Promise<string[]> {
  const table = await selectTable(client, cache, "activity", ACTIVITY_TABLES);
  const { data, error } = await client
    .from(table)
    .select("detail,created_at")
    .eq("workspace_id", workspaceId)
    .eq("kind", kind)
    .eq("entity_type", "deal")
    .eq("entity_id", dealId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row) => String((row as LooseRow).detail ?? ""));
}

export async function latestDocumentChecklist(client: SupabaseClient, cache: TableCache, workspaceId: string, dealId: string): Promise<string | null> {
  const typed = await latestActivityDetail(client, cache, workspaceId, "Document checklist", dealId, "deal");
  if (typed != null) return typed;
  return latestActivityDetail(client, cache, workspaceId, "Document checklist", dealId);
}

async function upsertActivity(client: SupabaseClient, cache: TableCache, input: {
  workspaceId: string;
  actorId: string | null;
  kind: string;
  title: string;
  detail: string;
  entityType: string;
  entityId: string;
}): Promise<void> {
  const table = await selectTable(client, cache, "activity", ACTIVITY_TABLES);
  const { error } = await client.from(table).insert({
    workspace_id: input.workspaceId,
    actor_id: input.actorId,
    kind: input.kind,
    title: input.title,
    detail: input.detail,
    entity_type: input.entityType,
    entity_id: input.entityId,
  });
  if (error) throw error;
}

export async function listWorkspaceDocuments(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
): Promise<Array<ElevationDocument & { dealId: string | null }>> {
  const table = await selectTable(client, cache, "documents", DOCUMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row) => {
    const mapped = mapDocument(row as LooseRow);
    const dealId = pickString(row as LooseRow, ["deal_id", "dealId"], "");
    return {
      id: mapped.id,
      name: mapped.name,
      folder: mapped.folder,
      mimeType: mapped.mimeType,
      byteSize: mapped.byteSize,
      version: mapped.version,
      createdAt: mapped.createdAt,
      storagePath: mapped.storagePath,
      dealId: dealId || null,
    };
  });
}

export async function listEngagementDocuments(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<ElevationDocument[]> {
  const table = await selectTable(client, cache, "documents", DOCUMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).eq("deal_id", dealId).order("created_at", { ascending: false });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row) => {
    const mapped = mapDocument(row as LooseRow);
    return {
      id: mapped.id,
      name: mapped.name,
      folder: mapped.folder,
      mimeType: mapped.mimeType,
      byteSize: mapped.byteSize,
      version: mapped.version,
      createdAt: mapped.createdAt,
      storagePath: mapped.storagePath,
    };
  });
}

export async function listEngagementContacts(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<ElevationContact[]> {
  const participantTable = await selectTable(client, cache, "participants", PARTICIPANT_TABLES);
  const entityTable = await selectTable(client, cache, "entity", ENTITY_TABLES);
  const { data: participants, error } = await client.from(participantTable).select("*").eq("workspace_id", workspaceId).eq("deal_id", dealId);
  if (error) throw error;
  const entityIds = (Array.isArray(participants) ? participants : []).map((row) => String((row as LooseRow).entity_id ?? ""));
  if (!entityIds.length) return [];
  const { data: entities, error: entityError } = await client.from(entityTable).select("*").eq("workspace_id", workspaceId).in("id", entityIds);
  if (entityError) throw entityError;
  const byId = new Map((Array.isArray(entities) ? entities : []).map((row) => [String((row as LooseRow).id ?? ""), row as LooseRow]));
  return (Array.isArray(participants) ? participants : []).map((row) => {
    const loose = row as LooseRow;
    const entity = byId.get(String(loose.entity_id ?? ""));
    return {
      id: String(loose.id ?? ""),
      entityId: String(loose.entity_id ?? ""),
      name: String(entity?.name ?? "Contact"),
      role: String(loose.role ?? "Contact"),
      phone: String(entity?.phone ?? ""),
      email: String(entity?.email ?? ""),
      notes: "",
    };
  });
}

export async function saveEngagementContact(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  input: { id?: string; entityId?: string; name: string; role: string; phone: string; email: string; notes: string },
): Promise<ElevationContact> {
  const entityTable = await selectTable(client, cache, "entity", ENTITY_TABLES);
  const participantTable = await selectTable(client, cache, "participants", PARTICIPANT_TABLES);
  let entityId = input.entityId ?? "";
  if (entityId) {
    const { error } = await client.from(entityTable).update({
      name: input.name.trim().slice(0, 200),
      phone: input.phone.trim().slice(0, 80) || null,
      email: input.email.trim().slice(0, 200) || null,
    }).eq("id", entityId).eq("workspace_id", workspaceId);
    if (error) throw error;
  } else {
    const created = await client.from(entityTable).insert({
      workspace_id: workspaceId,
      kind: "owner",
      name: input.name.trim().slice(0, 200),
      phone: input.phone.trim().slice(0, 80) || null,
      email: input.email.trim().slice(0, 200) || null,
    }).select("*").single();
    if (created.error) throw created.error;
    entityId = String((created.data as LooseRow).id ?? "");
  }
  const participantId = input.id ?? "";
  if (participantId) {
    const { error } = await client.from(participantTable).update({ role: input.role.trim().slice(0, 120) }).eq("id", participantId).eq("workspace_id", workspaceId);
    if (error) throw error;
    return { id: participantId, entityId, name: input.name, role: input.role, phone: input.phone, email: input.email, notes: input.notes };
  }
  const { data, error } = await client.from(participantTable).insert({
    workspace_id: workspaceId,
    deal_id: dealId,
    entity_id: entityId,
    role: input.role.trim().slice(0, 120) || "Contact",
  }).select("*").single();
  if (error) throw error;
  const row = data as LooseRow;
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Deal",
    title: "Contact updated",
    detail: `${input.name} (${input.role}) on this deal.`,
    entityType: "deal",
    entityId: dealId,
  });
  return { id: String(row.id ?? ""), entityId, name: input.name, role: input.role, phone: input.phone, email: input.email, notes: input.notes };
}

export async function deleteEngagementContact(client: SupabaseClient, cache: TableCache, workspaceId: string, participantId: string): Promise<void> {
  const participantTable = await selectTable(client, cache, "participants", PARTICIPANT_TABLES);
  const { error } = await client.from(participantTable).delete().eq("id", participantId).eq("workspace_id", workspaceId);
  if (error) throw error;
}

export async function loadChecklist(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  documentNames: readonly string[],
): Promise<ElevationChecklistItem[]> {
  const state = await loadChecklistState(client, cache, workspaceId, dealId);
  return buildChecklist({ ...state, documentNames });
}

async function loadChecklistState(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<{
  filings: ReturnType<typeof parseFilings>;
  approved: Record<string, string>;
  overrides: ChecklistOverrides;
  blankDocumentNames: string[];
}> {
  const [filingsBody, approvedBody, overridesBody, elevateFilings, checklistBody, documents] = await Promise.all([
    latestActivityDetail(client, cache, workspaceId, "Advisor checklist filings", dealId),
    latestActivityDetail(client, cache, workspaceId, "Advisor checklist approved", dealId),
    latestActivityDetail(client, cache, workspaceId, "Advisor checklist items", dealId),
    latestActivityDetail(client, cache, workspaceId, "Checklist filings", dealId),
    latestDocumentChecklist(client, cache, workspaceId, dealId),
    listEngagementDocuments(client, cache, workspaceId, dealId),
  ]);
  const filings = mergeFilings(parseFilings(filingsBody), parseFilings(elevateFilings));
  const blankIds = blankDocumentIds(checklistBody);
  const blankDocumentNames = documents.filter((row) => blankIds.has(row.id)).map((row) => row.name);
  return {
    filings,
    approved: parseApproved(approvedBody),
    overrides: parseOverrides(overridesBody),
    blankDocumentNames,
  };
}

function blankDocumentIds(body: string | null): Set<string> {
  const ids = new Set<string>();
  if (!body) return ids;
  try {
    const parsed = JSON.parse(body) as { added?: Array<{ blankDocumentId?: unknown }> };
    for (const row of Array.isArray(parsed.added) ? parsed.added : []) {
      const id = String(row?.blankDocumentId ?? "").trim();
      if (id) ids.add(id);
    }
  } catch {
    /* ignore a checklist body that is not JSON */
  }
  return ids;
}

export async function saveChecklistItem(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  itemId: string,
  status: ElevationChecklistStatus,
  notes: string,
  documentNames: readonly string[],
): Promise<ElevationChecklistItem[]> {
  const state = await loadChecklistState(client, cache, workspaceId, dealId);
  let filings = state.filings;
  let approved = state.approved;
  const overrides = state.overrides;
  const patch = applyChecklistPatch(filings, approved, itemId, status, notes);
  filings = patch.filings;
  approved = patch.approved;
  const filingsJson = JSON.stringify(filings);
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Advisor checklist filings",
    title: "Checklist status updated",
    detail: filingsJson,
    entityType: "deal",
    entityId: dealId,
  });
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Checklist filings",
    title: "Checklist filings",
    detail: filingsJson,
    entityType: "deal",
    entityId: dealId,
  });
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Advisor checklist approved",
    title: "Checklist approvals",
    detail: JSON.stringify(approved),
    entityType: "deal",
    entityId: dealId,
  });
  return buildChecklist({ filings, approved, overrides, documentNames, blankDocumentNames: state.blankDocumentNames });
}

export async function addChecklistItem(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  title: string,
  group: string,
  documentNames: readonly string[],
  notes = "",
  itemId = "",
): Promise<ElevationChecklistItem[]> {
  const overridesBody = await latestActivityDetail(client, cache, workspaceId, "Advisor checklist items", dealId);
  const overrides = parseOverrides(overridesBody);
  const id = itemId.trim() || `custom-${randomUUID().slice(0, 8)}`;
  const next: ChecklistOverrides = { items: [...overrides.items.filter((row) => row.id !== id), { id, title: title.trim().slice(0, 180), group: group.trim().slice(0, 80) || "Custom", notes: notes.trim().slice(0, 400) }] };
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Advisor checklist items",
    title: "Checklist item added",
    detail: JSON.stringify(next),
    entityType: "deal",
    entityId: dealId,
  });
  return loadChecklist(client, cache, workspaceId, dealId, documentNames);
}

export async function updateClosingDetails(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  engagementTable: string,
  patch: ElevationClosingPatch,
): Promise<void> {
  const values: LooseRow = { updated_at: new Date().toISOString() };
  if (patch.closingDate !== undefined) values.closing_date = patch.closingDate;
  const { error } = await client.from(engagementTable).update(values).eq("id", dealId).eq("workspace_id", workspaceId);
  if (error) throw error;
  if (patch.closingStatus || patch.milestones) {
    await upsertActivity(client, cache, {
      workspaceId,
      actorId,
      kind: "Closing details",
      title: "Closing details updated",
      detail: JSON.stringify({
        closingStatus: patch.closingStatus?.trim().slice(0, 120) ?? "",
        milestones: patch.milestones?.trim().slice(0, 2000) ?? "",
      }),
      entityType: "deal",
      entityId: dealId,
    });
  }
}

export async function readClosingOverlay(client: SupabaseClient, cache: TableCache, workspaceId: string, dealId: string): Promise<{ closingStatus: string; milestones: string }> {
  const body = await latestActivityDetail(client, cache, workspaceId, "Closing details", dealId);
  if (!body) return { closingStatus: "", milestones: "" };
  try {
    const parsed = JSON.parse(body) as { closingStatus?: string; milestones?: string };
    return {
      closingStatus: String(parsed.closingStatus ?? "").slice(0, 120),
      milestones: String(parsed.milestones ?? "").slice(0, 2000),
    };
  } catch {
    return { closingStatus: "", milestones: "" };
  }
}

export async function uploadDocument(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  input: { name: string; folder: string; mimeType: string; bytes: Buffer },
): Promise<ElevationDocument> {
  const table = await selectTable(client, cache, "documents", DOCUMENT_TABLES);
  const safeName = input.name.replace(/[<>:"/\\|?*]/g, "_").slice(0, 180) || "upload.bin";
  const id = randomUUID();
  const storagePath = `${workspaceId}/${id}/${safeName}`;
  const uploaded = await client.storage.from("documents").upload(storagePath, input.bytes, { contentType: input.mimeType, upsert: false });
  if (uploaded.error) throw new Error(uploaded.error.message);
  const version = 1;
  const { data, error } = await client.from(table).insert({
    id,
    workspace_id: workspaceId,
    deal_id: dealId,
    folder: input.folder.slice(0, 200),
    name: safeName,
    storage_path: storagePath,
    version,
    mime_type: input.mimeType.slice(0, 120),
    byte_size: input.bytes.length,
    sha256: createHash("sha256").update(input.bytes).digest("hex"),
  }).select("*").single();
  if (error) throw error;
  const mapped = mapDocument(data as LooseRow);
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Document",
    title: "Document uploaded",
    detail: `${mapped.name} added to ${mapped.folder}.`,
    entityType: "document",
    entityId: mapped.id,
  });
  return {
    id: mapped.id,
    name: mapped.name,
    folder: mapped.folder,
    mimeType: mapped.mimeType,
    byteSize: mapped.byteSize,
    version: mapped.version,
    createdAt: mapped.createdAt,
    storagePath: mapped.storagePath,
  };
}

export async function downloadDocumentBytes(client: SupabaseClient, cache: TableCache, workspaceId: string, documentId: string): Promise<{ name: string; bytes: Buffer } | null> {
  const table = await selectTable(client, cache, "documents", DOCUMENT_TABLES);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).eq("id", documentId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const mapped = mapDocument(data as LooseRow);
  const downloaded = await client.storage.from("documents").download(mapped.storagePath);
  if (downloaded.error || !downloaded.data) return null;
  const bytes = Buffer.from(await downloaded.data.arrayBuffer());
  return { name: mapped.name, bytes };
}

function filterLibraryRows(rows: LooseRow[], search: string, category: string): LooseRow[] {
  const q = search.trim().toLowerCase();
  const cat = category.trim();
  return rows.filter((row) => {
    const mapped = mapLibraryItem(row);
    if (cat && cat !== "all" && mapped.category.toLowerCase() !== cat.toLowerCase()) return false;
    if (!q) return true;
    const haystack = `${mapped.title} ${mapped.description} ${mapped.fileName}`.toLowerCase();
    return haystack.includes(q);
  });
}

function libraryRowsToItems(rows: LooseRow[]): ElevationLibraryItem[] {
  return rows.map((row) => {
    const mapped = mapLibraryItem(row);
    return {
      id: mapped.id,
      kind: mapped.kind,
      category: mapped.category,
      title: mapped.title,
      description: mapped.description,
      fileName: mapped.fileName,
      updatedAt: mapped.updatedAt,
    };
  });
}

export async function listLibrary(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  search: string,
  category: string,
): Promise<ElevationLibraryItem[]> {
  const table = await selectTable(client, cache, "library", LIBRARY_TABLES);
  if (table === "documents") {
    const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).limit(250);
    if (error) throw error;
    const rows = (Array.isArray(data) ? data : []) as LooseRow[];
    rows.sort((left, right) => {
      const a = pickIso(left, ["updated_at", "created_at"]) ?? "";
      const b = pickIso(right, ["updated_at", "created_at"]) ?? "";
      return b.localeCompare(a);
    });
    return libraryRowsToItems(filterLibraryRows(rows, search, category).slice(0, 200));
  }
  let query = client.from(table).select("*").eq("workspace_id", workspaceId).order("updated_at", { ascending: false });
  const q = search.trim();
  if (q) query = query.or(`title.ilike.%${q.replace(/%/g, "")}%,description.ilike.%${q.replace(/%/g, "")}%`);
  const cat = category.trim();
  if (cat && cat !== "all") query = query.eq("category", cat);
  const { data, error } = await query.limit(200);
  if (error) throw error;
  return libraryRowsToItems(Array.isArray(data) ? (data as LooseRow[]) : []);
}

export async function uploadLibraryItem(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  input: { category: string; title: string; fileName: string; bytes: Buffer; mimeType: string },
): Promise<ElevationLibraryItem> {
  const table = await selectTable(client, cache, "library", LIBRARY_TABLES);
  const payload = input.bytes.length <= 6_000_000 ? input.bytes.toString("base64") : "";
  const { data, error } = await client.from(table).insert({
    workspace_id: workspaceId,
    kind: "resource",
    category: input.category.trim().slice(0, 80) || "General",
    title: input.title.trim().slice(0, 200) || input.fileName,
    description: "",
    file_name: input.fileName.slice(0, 200),
    body: "",
    payload_base64: payload,
  }).select("*").single();
  if (error) throw error;
  const mapped = mapLibraryItem(data as LooseRow);
  return {
    id: mapped.id,
    kind: mapped.kind,
    category: mapped.category,
    title: mapped.title,
    description: mapped.description,
    fileName: mapped.fileName,
    updatedAt: mapped.updatedAt,
  };
}

export async function downloadLibraryPayload(client: SupabaseClient, cache: TableCache, workspaceId: string, itemId: string): Promise<{ fileName: string; bytes: Buffer } | null> {
  const table = await selectTable(client, cache, "library", LIBRARY_TABLES);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).eq("id", itemId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const mapped = mapLibraryItem(data as LooseRow);
  if (!mapped.payloadBase64) return null;
  return { fileName: mapped.fileName || `${mapped.title}.bin`, bytes: Buffer.from(mapped.payloadBase64, "base64") };
}

export async function listAuditLog(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<ElevationAuditEntry[]> {
  const activityTable = await selectTable(client, cache, "activity", ACTIVITY_TABLES);
  let activityQuery = client.from(activityTable).select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(250);
  if (engagementId) activityQuery = activityQuery.eq("entity_id", engagementId);
  const portalTable = await selectTable(client, cache, "portal_events", PORTAL_EVENT_TABLES).catch(() => null);
  const [activityRes, portalRes] = await Promise.all([
    activityQuery,
    portalTable
      ? client.from(portalTable).select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(150)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (activityRes.error) throw activityRes.error;
  if (portalRes.error) throw portalRes.error;
  const activity = (Array.isArray(activityRes.data) ? activityRes.data : []).map((row) => {
    const mapped = mapActivity(row as LooseRow);
    return {
      id: mapped.id,
      kind: mapped.kind,
      title: mapped.title,
      detail: mapped.detail,
      createdAt: mapped.createdAt,
      engagementId: mapped.entityType === "deal" ? mapped.entityId : null,
      engagementName: "",
      source: "activity" as const,
    };
  });
  const portal = (Array.isArray(portalRes.data) ? portalRes.data : []).map((row) => {
    const loose = row as LooseRow;
    return {
      id: String(loose.id ?? ""),
      kind: String(loose.kind ?? "portal"),
      title: String(loose.kind ?? "Portal"),
      detail: String(loose.detail ?? ""),
      createdAt: String(loose.created_at ?? ""),
      engagementId: String(loose.deal_id ?? "") || null,
      engagementName: "",
      source: "portal" as const,
    };
  });
  const workbook = await listWorkbookAuditEntries(client, workspaceId, engagementId);
  const agents = await listAgentSessionEntries(client, workspaceId, engagementId);
  return [...activity, ...portal, ...workbook, ...agents]
    .filter((row) => !engagementId || row.engagementId === engagementId)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, 400);
}

async function listWorkbookAuditEntries(
  client: SupabaseClient,
  workspaceId: string,
  engagementId: string,
): Promise<ElevationAuditEntry[]> {
  let query = client.from("workbook_audit").select("*").eq("workspace_id", workspaceId).order("seq", { ascending: false }).limit(200);
  if (engagementId) query = query.eq("deal_id", engagementId);
  const { data, error } = await query;
  if (error) return [];
  return (Array.isArray(data) ? data : []).map((row) => {
    const loose = row as LooseRow;
    const page = String(loose.page ?? "");
    const field = String(loose.field_label ?? loose.fieldLabel ?? "Workbook edit");
    return {
      id: String(loose.id ?? ""),
      kind: "Workbook audit",
      title: field,
      detail: String(loose.detail ?? `${loose.actor_name ?? "Advisor"} · ${page}`),
      createdAt: String(loose.created_at ?? "") || null,
      engagementId: String(loose.deal_id ?? "") || null,
      engagementName: "",
      source: "workbook" as const,
    };
  });
}

async function listAgentSessionEntries(
  client: SupabaseClient,
  workspaceId: string,
  engagementId: string,
): Promise<ElevationAuditEntry[]> {
  let query = client.from("run_traces").select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(80);
  if (engagementId) query = query.eq("deal_id", engagementId);
  const { data, error } = await query;
  if (error) return [];
  const traces = Array.isArray(data) ? data as LooseRow[] : [];
  const entries: ElevationAuditEntry[] = [];
  for (const loose of traces) {
    const id = String(loose.id ?? "");
    if (!id) continue;
    const stepsRes = await client.from("run_trace_steps").select("*").eq("workspace_id", workspaceId).eq("run_trace_id", id).order("position", { ascending: true });
    const steps = (Array.isArray(stepsRes.data) ? stepsRes.data : []).map((step) => {
      const row = step as LooseRow;
      return {
        id: String(row.id ?? ""),
        title: String(row.title ?? "Step"),
        detail: String(row.detail ?? ""),
      };
    });
    entries.push({
      id,
      kind: String(loose.kind ?? "agent") === "workflow" ? "Workflow session" : "Agent session",
      title: String(loose.title ?? "Agent session"),
      detail: String(loose.summary ?? "") || `${steps.length} step${steps.length === 1 ? "" : "s"}`,
      createdAt: String(loose.created_at ?? "") || null,
      engagementId: String(loose.deal_id ?? "") || null,
      engagementName: "",
      source: "agent" as const,
      steps,
    });
  }
  return entries;
}

export async function loadSellerIntake(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<import("../shared/elevation").ElevationSellerIntake> {
  const { emptySellerIntake, parseClientIntakeDetail, parseIntakeDraftRecord, parseSellerIntakeRecord } = await import("../shared/seller-intake");
  const activityTable = await selectTable(client, cache, "activity", ACTIVITY_TABLES);
  const { data, error } = await client
    .from(activityTable)
    .select("detail,created_at")
    .eq("workspace_id", workspaceId)
    .eq("kind", "Client intake")
    .eq("entity_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  const latest = Array.isArray(data) ? data[0] as LooseRow | undefined : undefined;
  if (latest?.detail) {
    const detail = String(latest.detail);
    return {
      submittedAt: String(latest.created_at ?? "") || null,
      source: "client-intake",
      answers: parseClientIntakeDetail(detail),
      detail,
    };
  }
  const dealTables = ["deals", "engagements"] as const;
  for (const table of dealTables) {
    const deal = await client.from(table).select("*").eq("id", dealId).maybeSingle();
    if (deal.error || !deal.data) continue;
    const row = deal.data as LooseRow;
    const seller = parseSellerIntakeRecord(row.seller_intake);
    if (seller.length) {
      return { submittedAt: String(row.updated_at ?? "") || null, source: "seller-intake", answers: seller, detail: "" };
    }
    const draft = parseIntakeDraftRecord(row.intake_draft);
    if (draft.length) {
      return { submittedAt: null, source: "intake-draft", answers: draft, detail: "" };
    }
  }
  return emptySellerIntake();
}

type GateRow = { id: string; name: string; stageName: string };

function parseWorkflowGates(definition: unknown): GateRow[] {
  if (!definition || typeof definition !== "object") return [];
  const stages = (definition as { stages?: unknown }).stages;
  if (!Array.isArray(stages)) return [];
  const gates: GateRow[] = [];
  for (const stage of stages) {
    if (!stage || typeof stage !== "object") continue;
    const stageName = String((stage as { name?: string }).name ?? "Stage");
    const stageGates = (stage as { gates?: unknown }).gates;
    if (!Array.isArray(stageGates)) continue;
    for (const gate of stageGates) {
      if (!gate || typeof gate !== "object") continue;
      const id = String((gate as { id?: string }).id ?? "");
      const name = String((gate as { name?: string }).name ?? "Gate");
      if (id) gates.push({ id, name, stageName });
    }
  }
  return gates;
}

export async function listApprovalGates(client: SupabaseClient, cache: TableCache, workspaceId: string): Promise<ElevationApprovalGate[]> {
  const workflowTable = await selectTable(client, cache, "workflows", WORKFLOW_TABLES);
  const versionTable = await selectTable(client, cache, "workflow_versions", WORKFLOW_VERSION_TABLES);
  const approvalTable = await selectTable(client, cache, "approvals", APPROVAL_TABLES);
  const { data: workflows, error } = await client.from(workflowTable).select("*").eq("workspace_id", workspaceId);
  if (error) throw error;
  const { data: decisions, error: decisionError } = await client.from(approvalTable).select("*").eq("workspace_id", workspaceId);
  if (decisionError) throw decisionError;
  const decisionRows = Array.isArray(decisions) ? decisions as LooseRow[] : [];
  const out: ElevationApprovalGate[] = [];
  for (const workflow of Array.isArray(workflows) ? workflows : []) {
    const loose = workflow as LooseRow;
    const workflowId = String(loose.id ?? "");
    const workflowName = String(loose.name ?? "Workflow");
    const activeVersionId = String(loose.active_version_id ?? "");
    if (!workflowId || !activeVersionId) continue;
    const { data: version, error: versionError } = await client.from(versionTable).select("*").eq("workspace_id", workspaceId).eq("id", activeVersionId).maybeSingle();
    if (versionError) throw versionError;
    if (!version) continue;
    const gates = parseWorkflowGates((version as LooseRow).definition);
    for (const gate of gates) {
      const latest = decisionRows
        .filter((row) => String(row.workflow_id ?? "") === workflowId && String(row.gate_id ?? "") === gate.id)
        .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
      out.push({
        id: gate.id,
        workflowId,
        workflowName,
        stageName: gate.stageName,
        gateName: gate.name,
        status: latest ? String(latest.decision ?? "pending") : "pending",
        decidedBy: latest ? String(latest.decided_by_name ?? "") : "",
        note: latest ? String(latest.note ?? "") : "",
        createdAt: latest ? String(latest.created_at ?? "") : null,
      });
    }
  }
  return out;
}

export async function decideApprovalGate(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  actorId: string | null,
  actorName: string,
  workflowId: string,
  gateId: string,
  decision: ElevationApprovalAction,
  note: string,
): Promise<ElevationApprovalGate[]> {
  const workflowTable = await selectTable(client, cache, "workflows", WORKFLOW_TABLES);
  const approvalTable = await selectTable(client, cache, "approvals", ["workflow_gate_decisions"]);
  const { data: workflow, error } = await client.from(workflowTable).select("*").eq("workspace_id", workspaceId).eq("id", workflowId).maybeSingle();
  if (error) throw error;
  if (!workflow) throw new Error("Workflow not found");
  const activeVersionId = String((workflow as LooseRow).active_version_id ?? "");
  const { error: insertError } = await client.from(approvalTable).insert({
    workspace_id: workspaceId,
    workflow_id: workflowId,
    workflow_version_id: activeVersionId,
    gate_id: gateId,
    decision,
    note: note.trim().slice(0, 500),
    decided_by: actorId,
    decided_by_name: actorName.slice(0, 120) || "Advisor",
  });
  if (insertError) throw insertError;
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Workflow",
    title: decision === "approved" ? "Gate approved" : "Gate rejected",
    detail: `${gateId} on ${String((workflow as LooseRow).name ?? "workflow")} was ${decision}.`,
    entityType: "workflow",
    entityId: workflowId,
  });
  return listApprovalGates(client, cache, workspaceId);
}

export function mapPortalInvitation(row: LooseRow, dealId = ""): ElevationPortalInvitation {
  const consumedAt = pickIso(row, ["consumed_at"]);
  const expiresAt = pickIso(row, ["expires_at"]);
  const status = consumedAt ? "consumed" : invitationInboxStatus(expiresAt);
  return {
    id: String(row.id ?? ""),
    dealId: String(row.deal_id ?? dealId),
    email: String(row.email ?? ""),
    organization: String(row.organization ?? ""),
    contactName: String(row.contact_name ?? ""),
    role: String(row.role ?? "client"),
    tier: String(row.tier ?? ""),
    status,
    expiresAt,
    createdAt: pickIso(row, ["created_at"]),
    consumedAt,
  };
}

export async function loadPortalState(client: SupabaseClient, cache: TableCache, workspaceId: string, dealId: string): Promise<ElevationPortalState> {
  const accessTable = await selectTable(client, cache, "portal_access", PORTAL_ACCESS_TABLES);
  const inviteTable = await selectTable(client, cache, "portal_invitations", PORTAL_INVITATION_TABLES);
  const [accessRes, inviteRes] = await Promise.all([
    client.from(accessTable).select("*").eq("workspace_id", workspaceId).eq("deal_id", dealId),
    client.from(inviteTable).select("*").eq("workspace_id", workspaceId).eq("deal_id", dealId),
  ]);
  if (accessRes.error) throw accessRes.error;
  if (inviteRes.error) throw inviteRes.error;
  const access = (Array.isArray(accessRes.data) ? accessRes.data : []).map((row) => {
    const mapped = mapPortalAccess(row as LooseRow);
    return {
      id: mapped.id,
      email: mapped.email,
      organization: mapped.organization,
      contactName: mapped.contactName,
      tier: mapped.tier,
      role: mapped.role,
      revoked: mapped.revoked,
      ndaSignedAt: mapped.ndaSignedAt,
    } satisfies ElevationPortalAccess;
  });
  const invitations = (Array.isArray(inviteRes.data) ? inviteRes.data : []).map((row) => mapPortalInvitation(row as LooseRow, dealId));
  const pending = invitations.filter((row) => row.status === "pending").length;
  return { liveUrl: ELEVATION_CLIENT_PORTAL_URL, access, invitationsPending: pending, invitations };
}

export async function setPortalRevoked(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  accessId: string,
  revoked: boolean,
  actorId: string | null,
): Promise<ElevationPortalAccess[]> {
  const accessTable = await selectTable(client, cache, "portal_access", PORTAL_ACCESS_TABLES);
  const { data, error } = await client
    .from(accessTable)
    .update({ revoked, revoked_at: revoked ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", accessId)
    .select("*");
  if (error) throw error;
  const dealId = Array.isArray(data) && data[0] ? String((data[0] as LooseRow).deal_id ?? "") : "";
  if (dealId) {
    await upsertActivity(client, cache, {
      workspaceId,
      actorId,
      kind: "Portal",
      title: revoked ? "Elevate Web OS access revoked" : "Elevate Web OS access restored",
      detail: `Elevate Web OS access ${revoked ? "revoked" : "restored"}.`,
      entityType: "deal",
      entityId: dealId,
    });
  }
  if (!dealId) return [];
  const state = await loadPortalState(client, cache, workspaceId, dealId);
  return state.access;
}

export type ElevationOwnerRow = { name: string; percent: number | null; guarantor: boolean };

export async function loadDealOwnership(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<ElevationOwnerRow[]> {
  const saved = await listDealActivity(client, cache, workspaceId, "Ownership", dealId);
  if (saved[0]) {
    try {
      const rows = JSON.parse(saved[0]) as ElevationOwnerRow[];
      if (Array.isArray(rows)) return rows.filter((row) => row && typeof row.name === "string");
    } catch {
      // Fall through to the people already on the engagement.
    }
  }
  const people = await listEngagementContacts(client, cache, workspaceId, dealId);
  return people.map((person) => ({ name: person.name, percent: null, guarantor: /guarantor/i.test(person.role) }));
}

export async function saveDealOwnership(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  rows: ElevationOwnerRow[],
): Promise<ElevationOwnerRow[]> {
  const clean = rows.flatMap((row) => {
    const name = row.name.trim().slice(0, 120);
    if (!name) return [];
    const percent = typeof row.percent === "number" && Number.isFinite(row.percent) ? row.percent : null;
    return [{ name, percent, guarantor: row.guarantor === true }];
  });
  await upsertActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Ownership",
    title: "Ownership map saved",
    detail: JSON.stringify(clean),
    entityType: "deal",
    entityId: dealId,
  });
  return clean;
}