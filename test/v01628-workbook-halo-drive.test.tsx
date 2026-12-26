// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ElevationWorkbookCim } from "../src/renderer/components/ElevationWorkbookCim";
import { elevationDeskStub } from "./elevation-stub";
import { classifyImportedDocument, routeHaloImport } from "../src/elevation/financial-document";
import { loadFinancialWorkbook, saveFinancialWorkbook } from "../src/elevation/data-workbook";
import { emptyWorkbook } from "../src/elevation/workbook";
import type { LooseRow } from "../src/elevation/row-map";
import type { ElevationEngagementDetail, ElevationWorkbookBundle } from "../src/shared/elevation";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => { root?.unmount(); });
  root = null;
});

async function mount(node: ReactNode) {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  await act(async () => { root?.render(node); });
}

const detail: ElevationEngagementDetail = {
  id: "deal-1",
  name: "Example HVAC",
  stage: "Diligence",
  value: 1,
  nextStep: "",
  side: "sell",
  summary: "",
  clientName: "Owner",
  updatedAt: null,
  workspaceId: "ws",
  contactPhone: "",
  contactEmail: "",
  closingDate: null,
  closingStatus: "",
  milestones: "",
};

function emptyBundle(): ElevationWorkbookBundle {
  return {
    workbook: {
      engagementId: "deal-1",
      workbookId: null,
      updatedAt: null,
      periods: [{ id: "p1", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: {},
      addBacks: [],
      assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      syncPending: false,
      source: "cache",
    },
    metrics: [],
  };
}

function missingTable(name: string) {
  return { message: `PGRST205: Could not find the table 'public.${name}' in the schema cache` };
}

const LINE_COLUMNS = new Set([
  "id", "workspace_id", "deal_id", "company_id", "page", "line_key", "period", "label",
  "amount_cents", "text_value", "status", "source_label", "source_page", "source_line",
  "highlight", "source_text", "document_id", "bucket", "sign", "editable", "position",
]);
const COMPANY_COLUMNS = new Set([
  "id", "workspace_id", "deal_id", "code", "name", "kind", "included", "sample", "position", "created_at",
]);
const LINE_BUCKETS = new Set(["revenue", "ebitda", "addback", "elimination", "debt", "assumption", "monthly", "loan", "display"]);
const MAX_ROWS = 1000;

type Store = {
  missing?: Set<string>;
  tables: Record<string, LooseRow[]>;
  failInsert?: (table: string, row: LooseRow) => boolean;
  failUpdate?: (table: string, patch: LooseRow) => boolean;
};

function schemaError(table: string, row: LooseRow): { message: string } | null {
  const allowed = table === "workbook_lines" ? LINE_COLUMNS : table === "workbook_companies" ? COMPANY_COLUMNS : null;
  if (!allowed) return null;
  for (const key of Object.keys(row)) {
    if (!allowed.has(key)) return { message: `column "${key}" of relation "${table}" does not exist` };
  }
  if (table === "workbook_lines") {
    if (!row.page || !row.line_key || !row.label || !row.bucket) {
      return { message: "null value in column \"page\" of relation \"workbook_lines\" violates not-null constraint" };
    }
    if (!LINE_BUCKETS.has(String(row.bucket))) return { message: "new row for relation \"workbook_lines\" violates check constraint" };
  }
  if (table === "workbook_companies") {
    if (!row.code || !row.name || !row.kind) {
      return { message: "null value in column \"code\" of relation \"workbook_companies\" violates not-null constraint" };
    }
    if (row.kind !== "operating" && row.kind !== "real_estate") {
      return { message: "new row for relation \"workbook_companies\" violates check constraint" };
    }
  }
  return null;
}

function memoryClient(store: Store): SupabaseClient {
  const matches = (row: LooseRow, filters: Array<[string, unknown, "eq" | "is"]>) => filters.every(([key, value, op]) => {
    if (op === "is") return value === null ? row[key] == null : row[key] === value;
    return String(row[key] ?? "") === String(value ?? "");
  });
  return {
    from(table: string) {
      const filters: Array<[string, unknown, "eq" | "is"]> = [];
      let inserted: LooseRow[] | null = null;
      let pendingUpdate: LooseRow | null = null;
      let pendingUpsert: LooseRow | null = null;
      let orderKey = "";
      const chain: Record<string, unknown> = {};
      const runSelect = () => {
        if (store.missing?.has(table)) return { data: null, error: missingTable(table) };
        if (!store.tables[table]) store.tables[table] = [];
        const source = inserted ?? store.tables[table] ?? [];
        const rows = source.filter((row) => matches(row, filters));
        if (orderKey) rows.sort((left, right) => String(left[orderKey] ?? "").localeCompare(String(right[orderKey] ?? "")));
        return { data: rows, error: null };
      };
      const cap = (rows: LooseRow[], from = 0, to = rows.length - 1) => rows.slice(from, to + 1).slice(0, MAX_ROWS);
      chain.select = () => chain;
      chain.eq = (key: string, value: unknown) => { filters.push([key, value, "eq"]); return chain; };
      chain.is = (key: string, value: unknown) => { filters.push([key, value, "is"]); return chain; };
      chain.order = (key: string) => { orderKey = key; return chain; };
      chain.limit = (count?: number) => {
        const result = runSelect();
        if (Array.isArray(result.data)) result.data = cap(result.data, 0, typeof count === "number" ? count - 1 : result.data.length - 1);
        return Promise.resolve(result);
      };
      chain.range = (from: number, to: number) => {
        const result = runSelect();
        if (Array.isArray(result.data)) result.data = cap(result.data, from, to);
        return Promise.resolve(result);
      };
      chain.insert = (value: LooseRow | LooseRow[]) => {
        const rows = Array.isArray(value) ? value : [value];
        const preview = rows[0] ?? {};
        const invalid = rows.map((row) => schemaError(table, row)).find(Boolean) ?? null;
        if (store.missing?.has(table) || invalid || store.failInsert?.(table, preview)) {
          const error = store.missing?.has(table) ? missingTable(table) : invalid ?? { message: "insert failed" };
          const failed = {
            select: () => failed,
            limit: () => Promise.resolve({ data: null, error }),
            then: (resolve: (value: unknown) => void) => resolve({ data: null, error }),
          };
          return failed;
        }
        const saved = rows.map((row, index) => ({
          id: row.id ?? `${table}-${(store.tables[table] ?? []).length + index + 1}`,
          ...row,
        }));
        store.tables[table] = [...(store.tables[table] ?? []), ...saved];
        inserted = saved;
        return chain;
      };
      chain.delete = () => {
        const denied = {
          eq: () => denied,
          in: () => denied,
          then: (resolve: (value: unknown) => void) => resolve({ data: null, error: { message: "permission denied for table workbook_lines" } }),
        };
        return denied;
      };
      chain.in = () => chain;
      chain.update = (patch: LooseRow) => {
        pendingUpdate = patch;
        return chain;
      };
      chain.upsert = (value: LooseRow) => {
        pendingUpsert = value;
        return chain;
      };
      chain.then = (resolve: (value: unknown) => void) => {
        if (pendingUpsert) {
          const key = table === "workbook_locks" ? "deal_id" : "id";
          const rows = store.tables[table] ?? [];
          const index = rows.findIndex((row) => String(row[key] ?? "") === String(pendingUpsert?.[key] ?? ""));
          const saved = { ...(index >= 0 ? rows[index] : {}), ...pendingUpsert };
          store.tables[table] = index >= 0 ? rows.map((row, rowIndex) => (rowIndex === index ? saved : row)) : [...rows, saved];
          resolve({ data: [saved], error: null });
          return;
        }
        if (pendingUpdate) {
          if (store.failUpdate?.(table, pendingUpdate)) {
            resolve({ data: null, error: { message: "update failed" } });
            return;
          }
          const allowed = table === "workbook_lines" ? LINE_COLUMNS : table === "workbook_companies" ? COMPANY_COLUMNS : null;
          const unknown = allowed ? Object.keys(pendingUpdate).find((key) => !allowed.has(key)) : undefined;
          if (unknown) {
            resolve({ data: null, error: { message: `column "${unknown}" of relation "${table}" does not exist` } });
            return;
          }
          const updated: LooseRow[] = [];
          store.tables[table] = (store.tables[table] ?? []).map((row) => {
            if (!matches(row, filters)) return row;
            const next = { ...row, ...pendingUpdate };
            updated.push(next);
            return next;
          });
          resolve({ data: updated, error: null });
          return;
        }
        resolve(inserted ? { data: inserted, error: null } : runSelect());
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

function savedWorkbook() {
  return {
    ...emptyWorkbook("deal-1"),
    periods: [{ id: "fy24", label: "FY2024", kind: "historical" as const, sortOrder: 0 }],
    cells: { income: { revenue: { fy24: 500 }, cogs: { fy24: 200 } } },
    updatedAt: "2026-12-26T12:00:00.000Z",
  };
}

function webLine(partial: LooseRow): LooseRow {
  return {
    workspace_id: "ws-1",
    deal_id: "deal-1",
    company_id: "co-1",
    period: "FY2024",
    amount_cents: 0,
    text_value: null,
    status: null,
    source_label: "",
    source_line: "",
    highlight: "",
    source_text: "",
    sign: 1,
    editable: true,
    position: 0,
    ...partial,
  };
}

describe("v0.16.29 shared workbook save", () => {
  it("saves an exact web line, writes audit, and leaves other pages unchanged", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-interest-debt", page: "debt", line_key: "interest", label: "Interest", bucket: "debt", amount_cents: 220000 }),
          webLine({ id: "line-month", page: "monthly", line_key: "Jan", label: "Jan", bucket: "monthly", amount_cents: 250000 }),
          webLine({ id: "line-loan", company_id: null, page: "loan", line_key: "request", label: "Requested amount", bucket: "loan", amount_cents: 120000000 }),
          webLine({ id: "line-assume", company_id: null, page: "assumptions", line_key: "sde_multiple", label: "SDE multiple", bucket: "assumption", amount_cents: null, text_value: "2.4 to 3.1" }),
          webLine({ id: "line-re", page: "real-estate", line_key: "normalized_cash_flow", label: "Normalized cash flow", bucket: "display", amount_cents: 17700000 }),
          webLine({ id: "line-rejected", page: "addbacks", line_key: "officers", label: "Officer compensation", bucket: "addback", amount_cents: 1800000, status: "rejected" }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loadedBefore = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      lineBaselines: loadedBefore?.lineBaselines,
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(saved.syncPending).toBe(false);
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-rev")?.amount_cents).toBe(50000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-interest-debt")?.amount_cents).toBe(220000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-month")?.amount_cents).toBe(250000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-loan")?.amount_cents).toBe(120000000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-assume")?.text_value).toBe("2.4 to 3.1");
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-re")?.amount_cents).toBe(17700000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-rejected")?.amount_cents).toBe(1800000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-rejected")?.status).toBe("rejected");
    expect(store.tables.workbook_audit).toHaveLength(1);
    expect(store.tables.workbook_audit?.[0]?.action).toBe("edited");
    expect(store.tables.workbook_audit?.[0]?.page).toBe("sde");
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(500);
  });

  it("keeps the web workbook unchanged when it is locked", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: true }],
        workbook_audit: [],
      },
    };
    await expect(saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook()))
      .rejects.toThrow(/locked/);
    expect(store.tables.workbook_lines?.[0]?.amount_cents).toBe(10000);
    expect(store.tables.workbook_audit).toHaveLength(0);
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(100);
  });

  it("keeps a newer web edit and reports the conflict", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    store.tables.workbook_lines![0]!.amount_cents = 25000;
    const blocked = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      lineBaselines: loaded?.lineBaselines,
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(blocked.syncConflict).toBe(true);
    expect(blocked.sharedWorkbookSynced).toBe(false);
    expect(blocked.syncMessage).toMatch(/newer web edit was kept/);
    expect(blocked.lineBaselines?.["line-rev"]).toBe(10000);
    expect(store.tables.workbook_lines?.[0]?.amount_cents).toBe(25000);
    expect(store.tables.workbook_audit).toHaveLength(0);
  });

  it("creates the shared workbook on the first import of a new engagement", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [],
        workbook_lines: [],
        workbook_locks: [],
        workbook_audit: [],
      },
    };
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook(), "Example Advisor", {
      companyName: "Example operating company",
    });
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(store.tables.workbook_companies).toHaveLength(1);
    expect(store.tables.workbook_companies?.[0]?.code).toBe("MAIN");
    expect(store.tables.workbook_locks?.[0]?.locked).toBe(false);
    expect(store.tables.workbook_lines?.some((row) => row.line_key === "revenue" && row.amount_cents === 50000)).toBe(true);
  });

  it("does not unlock a workbook that was deliberately locked", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [],
        workbook_lines: [],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: true }],
        workbook_audit: [],
      },
    };
    await expect(saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook()))
      .rejects.toThrow(/locked/);
    expect(store.tables.workbook_companies).toHaveLength(0);
    expect(store.tables.workbook_locks?.[0]?.locked).toBe(true);
  });

  it("keeps per-company web figures when more than one operating company exists", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [
          { id: "co-a", workspace_id: "ws-1", deal_id: "deal-1", code: "AAA", name: "Example operating A", kind: "operating", included: true },
          { id: "co-b", workspace_id: "ws-1", deal_id: "deal-1", code: "BBB", name: "Example operating B", kind: "operating", included: true },
        ],
        workbook_lines: [
          webLine({ id: "line-a", company_id: "co-a", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-b", company_id: "co-b", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 20000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(300);
    const blocked = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      lineBaselines: loaded?.lineBaselines,
    });
    expect(blocked.sharedWorkbookSynced).toBe(false);
    expect(blocked.syncMessage).toMatch(/combined figure across companies/);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-a")?.amount_cents).toBe(10000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-b")?.amount_cents).toBe(20000);
  });

  it("saves a note on a multi-company workbook without rewriting company totals", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [
          { id: "co-a", workspace_id: "ws-1", deal_id: "deal-1", code: "AAA", name: "Example operating A", kind: "operating", included: true },
          { id: "co-b", workspace_id: "ws-1", deal_id: "deal-1", code: "BBB", name: "Example operating B", kind: "operating", included: true },
        ],
        workbook_lines: [
          webLine({ id: "line-a", company_id: "co-a", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-b", company_id: "co-b", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 20000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      periods: loaded?.periods ?? [],
      cells: loaded?.cells ?? {},
      addBacks: loaded?.addBacks ?? [],
      assumptions: loaded?.assumptions ?? emptyWorkbook("deal-1").assumptions,
      advisorNote: "Need the consolidating schedule",
      lineBaselines: loaded?.lineBaselines,
      textBaselines: loaded?.textBaselines,
      syncPending: false,
    });
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(saved.advisorNote).toBe("Need the consolidating schedule");
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-a")?.amount_cents).toBe(10000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-b")?.amount_cents).toBe(20000);
  });

  it("keeps a web figure when the desk copy has no baseline for that line", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const blocked = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(blocked.syncConflict).toBe(true);
    expect(blocked.syncMessage).toMatch(/newer web edit was kept/);
    expect(store.tables.workbook_lines?.[0]?.amount_cents).toBe(10000);
  });

  it("writes a matched import onto one company and asks when the company is ambiguous", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [
          { id: "co-a", workspace_id: "ws-1", deal_id: "deal-1", code: "AAA", name: "Example operating A", kind: "operating", included: true },
          { id: "co-b", workspace_id: "ws-1", deal_id: "deal-1", code: "BBB", name: "Example operating B", kind: "operating", included: true },
        ],
        workbook_lines: [
          webLine({ id: "line-a", company_id: "co-a", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-b", company_id: "co-b", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 20000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    const matched = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      periods: loaded?.periods ?? [],
      cells: { ...(loaded?.cells ?? {}), balance: { cash: { FY2024: 90 } } },
      assumptions: loaded?.assumptions ?? emptyWorkbook("deal-1").assumptions,
      lineBaselines: loaded?.lineBaselines,
      textBaselines: loaded?.textBaselines,
      importSourceName: "Example operating B cash.pdf",
      syncPending: false,
    });
    expect(matched.sharedWorkbookSynced).toBe(true);
    expect(store.tables.workbook_lines?.some((row) => row.company_id === "co-b" && row.line_key === "cash" && row.amount_cents === 9000 && row.page === "balance" && row.bucket === "display")).toBe(true);
    expect(store.tables.workbook_lines?.some((row) => row.company_id === "co-a" && row.line_key === "cash")).toBe(false);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-a")?.amount_cents).toBe(10000);
    expect(store.tables.workbook_lines?.find((row) => row.id === "line-b")?.amount_cents).toBe(20000);

    const ambiguous = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      periods: loaded?.periods ?? [],
      cells: { ...(loaded?.cells ?? {}), cashflow: { cfo: { FY2024: 40 } } },
      assumptions: loaded?.assumptions ?? emptyWorkbook("deal-1").assumptions,
      lineBaselines: loaded?.lineBaselines,
      importSourceName: "statements.pdf",
      syncPending: false,
    });
    expect(ambiguous.needsCompanyChoice).toBe(true);
    expect(ambiguous.sharedWorkbookSynced).toBe(false);
    expect(store.tables.workbook_lines?.some((row) => row.line_key === "cfo")).toBe(false);

    const chosen = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...ambiguous,
      cells: { ...(loaded?.cells ?? {}), cashflow: { cfo: { FY2024: 40 } } },
      importCompanyId: "co-a",
      syncPending: false,
    }, "Example Advisor", { companyId: "co-a" });
    expect(chosen.sharedWorkbookSynced).toBe(true);
    expect(store.tables.workbook_lines?.some((row) => row.company_id === "co-a" && row.line_key === "cfo" && row.amount_cents === 4000 && row.page === "cashflow")).toBe(true);
    expect(store.tables.workbook_lines?.some((row) => row.company_id === "co-b" && row.line_key === "cfo")).toBe(false);
  });

  it("clears an imported advisor note on undo without deleting the row", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      advisorNote: "Confirm the add-back.",
      assumptions: { annualDebtService: 48, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
    });
    const note = store.tables.workbook_lines?.find((row) => row.line_key === "advisor_note");
    expect(note?.text_value).toBe("Confirm the add-back.");
    const undone = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      advisorNote: "",
      assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      lineBaselines: saved.lineBaselines,
      textBaselines: saved.textBaselines,
      syncPending: false,
    }, "Example Advisor", { clearLineIds: Object.keys(saved.lineBaselines ?? {}) });
    expect(undone.sharedWorkbookSynced).toBe(true);
    expect(store.tables.workbook_lines?.some((row) => row.line_key === "advisor_note")).toBe(true);
    expect(store.tables.workbook_lines?.find((row) => row.line_key === "advisor_note")?.text_value ?? "").toBe("");
    expect(store.tables.workbook_lines?.find((row) => row.line_key === "revenue")?.amount_cents ?? null).toBe(null);
    expect(store.tables.workbook_lines?.find((row) => row.line_key === "annual_debt_service")?.amount_cents ?? null).toBe(null);
  });

  it("keeps a newer annual debt service amount and does not refresh away a later conflict", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-ads", company_id: null, page: "assumptions", line_key: "annual_debt_service", label: "Annual debt service", bucket: "assumption", amount_cents: 4800, text_value: null, period: "" }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    store.tables.workbook_lines![0]!.amount_cents = 25000;
    store.tables.workbook_lines![1]!.amount_cents = 6000;
    const blocked = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      assumptions: { annualDebtService: 48, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      lineBaselines: loaded?.lineBaselines,
      textBaselines: loaded?.textBaselines,
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(blocked.syncConflict).toBe(true);
    expect(blocked.syncMessage).toMatch(/Revenue/);
    expect(blocked.syncMessage).toMatch(/Annual debt service/);
    expect(store.tables.workbook_lines?.[0]?.amount_cents).toBe(25000);
    expect(store.tables.workbook_lines?.[1]?.amount_cents).toBe(6000);
    expect(store.tables.workbook_audit).toHaveLength(0);
    const again = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...blocked,
      assumptions: { annualDebtService: 48, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(again.syncConflict).toBe(true);
    expect(store.tables.workbook_lines?.[0]?.amount_cents).toBe(25000);
    expect(store.tables.workbook_lines?.[1]?.amount_cents).toBe(6000);
  });

  it("stops before writing when a known problem is found, and writes a missing audit row on retry", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [
          { id: "co-a", workspace_id: "ws-1", deal_id: "deal-1", code: "AAA", name: "Example operating A", kind: "operating", included: true },
          { id: "co-b", workspace_id: "ws-1", deal_id: "deal-1", code: "BBB", name: "Example operating B", kind: "operating", included: true },
        ],
        workbook_lines: [
          webLine({ id: "line-a", company_id: "co-a", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
          webLine({ id: "line-b", company_id: "co-b", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 20000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    const blocked = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      periods: loaded?.periods ?? [],
      cells: loaded?.cells ?? {},
      assumptions: loaded?.assumptions ?? emptyWorkbook("deal-1").assumptions,
      advisorNote: "Need the consolidating schedule",
      lineBaselines: loaded?.lineBaselines,
      importSourceName: "statements.pdf",
      syncPending: false,
    });
    expect(blocked.sharedWorkbookSynced).toBe(true);
    store.tables.workbook_lines = [
      ...(store.tables.workbook_lines ?? []),
    ];
    const before = store.tables.workbook_lines?.length ?? 0;
    const needsCompany = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...blocked,
      cells: { ...(blocked.cells ?? {}), balance: { cash: { FY2024: 15 } } },
      advisorNote: "Need the consolidating schedule",
      importSourceName: "statements.pdf",
      syncPending: false,
    });
    expect(needsCompany.needsCompanyChoice).toBe(true);
    expect(store.tables.workbook_lines).toHaveLength(before);
    expect(store.tables.workbook_lines?.some((row) => row.line_key === "cash")).toBe(false);

    const single: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [
          webLine({ id: "line-rev", page: "sde", line_key: "revenue", label: "Revenue", bucket: "revenue", amount_cents: 10000 }),
        ],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
      failInsert: (table) => table === "workbook_audit",
    };
    const beforeSave = await loadFinancialWorkbook(memoryClient(single), {}, "ws-1", "deal-1");
    const partial = await saveFinancialWorkbook(memoryClient(single), {}, "ws-1", "deal-1", "user-1", {
      ...savedWorkbook(),
      lineBaselines: beforeSave?.lineBaselines,
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(partial.sharedWorkbookSynced).toBe(false);
    expect(partial.syncMessage).toMatch(/audit row was not written/);
    expect(single.tables.workbook_lines?.[0]?.amount_cents).toBe(50000);
    expect(single.tables.workbook_audit).toHaveLength(0);
    single.failInsert = undefined;
    const retried = await saveFinancialWorkbook(memoryClient(single), {}, "ws-1", "deal-1", "user-1", {
      ...partial,
      lineBaselines: beforeSave?.lineBaselines,
      cells: { income: { revenue: { fy24: 500 } } },
    });
    expect(retried.sharedWorkbookSynced).toBe(true);
    expect(single.tables.workbook_audit?.some((row) => row.field_label === "Revenue")).toBe(true);
  });

  it("lists scheduled interest and total debt service without adding the total twice", async () => {
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
          included: true,
        }],
        workbook_lines: [],
        workbook_locks: [{ deal_id: "deal-1", workspace_id: "ws-1", locked: false }],
        workbook_audit: [],
      },
    };
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", {
      ...emptyWorkbook("deal-1"),
      periods: [{ id: "fy24", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { debt: { principal: { fy24: 40 }, interest: { fy24: 8 }, total_debt_service: { fy24: 48 } } },
      syncPending: false,
    });
    expect(saved.sharedWorkbookSynced).toBe(true);
    const principal = store.tables.workbook_lines?.find((row) => row.line_key === "principal");
    const interest = store.tables.workbook_lines?.find((row) => row.line_key === "interest");
    const total = store.tables.workbook_lines?.find((row) => row.line_key === "total_debt_service");
    expect(principal?.bucket).toBe("debt");
    expect(interest?.bucket).toBe("debt");
    expect(interest?.amount_cents).toBe(800);
    expect(total?.bucket).toBe("debt");
    expect(total?.amount_cents ?? null).toBe(null);
    expect(total?.text_value).toBe("48");
    expect(total?.source_label).toBe("48");
    expect(total?.highlight).toBe("48");
    const debtTotal = (store.tables.workbook_lines ?? [])
      .filter((row) => row.bucket === "debt")
      .reduce((sum, row) => sum + (typeof row.amount_cents === "number" ? row.amount_cents : 0), 0);
    expect(debtTotal).toBe(4800);
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.debt?.interest?.FY2024).toBe(8);
    expect(loaded?.cells.debt?.total_debt_service?.FY2024).toBe(48);
  });

  it("reads every line when the table has more than 1000 rows", async () => {
    const lines = Array.from({ length: 1001 }, (_, index) => webLine({
      id: `line-${String(index).padStart(4, "0")}`,
      page: "summary",
      line_key: `display_${index}`,
      label: `Display ${index}`,
      bucket: "display",
      amount_cents: index,
    }));
    lines[1000] = webLine({
      id: "line-1000",
      page: "sde",
      line_key: "revenue",
      label: "Revenue",
      bucket: "revenue",
      amount_cents: 10000,
    });
    const store: Store = {
      tables: {
        workbook_companies: [{
          id: "co-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          code: "MAIN",
          name: "Operating company",
          kind: "operating",
        }],
        workbook_lines: lines,
      },
    };
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(100);
    expect(store.tables.workbook_lines).toHaveLength(1001);
  });
});

