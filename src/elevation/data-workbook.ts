import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickIso, pickNumber, pickString } from "./row-map";
import {
  emptyWorkbook,
  parseWorkbookJson,
  serializeWorkbook,
  type FinancialWorkbook,
  type StatementType,
} from "./workbook";
import {
  CIM_TABLES,
  FINANCIAL_WORKBOOK_TABLES,
  WORKBOOK_COMPANY_TABLES,
  WORKBOOK_LINE_TABLES,
} from "./tables";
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

function mapLineStatementType(raw: string): StatementType {
  const text = raw.toLowerCase();
  if (text.includes("balance")) return "balance";
  if (text.includes("cash")) return "cashflow";
  if (text.includes("debt")) return "debt";
  if (text.includes("add")) return "addbacks";
  return "income";
}

export function applyWorkbookLines(workbook: FinancialWorkbook, lines: LooseRow[]): FinancialWorkbook {
  const next = { ...workbook, cells: { ...workbook.cells } };
  const periodMap = new Map<string, string>();
  for (const line of lines) {
    const periodId = pickString(line, ["period_id", "period_label", "fiscal_period", "period"], "");
    const periodLabel = pickString(line, ["period_label", "period", "fiscal_year", "fiscal_period"], periodId || "Period");
    if (periodId) periodMap.set(periodId, periodLabel);
  }
  if (periodMap.size) {
    const incoming = [...periodMap.entries()].map(([id, label], index) => ({
      id,
      label,
      kind: "historical" as const,
      sortOrder: index,
    }));
    const existingHasValues = Object.values(workbook.cells).some((statement) => (
      Object.values(statement ?? {}).some((line) => Object.values(line ?? {}).some((value) => value !== null && value !== undefined))
    ));
    if (!existingHasValues) {
      next.periods = incoming;
    } else {
      const merged = [...workbook.periods];
      for (const period of incoming) {
        if (merged.some((row) => row.id === period.id || row.label === period.label)) continue;
        merged.push({ ...period, sortOrder: merged.length });
      }
      next.periods = merged;
    }
  }
  for (const line of lines) {
    const statement = mapLineStatementType(pickString(line, ["statement_type", "statement", "section"], "income"));
    const lineKey = pickString(line, ["line_key", "key", "account_key"], "");
    const periodId = pickString(line, ["period_id", "period_label", "period"], next.periods[0]?.id ?? "");
    const cents = pickNumber(line, ["amount_cents"]);
    const amount = cents != null ? cents / 100 : pickNumber(line, ["amount", "value"]);
    if (!lineKey || !periodId) continue;
    next.cells[statement] ??= {};
    next.cells[statement]![lineKey] ??= {};
    next.cells[statement]![lineKey]![periodId] = amount;
  }
  return next;
}

