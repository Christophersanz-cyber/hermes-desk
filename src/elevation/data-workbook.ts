import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "./errors";
import { type LooseRow, pickIso, pickNumber, pickString } from "./row-map";
import {
  emptyWorkbook,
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
  return { ...workbook, lineBaselines: baselinesFromLines(lineRows), sharedWorkbookSynced: true };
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

function baselinesFromLines(lines: LooseRow[]): Record<string, number | null> {
  const baselines: Record<string, number | null> = {};
  for (const line of lines) {
    const id = pickString(line, ["id"], "");
    if (!id) continue;
    baselines[id] = pickNumber(line, ["amount_cents"]);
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
  return workbook.periods.find((row) => row.id === periodId)?.label ?? periodId;
}

function lineLabel(statement: StatementType, lineKey: string): string {
  return statementLineDefs(statement).find((row) => row.key === lineKey)?.label ?? lineKey;
}

function webLineShape(statement: StatementType, lineKey: string): { page: string; bucket: string; label: string } | null {
  if (statement === "addbacks") return { page: "addbacks", bucket: "addback", label: lineLabel(statement, lineKey) };
  if (statement === "debt") return { page: "debt", bucket: "debt", label: lineLabel(statement, lineKey) };
  if (statement === "income" && lineKey === "revenue") return { page: "sde", bucket: "revenue", label: "Revenue" };
  if (statement === "income" && ["ebitda", "net_income", "taxes", "interest", "depreciation", "amortization", "other_income"].includes(lineKey)) {
    return { page: "sde", bucket: "ebitda", label: lineLabel(statement, lineKey) };
  }
  if (statement === "income") return { page: "sde", bucket: "display", label: lineLabel(statement, lineKey) };
  return null;
}

function exactLineMatch(line: LooseRow, page: string, lineKey: string, period: string): boolean {
  return pickString(line, ["page"], "") === page
    && pickString(line, ["line_key"], "") === lineKey
    && pickString(line, ["period"], "") === period;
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

function desktopLineEditable(statement: StatementType, lineKey: string): boolean {
  const def = statementLineDefs(statement).find((row) => row.key === lineKey);
  return def ? def.editable : true;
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

async function workbookLocked(client: SupabaseClient, cache: TableCache, workspaceId: string, engagementId: string): Promise<boolean> {
  const table = await tablePresent(client, cache, "workbook_lock", WORKBOOK_LOCK_TABLES, "deal_id");
  if (!table) throw new Error("The web workbook lock table is missing, so the shared workbook was left unchanged.");
  const { data, error } = await client
    .from(table)
    .select("deal_id,locked")
    .eq("deal_id", engagementId)
    .eq("workspace_id", workspaceId)
    .limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data[0] ? (data[0] as LooseRow) : null;
  if (!row) return true;
  return row.locked !== false;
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
    for (const [periodId, amount] of Object.entries(addBack.values ?? {})) {
      const already = cells.some((cell) => cell.statement === "addbacks" && cell.lineKey === addBack.id && cell.periodId === periodId);
      if (already) continue;
      cells.push({
        statement: "addbacks",
        lineKey: addBack.id,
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
): Promise<FinancialWorkbook> {
  const updatedAt = new Date().toISOString();
  const companyTable = await selectTable(client, cache, "workbook_company", WORKBOOK_COMPANY_TABLES);
  const lineTable = await selectTable(client, cache, "workbook_line", WORKBOOK_LINE_TABLES);
  const auditTable = await tablePresent(client, cache, "workbook_audit", WORKBOOK_AUDIT_TABLES, "id");
  if (!companyTable || !lineTable || !auditTable) {
    throw new Error("The shared web workbook tables are missing, so the desk copy was kept and the web workbook was left unchanged.");
  }
  if (await workbookLocked(client, cache, workspaceId, engagementId)) {
    throw new Error("The web workbook is locked. Unlock it in Elevate Web OS before desktop edits can sync. The desk copy was kept.");
  }

  const companies = await loadAllRows(client, companyTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const existing = await loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const included = includedOperatingIds(companies);
  const operating = companies.filter((row) => included.has(pickString(row, ["id"], "")));
  const baselines = workbook.lineBaselines ?? {};
  const displayName = await actorNameFor(client, workspaceId, userId, actorName);
  const problems: string[] = [];
  const notes: string[] = [];
  const updates: Array<{ line: LooseRow; nextCents: number | null; page: string; label: string }> = [];
  const inserts: Array<LooseRow> = [];

  for (const cell of cellsToSync(workbook)) {
    if (!desktopLineEditable(cell.statement, cell.lineKey)) continue;
    const shape = webLineShape(cell.statement, cell.lineKey);
    if (!shape) {
      if (cell.amount !== null) notes.push(`${cell.label} stays on this desk because the web workbook has no matching page.`);
      continue;
    }
    const period = periodLabelFor(workbook, cell.periodId);
    const sameKey = existing.filter((line) => exactLineMatch(line, shape.page, cell.lineKey, period));
    const matches = sameKey.filter((line) => lineOnIncludedCompany(line, included));
    if (matches.length > 1) {
      problems.push(`${cell.label} for ${period} matches more than one company line, so the web workbook was left unchanged for that figure.`);
      continue;
    }
    const nextCents = dollarsToCents(cell.amount);
    if (matches.length === 1) {
      const line = matches[0]!;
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
      if (line.editable === false) {
        if (pickNumber(line, ["amount_cents"]) !== nextCents) {
          problems.push(`${cell.label} for ${period} is calculated on the web workbook, so it was not updated.`);
        }
        continue;
      }
      const current = pickNumber(line, ["amount_cents"]);
      if (current === nextCents) continue;
      const hasBaseline = Object.prototype.hasOwnProperty.call(baselines, id);
      const baseline = hasBaseline ? baselines[id] ?? null : null;
      if (!hasBaseline || (current !== baseline && current !== nextCents)) {
        problems.push(`${cell.label} for ${period} changed on the web workbook, so the newer web edit was kept.`);
        continue;
      }
      updates.push({ line, nextCents, page: shape.page, label: pickString(line, ["label"], shape.label) });
      continue;
    }
    if (cell.amount === null) continue;
    if (sameKey.length > 0) {
      problems.push(`${cell.label} for ${period} is on a company this desk view does not edit, so the web workbook was left unchanged for that figure.`);
      continue;
    }
    if (operating.length !== 1) {
      problems.push(`${cell.label} for ${period} has no exact web line, and this workbook does not have a single operating company to attach it to.`);
      continue;
    }
    if (shape.bucket === "ebitda" && cell.lineKey === "ebitda") {
      const companyId = pickString(operating[0]!, ["id"], "");
      const bridge = existing.some((line) => (
        pickString(line, ["company_id"], "") === companyId
        && pickString(line, ["period"], "") === period
        && pickString(line, ["bucket"], "") === "ebitda"
        && pickString(line, ["line_key"], "") !== "ebitda"
      ));
      if (bridge) {
        problems.push(`EBITDA for ${period} is calculated from the web SDE bridge, so that figure was not written.`);
        continue;
      }
    }
    const companyId = pickString(operating[0]!, ["id"], "") || null;
    inserts.push({
      workspace_id: workspaceId,
      deal_id: engagementId,
      company_id: companyId,
      page: shape.page,
      line_key: cell.lineKey,
      period,
      label: cell.label || shape.label,
      amount_cents: nextCents,
      text_value: null,
      status: shape.bucket === "addback" ? "suggested" : null,
      source_label: "Elevate OS",
      source_page: null,
      source_line: "",
      highlight: formatPlainCents(nextCents),
      source_text: "",
      document_id: null,
      bucket: shape.bucket,
      sign: cell.lineKey === "other_income" ? -1 : 1,
      editable: true,
      position: existing.length + inserts.length,
    });
  }

  if (problems.length) {
    throw new Error(`Saved on this desk. ${problems[0]}`);
  }

  for (const update of updates) {
    const id = pickString(update.line, ["id"], "");
    const current = pickNumber(update.line, ["amount_cents"]);
    const { error } = await client.from(lineTable).update({
      amount_cents: update.nextCents,
      highlight: formatPlainCents(update.nextCents),
    })
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("deal_id", engagementId)
      .eq("page", pickString(update.line, ["page"], ""))
      .eq("line_key", pickString(update.line, ["line_key"], ""))
      .eq("period", pickString(update.line, ["period"], ""));
    if (error) throw error;
    const { error: auditError } = await client.from(auditTable).insert({
      workspace_id: workspaceId,
      deal_id: engagementId,
      actor_id: userId,
      actor_name: displayName,
      page: update.page,
      field_label: update.label,
      action: "edited",
      old_value: formatPlainCents(current),
      new_value: formatPlainCents(update.nextCents),
      detail: `${update.label} changed from ${formatPlainCents(current)} to ${formatPlainCents(update.nextCents)}.`,
      created_at: updatedAt,
    });
    if (auditError) throw auditError;
  }

  for (const insert of inserts) {
    const { error } = await client.from(lineTable).insert(insert).select("id").limit(1);
    if (error) throw error;
    const label = pickString(insert, ["label"], "");
    const nextCents = pickNumber(insert, ["amount_cents"]);
    const { error: auditError } = await client.from(auditTable).insert({
      workspace_id: workspaceId,
      deal_id: engagementId,
      actor_id: userId,
      actor_name: displayName,
      page: pickString(insert, ["page"], ""),
      field_label: label,
      action: "edited",
      old_value: "—",
      new_value: formatPlainCents(nextCents),
      detail: `${label} changed from — to ${formatPlainCents(nextCents)}.`,
      created_at: updatedAt,
    });
    if (auditError) throw auditError;
  }

  const refreshed = await loadAllRows(client, lineTable, [["workspace_id", workspaceId], ["deal_id", engagementId]]);
  const loaded = await loadWorkbookFromCompanies(client, cache, workspaceId, engagementId, companyTable);
  const next: FinancialWorkbook = {
    ...(loaded ?? workbook),
    engagementId,
    advisorNote: workbook.advisorNote,
    assumptions: workbook.assumptions,
    updatedAt,
    lineBaselines: baselinesFromLines(refreshed),
    syncPending: problems.length > 0,
    sharedWorkbookSynced: problems.length === 0,
    syncMessage: problems.length
      ? `Saved on this desk. ${problems[0]}`
      : notes[0]
        ? `Saved to the shared workbook. ${notes[0]}`
        : "Saved to the shared workbook.",
  };
  if (problems.length) throw new Error(next.syncMessage);
  return next;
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