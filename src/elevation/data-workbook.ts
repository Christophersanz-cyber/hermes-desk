import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickIso, pickNumber, pickString } from "./row-map";
import {
  emptyWorkbook,
  normalizePeriodLabel,
  statementLineDefs,
  type FinancialWorkbook,
  type StatementType,
} from "./workbook";
import {
  CIM_TABLES,
  WORKBOOK_AUDIT_TABLES,
  WORKBOOK_COMPANY_TABLES,
  WORKBOOK_LINE_TABLES,
  WORKBOOK_LOCK_TABLES,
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BRIDGE_KEYS = new Set(["net_income", "taxes", "interest", "depreciation", "amortization", "other_income"]);

export type WorkbookSaveOptions = {
  overwriteConflicts?: boolean;
  clearLineIds?: string[];
  companyName?: string;
  companyId?: string;
};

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
  if (page === "monthly" || page === "loan" || page === "real-estate") return null;
  if (page === "assumptions" || page === "cover") return null;
  if (page === "addbacks") return "addbacks";
  if (page === "debt") return "debt";
  if (page === "balance") return "balance";
  if (page === "cashflow") return "cashflow";
  if (page === "sde" || page === "summary" || !page) {
    return mapLineStatementType(pickString(line, ["statement_type", "statement", "section", "page"], "income"));
  }
  return mapLineStatementType(page);
}

function canonicalPeriod(label: string): string {
  const trimmed = label.trim();
  if (/^\d{4}$/.test(trimmed)) return `FY${trimmed}`;
  if (/^fy\s*\d{4}$/i.test(trimmed)) return `FY${trimmed.replace(/\D/g, "")}`;
  return trimmed;
}

function periodsMatch(left: string, right: string): boolean {
  if (!left || !right) return left === right;
  return canonicalPeriod(left) === canonicalPeriod(right)
    || normalizePeriodLabel(left) === normalizePeriodLabel(right);
}

function stableAddBackKey(id: string, label: string): string {
  if (id && !UUID_RE.test(id)) return id;
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 48);
  return slug || id;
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
    const rawPeriod = pickString(line, ["period_id", "period_label", "fiscal_period", "period"], "");
    const periodId = canonicalPeriod(rawPeriod);
    const periodLabel = canonicalPeriod(pickString(line, ["period_label", "period", "fiscal_year", "fiscal_period"], periodId || "Period"));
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
    const periodId = canonicalPeriod(pickString(line, ["period_id", "period_label", "period"], next.periods[0]?.id ?? ""));
    const amount = lineAmountDollars(line);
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
  const amount = pickNumber(line, ["amount", "value"]);
  if (amount != null) return amount;
  const text = pickString(line, ["text_value"], "").replace(/,/g, "").trim();
  if (!text || text === "—") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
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
    if (companyId && !included.has(companyId)) continue;
    const key = [
      pickString(line, ["page", "statement_type"], ""),
      pickString(line, ["line_key", "key"], ""),
      canonicalPeriod(pickString(line, ["period", "period_id", "period_label"], "")),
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
  const lock = await readWorkbookLock(client, cache, workspaceId, engagementId);
  const base = emptyWorkbook(engagementId);
  if (!companyRows.length) {
    return { ...base, workbookId: null, updatedAt: null, syncPending: false, locked: lock.locked, companies: [] };
  }
  const lead = companyRows[0]!;
  let workbook: FinancialWorkbook = {
    ...base,
    workbookId: pickString(lead, ["id"], "") || null,
    updatedAt: pickIso(lead, ["updated_at", "created_at"]),
    syncPending: false,
    locked: lock.locked,
    companies: companyChoices(companyRows),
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
    workbook = applySharedMeta(workbook, lineRows);
  }
  return {
    ...workbook,
    companies: companyChoices(companyRows),
    lineBaselines: baselinesFromLines(lineRows),
    textBaselines: textBaselinesFromLines(lineRows),
    sharedWorkbookSynced: true,
    locked: lock.locked,
  };
}

function companyChoices(companies: LooseRow[]): NonNullable<FinancialWorkbook["companies"]> {
  return companies.map((row) => ({
    id: pickString(row, ["id"], ""),
    code: pickString(row, ["code"], ""),
    name: pickString(row, ["name"], ""),
    kind: pickString(row, ["kind"], "operating"),
    included: row.included !== false,
  })).filter((row) => row.id);
}

export function matchImportCompany(
  companies: Array<{ id: string; code: string; name: string; kind: string; included: boolean }>,
  hints: string[],
): string | null {
  const operating = companies.filter((row) => row.included && row.kind !== "real_estate");
  if (operating.length === 1) return operating[0]!.id;
  const hay = hints.join(" ").toLowerCase();
  if (!hay.trim()) return null;
  const hits = operating.filter((row) => {
    const name = row.name.trim().toLowerCase();
    const code = row.code.trim().toLowerCase();
    return (name.length >= 2 && hay.includes(name)) || (code.length >= 2 && hay.includes(code));
  });
  return hits.length === 1 ? hits[0]!.id : null;
}

