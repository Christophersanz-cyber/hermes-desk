import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ElevationDocument, ElevationLibraryItem } from "../shared/elevation";
import { ADD_TO_DEAL_COPY, ALREADY_REQUESTED_COPY, REQUEST_FROM_CLIENT_COPY } from "../shared/elevation-portal-copy";
import {
  addChecklistItem,
  appendDealActivity,
  downloadLibraryPayload,
  latestDocumentChecklist,
  listDealActivity,
  listEngagementDocuments,
  loadChecklist,
  uploadDocument,
} from "./data-deal-room";
import { isMissingTableError } from "./errors";
import { mapLibraryItem, type LooseRow } from "./row-map";
import { parseTemplateCategory, validateTemplateUpload } from "./templates";

type TableCache = Partial<Record<string, string>>;

const LIBRARY_ITEMS = "library_items";

export type DocumentChecklistAdded = {
  id: string;
  label: string;
  note?: string;
  blankDocumentId?: string;
  requested?: boolean;
  [key: string]: unknown;
};

export type DocumentChecklistState = {
  labels: Record<string, unknown>;
  added: DocumentChecklistAdded[];
  [key: string]: unknown;
};

function missingLibraryItems(): Error {
  return new Error("PGRST205: Could not find the table 'public.library_items' in the schema cache");
}

async function requireLibraryItems(client: SupabaseClient, cache: TableCache): Promise<string> {
  if (cache.library_items_strict === LIBRARY_ITEMS) return LIBRARY_ITEMS;
  const { error } = await client.from(LIBRARY_ITEMS).select("id").limit(1);
  if (error) {
    if (isMissingTableError(error)) throw missingLibraryItems();
    throw error;
  }
  cache.library_items_strict = LIBRARY_ITEMS;
  return LIBRARY_ITEMS;
}

function toItem(row: LooseRow): ElevationLibraryItem {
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
}

function filterTemplates(rows: LooseRow[], search: string, category: string): ElevationLibraryItem[] {
  const q = search.trim().toLowerCase();
  const cat = category.trim();
  return rows
    .filter((row) => String(row.kind ?? "template") === "template")
    .map(toItem)
    .filter((item) => {
      if (cat && cat !== "all" && item.category.toLowerCase() !== cat.toLowerCase()) return false;
      if (!q) return true;
      return `${item.title} ${item.description} ${item.fileName} ${item.category}`.toLowerCase().includes(q);
    });
}

export function newRequestId(): string {
  return `custom-${randomBytes(4).toString("hex")}`;
}

export function parseDocumentChecklist(body: string | null): DocumentChecklistState {
  if (!body) return { labels: {}, added: [] };
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Document checklist was not an object.");
    }
    const labels = parsed.labels && typeof parsed.labels === "object" && !Array.isArray(parsed.labels)
      ? { ...(parsed.labels as Record<string, unknown>) }
      : {};
    const added = Array.isArray(parsed.added)
      ? parsed.added.flatMap((row) => {
          if (!row || typeof row !== "object" || Array.isArray(row)) return [];
          const record = { ...(row as Record<string, unknown>) };
          const id = String(record.id ?? "").trim();
          const label = String(record.label ?? "").trim();
          if (!id || !label) return [];
          return [{ ...record, id, label } as DocumentChecklistAdded];
        })
      : [];
    return { ...parsed, labels, added };
  } catch (error) {
    if (error instanceof Error && error.message === "Document checklist was not an object.") throw error;
    throw new Error("The existing Document checklist could not be read, so nothing new was saved.", { cause: error });
  }
}

export async function listTemplates(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  search: string,
  category: string,
): Promise<ElevationLibraryItem[]> {
  const table = await requireLibraryItems(client, cache);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).eq("kind", "template").order("updated_at", { ascending: false }).limit(200);
  if (error) throw error;
  return filterTemplates(Array.isArray(data) ? (data as LooseRow[]) : [], search, category);
}

