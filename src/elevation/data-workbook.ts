import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickIso, pickString } from "./row-map";
import {
  emptyWorkbook,
  parseWorkbookJson,
  serializeWorkbook,
  type FinancialWorkbook,
} from "./workbook";
import { CIM_TABLES, FINANCIAL_WORKBOOK_TABLES } from "./tables";
import type { CimSection } from "./cim";
import { defaultCimSections } from "./cim";

type TableCache = Partial<Record<string, string>>;

async function selectTable(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[]): Promise<string | null> {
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

function rowPayload(row: LooseRow): string | null {
  const payload = row.payload ?? row.data ?? row.workbook_json ?? row.body;
  if (typeof payload === "string" && payload.trim()) return payload;
  if (payload && typeof payload === "object") return JSON.stringify(payload);
  return null;
}

export async function loadFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<FinancialWorkbook | null> {
  const table = await selectTable(client, cache, "financial_workbook", FINANCIAL_WORKBOOK_TABLES);
  if (!table) return null;
  const filters = [
    { column: "engagement_id", value: engagementId },
    { column: "deal_id", value: engagementId },
  ];
  for (const filter of filters) {
    const { data, error } = await client
      .from(table)
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq(filter.column, filter.value)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .limit(1);
    if (error) {
      if (isMissingTableError(error)) return null;
      throw error;
    }
    const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
    if (!row) continue;
    const json = rowPayload(row);
    if (!json) return null;
    const parsed = parseWorkbookJson(json, engagementId);
    parsed.workbookId = pickString(row, ["id"], parsed.workbookId ?? "");
    parsed.updatedAt = pickIso(row, ["updated_at", "updatedAt"]) ?? parsed.updatedAt;
    parsed.syncPending = false;
    return parsed;
  }
  return null;
}

export async function saveFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  workbook: FinancialWorkbook,
): Promise<FinancialWorkbook> {
  const table = await selectTable(client, cache, "financial_workbook", FINANCIAL_WORKBOOK_TABLES);
  if (!table) throw new Error("missing-table");
  const payload = serializeWorkbook({ ...workbook, syncPending: false, updatedAt: new Date().toISOString() });
  const base = {
    workspace_id: workspaceId,
    engagement_id: engagementId,
    deal_id: engagementId,
    payload,
    data: payload,
    updated_at: new Date().toISOString(),
    updated_by: userId,
  };
  if (workbook.workbookId) {
    const { error } = await client.from(table).update(base).eq("id", workbook.workbookId);
    if (error) throw error;
    return { ...workbook, syncPending: false, updatedAt: base.updated_at };
  }
  const { data, error } = await client.from(table).insert({ ...base, created_by: userId }).select("id,updated_at").limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  return {
    ...workbook,
    workbookId: row ? pickString(row, ["id"], "") : workbook.workbookId,
    updatedAt: row ? pickIso(row, ["updated_at"]) ?? base.updated_at : base.updated_at,
    syncPending: false,
  };
}

export async function loadCimSections(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<CimSection[] | null> {
  const table = await selectTable(client, cache, "cim_sections", CIM_TABLES);
  if (!table) return null;
  const { data, error } = await client
    .from(table)
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("engagement_id", engagementId)
    .order("sort_order", { ascending: true, nullsFirst: false });
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  const rows = Array.isArray(data) ? (data as LooseRow[]) : [];
  if (!rows.length) return defaultCimSections();
  return rows.map((row, index) => ({
    id: pickString(row, ["id"], ""),
    slug: pickString(row, ["slug", "section_key"], `section_${index}`),
    title: pickString(row, ["title", "name"], "Section"),
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? index) || index,
    status: (pickString(row, ["status"], "draft") as CimSection["status"]) || "draft",
    bodyMarkdown: pickString(row, ["body_markdown", "body", "content"], ""),
  }));
}

export async function saveCimSections(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  sections: CimSection[],
): Promise<CimSection[]> {
  const table = await selectTable(client, cache, "cim_sections", CIM_TABLES);
  if (!table) throw new Error("missing-table");
  const saved: CimSection[] = [];
  for (const section of sections) {
    const payload = {
      workspace_id: workspaceId,
      engagement_id: engagementId,
      deal_id: engagementId,
      slug: section.slug,
      title: section.title,
      sort_order: section.sortOrder,
      status: section.status,
      body_markdown: section.bodyMarkdown,
      body: section.bodyMarkdown,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    };
    if (section.id) {
      const { error } = await client.from(table).upsert({ ...payload, id: section.id }, { onConflict: "id" });
      if (error) throw error;
      saved.push(section);
    } else {
      const { data, error } = await client.from(table).insert(payload).select("id").limit(1);
      if (error) throw error;
      const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
      saved.push({ ...section, id: row ? pickString(row, ["id"], section.id) : section.id });
    }
  }
  return saved;
}

export function offlineWorkbook(engagementId: string): FinancialWorkbook {
  return emptyWorkbook(engagementId);
}