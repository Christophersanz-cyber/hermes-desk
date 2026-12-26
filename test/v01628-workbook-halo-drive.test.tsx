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

type Store = {
  missing?: Set<string>;
  tables: Record<string, LooseRow[]>;
  failInsert?: (table: string, row: LooseRow) => boolean;
  uniqueLines?: boolean;
};

function memoryClient(store: Store): SupabaseClient {
  const matches = (row: LooseRow, filters: Array<[string, unknown]>) => filters.every(([key, value]) => String(row[key] ?? "") === String(value ?? ""));
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let inserted: LooseRow[] | null = null;
      let deleting = false;
      let inFilter: { key: string; values: unknown[] } | null = null;
      const chain: Record<string, unknown> = {};
      const runSelect = () => {
        if (store.missing?.has(table)) return { data: null, error: missingTable(table) };
        if (!store.tables[table]) store.tables[table] = [];
        const source = inserted ?? store.tables[table] ?? [];
        return { data: source.filter((row) => matches(row, filters)), error: null };
      };
      chain.select = () => chain;
      chain.eq = (key: string, value: unknown) => { filters.push([key, value]); return chain; };
      chain.order = () => chain;
      chain.limit = (count?: number) => {
        const result = runSelect();
        if (Array.isArray(result.data) && typeof count === "number") result.data = result.data.slice(0, count);
        return Promise.resolve(result);
      };
      chain.insert = (value: LooseRow | LooseRow[]) => {
        const rows = Array.isArray(value) ? value : [value];
        const preview = rows[0] ?? {};
        const duplicate = store.uniqueLines && table === "workbook_lines" && (store.tables[table] ?? []).some((existing) => (
          String(existing.deal_id ?? "") === String(preview.deal_id ?? "")
          && String(existing.statement_type ?? "") === String(preview.statement_type ?? "")
          && String(existing.line_key ?? "") === String(preview.line_key ?? "")
          && String(existing.period_id ?? "") === String(preview.period_id ?? "")
        ));
        if (store.missing?.has(table) || duplicate || store.failInsert?.(table, preview)) {
          const error = store.missing?.has(table)
            ? missingTable(table)
            : duplicate
              ? { message: "duplicate key value violates unique constraint", code: "23505" }
              : { message: "insert failed" };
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
      chain.delete = () => { deleting = true; return chain; };
      chain.in = (key: string, values: unknown[]) => { inFilter = { key, values }; return chain; };
      chain.update = () => chain;
      chain.then = (resolve: (value: unknown) => void) => {
        if (deleting) {
          if (store.missing?.has(table)) {
            resolve({ data: null, error: missingTable(table) });
            return;
          }
          store.tables[table] = (store.tables[table] ?? []).filter((row) => {
            if (!matches(row, filters)) return true;
            if (inFilter && !inFilter.values.map(String).includes(String(row[inFilter.key] ?? ""))) return true;
            return false;
          });
          resolve({ data: null, error: null });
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

describe("v0.16.28 workbook line save safety", () => {
  it("keeps existing line rows when the rewrite insert fails", async () => {
    const store: Store = {
      missing: new Set(["financial_workbooks", "deal_financials", "financial_statements"]),
      tables: {
        workbook_companies: [{ id: "co-1", workspace_id: "ws-1", deal_id: "deal-1" }],
        workbook_lines: [{
          id: "line-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          statement_type: "income",
          line_key: "revenue",
          period_id: "fy24",
          period_label: "FY2024",
          amount: 100,
        }],
      },
      failInsert: (table) => table === "workbook_lines",
    };
    await expect(saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook())).rejects.toThrow(/insert failed/);
    expect(store.tables.workbook_lines).toHaveLength(1);
    expect(store.tables.workbook_lines?.[0]?.amount).toBe(100);
    const loaded = await loadFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1");
    expect(loaded?.cells.income?.revenue?.fy24).toBe(100);
  });

  it("restores line rows when a unique-key rewrite fails after the clear", async () => {
    const store: Store = {
      missing: new Set(["financial_workbooks", "deal_financials", "financial_statements"]),
      uniqueLines: true,
      tables: {
        workbook_companies: [{ id: "co-1", workspace_id: "ws-1", deal_id: "deal-1" }],
        workbook_lines: [{
          id: "line-1",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          statement_type: "income",
          line_key: "revenue",
          period_id: "fy24",
          period_label: "FY2024",
          amount: 100,
        }],
      },
      failInsert: (table, row) => table === "workbook_lines" && !row.id,
    };
    await expect(saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook())).rejects.toThrow(/insert failed/);
    expect(store.tables.workbook_lines?.some((row) => row.amount === 100 && row.line_key === "revenue")).toBe(true);
  });

  it("replaces line rows after a successful save", async () => {
    const store: Store = {
      tables: {
        financial_workbooks: [],
        workbook_companies: [{ id: "co-1", workspace_id: "ws-1", deal_id: "deal-1" }],
        workbook_lines: [{
          id: "line-old",
          workspace_id: "ws-1",
          deal_id: "deal-1",
          statement_type: "income",
          line_key: "revenue",
          period_id: "fy24",
          period_label: "FY2024",
          amount: 100,
        }],
      },
    };
    const saved = await saveFinancialWorkbook(memoryClient(store), {}, "ws-1", "deal-1", "user-1", savedWorkbook());
    expect(saved.cells.income?.revenue?.fy24).toBe(500);
    expect(store.tables.workbook_lines?.map((row) => row.amount).sort()).toEqual([200, 500]);
    expect(store.tables.workbook_lines?.some((row) => row.id === "line-old")).toBe(false);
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
});