export async function uploadTemplateItem(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  input: { title: string; description: string; category: string; fileName: string; bytes: Buffer },
): Promise<ElevationLibraryItem> {
  const table = await requireLibraryItems(client, cache);
  const clean = validateTemplateUpload(input);
  const { data, error } = await client.from(table).insert({
    workspace_id: workspaceId,
    kind: "template",
    category: clean.category,
    title: clean.title,
    description: clean.description,
    file_name: clean.fileName,
    body: "",
    payload_base64: input.bytes.toString("base64"),
  }).select("*").single();
  if (error) throw error;
  return toItem(data as LooseRow);
}

export async function downloadTemplatePayload(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  itemId: string,
): Promise<{ fileName: string; bytes: Buffer; item: ElevationLibraryItem } | null> {
  const table = await requireLibraryItems(client, cache);
  const { data, error } = await client.from(table).select("*").eq("workspace_id", workspaceId).eq("id", itemId).eq("kind", "template").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const mapped = mapLibraryItem(data as LooseRow);
  if (!mapped.payloadBase64) return null;
  return {
    fileName: mapped.fileName || `${mapped.title}.bin`,
    bytes: Buffer.from(mapped.payloadBase64, "base64"),
    item: toItem(data as LooseRow),
  };
}

export type TemplateFilePayload = {
  fileName: string;
  bytes: Buffer;
  item: ElevationLibraryItem;
};

export function isShippedTemplateId(itemId: string): boolean {
  return itemId.startsWith("shipped:") || itemId.startsWith("builtin:");
}

export async function addTemplateToDeal(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  actorId: string | null,
  itemId: string,
  dealId: string,
  preloaded?: TemplateFilePayload,
): Promise<{ document: ElevationDocument; template: ElevationLibraryItem; portalNote: string }> {
  const payload = preloaded ?? await downloadTemplatePayload(client, cache, workspaceId, itemId);
  if (!payload) throw new Error("That template has no file to copy.");
  const document = await uploadDocument(client, cache, workspaceId, dealId, actorId, {
    name: payload.fileName,
    folder: "Templates",
    mimeType: mimeFromName(payload.fileName),
    bytes: payload.bytes,
  });
  if (!preloaded && !isShippedTemplateId(itemId)) {
    const stillThere = await downloadTemplatePayload(client, cache, workspaceId, itemId);
    if (!stillThere) throw new Error("The library copy of this template is missing after the deal copy was filed.");
  }
  return { document, template: payload.item, portalNote: ADD_TO_DEAL_COPY };
}

function requestIdsForTemplate(details: string[], templateId: string): string[] {
  const ids: string[] = [];
  for (const detail of details) {
    try {
      const parsed = JSON.parse(detail) as { itemId?: unknown; requestId?: unknown };
      if (String(parsed.itemId ?? "") === templateId) {
        const requestId = String(parsed.requestId ?? "").trim();
        if (requestId) ids.push(requestId);
      }
    } catch {
      /* skip a request row that is not JSON */
    }
  }
  return ids;
}

async function openRequestForTemplate(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  templateId: string,
  documentNames: readonly string[],
): Promise<boolean> {
  const checklist = parseDocumentChecklist(await latestDocumentChecklist(client, cache, workspaceId, dealId));
  const requestIds = new Set(requestIdsForTemplate(await listDealActivity(client, cache, workspaceId, "Checklist request", dealId), templateId));
  const items = await loadChecklist(client, cache, workspaceId, dealId, documentNames);
  for (const row of checklist.added) {
    if (row.requested !== true) continue;
    const sameTemplate = requestIds.has(row.id) || String(row.templateId ?? "") === templateId;
    if (!sameTemplate) continue;
    const item = items.find((entry) => entry.id === row.id);
    if (!item || item.status === "requested") return true;
  }
  return false;
}