describe("v0.16.28 Halo unread financial documents", () => {
  it("routes a genuine appraisal as non-financial and an unread P&L to review", () => {
    const appraisal = classifyImportedDocument({
      sourceName: "Example Appraisal Review.pdf",
      rawText: "Appraisal Review. Market value 8400000. Address Example Street.",
      rows: [{ rowIndex: 1, label: "Market value", values: [8400000] }],
      periodLabels: [],
    });
    expect(appraisal.kind).toBe("non-financial");
    expect(routeHaloImport({ classifiedKind: appraisal.kind, documentKind: "non-financial", rowCount: 0 }).route).toBe("non-financial");

    const pnl = classifyImportedDocument({
      sourceName: "Example_PL_2024.pdf",
      rawText: "Income statement FY2024 Revenue 500 COGS 200",
      rows: [{ rowIndex: 1, label: "Revenue", values: [500] }],
      periodLabels: ["FY2024"],
    });
    expect(pnl.kind).toBe("financial");
    expect(routeHaloImport({ classifiedKind: pnl.kind, documentKind: "financial", rowCount: 0 }).route).toBe("needs-review");
    expect(routeHaloImport({ classifiedKind: "unknown", rowCount: 0 }).route).toBe("needs-review");
    expect(routeHaloImport({ classifiedKind: "unknown", documentKind: "non-financial", rowCount: 0 }).route).toBe("non-financial");
  });

  it("flags an unread financial statement for workbook review instead of filing it as non-financial", async () => {
    const apply = vi.fn();
    const fileImportedDocument = vi.fn();
    const notices: string[] = [];
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: emptyBundle() }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookImportLocalFiles: async () => ({
          ok: true,
          data: [{
            sourceName: "Example_PL_2024.pdf",
            sourceKind: "pdf",
            periodLabels: ["FY2024"],
            rows: [{ rowIndex: 1, label: "Revenue", values: [500] }],
            mappings: [],
            rawText: "Income statement FY2024 Revenue 500",
            sourcePath: "C:\\Elevation HFC\\Deals\\Example_PL_2024.pdf",
          }],
        }),
        fileImportedDocument,
        haloRun: async () => ({
          ok: true,
          text: "```halo-spread\n" + JSON.stringify({
            rows: [],
            skipped: [],
            documentKind: "financial",
            summary: "The statement could not be mapped.",
          }) + "\n```",
          provider: "Codex",
          skillId: "financial-extraction",
          draftOnlyEmail: false,
          brainLabel: "Codex",
        }),
        workbookApplyHaloSpread: apply,
        saveDocumentReview: async (_engagementId, review) => ({ ok: true, data: review }),
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={(message) => notices.push(message)}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    const importBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from C:\\");
    await act(async () => { importBtn?.click(); await new Promise((resolve) => setTimeout(resolve, 40)); });
    expect(apply).not.toHaveBeenCalled();
    expect(fileImportedDocument).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Halo could not map figures from this financial statement");
    expect(document.body.textContent).toContain("Import preview · Example_PL_2024.pdf");
    expect(document.body.textContent).not.toContain("Halo summarized Example_PL_2024.pdf");
    expect(notices.some((message) => /could not map/i.test(message))).toBe(true);
  });
});

