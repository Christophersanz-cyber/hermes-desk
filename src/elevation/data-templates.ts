import type { SupabaseClient } from "@supabase/supabase-js";
import type { ElevationDocument, ElevationLibraryItem } from "../shared/elevation";
import {
  addChecklistItem,
  appendDealActivity,
  downloadLibraryPayload,
  latestDealActivity,
  listEngagementDocuments,
  loadChecklist,
  uploadDocument,
} from "./data-deal-room";
import { isMissingTableError } from "./errors";
import { mapLibraryItem, type LooseRow } from "./row-map";
import { parseTemplateCategory, validateTemplateUpload } from "./templates";

type TableCache = Partial<Record<string, string>>;

const LIBRARY_ITEMS = "library_items";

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

export async function addTemplateToDeal(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  actorId: string | null,
  itemId: string,
  dealId: string,
): Promise<{ document: ElevationDocument; template: ElevationLibraryItem }> {
  const payload = await downloadTemplatePayload(client, cache, workspaceId, itemId);
  if (!payload) throw new Error("That template has no file to copy.");
  const document = await uploadDocument(client, cache, workspaceId, dealId, actorId, {
    name: payload.fileName,
    folder: "Templates",
    mimeType: mimeFromName(payload.fileName),
    bytes: payload.bytes,
  });
  const stillThere = await downloadTemplatePayload(client, cache, workspaceId, itemId);
  if (!stillThere) throw new Error("The library copy of this template is missing after the deal copy was filed.");
  return { document, template: payload.item };
}

type DocumentChecklistEdits = { labels: Record<string, string>; added: { id: string; label: string }[] };

function parseDocumentChecklist(body: string | null): DocumentChecklistEdits {
  if (!body) return { labels: {}, added: [] };
  try {
    const parsed = JSON.parse(body) as Partial<DocumentChecklistEdits>;
    const labels = parsed.labels && typeof parsed.labels === "object" ? parsed.labels : {};
    const added = Array.isArray(parsed.added)
      ? parsed.added.flatMap((row) => {
          const id = String(row?.id ?? "").trim();
          const label = String(row?.label ?? "").trim();
          return id && label ? [{ id, label }] : [];
        })
      : [];
    return { labels, added };
  } catch {
    return { labels: {}, added: [] };
  }
}

export async function requestTemplateFromClient(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  actorId: string | null,
  itemId: string,
  dealId: string,
  note: string,
): Promise<{
  checklistTitle: string;
  document: ElevationDocument;
  portalNote: string;
}> {
  const payload = await downloadTemplatePayload(client, cache, workspaceId, itemId);
  if (!payload) throw new Error("That template has no blank form to request.");
  const document = await uploadDocument(client, cache, workspaceId, dealId, actorId, {
    name: payload.fileName,
    folder: "Requested forms",
    mimeType: mimeFromName(payload.fileName),
    bytes: payload.bytes,
  });
  const docs = await listEngagementDocuments(client, cache, workspaceId, dealId);
  const title = payload.item.title;
  const notes = [note.trim(), `Blank form: ${payload.fileName}`].filter(Boolean).join(" · ").slice(0, 400);
  await addChecklistItem(client, cache, workspaceId, dealId, actorId, title, "Requested forms", docs.map((row) => row.name), notes);
  const hosted = parseDocumentChecklist(await latestDealActivity(client, cache, workspaceId, "Document checklist", dealId));
  const slotId = `custom-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "form"}`;
  hosted.added = hosted.added.filter((slot) => slot.id !== slotId).concat([{ id: slotId, label: title.slice(0, 120) }]);
  await appendDealActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Document checklist",
    title: "Document checklist updated",
    detail: JSON.stringify(hosted),
    entityType: "deal",
    entityId: dealId,
  });
  await appendDealActivity(client, cache, {
    workspaceId,
    actorId,
    kind: "Checklist request",
    title: `Requested ${title}`,
    detail: JSON.stringify({
      itemId,
      dealId,
      title,
      note: note.trim().slice(0, 400),
      fileName: payload.fileName,
      documentId: document.id,
      sent: false,
    }),
    entityType: "deal",
    entityId: dealId,
  });
  await loadChecklist(client, cache, workspaceId, dealId, docs.map((row) => row.name));
  return {
    checklistTitle: title,
    document,
    portalNote: PORTAL_REQUEST_VISIBILITY,
  };
}

export const PORTAL_REQUEST_VISIBILITY = [
  "The hosted client portal requires a client sign-in, so this desk cannot open a live client session.",
  "From the hosted schema: deal documents are readable by workspace members, and the advisor deal file stores checklist edits as Document checklist activity.",
  "A client can see the blank form if their portal Documents tab lists files on this deal.",
  "A client can see the requested item only if the portal reads that same checklist activity.",
  "The client will not see the Forms & Templates library, and no email is sent.",
].join(" ");

function mimeFromName(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === "md") return "text/markdown";
  if (ext === "txt") return "text/plain";
  return "application/octet-stream";
}

export { parseTemplateCategory, downloadLibraryPayload };