function applySharedMeta(workbook: FinancialWorkbook, lines: LooseRow[]): FinancialWorkbook {
  let next = { ...workbook, assumptions: { ...workbook.assumptions } };
  const note = lines.find((line) => pickString(line, ["page"], "") === "cover" && pickString(line, ["line_key"], "") === "advisor_note");
  if (note) next = { ...next, advisorNote: pickString(note, ["text_value"], "") };
  const assumption = (key: string) => lines.find((line) => pickString(line, ["page"], "") === "assumptions" && pickString(line, ["line_key"], "") === key);
  const debtService = assumption("annual_debt_service");
  if (debtService) next.assumptions.annualDebtService = lineAmountDollars(debtService);
  const low = assumption("valuation_multiple_low");
  const high = assumption("valuation_multiple_high");
  if (low) next.assumptions.valuationMultipleLow = Number(pickString(low, ["text_value"], "")) || lineAmountDollars(low);
  if (high) next.assumptions.valuationMultipleHigh = Number(pickString(high, ["text_value"], "")) || lineAmountDollars(high);
  if (!low || !high) {
    const multiple = assumption("sde_multiple");
    const text = multiple ? pickString(multiple, ["text_value"], "") : "";
    const match = text.match(/(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)/i);
    if (match) {
      if (!low) next.assumptions.valuationMultipleLow = Number(match[1]);
      if (!high) next.assumptions.valuationMultipleHigh = Number(match[2]);
    }
  }
  return next;
}

function addBacksFromLines(lines: LooseRow[], periods: FinancialWorkbook["periods"]): FinancialWorkbook["addBacks"] {
  const byKey = new Map<string, FinancialWorkbook["addBacks"][number]>();
  for (const line of lines) {
    if (desktopStatementForLine(line) !== "addbacks") continue;
    const key = pickString(line, ["line_key", "key"], "") || pickString(line, ["label"], "");
    if (!key) continue;
    const label = pickString(line, ["label"], key);
    const period = canonicalPeriod(pickString(line, ["period", "period_id", "period_label"], ""));
    const periodId = periods.find((row) => periodsMatch(row.id, period) || periodsMatch(row.label, period))?.id ?? period;
    const current = byKey.get(key) ?? { id: key, label, values: {} };
    current.values[periodId] = lineAmountDollars(line);
    byKey.set(key, current);
  }
  return [...byKey.values()];
}

function baselinesFromLines(lines: LooseRow[]): Record<string, number | null> {
  const baselines: Record<string, number | null> = {};
  for (const line of lines) {
    const id = pickString(line, ["id"], "");
    if (!id) continue;
    baselines[id] = pickNumber(line, ["amount_cents"]);
  }
  return baselines;
}

function textBaselinesFromLines(lines: LooseRow[]): Record<string, string | null> {
  const baselines: Record<string, string | null> = {};
  for (const line of lines) {
    const id = pickString(line, ["id"], "");
    if (!id) continue;
    const text = line.text_value;
    baselines[id] = typeof text === "string" ? text : text == null ? null : String(text);
  }
  return baselines;
}

