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

const PAGE_SIZE = 1000;
const SKIP_LOAD_PAGES = new Set(["monthly", "assumptions", "loan", "cover", "real-estate"]);

function mapLineStatementType(raw: string): StatementType {
  const text = raw.toLowerCase();
  if (text.includes("balance")) return "balance";
  if (text.includes("cash")) return "cashflow";
  if (text.includes("debt")) return "debt";
  if (text.includes("add")) return "addbacks";
  return "income";
}

function desktopStatementForLine(line: LooseRow): StatementType | null {
  const page = pickString(line, ["page"], "").toLowerCase();
  if (page && SKIP_LOAD_PAGES.has(page)) return null;
  if (page === "addbacks") return "addbacks";
  if (page === "debt") return "debt";
  if (page === "sde" || page === "summary" || !page) {
    return mapLineStatementType(pickString(line, ["statement_type", "statement", "section", "page"], "income"));
  }
  return mapLineStatementType(page);
}

async function loadAllRows(
  client: SupabaseClient,
  table: string,
  filters: Array<[string, string]>,
): Promise<LooseRow[]> {
  const rows: LooseRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = client.from(table).select("*");
    for (const [column, value] of filters) query = query.eq(column, value);
    const ordered = query.order("id", { ascending: true });
    const ranged = ordered as typeof ordered & {
      range?: (start: number, end: number) => Promise<{ data: unknown; error: unknown }>;
    };
    const { data, error } = typeof ranged.range === "function"
      ? await ranged.range(from, from + PAGE_SIZE - 1)
      : from === 0
        ? await ordered.limit(PAGE_SIZE)
        : { data: [], error: null };
    if (error) {
      if (isMissingTableError(error)) return rows;
      throw error;
    }
    const page = Array.isArray(data) ? (data as LooseRow[]) : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

export function applyWorkbookLines(workbook: FinancialWorkbook, lines: LooseRow[]): FinancialWorkbook {
  const next = { ...workbook, cells: { ...workbook.cells } };
  const periodMap = new Map<string, string>();
  for (const line of lines) {
    if (desktopStatementForLine(line) == null) continue;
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
    const statement = desktopStatementForLine(line);
    if (!statement) continue;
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

function lineAmountDollars(line: LooseRow): number | null {
  const cents = pickNumber(line, ["amount_cents"]);
  if (cents != null) return cents / 100;
  return pickNumber(line, ["amount", "value"]);
}

function aggregateLoadedLines(lines: LooseRow[], companies: LooseRow[]): LooseRow[] {
  const included = new Set(
    companies
      .filter((row) => row.included !== false && pickString(row, ["kind"], "operating") !== "real_estate")
      .map((row) => pickString(row, ["id"], ""))
      .filter(Boolean),
  );
  const summed = new Map<string, LooseRow>();
  for (const line of lines) {
    if (desktopStatementForLine(line) == null) continue;
    const companyId = pickString(line, ["company_id"], "");
    if (included.size >= 1 && companyId && !included.has(companyId)) continue;
    const key = [
      pickString(line, ["page", "statement_type"], ""),
      pickString(line, ["line_key", "key"], ""),
      pickString(line, ["period", "period_id", "period_label"], ""),
    ].join("|");
    const current = summed.get(key);
    if (!current) {
      summed.set(key, { ...line });
      continue;
    }
    const left = lineAmountDollars(current);
    const right = lineAmountDollars(line);
    if (left == null && right == null) continue;
    const total = (left ?? 0) + (right ?? 0);
    if (pickNumber(current, ["amount_cents"]) != null || pickNumber(line, ["amount_cents"]) != null) {
      current.amount_cents = Math.round(total * 100);
    } else {
      current.amount = total;
    }
  }
  return [...summed.values()];
}

async function loadWorkbookFromCompanies(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  companyTable: string,
): Promise<FinancialWorkbook | null> {
  let companyRows: LooseRow[];
  try {
    companyRows = await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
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
  let lineRows: LooseRow[];
  try {
    lineRows = await loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  } catch (error) {
    if (isMissingTableError(error)) return workbook;
    throw error;
  }
  if (lineRows.length) {
    const aggregated = aggregateLoadedLines(lineRows, companyRows);
    workbook = applyWorkbookLines(workbook, aggregated);
    workbook = { ...workbook, addBacks: addBacksFromLines(aggregated, workbook.periods) };
  }
  return workbook;
}

function addBacksFromLines(lines: LooseRow[], periods: FinancialWorkbook["periods"]): FinancialWorkbook["addBacks"] {
  const byKey = new Map<string, FinancialWorkbook["addBacks"][number]>();
  for (const line of lines) {
    if (desktopStatementForLine(line) !== "addbacks") continue;
    const key = pickString(line, ["line_key", "key"], "") || pickString(line, ["label"], "");
    if (!key) continue;
    const label = pickString(line, ["label"], key);
    const period = pickString(line, ["period", "period_id", "period_label"], "");
    const periodId = periods.find((row) => row.id === period || row.label === period)?.id ?? period;
    const current = byKey.get(key) ?? { id: key, label, values: {} };
    current.values[periodId] = lineAmountDollars(line);
    byKey.set(key, current);
  }
  return [...byKey.values()];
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
  const loaded = newerWorkbook(jsonWorkbook, companyWorkbook);
  if (!loaded) return null;
  const sharedPresent = await sharedWebWorkbookPresent(client, cache);
  if (sharedPresent && jsonWorkbook && loaded === jsonWorkbook) {
    return { ...loaded, sharedWorkbookSynced: false };
  }
  return loaded;
}

async function findJsonWorkbookId(
  client: SupabaseClient,
  table: string,
  workspaceId: string,
  engagementId: string,
): Promise<string | null> {
  for (const column of ["engagement_id", "deal_id"] as const) {
    const { data, error } = await client
      .from(table)
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq(column, engagementId)
      .limit(1);
    if (error) {
      if (isMissingTableError(error)) return null;
      continue;
    }
    const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
    const id = row ? pickString(row, ["id"], "") : "";
    if (id) return id;
  }
  return null;
}

async function sharedWebWorkbookPresent(client: SupabaseClient, cache: TableCache): Promise<boolean> {
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  return Boolean(companyTable || lineTable);
}

export const WEB_WORKBOOK_UNCHANGED =
  "Saved on this desk. The web workbook was not updated.";

export async function saveFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  workbook: FinancialWorkbook,
): Promise<FinancialWorkbook> {
  const updatedAt = new Date().toISOString();
  const sharedPresent = await sharedWebWorkbookPresent(client, cache);
  const next = {
    ...workbook,
    syncPending: false,
    updatedAt,
    sharedWorkbookSynced: sharedPresent ? false : true,
  };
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
    const existingId = await findJsonWorkbookId(client, table, workspaceId, engagementId);
    if (existingId) {
      const { error } = await client.from(table).update(base).eq("id", existingId);
      if (error) throw error;
      savedJson = { ...next, workbookId: existingId };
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
  if (!savedJson) {
    throw new Error(sharedPresent
      ? "The desk workbook could not be saved remotely, and the web workbook was left unchanged."
      : "missing-table");
  }
  return savedJson;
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