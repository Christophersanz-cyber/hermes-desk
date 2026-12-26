import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickIso, pickNumber, pickString } from "./row-map";
import {
  emptyWorkbook,
  parseWorkbookJson,
  serializeWorkbook,
  statementLineDefs,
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
  const companies = companyTable
    ? await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]])
    : [];
  if (!lineTable) return Boolean(companyTable);
  await syncWebWorkbookLines(client, companyTable, lineTable, workspaceId, engagementId, workbook, companies);
  return true;
}

function lineLabel(statement: StatementType, lineKey: string): string {
  return statementLineDefs(statement).find((row) => row.key === lineKey)?.label ?? lineKey;
}

function webLineShape(statement: StatementType, lineKey: string): { page: string; bucket: string; label: string } {
  if (statement === "addbacks") return { page: "addbacks", bucket: "addback", label: lineLabel(statement, lineKey) };
  if (statement === "debt") return { page: "debt", bucket: "debt", label: lineLabel(statement, lineKey) };
  if (statement === "income" && lineKey === "revenue") return { page: "sde", bucket: "revenue", label: "Revenue" };
  if (statement === "income" && ["ebitda", "net_income", "taxes", "interest", "depreciation"].includes(lineKey)) {
    return { page: "sde", bucket: "ebitda", label: lineLabel(statement, lineKey) };
  }
  return { page: "summary", bucket: "display", label: lineLabel(statement, lineKey) };
}

function periodLabelFor(workbook: FinancialWorkbook, periodId: string): string {
  return workbook.periods.find((row) => row.id === periodId)?.label ?? periodId;
}

function lineMatchesCell(
  line: LooseRow,
  lineKey: string,
  periodId: string,
  periodLabel: string,
  statement?: StatementType,
): boolean {
  const period = pickString(line, ["period", "period_id", "period_label"], "");
  if (period !== periodLabel && period !== periodId) return false;
  if (pickString(line, ["line_key", "key"], "") === lineKey) return true;
  return statement === "addbacks" && pickString(line, ["label"], "") === lineKey;
}

function webBucketAlreadyUsed(
  existing: LooseRow[],
  page: string,
  bucket: string,
  lineKey: string,
  periodId: string,
  periodLabel: string,
): boolean {
  if (bucket === "display") return false;
  return existing.some((line) => {
    if (pickString(line, ["page"], "") !== page) return false;
    if (pickString(line, ["bucket"], "") !== bucket) return false;
    const period = pickString(line, ["period", "period_id", "period_label"], "");
    if (period !== periodLabel && period !== periodId) return false;
    return pickString(line, ["line_key", "key"], "") !== lineKey;
  });
}

function dollarsToCents(amount: number | null): number | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

async function ensureOperatingCompany(
  client: SupabaseClient,
  companyTable: string | null,
  workspaceId: string,
  engagementId: string,
  companies: LooseRow[],
): Promise<string | null> {
  const operating = companies.find((row) => row.included !== false && pickString(row, ["kind"], "operating") !== "real_estate");
  if (operating) return pickString(operating, ["id"], "") || null;
  if (companies[0]) return pickString(companies[0], ["id"], "") || null;
  if (!companyTable) return null;
  const payload = {
    workspace_id: workspaceId,
    deal_id: engagementId,
    code: "MAIN",
    name: "Operating company",
    kind: "operating",
    included: true,
    sample: false,
    position: 0,
  };
  const { data, error } = await client.from(companyTable).insert(payload).select("id").limit(1);
  if (error && !isMissingTableError(error)) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  const insertedId = row ? pickString(row, ["id"], "") : "";
  if (insertedId) return insertedId;
  const created = await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  return created[0] ? pickString(created[0], ["id"], "") || null : null;
}

async function syncWebWorkbookLines(
  client: SupabaseClient,
  companyTable: string | null,
  lineTable: string,
  workspaceId: string,
  engagementId: string,
  workbook: FinancialWorkbook,
  companies: LooseRow[],
): Promise<void> {
  const existing = await loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const operating = companies.filter((row) => row.included !== false && pickString(row, ["kind"], "operating") !== "real_estate");
  const operatingCount = operating.length;
  const multiCompany = operatingCount > 1;
  const companyId = multiCompany ? null : await ensureOperatingCompany(client, companyTable, workspaceId, engagementId, companies);
  const operatingIds = new Set(operating.map((row) => pickString(row, ["id"], "")).filter(Boolean));
  const inserts: LooseRow[] = [];

  const cells: Array<{ statement: StatementType; lineKey: string; periodId: string; amount: number | null }> = [];
  for (const [statement, lines] of Object.entries(workbook.cells)) {
    for (const [lineKey, periods] of Object.entries(lines ?? {})) {
      for (const [periodId, amount] of Object.entries(periods ?? {})) {
        cells.push({
          statement: statement as StatementType,
          lineKey,
          periodId,
          amount: amount === undefined ? null : amount,
        });
      }
    }
  }
  for (const addBack of workbook.addBacks) {
    for (const [periodId, amount] of Object.entries(addBack.values ?? {})) {
      cells.push({
        statement: "addbacks",
        lineKey: addBack.label,
        periodId,
        amount: amount === undefined ? null : amount,
      });
    }
  }

  for (const cell of cells) {
    const periodLabel = periodLabelFor(workbook, cell.periodId);
    const matches = existing.filter((line) => lineMatchesCell(line, cell.lineKey, cell.periodId, periodLabel, cell.statement));
    const writable = multiCompany
      ? matches.filter((line) => !pickString(line, ["company_id"], ""))
      : matches.filter((line) => {
        const lineCompany = pickString(line, ["company_id"], "");
        return !lineCompany || operatingIds.size === 0 || operatingIds.has(lineCompany);
      });
    if (writable.length === 1) {
      const id = pickString(writable[0]!, ["id"], "");
      if (!id) continue;
      const { error } = await client.from(lineTable).update({ amount_cents: dollarsToCents(cell.amount) }).eq("id", id);
      if (error && !isMissingTableError(error)) throw error;
      continue;
    }
    if (writable.length > 1 || matches.length > 0) continue;
    if (cell.amount === null || multiCompany) continue;
    let shape = webLineShape(cell.statement, cell.lineKey);
    if (webBucketAlreadyUsed(existing, shape.page, shape.bucket, cell.lineKey, cell.periodId, periodLabel)) {
      shape = { page: "summary", bucket: "display", label: shape.label };
    }
    inserts.push({
      workspace_id: workspaceId,
      deal_id: engagementId,
      company_id: companyId,
      page: shape.page,
      line_key: cell.lineKey,
      period: periodLabel,
      label: shape.label,
      amount_cents: dollarsToCents(cell.amount),
      bucket: shape.bucket,
      sign: 1,
      editable: true,
      position: inserts.length,
    });
  }

  if (inserts.length) {
    const { error } = await client.from(lineTable).insert(inserts);
    if (error && !isMissingTableError(error)) throw error;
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
  let savedLines = false;
  try {
    savedLines = await saveWorkbookLines(client, cache, workspaceId, engagementId, savedJson ?? next);
  } catch (error) {
    if (!savedJson) throw error;
  }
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