export async function requestTemplateFromClient(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  actorId: string | null,
  itemId: string,
  dealId: string,
  note: string,
  preloaded?: TemplateFilePayload,
): Promise<{
  checklistTitle: string;
  document: ElevationDocument;
  portalNote: string;
  requestId: string;
}> {
  const payload = preloaded ?? await downloadTemplatePayload(client, cache, workspaceId, itemId);
  if (!payload) throw new Error("That template has no blank form to request.");
  const existingDocs = await listEngagementDocuments(client, cache, workspaceId, dealId);
  if (await openRequestForTemplate(client, cache, workspaceId, dealId, itemId, existingDocs.map((row) => row.name))) {
    throw new Error(ALREADY_REQUESTED_COPY);
  }

  const saved: string[] = [];
  const missing = ["blank form", "Document checklist", "advisor checklist item", "checklist request"];
  const requestId = newRequestId();
  const title = payload.item.title;
  const cleanNote = note.trim().slice(0, 400);

  let document: ElevationDocument;
  try {
    document = await uploadDocument(client, cache, workspaceId, dealId, actorId, {
      name: payload.fileName,
      folder: "Requested forms",
      mimeType: mimeFromName(payload.fileName),
      bytes: payload.bytes,
    });
    saved.push(`blank form ${document.name} (${document.id})`);
    missing.shift();
  } catch (error) {
    throw new Error(`Nothing was saved. ${error instanceof Error ? error.message : "The blank form could not be filed."}`, { cause: error });
  }

  try {
    const hosted = parseDocumentChecklist(await latestDocumentChecklist(client, cache, workspaceId, dealId));
    const nextRow: DocumentChecklistAdded = {
      id: requestId,
      label: title.slice(0, 120),
      requested: true,
      blankDocumentId: document.id,
      templateId: itemId,
    };
    if (cleanNote) nextRow.note = cleanNote;
    hosted.added = [...hosted.added.filter((row) => row.id !== requestId), nextRow];
    await appendDealActivity(client, cache, {
      workspaceId,
      actorId,
      kind: "Document checklist",
      title: "Document checklist updated",
      detail: JSON.stringify(hosted),
      entityType: "deal",
      entityId: dealId,
    });
    saved.push("Document checklist");
    missing.shift();
  } catch (error) {
    throw partialRequestError(saved, missing, error);
  }

  try {
    const docs = await listEngagementDocuments(client, cache, workspaceId, dealId);
    const notes = [cleanNote, `Blank form: ${payload.fileName}`].filter(Boolean).join(" · ").slice(0, 400);
    await addChecklistItem(client, cache, workspaceId, dealId, actorId, title, "Requested forms", docs.map((row) => row.name), notes, requestId);
    saved.push("advisor checklist item");
    missing.shift();
  } catch (error) {
    throw partialRequestError(saved, missing, error);
  }

  try {
    await appendDealActivity(client, cache, {
      workspaceId,
      actorId,
      kind: "Checklist request",
      title: `Requested ${title}`,
      detail: JSON.stringify({
        itemId,
        requestId,
        dealId,
        title,
        note: cleanNote,
        fileName: payload.fileName,
        documentId: document.id,
        sent: false,
      }),
      entityType: "deal",
      entityId: dealId,
    });
    saved.push("checklist request");
    missing.shift();
  } catch (error) {
    throw partialRequestError(saved, missing, error);
  }

  const docs = await listEngagementDocuments(client, cache, workspaceId, dealId);
  const items = await loadChecklist(client, cache, workspaceId, dealId, docs.map((row) => row.name));
  const item = items.find((row) => row.id === requestId);
  if (!item) {
    throw new Error(`Saved ${saved.join(", ")}. The requested checklist item could not be reloaded.`);
  }
  if (item.status !== "requested") {
    throw new Error(`Saved ${saved.join(", ")}. The blank form was counted as received, which is not allowed.`);
  }
  return {
    checklistTitle: title,
    document,
    portalNote: REQUEST_FROM_CLIENT_COPY,
    requestId,
  };
}

function partialRequestError(saved: string[], missing: string[], error: unknown): Error {
  const reason = error instanceof Error ? error.message : "A later save failed.";
  return new Error(`Saved ${saved.join(", ") || "nothing"}. Not saved: ${missing.join(", ")}. ${reason}`, { cause: error });
}

function mimeFromName(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === "md") return "text/markdown";
  if (ext === "txt") return "text/plain";
  return "application/octet-stream";
}

export { parseTemplateCategory, downloadLibraryPayload, REQUEST_FROM_CLIENT_COPY, ADD_TO_DEAL_COPY };