function formatPlainCents(cents: number | null): string {
  if (cents == null) return "—";
  const dollars = Math.trunc(Math.abs(cents) / 100);
  const grouped = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}${grouped}`;
}

function dollarsToCents(amount: number | null): number | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

function periodLabelFor(workbook: FinancialWorkbook, periodId: string): string {
  const label = workbook.periods.find((row) => row.id === periodId)?.label ?? periodId;
  return canonicalPeriod(label);
}

function lineLabel(statement: StatementType, lineKey: string): string {
  return statementLineDefs(statement).find((row) => row.key === lineKey)?.label ?? lineKey;
}

function webLineShape(statement: StatementType, lineKey: string, bridgePresent: boolean): { page: string; bucket: string; label: string } | null {
  if (statement === "addbacks") return { page: "addbacks", bucket: "addback", label: lineLabel(statement, lineKey) };
  if (statement === "debt" && lineKey === "principal") return { page: "debt", bucket: "debt", label: lineLabel(statement, lineKey) };
  if (statement === "debt" && lineKey === "interest") return { page: "debt", bucket: "debt", label: lineLabel(statement, lineKey) };
  // Listed on the web Debt Schedule (bucket debt) but amount_cents stays empty so the page total does not add principal + interest + total.
  if (statement === "debt" && lineKey === "total_debt_service") return { page: "debt", bucket: "debt", label: lineLabel(statement, lineKey) };
  if (statement === "debt") return { page: "debt", bucket: "display", label: lineLabel(statement, lineKey) };
  if (statement === "balance") return { page: "balance", bucket: "display", label: lineLabel(statement, lineKey) };
  if (statement === "cashflow") return { page: "cashflow", bucket: "display", label: lineLabel(statement, lineKey) };
  if (statement === "income" && lineKey === "revenue") return { page: "sde", bucket: "revenue", label: "Revenue" };
  if (statement === "income" && lineKey === "ebitda") {
    return { page: "sde", bucket: bridgePresent ? "display" : "ebitda", label: lineLabel(statement, lineKey) };
  }
  if (statement === "income" && BRIDGE_KEYS.has(lineKey)) {
    return { page: "sde", bucket: "ebitda", label: lineLabel(statement, lineKey) };
  }
  if (statement === "income") return { page: "sde", bucket: "display", label: lineLabel(statement, lineKey) };
  return null;
}

function lineMatchesCell(line: LooseRow, page: string, lineKey: string, period: string, label: string): boolean {
  if (pickString(line, ["page"], "") !== page) return false;
  if (!periodsMatch(pickString(line, ["period"], ""), period)) return false;
  if (pickString(line, ["line_key"], "") === lineKey) return true;
  return page === "addbacks" && pickString(line, ["label"], "").trim().toLowerCase() === label.trim().toLowerCase();
}

function includedOperatingIds(companies: LooseRow[]): Set<string> {
  return new Set(
    companies
      .filter((row) => row.included !== false && pickString(row, ["kind"], "operating") !== "real_estate")
      .map((row) => pickString(row, ["id"], ""))
      .filter(Boolean),
  );
}

function lineOnIncludedCompany(line: LooseRow, included: Set<string>): boolean {
  const companyId = pickString(line, ["company_id"], "");
  if (!companyId) return true;
  return included.has(companyId);
}

async function tablePresent(client: SupabaseClient, cache: TableCache, key: string, names: readonly string[], column: string): Promise<string | null> {
  const hit = cache[key];
  if (hit) return hit;
  for (const name of names) {
    const { error } = await client.from(name).select(column).limit(1);
    if (!error) {
      cache[key] = name;
      return name;
    }
    if (!isMissingTableError(error)) throw error;
  }
  return null;
}

async function readWorkbookLock(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<{ table: string; locked: boolean; missing: boolean }> {
  const table = await tablePresent(client, cache, "workbook_lock", WORKBOOK_LOCK_TABLES, "deal_id");
  if (!table) return { table: "", locked: true, missing: true };
  const { data, error } = await client
    .from(table)
    .select("deal_id,locked")
    .eq("deal_id", engagementId)
    .eq("workspace_id", workspaceId)
    .limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  if (!row) return { table, locked: true, missing: true };
  return { table, locked: row.locked !== false, missing: false };
}

async function writeAudit(
  client: SupabaseClient,
  auditTable: string,
  row: LooseRow,
): Promise<void> {
  const { error } = await client.from(auditTable).insert(row);
  if (error) throw error;
}

function queryFailed(data: unknown): boolean {
  return !Array.isArray(data) || data.length === 0;
}

async function actorNameFor(client: SupabaseClient, workspaceId: string, userId: string, fallback: string): Promise<string> {
  const { data, error } = await client
    .from("workspace_members")
    .select("display_name")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .limit(1);
  if (error || !Array.isArray(data) || !data[0]) return fallback;
  return pickString(data[0] as LooseRow, ["display_name"], fallback) || fallback;
}

export async function loadFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
): Promise<FinancialWorkbook | null> {
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  if (!companyTable) return null;
  return loadWorkbookFromCompanies(client, cache, workspaceId, engagementId, companyTable);
}

type SyncCell = { statement: StatementType; lineKey: string; periodId: string; amount: number | null; label: string };

function cellsToSync(workbook: FinancialWorkbook): SyncCell[] {
  const cells: SyncCell[] = [];
  for (const [statement, lines] of Object.entries(workbook.cells)) {
    for (const [lineKey, periods] of Object.entries(lines ?? {})) {
      for (const [periodId, amount] of Object.entries(periods ?? {})) {
        cells.push({
          statement: statement as StatementType,
          lineKey,
          periodId,
          amount: amount === undefined ? null : amount,
          label: lineLabel(statement as StatementType, lineKey),
        });
      }
    }
  }
  for (const addBack of workbook.addBacks) {
    const lineKey = stableAddBackKey(addBack.id, addBack.label);
    for (const [periodId, amount] of Object.entries(addBack.values ?? {})) {
      const already = cells.some((cell) => cell.statement === "addbacks" && (cell.lineKey === lineKey || cell.label === addBack.label) && cell.periodId === periodId);
      if (already) continue;
      cells.push({
        statement: "addbacks",
        lineKey,
        periodId,
        amount: amount === undefined ? null : amount,
        label: addBack.label,
      });
    }
  }
  return cells;
}

export async function saveFinancialWorkbook(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  workbook: FinancialWorkbook,
  actorName = "Advisor",
  options: WorkbookSaveOptions = {},
): Promise<FinancialWorkbook> {
  const updatedAt = new Date().toISOString();
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  const auditTable = await tablePresent(client, cache, "workbook_audit", WORKBOOK_AUDIT_TABLES, "id");
  if (!companyTable || !lineTable || !auditTable) {
    throw new Error("The shared web workbook tables are missing, so the desk copy was kept and the web workbook was left unchanged.");
  }

  const displayName = await actorNameFor(client, workspaceId, userId, actorName);
  let companies = await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  let lock = await readWorkbookLock(client, cache, workspaceId, engagementId);
  if (!lock.table) {
    throw new Error("The web workbook lock table is missing, so the shared workbook was left unchanged.");
  }
  const brandNew = companies.length === 0 && lock.missing;
  if (lock.locked && !brandNew) {
    throw new Error("The web workbook is locked. Unlock it before desktop edits can sync. The desk copy was kept.");
  }
  if (companies.length === 0) {
    const name = (options.companyName ?? "Operating company").trim() || "Operating company";
    const { data: created, error: companyError } = await client.from(companyTable).insert({
      workspace_id: workspaceId,
      deal_id: engagementId,
      code: "MAIN",
      name: name.length >= 2 ? name : "Operating company",
      kind: "operating",
      included: true,
      sample: false,
      position: 0,
    }).select("id").limit(1);
    if (companyError) throw companyError;
    if (queryFailed(created)) throw new Error("The shared workbook company was not created, so nothing was saved to the web workbook.");
    await writeAudit(client, auditTable, {
      workspace_id: workspaceId,
      deal_id: engagementId,
      actor_id: userId,
      actor_name: displayName,
      page: "cover",
      field_label: `MAIN · ${name}`,
      action: "created",
      old_value: "",
      new_value: "Operating",
      detail: `Created ${name} as an operating company.`,
      created_at: updatedAt,
    });
    if (lock.missing) {
      const { error: lockError } = await client.from(lock.table).insert({
        deal_id: engagementId,
        workspace_id: workspaceId,
        locked: false,
        updated_by: userId,
        updated_at: updatedAt,
      });
      if (lockError) throw lockError;
      await writeAudit(client, auditTable, {
        workspace_id: workspaceId,
        deal_id: engagementId,
        actor_id: userId,
        actor_name: displayName,
        page: "cover",
        field_label: "Editing",
        action: "unlocked",
        old_value: "Locked",
        new_value: "Edit mode",
        detail: "Workbook editing unlocked.",
        created_at: updatedAt,
      });
    }
    companies = await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
    lock = await readWorkbookLock(client, cache, workspaceId, engagementId);
    if (lock.locked) {
      throw new Error("The web workbook is locked. Unlock it before desktop edits can sync. The desk copy was kept.");
    }
  }

  const existing = await loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const included = includedOperatingIds(companies);
  const operating = companies.filter((row) => included.has(pickString(row, ["id"], "")));
  const baselines = workbook.lineBaselines ?? {};
  const textBaselines = workbook.textBaselines ?? {};
  const problems: string[] = [];
  let conflict = false;
  const updates: Array<{ line: LooseRow; nextCents: number | null; page: string; label: string; clearText?: boolean; bucket?: string; textValue?: string | null }> = [];
  const inserts: Array<LooseRow> = [];
  const auditRepairs: Array<{ page: string; label: string; oldValue: string; newValue: string }> = [];
  let needsCompanyChoice = false;
  const choices = companyChoices(companies);
  const hintedCompany = options.companyId
    || workbook.importCompanyId
    || (workbook.importSourceName
      ? matchImportCompany(choices, [workbook.importSourceName, options.companyName ?? ""])
      : null);
  const targetCompany = hintedCompany && operating.some((row) => pickString(row, ["id"], "") === hintedCompany)
    ? hintedCompany
    : operating.length === 1
      ? pickString(operating[0]!, ["id"], "")
      : "";
  const bridgePresent = cellsToSync(workbook).some((cell) => cell.statement === "income" && BRIDGE_KEYS.has(cell.lineKey) && cell.amount !== null)
    || existing.some((line) => pickString(line, ["bucket"], "") === "ebitda" && pickString(line, ["line_key"], "") !== "ebitda");
  const audits = await loadAllRows(client, auditTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const auditHas = (label: string, newValue: string) => audits.some((row) => (
    pickString(row, ["field_label"], "") === label && pickString(row, ["new_value"], "") === newValue
  ));

  const storedCents = (line: LooseRow): number | null => {
    const cents = pickNumber(line, ["amount_cents"]);
    if (cents != null) return cents;
    return dollarsToCents(lineAmountDollars(line));
  };

  for (const cell of cellsToSync(workbook)) {
    const shape = webLineShape(cell.statement, cell.lineKey, bridgePresent);
    if (!shape) {
      if (cell.amount !== null) problems.push(`${cell.label} was not saved to the shared workbook.`);
      continue;
    }
    const period = periodLabelFor(workbook, cell.periodId);
    const sameKey = existing.filter((line) => lineMatchesCell(line, shape.page, cell.lineKey, period, cell.label));
    const matches = sameKey.filter((line) => lineOnIncludedCompany(line, included));
    const nextCents = dollarsToCents(cell.amount);
    const textOnlyTotal = cell.statement === "debt" && cell.lineKey === "total_debt_service";
    const combined = matches.reduce((sum, line) => sum + (storedCents(line) ?? 0), 0);
    if (matches.length > 1 && nextCents !== null && combined === nextCents) continue;
    if (matches.length > 1 && !targetCompany) {
      problems.push(`${cell.label} for ${period} is a combined figure across companies, so those company lines were left unchanged.`);
      continue;
    }
    const writable = targetCompany
      ? sameKey.filter((line) => pickString(line, ["company_id"], "") === targetCompany)
      : matches;
    if (writable.length > 1) {
      problems.push(`${cell.label} for ${period} matches more than one line on the same company, so those lines were left unchanged.`);
      continue;
    }
    if (writable.length === 1) {
      const line = writable[0]!;
      const id = pickString(line, ["id"], "");
      const companyId = pickString(line, ["company_id"], "");
      if (!id) {
        problems.push(`${cell.label} for ${period} has no line id, so it was not updated.`);
        continue;
      }
      if (companyId && !companies.some((row) => pickString(row, ["id"], "") === companyId)) {
        problems.push(`${cell.label} for ${period} belongs to another workbook company, so it was not updated.`);
        continue;
      }
      const current = storedCents(line);
      const label = pickString(line, ["label"], shape.label);
      const bucketChanged = pickString(line, ["bucket"], "") !== shape.bucket;
      if (line.editable === false && !textOnlyTotal) {
        if (current !== nextCents) {
          problems.push(`${cell.label} for ${period} is calculated on the web workbook, so it was not updated.`);
        }
        continue;
      }
      if (current === nextCents && !bucketChanged) {
        const shown = textOnlyTotal ? (cell.amount == null ? "" : String(cell.amount)) : formatPlainCents(nextCents);
        if (nextCents !== null && !auditHas(label, shown) && !auditHas(label, formatPlainCents(nextCents))) {
          auditRepairs.push({
            page: shape.page,
            label,
            oldValue: formatPlainCents(current),
            newValue: shown || formatPlainCents(nextCents),
          });
        }
        continue;
      }
      const hasBaseline = Object.prototype.hasOwnProperty.call(baselines, id);
      const baseline = hasBaseline ? baselines[id] ?? dollarsToCents(Number(textBaselines[id] ?? "")) : null;
      if (!options.overwriteConflicts && current !== nextCents && (!hasBaseline || (current !== baseline && current !== nextCents))) {
        conflict = true;
        problems.push(`${cell.label} for ${period} changed on the web workbook, so the newer web edit was kept.`);
        continue;
      }
      updates.push({
        line,
        nextCents: textOnlyTotal ? null : nextCents,
        page: shape.page,
        label,
        bucket: shape.bucket,
        textValue: textOnlyTotal ? (cell.amount == null ? null : String(cell.amount)) : undefined,
      });
      continue;
    }
    if (cell.amount === null) continue;
    if (!targetCompany && sameKey.length > 0) {
      problems.push(`${cell.label} for ${period} is on a company this desk view does not edit, so the web workbook was left unchanged for that figure.`);
      continue;
    }
    if (!targetCompany) {
      needsCompanyChoice = true;
      problems.push(`${cell.label} for ${period} needs a company. Choose the company this document belongs to.`);
      continue;
    }
    inserts.push({
      workspace_id: workspaceId,
      deal_id: engagementId,
      company_id: targetCompany,
      page: shape.page,
      line_key: cell.lineKey,
      period,
      label: cell.label || shape.label,
      amount_cents: textOnlyTotal ? null : nextCents,
      text_value: textOnlyTotal ? String(cell.amount) : null,
      status: shape.bucket === "addback" ? "suggested" : null,
      source_label: textOnlyTotal ? String(cell.amount) : "Elevate OS",
      source_page: null,
      source_line: "",
      highlight: textOnlyTotal ? String(cell.amount) : formatPlainCents(nextCents),
      source_text: "",
      document_id: null,
      bucket: shape.bucket,
      sign: cell.lineKey === "other_income" ? -1 : 1,
      editable: cell.lineKey !== "total_debt_service",
      position: existing.length + inserts.length,
    });
  }

  for (const lineId of options.clearLineIds ?? []) {
    const line = existing.find((row) => pickString(row, ["id"], "") === lineId);
    if (!line) continue;
    if (pickNumber(line, ["amount_cents"]) == null && !pickString(line, ["text_value"], "")) continue;
    updates.push({
      line,
      nextCents: null,
      page: pickString(line, ["page"], ""),
      label: pickString(line, ["label"], pickString(line, ["line_key"], "Line")),
      clearText: true,
      textValue: null,
    });
  }

  const textWrites: Array<{ page: string; lineKey: string; label: string; text: string; amountCents: number | null; bucket: string }> = [];
  if (typeof workbook.advisorNote === "string") {
    textWrites.push({
      page: "cover",
      lineKey: "advisor_note",
      label: "Advisor note",
      text: workbook.advisorNote,
      amountCents: null,
      bucket: "display",
    });
  }
  const storedAssumption = (key: string) => existing.some((line) => pickString(line, ["page"], "") === "assumptions" && pickString(line, ["line_key"], "") === key);
  if (workbook.assumptions.annualDebtService != null || storedAssumption("annual_debt_service")) {
    textWrites.push({
      page: "assumptions",
      lineKey: "annual_debt_service",
      label: "Annual debt service",
      text: "",
      amountCents: dollarsToCents(workbook.assumptions.annualDebtService),
      bucket: "assumption",
    });
  }
  if (workbook.assumptions.valuationMultipleLow != null && (storedAssumption("valuation_multiple_low") || workbook.assumptions.valuationMultipleLow !== 4)) {
    textWrites.push({
      page: "assumptions",
      lineKey: "valuation_multiple_low",
      label: "Valuation multiple low",
      text: String(workbook.assumptions.valuationMultipleLow),
      amountCents: null,
      bucket: "assumption",
    });
  } else if (workbook.assumptions.valuationMultipleLow == null && storedAssumption("valuation_multiple_low")) {
    textWrites.push({
      page: "assumptions",
      lineKey: "valuation_multiple_low",
      label: "Valuation multiple low",
      text: "",
      amountCents: null,
      bucket: "assumption",
    });
  }
  if (workbook.assumptions.valuationMultipleHigh != null && (storedAssumption("valuation_multiple_high") || workbook.assumptions.valuationMultipleHigh !== 6)) {
    textWrites.push({
      page: "assumptions",
      lineKey: "valuation_multiple_high",
      label: "Valuation multiple high",
      text: String(workbook.assumptions.valuationMultipleHigh),
      amountCents: null,
      bucket: "assumption",
    });
  } else if (workbook.assumptions.valuationMultipleHigh == null && storedAssumption("valuation_multiple_high")) {
    textWrites.push({
      page: "assumptions",
      lineKey: "valuation_multiple_high",
      label: "Valuation multiple high",
      text: "",
      amountCents: null,
      bucket: "assumption",
    });
  }

  const textPlans: Array<{ item: (typeof textWrites)[number]; match: LooseRow | null; repairAudit: boolean }> = [];
  for (const item of textWrites) {
    const match = existing.find((line) => pickString(line, ["page"], "") === item.page && pickString(line, ["line_key"], "") === item.lineKey) ?? null;
    if (!match) {
      if (!item.text && item.amountCents == null) continue;
      textPlans.push({ item, match: null, repairAudit: false });
      continue;
    }
    const id = pickString(match, ["id"], "");
    const currentText = pickString(match, ["text_value"], "");
    const currentCents = pickNumber(match, ["amount_cents"]);
    const shown = item.text || formatPlainCents(item.amountCents);
    if (currentText === item.text && currentCents === item.amountCents) {
      const missingAudit = Boolean(item.text || item.amountCents != null) && !auditHas(item.label, shown);
      if (missingAudit) auditRepairs.push({
        page: item.page,
        label: item.label,
        oldValue: currentText || formatPlainCents(currentCents),
        newValue: shown,
      });
      continue;
    }
    const hasAmountBaseline = Object.prototype.hasOwnProperty.call(baselines, id);
    const amountBaseline = hasAmountBaseline ? baselines[id] ?? null : null;
    const amountChangedOnWeb = currentCents !== item.amountCents
      && (!hasAmountBaseline || (currentCents !== amountBaseline && currentCents !== item.amountCents));
    const hasTextBaseline = Object.prototype.hasOwnProperty.call(textBaselines, id);
    const baselineText = hasTextBaseline ? textBaselines[id] ?? "" : "";
    const textChangedOnWeb = Boolean(currentText) && currentText !== item.text
      && (!hasTextBaseline || currentText !== baselineText);
    if (!options.overwriteConflicts && (amountChangedOnWeb || textChangedOnWeb)) {
      conflict = true;
      problems.push(`${item.label} changed on the web workbook, so the newer web edit was kept.`);
      continue;
    }
    textPlans.push({ item, match, repairAudit: false });
  }

  const keptBaselines = {
    lineBaselines: workbook.lineBaselines,
    textBaselines: workbook.textBaselines,
  };
  const unfinished = (message: string, wroteCount: number): FinancialWorkbook => ({
    ...workbook,
    engagementId,
    companies: choices,
    importCompanyId: targetCompany || workbook.importCompanyId || null,
    needsCompanyChoice,
    locked: lock.locked,
    updatedAt,
    lineBaselines: keptBaselines.lineBaselines,
    textBaselines: keptBaselines.textBaselines,
    syncPending: true,
    sharedWorkbookSynced: false,
    syncConflict: conflict,
    syncMessage: wroteCount
      ? `Saved on this desk. ${message} Some figures were written to the shared workbook.`
      : `Saved on this desk. ${message} The web workbook was left unchanged.`,
  });

  if (problems.length) return unfinished(problems.join(" "), 0);

  let wrote = 0;
  const writeFailures: string[] = [];

  for (const update of updates) {
    const id = pickString(update.line, ["id"], "");
    const current = pickNumber(update.line, ["amount_cents"]);
    const patch: LooseRow = {
      amount_cents: update.nextCents,
      highlight: update.textValue !== undefined ? (update.textValue || "—") : formatPlainCents(update.nextCents),
    };
    if (update.textValue) patch.source_label = update.textValue;
    if (update.bucket) patch.bucket = update.bucket;
    if (update.clearText || update.textValue !== undefined) patch.text_value = update.textValue ?? null;
    const query = client.from(lineTable).update(patch)
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("deal_id", engagementId);
    const filtered = current == null
      ? (query as typeof query & { is?: (column: string, value: null) => typeof query }).is?.("amount_cents", null) ?? query.eq("amount_cents", current as never)
      : query.eq("amount_cents", current);
    const { data, error } = await filtered.select("id");
    if (error) {
      writeFailures.push(`${update.label} was not updated.`);
      continue;
    }
    if (queryFailed(data)) {
      conflict = true;
      writeFailures.push(`${update.label} changed before this save finished, so the newer web edit was kept.`);
      continue;
    }
    const newValue = update.textValue !== undefined ? (update.textValue || "—") : formatPlainCents(update.nextCents);
    try {
      await writeAudit(client, auditTable, {
        workspace_id: workspaceId,
        deal_id: engagementId,
        actor_id: userId,
        actor_name: displayName,
        page: update.page,
        field_label: update.label,
        action: "edited",
        old_value: formatPlainCents(current),
        new_value: newValue,
        detail: `${update.label} changed from ${formatPlainCents(current)} to ${newValue}.`,
        created_at: updatedAt,
      });
      wrote += 1;
    } catch {
      writeFailures.push(`${update.label} was saved, but the audit row was not written.`);
    }
  }

  for (const insert of inserts) {
    const { data, error } = await client.from(lineTable).insert(insert).select("id").limit(1);
    if (error || queryFailed(data)) {
      writeFailures.push(`${pickString(insert, ["label"], "A workbook line")} was not saved.`);
      continue;
    }
    const label = pickString(insert, ["label"], "");
    const nextCents = pickNumber(insert, ["amount_cents"]);
    const shown = pickString(insert, ["text_value"], "") || formatPlainCents(nextCents);
    try {
      await writeAudit(client, auditTable, {
        workspace_id: workspaceId,
        deal_id: engagementId,
        actor_id: userId,
        actor_name: displayName,
        page: pickString(insert, ["page"], ""),
        field_label: label,
        action: "edited",
        old_value: "—",
        new_value: shown,
        detail: `${label} changed from — to ${shown}.`,
        created_at: updatedAt,
      });
      wrote += 1;
    } catch {
      writeFailures.push(`${label} was saved, but the audit row was not written.`);
    }
  }

  for (const plan of textPlans) {
    const item = plan.item;
    if (plan.match) {
      const id = pickString(plan.match, ["id"], "");
      const currentText = pickString(plan.match, ["text_value"], "");
      const currentCents = pickNumber(plan.match, ["amount_cents"]);
      const { data, error } = await client.from(lineTable).update({
        text_value: item.text || null,
        amount_cents: item.amountCents,
        highlight: item.text || formatPlainCents(item.amountCents),
      }).eq("id", id).eq("workspace_id", workspaceId).eq("deal_id", engagementId).select("id");
      if (error || queryFailed(data)) {
        if (!error) conflict = true;
        writeFailures.push(error ? `${item.label} was not updated.` : `${item.label} changed before this save finished, so the newer web edit was kept.`);
        continue;
      }
      try {
        await writeAudit(client, auditTable, {
          workspace_id: workspaceId,
          deal_id: engagementId,
          actor_id: userId,
          actor_name: displayName,
          page: item.page,
          field_label: item.label,
          action: "edited",
          old_value: currentText || formatPlainCents(currentCents),
          new_value: item.text || formatPlainCents(item.amountCents),
          detail: `${item.label} changed from ${currentText || formatPlainCents(currentCents)} to ${item.text || formatPlainCents(item.amountCents)}.`,
          created_at: updatedAt,
        });
        wrote += 1;
      } catch {
        writeFailures.push(`${item.label} was saved, but the audit row was not written.`);
      }
      continue;
    }
    const { data, error } = await client.from(lineTable).insert({
      workspace_id: workspaceId,
      deal_id: engagementId,
      company_id: null,
      page: item.page,
      line_key: item.lineKey,
      period: "",
      label: item.label,
      amount_cents: item.amountCents,
      text_value: item.text || null,
      status: null,
      source_label: "Elevate OS",
      source_page: null,
      source_line: "",
      highlight: item.text || formatPlainCents(item.amountCents),
      source_text: "",
      document_id: null,
      bucket: item.bucket,
      sign: 1,
      editable: true,
      position: existing.length,
    }).select("id").limit(1);
    if (error || queryFailed(data)) {
      writeFailures.push(`${item.label} was not saved.`);
      continue;
    }
    try {
      await writeAudit(client, auditTable, {
        workspace_id: workspaceId,
        deal_id: engagementId,
        actor_id: userId,
        actor_name: displayName,
        page: item.page,
        field_label: item.label,
        action: "edited",
        old_value: "—",
        new_value: item.text || formatPlainCents(item.amountCents),
        detail: `${item.label} changed from — to ${item.text || formatPlainCents(item.amountCents)}.`,
        created_at: updatedAt,
      });
      wrote += 1;
    } catch {
      writeFailures.push(`${item.label} was saved, but the audit row was not written.`);
    }
  }

  for (const repair of auditRepairs) {
    try {
      await writeAudit(client, auditTable, {
        workspace_id: workspaceId,
        deal_id: engagementId,
        actor_id: userId,
        actor_name: displayName,
        page: repair.page,
        field_label: repair.label,
        action: "edited",
        old_value: repair.oldValue,
        new_value: repair.newValue,
        detail: `${repair.label} changed from ${repair.oldValue} to ${repair.newValue}.`,
        created_at: updatedAt,
      });
      wrote += 1;
    } catch {
      writeFailures.push(`${repair.label} was saved, but the audit row was not written.`);
    }
  }

  const loaded = await loadWorkbookFromCompanies(client, cache, workspaceId, engagementId, companyTable);
  const incomplete = [...writeFailures];
  if (typeof workbook.advisorNote === "string" && (loaded?.advisorNote ?? "") !== workbook.advisorNote) {
    incomplete.push("The advisor note was not saved to the shared workbook.");
  }
  if (workbook.assumptions.annualDebtService != null && loaded?.assumptions.annualDebtService !== workbook.assumptions.annualDebtService) {
    incomplete.push("Annual debt service was not saved to the shared workbook.");
  }
  if (incomplete.length) return unfinished(incomplete.join(" "), wrote);
  return {
    ...(loaded ?? workbook),
    engagementId,
    advisorNote: loaded?.advisorNote,
    assumptions: loaded?.assumptions ?? workbook.assumptions,
    companies: loaded?.companies ?? choices,
    importCompanyId: null,
    needsCompanyChoice: false,
    importSourceName: undefined,
    updatedAt,
    locked: lock.locked,
    syncPending: false,
    sharedWorkbookSynced: true,
    syncConflict: false,
    syncMessage: "Saved to the shared workbook.",
  };
}

export async function setWorkbookLock(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  engagementId: string,
  userId: string,
  locked: boolean,
  actorName = "Advisor",
): Promise<{ locked: boolean }> {
  const auditTable = await tablePresent(client, cache, "workbook_audit", WORKBOOK_AUDIT_TABLES, "id");
  const lock = await readWorkbookLock(client, cache, workspaceId, engagementId);
  if (!lock.table) throw new Error("The web workbook lock table is missing, so the lock was left unchanged.");
  if (!auditTable) throw new Error("The web workbook audit table is missing, so the lock was left unchanged.");
  const displayName = await actorNameFor(client, workspaceId, userId, actorName);
  const now = new Date().toISOString();
  const { data, error } = await client.from(lock.table).upsert({
    deal_id: engagementId,
    workspace_id: workspaceId,
    locked,
    updated_by: userId,
    updated_at: now,
  }, { onConflict: "deal_id" }).select("deal_id");
  if (error) throw error;
  if (queryFailed(data) && !lock.missing) {
    throw new Error("The workbook lock was not updated.");
  }
  const verified = await readWorkbookLock(client, cache, workspaceId, engagementId);
  if (verified.missing || verified.locked !== locked) {
    throw new Error("The workbook lock was not updated.");
  }
  await writeAudit(client, auditTable, {
    workspace_id: workspaceId,
    deal_id: engagementId,
    actor_id: userId,
    actor_name: displayName,
    page: "cover",
    field_label: "Editing",
    action: locked ? "locked" : "unlocked",
    old_value: lock.locked ? "Locked" : "Edit mode",
    new_value: locked ? "Locked" : "Edit mode",
    detail: locked ? "Workbook pages locked." : "Workbook editing unlocked.",
    created_at: now,
  });
  return { locked };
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