describe("v0.16.28 workbook Drive folder import", () => {
  it("sends every synced-folder file through Halo", async () => {
    const haloRun = vi.fn(async (_engagementId: string, request: { importPreview?: { sourceName?: string } }) => {
      const name = request.importPreview?.sourceName ?? "";
      if (/appraisal/i.test(name)) {
        return {
          ok: true as const,
          text: "```halo-spread\n" + JSON.stringify({
            rows: [],
            documentKind: "non-financial",
            documentType: "Appraisal",
            summary: "Example commercial appraisal for 100 Example Street.",
            facts: [{ label: "Property", value: "100 Example Street" }],
            issues: [{ label: "Missing environmental report", detail: "Confirm the missing attachment." }],
          }) + "\n```",
          provider: "Codex",
          skillId: "financial-extraction" as const,
          draftOnlyEmail: false,
          brainLabel: "Codex",
        };
      }
      return {
        ok: true as const,
        text: "```halo-spread\n" + JSON.stringify({
          rows: [{ statement: "income", lineKey: "revenue", label: "Revenue", period: "FY2024", value: 100, confidence: "high" }],
          skipped: [],
          documentKind: "financial",
        }) + "\n```",
        provider: "Codex",
        skillId: "financial-extraction" as const,
        draftOnlyEmail: false,
        brainLabel: "Codex",
      };
    });
    const apply = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        bundle: emptyBundle(),
        summary: {
          countsByStatement: { income: 1 },
          periods: ["FY2024"],
          flagged: [],
          skipped: [],
          brain: "Codex",
          appliedCount: 1,
        },
      },
    });
    const workbookImportFromGdrive = vi.fn();
    const workbookImportGdriveFolderFiles = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        {
          sourceName: "Example Appraisal Review.pdf",
          sourceKind: "pdf",
          periodLabels: [],
          rows: [],
          mappings: [],
          rawText: "Appraisal Review. Property 100 Example Street.",
          sourcePath: "G:\\Elevation Drive\\Example Appraisal Review.pdf",
        },
        {
          sourceName: "Example_PL_2024.pdf",
          sourceKind: "pdf",
          periodLabels: ["FY2024"],
          rows: [{ rowIndex: 1, label: "Revenue", values: [100] }],
          mappings: [],
          rawText: "Income statement FY2024 Revenue 100",
          sourcePath: "G:\\Elevation Drive\\Example_PL_2024.pdf",
        },
      ],
    });
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: emptyBundle() }),
        cimLoad: async () => ({ ok: true, data: [] }),
        gdriveStatus: async () => ({
          connected: true,
          detail: "Folder connected",
          driveFolder: { path: "G:\\Elevation Drive", connected: true, reason: "" },
        }),
        workbookImportFromGdrive,
        workbookImportGdriveFolderFiles,
        fileImportedDocument: async () => ({
          ok: true,
          data: {
            id: "doc-appraisal",
            name: "Example Appraisal Review.pdf",
            folder: "Appraisals",
            mimeType: "application/pdf",
            byteSize: 12,
            version: 1,
            createdAt: "2026-12-26T12:00:00.000Z",
            storagePath: "demo/appraisal.pdf",
          },
        }),
        haloRun,
        workbookApplyHaloSpread: apply,
        saveDocumentReview: async (_engagementId, review) => ({ ok: true, data: review }),
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    const driveBtn = [...document.querySelectorAll("button")].find((button) => button.textContent === "Import from Elevation Google Drive");
    await act(async () => { driveBtn?.click(); await new Promise((resolve) => setTimeout(resolve, 80)); });
    expect(workbookImportGdriveFolderFiles).toHaveBeenCalledWith("deal-1");
    expect(workbookImportFromGdrive).not.toHaveBeenCalled();
    expect(haloRun).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Example Appraisal Review.pdf");
    expect(document.body.textContent).toContain("100 Example Street");
    expect(document.body.textContent).toContain("Halo populated 1 cell");
  });

  it("shows unlock and conflict controls with the shared workbook status", async () => {
    const conflictBundle = {
      ...emptyBundle(),
      workbook: {
        ...emptyBundle().workbook,
        locked: true,
        syncPending: true,
        syncConflict: true,
        sharedWorkbookSynced: false,
        syncMessage: "Saved on this desk. Revenue for FY2024 changed on the web workbook, so the newer web edit was kept.",
        cells: { income: { revenue: { p1: 500 }, net_income: { p1: 80 } } },
      },
    };
    const unlock = vi.fn(async () => ({
      ok: true as const,
      data: {
        ...conflictBundle,
        workbook: { ...conflictBundle.workbook, locked: false },
      },
    }));
    const keep = vi.fn(async () => ({ ok: true as const, data: conflictBundle }));
    const useWeb = vi.fn(async () => ({ ok: true as const, data: conflictBundle }));
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: conflictBundle }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookSetLock: unlock,
        workbookKeepDeskFigures: keep,
        workbookUseWebFigures: useWeb,
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Shared workbook is locked.");
    expect(document.body.textContent).toContain("newer web edit was kept");
    expect(document.body.textContent).toContain("Net income");
    const button = (label: string) => [...document.querySelectorAll("button")].find((row) => row.textContent === label);
    expect(button("Unlock workbook")).toBeTruthy();
    expect(button("Keep desk figures")).toBeTruthy();
    expect(button("Keep desk figures")?.disabled).toBe(true);
    expect(document.body.textContent).toContain("Unlock the workbook before keeping desk figures.");
    expect(button("Use web figures")).toBeTruthy();
    await act(async () => { button("Keep desk figures")?.click(); await Promise.resolve(); });
    expect(keep).not.toHaveBeenCalled();
    await act(async () => { button("Unlock workbook")?.click(); await Promise.resolve(); });
    expect(unlock).toHaveBeenCalledWith("deal-1", false);
    expect(button("Keep desk figures")?.disabled).toBe(false);
    await act(async () => { button("Keep desk figures")?.click(); await Promise.resolve(); });
    expect(keep).toHaveBeenCalledWith("deal-1");
    await act(async () => { button("Use web figures")?.click(); await Promise.resolve(); });
    expect(useWeb).toHaveBeenCalledWith("deal-1");
  });

  it("asks which company should receive an ambiguous multi-company import", async () => {
    const choiceBundle = {
      ...emptyBundle(),
      workbook: {
        ...emptyBundle().workbook,
        locked: false,
        syncPending: true,
        needsCompanyChoice: true,
        sharedWorkbookSynced: false,
        syncMessage: "Saved on this desk. Cash for FY2024 needs a company. Choose the company this document belongs to.",
        companies: [
          { id: "co-a", code: "AAA", name: "Example operating A", kind: "operating", included: true },
          { id: "co-b", code: "BBB", name: "Example operating B", kind: "operating", included: true },
        ],
      },
    };
    const choose = vi.fn(async () => ({ ok: true as const, data: { ...choiceBundle, workbook: { ...choiceBundle.workbook, needsCompanyChoice: false, syncPending: false } } }));
    window.hermesDesk = {
      elevation: elevationDeskStub({
        workbookLoad: async () => ({ ok: true, data: choiceBundle }),
        cimLoad: async () => ({ ok: true, data: [] }),
        workbookChooseImportCompany: choose,
      }),
      openSettings: async () => undefined,
    } as never;
    await mount(
      <ElevationWorkbookCim
        detail={detail}
        config={{ supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "anon", localWorkingFolder: "C:\\Elevation HFC\\Deals", haloEngine: "default" }}
        onNotice={() => undefined}
        onOpenSettings={() => undefined}
      />,
    );
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain("Choose the company this document belongs to.");
    const company = [...document.querySelectorAll("button")].find((row) => row.textContent === "Example operating B");
    await act(async () => { company?.click(); await Promise.resolve(); });
    expect(choose).toHaveBeenCalledWith("deal-1", "co-b");
  });
});