async function loadWorkbookFromCompanies(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  companyTable: string,
): Promise<FinancialWorkbook | null> {
  const { data: companies, error } = await client
    .from(companyTable)
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("deal_id", engagementId)
    .limit(20);
  if (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
  const companyRows = Array.isArray(companies) ? (companies as LooseRow[]) : [];
  const base = emptyWorkbook(engagementId);
  if (!companyRows.length) {
    return { ...base, workbookId: null, updatedAt: null, syncPending: false };
  }
  const lead = companyRows[0]!;
  let workbook: FinancialWorkbook = {
    ...base,
    workbookId: pickString(lead, ["id"], "") || null,
    updatedAt: pickIso(lead, ["updated_at", "created_at"]),
    syncPending: false,
  };
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  if (!lineTable) return workbook;
  const { data: lines, error: lineError } = await client
    .from(lineTable)
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("deal_id", engagementId)
    .limit(5000);
  if (lineError) {
    if (isMissingTableError(lineError)) return workbook;
    throw lineError;
  }
  const lineRows = Array.isArray(lines) ? (lines as LooseRow[]) : [];
  if (lineRows.length) workbook = applyWorkbookLines(workbook, lineRows);
  return workbook;
}

function rowPayload(row: LooseRow): string | null {
  const payload = row.payload ?? row.data ?? row.workbook_json ?? row.body;
  if (typeof payload === "string" && payload.trim()) return payload;
  if (payload && typeof payload === "object") return JSON.stringify(payload);
  return null;
}

function workbookHasCells(workbook: FinancialWorkbook | null): boolean {
  if (!workbook) return false;
  return Object.values(workbook.cells).some((statement) => (
    Object.values(statement ?? {}).some((line) => Object.values(line ?? {}).some((value) => typeof value === "number"))
  ));
}

function newerWorkbook(left: FinancialWorkbook | null, right: FinancialWorkbook | null): FinancialWorkbook | null {
  if (!left) return right;
  if (!right) return left;
  const leftTime = left.updatedAt ? Date.parse(left.updatedAt) : 0;
  const rightTime = right.updatedAt ? Date.parse(right.updatedAt) : 0;
  if (workbookHasCells(left) && !workbookHasCells(right)) return left;
  if (workbookHasCells(right) && !workbookHasCells(left)) return right;
  return rightTime > leftTime ? right : left;
}

async function loadWorkbookFromJsonTable(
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

export async function loadFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<FinancialWorkbook | null> {
  const jsonWorkbook = await loadWorkbookFromJsonTable(client, cache, workspaceId, engagementId);
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const companyWorkbook = companyTable
    ? await loadWorkbookFromCompanies(client, cache, workspaceId, engagementId, companyTable)
    : null;
  return newerWorkbook(jsonWorkbook, companyWorkbook);
}

async function saveWorkbookLines(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  workbook: FinancialWorkbook,
): Promise<boolean> {
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  if (!companyTable && !lineTable) return false;
  const updatedAt = workbook.updatedAt ?? new Date().toISOString();
  if (companyTable) {
    const companyPayload = {
      workspace_id: workspaceId,
      deal_id: engagementId,
      updated_at: updatedAt,
    };
    if (workbook.workbookId) {
      const { error } = await client.from(companyTable).update(companyPayload).eq("id", workbook.workbookId);
      if (error && !isMissingTableError(error)) {
        const insert = await client.from(companyTable).insert(companyPayload);
        if (insert.error && !isMissingTableError(insert.error)) throw insert.error;
      }
    } else {
      const existing = await client.from(companyTable).select("id").eq("workspace_id", workspaceId).eq("deal_id", engagementId).limit(1);
      if (!existing.error && Array.isArray(existing.data) && existing.data[0]) {
        const id = pickString(existing.data[0] as LooseRow, ["id"], "");
        if (id) await client.from(companyTable).update(companyPayload).eq("id", id);
      } else if (!existing.error) {
        await client.from(companyTable).insert(companyPayload);
      }
    }
  }
  if (!lineTable) return Boolean(companyTable);
  const rows = workbookLineRows(workspaceId, engagementId, workbook);
  await replaceWorkbookLines(client, lineTable, workspaceId, engagementId, rows);
  return true;
}

function workbookLineRows(workspaceId: string, engagementId: string, workbook: FinancialWorkbook): LooseRow[] {
  const rows: LooseRow[] = [];
  for (const [statement, lines] of Object.entries(workbook.cells)) {
    for (const [lineKey, periods] of Object.entries(lines ?? {})) {
      for (const [periodId, amount] of Object.entries(periods ?? {})) {
        if (amount === null || amount === undefined) continue;
        const period = workbook.periods.find((row) => row.id === periodId);
        rows.push({
          workspace_id: workspaceId,
          deal_id: engagementId,
          statement_type: statement,
          line_key: lineKey,
          period_id: periodId,
          period_label: period?.label ?? periodId,
          amount,
        });
      }
    }
  }
  return rows;
}

function isUniqueViolation(error: unknown): boolean {
  const message = error && typeof error === "object" && "message" in error
    ? String((error as { message: unknown }).message)
    : error instanceof Error ? error.message : String(error ?? "");
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "";
  const text = `${code} ${message}`.toLowerCase();
  return code === "23505" || text.includes("duplicate key") || text.includes("unique constraint") || text.includes("already exists");
}

async function loadExistingWorkbookLines(
  client: SupabaseClient,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
): Promise<LooseRow[]> {
  const { data, error } = await client
    .from(lineTable)
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("deal_id", engagementId)
    .limit(5000);
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return Array.isArray(data) ? (data as LooseRow[]) : [];
}

async function insertWorkbookLines(client: SupabaseClient, lineTable: string, rows: LooseRow[]): Promise<void> {
  if (!rows.length) return;
  const { error } = await client.from(lineTable).insert(rows);
  if (error && !isMissingTableError(error)) throw error;
}

async function deleteWorkbookLineIds(
  client: SupabaseClient,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
  ids: string[],
): Promise<void> {
  if (!ids.length) return;
  const { error } = await client
    .from(lineTable)
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("deal_id", engagementId)
    .in("id", ids);
  if (error && !isMissingTableError(error)) throw error;
}

async function deleteWorkbookLinesForDeal(
  client: SupabaseClient,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
): Promise<void> {
  const { error } = await client.from(lineTable).delete().eq("workspace_id", workspaceId).eq("deal_id", engagementId);
  if (error && !isMissingTableError(error)) throw error;
}

async function restoreWorkbookLines(client: SupabaseClient, lineTable: string, snapshot: LooseRow[]): Promise<void> {
  if (!snapshot.length) return;
  const { error } = await client.from(lineTable).insert(snapshot.map((row) => ({ ...row })));
  if (error && !isMissingTableError(error)) throw error;
}

async function replaceWorkbookLines(
  client: SupabaseClient,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
  rows: LooseRow[],
): Promise<void> {
  const snapshot = await loadExistingWorkbookLines(client, lineTable, workspaceId, engagementId);
  const existingIds = snapshot.map((row) => pickString(row, ["id"], "")).filter(Boolean);
  const canInsertBesideExisting = snapshot.length === 0 || existingIds.length === snapshot.length;

  if (canInsertBesideExisting) {
    try {
      await insertWorkbookLines(client, lineTable, rows);
    } catch (error) {
      if (!isUniqueViolation(error) || !snapshot.length) throw error;
      await replaceWorkbookLinesAfterClear(client, lineTable, workspaceId, engagementId, rows, snapshot);
      return;
    }
    await deleteWorkbookLineIds(client, lineTable, workspaceId, engagementId, existingIds);
    return;
  }

  await replaceWorkbookLinesAfterClear(client, lineTable, workspaceId, engagementId, rows, snapshot);
}

async function replaceWorkbookLinesAfterClear(
  client: SupabaseClient,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
  rows: LooseRow[],
  snapshot: LooseRow[],
): Promise<void> {
  await deleteWorkbookLinesForDeal(client, lineTable, workspaceId, engagementId);
  try {
    await insertWorkbookLines(client, lineTable, rows);
  } catch (error) {
    try {
      await restoreWorkbookLines(client, lineTable, snapshot);
    } catch {
      throw error;
    }
    throw error;
  }
}

export async function saveFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  workbook: FinancialWorkbook,
): Promise<FinancialWorkbook> {
  const updatedAt = new Date().toISOString();
  const next = { ...workbook, syncPending: false, updatedAt };
  let savedJson: FinancialWorkbook | null = null;
  const table = await selectTable(client, cache, "financial_workbook", FINANCIAL_WORKBOOK_TABLES);
  if (table) {
    const payload = serializeWorkbook({ ...next, syncPending: false });
    const base = {
      workspace_id: workspaceId,
      engagement_id: engagementId,
      deal_id: engagementId,
      payload,
      data: payload,
      updated_at: updatedAt,
      updated_by: userId,
    };
    if (workbook.workbookId) {
      const { error } = await client.from(table).update(base).eq("id", workbook.workbookId);
      if (error) throw error;
      savedJson = { ...next, workbookId: workbook.workbookId };
    } else {
      const { data, error } = await client.from(table).insert({ ...base, created_by: userId }).select("id,updated_at").limit(1);
      if (error) throw error;
      const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
      savedJson = {
        ...next,
        workbookId: row ? pickString(row, ["id"], "") : workbook.workbookId,
        updatedAt: row ? pickIso(row, ["updated_at"]) ?? updatedAt : updatedAt,
      };
    }
  }
  const savedLines = await saveWorkbookLines(client, cache, workspaceId, engagementId, savedJson ?? next);
  if (!savedJson && !savedLines) throw new Error("missing-table");
  return savedJson ?? next;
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