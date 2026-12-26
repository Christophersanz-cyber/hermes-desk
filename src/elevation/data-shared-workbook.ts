import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickNumber, pickString } from "./row-map";
import {
  WORKBOOK_AUDIT_TABLES,
  WORKBOOK_COMPANY_TABLES,
  WORKBOOK_FILE_TABLES,
  WORKBOOK_LINE_TABLES,
  WORKBOOK_LOCK_TABLES,
} from "./tables";
import { WorkbookInputError } from "./web-workbook/errors";
import { applyLinePatch, assertUnlocked, assignAudit, inclusionAudit, normalizeCode, normalizeKind } from "./web-workbook/rules";
import type {
  WorkbookAuditEntry,
  WorkbookBucket,
  WorkbookCompany,
  WorkbookCompanyKind,
  WorkbookFile,
  WorkbookLine,
  WorkbookLineStatus,
  WorkbookLock,
  WorkbookPagesSnapshot,
} from "./web-workbook/types";

type TableCache = Partial<Record<string, string>>;

const BUCKETS = new Set<WorkbookBucket>(["revenue", "ebitda", "addback", "elimination", "debt", "assumption", "monthly", "loan", "display"]);
const PAGE_SIZE = 1000;

async function loadDealContact(client: SupabaseClient, workspaceId: string, dealId: string, fallback: string): Promise<string> {
  const { data, error } = await client.from("deals").select("contact_name").eq("workspace_id", workspaceId).eq("id", dealId).limit(1);
  if (error || !Array.isArray(data) || !data[0]) return fallback;
  return pickString(data[0] as LooseRow, ["contact_name", "contactName"], fallback);
}

async function selectTable(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[]): Promise<string | null> {
  const hit = cache[key];
  if (hit) return hit;
  for (const name of names) {
    const { error } = await client.from(name).select("*").limit(1);
    if (!error) {
      cache[key] = name;
      return name;
    }
    if (!isMissingTableError(error)) throw error;
  }
  return null;
}

async function loadAllRows(client: SupabaseClient, table: string, filters: Array<[string, string]>): Promise<LooseRow[]> {
  const rows: LooseRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = client.from(table).select("*");
    for (const [column, value] of filters) query = query.eq(column, value);
    const ordered = query.order("id", { ascending: true });
    const ranged = ordered as typeof ordered & { range?: (start: number, end: number) => Promise<{ data: unknown; error: unknown }> };
    const { data, error } = typeof ranged.range === "function"
      ? await ranged.range(from, from + PAGE_SIZE - 1)
      : from === 0
        ? await ordered.limit(PAGE_SIZE)
        : { data: [], error: null };
    if (error) {
      if (isMissingTableError(error as { message?: string })) return rows;
      throw error;
    }
    const page = Array.isArray(data) ? (data as LooseRow[]) : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

export async function loadWorkbookPages(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  businessName: string,
  contactName: string,
): Promise<WorkbookPagesSnapshot | null> {
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  if (!companyTable || !lineTable) return null;
  const fileTable = await selectTable(client, cache, "workbook_file", WORKBOOK_FILE_TABLES);
  const lockTable = await selectTable(client, cache, "workbook_lock", WORKBOOK_LOCK_TABLES);
  const auditTable = await selectTable(client, cache, "workbook_audit", WORKBOOK_AUDIT_TABLES);
  const [companies, lines, files, audit, dealContact] = await Promise.all([
    loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", dealId]]),
    loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", dealId]]),
    fileTable ? loadAllRows(client, fileTable, [["workspace_id", workspaceId], ["deal_id", dealId]]) : Promise.resolve([]),
    auditTable ? loadAllRows(client, auditTable, [["workspace_id", workspaceId], ["deal_id", dealId]]) : Promise.resolve([]),
    loadDealContact(client, workspaceId, dealId, contactName),
  ]);
  let lock: WorkbookLock = { workspaceId, dealId, locked: true, updatedBy: null, updatedAt: "" };
  if (lockTable) {
    const { data, error } = await client.from(lockTable).select("*").eq("deal_id", dealId).eq("workspace_id", workspaceId).limit(1);
    if (error) throw error;
    const row = Array.isArray(data) && data[0] ? data[0] as LooseRow : null;
    if (row) lock = mapLock(row, workspaceId, dealId);
  }
  return {
    dealId,
    businessName,
    contactName: dealContact,
    companies: companies.map(mapCompany).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)),
    lines: lines.map(mapLine),
    files: files.map(mapFile).sort((a, b) => a.name.localeCompare(b.name)),
    audit: audit.map(mapAudit).sort((a, b) => b.seq - a.seq),
    lock,
  };
}

export async function updateWorkbookPageLine(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  lineId: string,
  patch: { amountCents?: number | null; textValue?: string | null; status?: WorkbookLineStatus | null },
  actorId: string,
  actorName: string,
): Promise<void> {
  const snapshot = await requireSnapshot(client, cache, workspaceId, dealId);
  assertUnlocked(snapshot.lock);
  const current = snapshot.lines.find((row) => row.id === lineId);
  if (!current) throw new WorkbookInputError("That line is not on this engagement");
  const next = applyLinePatch(current, patch, actorName, actorId, new Date().toISOString());
  const lineTable = cache.workbook_line ?? "workbook_lines";
  const { error } = await client.from(lineTable).update({
    amount_cents: next.line.amountCents,
    text_value: next.line.textValue,
    status: next.line.status,
    highlight: next.line.highlight,
  }).eq("id", current.id).eq("deal_id", dealId);
  if (error) throw error;
  await writeAudit(client, cache, next.audit);
}

export async function setWorkbookCompanyIncluded(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  companyId: string,
  included: boolean,
  actorId: string,
  actorName: string,
): Promise<void> {
  const snapshot = await requireSnapshot(client, cache, workspaceId, dealId);
  assertUnlocked(snapshot.lock);
  const current = snapshot.companies.find((row) => row.id === companyId);
  if (!current) throw new WorkbookInputError("That company is not on this engagement");
  const next = inclusionAudit(current, included, actorName, actorId, new Date().toISOString());
  const companyTable = cache.workbook_company ?? "workbook_companies";
  const { error } = await client.from(companyTable).update({ included }).eq("id", current.id).eq("deal_id", dealId);
  if (error) throw error;
  await writeAudit(client, cache, next.audit);
}

export async function assignWorkbookPageFile(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  fileId: string,
  companyId: string,
  actorId: string,
  actorName: string,
): Promise<void> {
  const snapshot = await requireSnapshot(client, cache, workspaceId, dealId);
  assertUnlocked(snapshot.lock);
  const file = snapshot.files.find((row) => row.id === fileId);
  const company = snapshot.companies.find((row) => row.id === companyId);
  if (!file) throw new WorkbookInputError("That file is not on this engagement");
  if (!company) throw new WorkbookInputError("That company is not on this engagement");
  const next = assignAudit(file, company, actorName, actorId, new Date().toISOString());
  const fileTable = cache.workbook_file ?? "workbook_files";
  const { error } = await client.from(fileTable).update({ company_id: company.id }).eq("id", file.id).eq("deal_id", dealId);
  if (error) throw error;
  await writeAudit(client, cache, next.audit);
}

export async function createWorkbookPageCompany(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  name: string,
  code: string,
  kind: string,
  actorId: string,
  actorName: string,
): Promise<void> {
  const snapshot = await requireSnapshot(client, cache, workspaceId, dealId);
  assertUnlocked(snapshot.lock);
  const normalized = normalizeCode(code);
  const companyKind = normalizeKind(kind);
  const trimmed = name.trim();
  if (trimmed.length < 2) throw new WorkbookInputError("Company name is required");
  if (snapshot.companies.some((row) => row.code === normalized)) throw new WorkbookInputError("That company code is already used");
  const now = new Date().toISOString();
  const position = snapshot.companies.reduce((max, row) => Math.max(max, row.position), -1) + 1;
  const companyTable = cache.workbook_company ?? "workbook_companies";
  const { error } = await client.from(companyTable).insert({
    id: randomUUID(),
    workspace_id: workspaceId,
    deal_id: dealId,
    code: normalized,
    name: trimmed,
    kind: companyKind,
    included: companyKind === "operating",
    sample: false,
    position,
    created_at: now,
  });
  if (error) throw error;
  await writeAudit(client, cache, {
    workspaceId,
    dealId,
    actorId,
    actorName,
    page: "cover",
    fieldLabel: `${normalized} · ${trimmed}`,
    action: "created",
    oldValue: "",
    newValue: companyKind === "operating" ? "Operating" : "Real estate",
    detail: `Created ${trimmed} as ${companyKind === "operating" ? "an operating company" : "a real-estate company"}.`,
    createdAt: now,
  });
}

async function requireSnapshot(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<WorkbookPagesSnapshot> {
  const snapshot = await loadWorkbookPages(client, cache, workspaceId, dealId, "", "");
  if (!snapshot) throw new Error("The shared web workbook tables are missing.");
  return snapshot;
}

async function writeAudit(
  client: SupabaseClient,
  cache: TableCache,
  entry: Omit<WorkbookAuditEntry, "id" | "seq">,
): Promise<void> {
  const auditTable = cache.workbook_audit ?? await selectTable(client, cache, "workbook_audit", WORKBOOK_AUDIT_TABLES);
  if (!auditTable) throw new Error("The web workbook audit table is missing, so the change was not saved.");
  const { error } = await client.from(auditTable).insert({
    workspace_id: entry.workspaceId,
    deal_id: entry.dealId,
    actor_id: entry.actorId,
    actor_name: entry.actorName,
    page: entry.page,
    field_label: entry.fieldLabel,
    action: entry.action,
    old_value: entry.oldValue,
    new_value: entry.newValue,
    detail: entry.detail,
    created_at: entry.createdAt,
  });
  if (error) throw error;
}

function mapCompany(row: LooseRow): WorkbookCompany {
  const kind = pickString(row, ["kind"], "") === "real_estate" ? "real_estate" : "operating";
  return {
    id: pickString(row, ["id"], ""),
    workspaceId: pickString(row, ["workspace_id"], ""),
    dealId: pickString(row, ["deal_id"], ""),
    code: pickString(row, ["code"], ""),
    name: pickString(row, ["name"], ""),
    kind,
    included: row.included !== false,
    sample: row.sample === true,
    position: pickNumber(row, ["position"]) ?? 0,
    createdAt: pickString(row, ["created_at"], ""),
  };
}

function mapLine(row: LooseRow): WorkbookLine {
  const bucket = BUCKETS.has(row.bucket as WorkbookBucket) ? row.bucket as WorkbookBucket : "display";
  const status = row.status === "accepted" || row.status === "rejected" || row.status === "suggested" ? row.status as WorkbookLineStatus : null;
  const amount = pickNumber(row, ["amount_cents"]);
  return {
    id: pickString(row, ["id"], ""),
    workspaceId: pickString(row, ["workspace_id"], ""),
    dealId: pickString(row, ["deal_id"], ""),
    companyId: typeof row.company_id === "string" ? row.company_id : null,
    page: pickString(row, ["page"], ""),
    lineKey: pickString(row, ["line_key"], ""),
    period: pickString(row, ["period"], ""),
    label: pickString(row, ["label"], ""),
    amountCents: amount,
    textValue: typeof row.text_value === "string" ? row.text_value : null,
    status,
    sourceLabel: pickString(row, ["source_label"], ""),
    sourcePage: pickNumber(row, ["source_page"]),
    sourceLine: pickString(row, ["source_line"], ""),
    highlight: pickString(row, ["highlight"], ""),
    sourceText: pickString(row, ["source_text"], ""),
    documentId: typeof row.document_id === "string" ? row.document_id : null,
    bucket,
    sign: pickNumber(row, ["sign"]) ?? 1,
    editable: row.editable === true,
    position: pickNumber(row, ["position"]) ?? 0,
  };
}

function mapFile(row: LooseRow): WorkbookFile {
  return {
    id: pickString(row, ["id"], ""),
    workspaceId: pickString(row, ["workspace_id"], ""),
    dealId: pickString(row, ["deal_id"], ""),
    companyId: typeof row.company_id === "string" ? row.company_id : null,
    name: pickString(row, ["name"], ""),
    period: pickString(row, ["period"], ""),
    note: pickString(row, ["note"], ""),
    createdAt: pickString(row, ["created_at"], ""),
  };
}

function mapAudit(row: LooseRow): WorkbookAuditEntry {
  return {
    id: pickString(row, ["id"], ""),
    workspaceId: pickString(row, ["workspace_id"], ""),
    dealId: pickString(row, ["deal_id"], ""),
    actorId: typeof row.actor_id === "string" ? row.actor_id : null,
    actorName: pickString(row, ["actor_name"], ""),
    page: pickString(row, ["page"], ""),
    fieldLabel: pickString(row, ["field_label"], ""),
    action: pickString(row, ["action"], ""),
    oldValue: pickString(row, ["old_value"], ""),
    newValue: pickString(row, ["new_value"], ""),
    detail: pickString(row, ["detail"], ""),
    seq: pickNumber(row, ["seq"]) ?? 0,
    createdAt: pickString(row, ["created_at"], ""),
  };
}

function mapLock(row: LooseRow, workspaceId: string, dealId: string): WorkbookLock {
  return {
    workspaceId,
    dealId,
    locked: row.locked !== false,
    updatedBy: typeof row.updated_by === "string" ? row.updated_by : null,
    updatedAt: pickString(row, ["updated_at"], ""),
  };
}

export type { WorkbookCompanyKind };
