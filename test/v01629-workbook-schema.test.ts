import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadFinancialWorkbook, saveFinancialWorkbook, setWorkbookLock } from "../src/elevation/data-workbook";
import { emptyWorkbook } from "../src/elevation/workbook";
import type { LooseRow } from "../src/elevation/row-map";

const MIGRATIONS = process.env.ELEVATE_OS_MIGRATIONS ?? "/tmp/elevate-os/supabase/migrations";
const DB = "elevate_workbook_schema";
const WS = "11111111-1111-4111-8111-111111111111";
const DEAL = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const COMPANY = "44444444-4444-4444-8444-444444444444";
const LINE = "55555555-5555-4555-8555-555555555555";
const ENTITY = "66666666-6666-4666-8666-666666666666";

function psql(sql: string, database = DB): string {
  return execFileSync("sudo", ["-u", "postgres", "psql", "-d", database, "-v", "ON_ERROR_STOP=1", "-q", "-At", "-P", "pager=off", "-c", sql], {
    encoding: "utf8",
    env: { ...process.env, COLUMNS: "20000" },
  }).trim();
}

function quote(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function schemaReady(): boolean {
  if (!existsSync(MIGRATIONS)) return false;
  try {
    execFileSync("sudo", ["-u", "postgres", "psql", "-d", "postgres", "-At", "-c", "select 1"], { encoding: "utf8" });
    return true;
  } catch {
    return false;
  }
}

function ensureSchema(): void {
  const exists = psql(`select 1 from pg_database where datname = '${DB}'`, "postgres");
  if (exists !== "1") {
    psql(`create database ${DB}`, "postgres");
  }
  const tables = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'workbook_lines'");
  if (tables === "1") return;
  psql(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
    end $$;
    create schema if not exists auth;
    create schema if not exists storage;
    create table if not exists auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false);
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
    grant usage on schema public to anon, authenticated;
    grant usage on schema storage to anon, authenticated;
  `);
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) {
    execFileSync("sudo", ["-u", "postgres", "psql", "-d", DB, "-v", "ON_ERROR_STOP=1", "-c", "set check_function_bodies = off;", "-f", path.join(MIGRATIONS, file)], {
      encoding: "utf8",
    });
  }
}

function seedEmpty(): void {
  psql(`
    truncate workbook_audit, workbook_lines, workbook_locks, workbook_companies, deals, entities, workspace_members, workspaces restart identity cascade;
    insert into workspaces (id, name, slug) values ('${WS}', 'Example workspace', 'example');
    insert into workspace_members (workspace_id, user_id, email, display_name, role)
      values ('${WS}', '${USER}', 'advisor@example.test', 'Example Advisor', 'advisor');
    insert into entities (id, workspace_id, kind, name) values ('${ENTITY}', '${WS}', 'business', 'Example operating company');
    insert into deals (id, workspace_id, business_entity_id, contact_name, stage)
      values ('${DEAL}', '${WS}', '${ENTITY}', 'Example contact', 'Diligence');
  `);
}

function seed(locked: boolean): void {
  psql(`
    truncate workbook_audit, workbook_lines, workbook_locks, workbook_companies, deals, entities, workspace_members, workspaces restart identity cascade;
    insert into workspaces (id, name, slug) values ('${WS}', 'Example workspace', 'example');
    insert into workspace_members (workspace_id, user_id, email, display_name, role)
      values ('${WS}', '${USER}', 'advisor@example.test', 'Example Advisor', 'advisor');
    insert into entities (id, workspace_id, kind, name) values ('${ENTITY}', '${WS}', 'business', 'Example operating company');
    insert into deals (id, workspace_id, business_entity_id, contact_name, stage)
      values ('${DEAL}', '${WS}', '${ENTITY}', 'Example contact', 'Diligence');
    insert into workbook_companies (id, workspace_id, deal_id, code, name, kind, included, sample, position)
      values ('${COMPANY}', '${WS}', '${DEAL}', 'MAIN', 'Example operating company', 'operating', true, false, 0);
    insert into workbook_lines (
      id, workspace_id, deal_id, company_id, page, line_key, period, label, amount_cents, bucket, sign, editable, position, highlight
    ) values
      ('${LINE}', '${WS}', '${DEAL}', '${COMPANY}', 'sde', 'revenue', 'FY2024', 'Revenue', 10000, 'revenue', 1, true, 0, '100'),
      ('77777777-7777-4777-8777-777777777777', '${WS}', '${DEAL}', '${COMPANY}', 'monthly', 'Jan', 'FY2024', 'Jan', 250000, 'monthly', 1, false, 1, '2,500'),
      ('88888888-8888-4888-8888-888888888888', '${WS}', '${DEAL}', null, 'loan', 'request', 'FY2024', 'Requested amount', 120000000, 'loan', 1, true, 0, '1,200,000');
    insert into workbook_locks (deal_id, workspace_id, locked) values ('${DEAL}', '${WS}', ${locked ? "true" : "false"});
  `);
}

function pgClient(): SupabaseClient {
  return {
    from(table: string) {
      const filters: Array<[string, unknown, "eq" | "is"]> = [];
      let columns = "*";
      let orderKey = "";
      let pendingInsert: LooseRow[] | null = null;
      let pendingUpdate: LooseRow | null = null;
      let pendingUpsert: LooseRow | null = null;
      const where = () => filters.map(([key, value, op]) => (
        op === "is" ? `${key} is ${value === null ? "null" : quote(value)}` : `${key} = ${quote(value)}`
      )).join(" and ") || "true";
      const runSelect = (limit?: number, from?: number, to?: number) => {
        try {
          const order = orderKey ? ` order by ${orderKey} asc` : "";
          const bounds = typeof from === "number" && typeof to === "number"
            ? ` offset ${from} limit ${to - from + 1}`
            : typeof limit === "number"
              ? ` limit ${limit}`
              : "";
          const raw = psql(`select coalesce(json_agg(row_to_json(q)), '[]'::json) from (select ${columns} from ${table} where ${where()}${order}${bounds}) q`);
          return { data: JSON.parse(raw || "[]") as LooseRow[], error: null };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { data: null, error: { message } };
        }
      };
      const chain: Record<string, unknown> = {};
      chain.select = (value?: string) => {
        columns = value && value !== "*" ? value : "*";
        return chain;
      };
      chain.eq = (key: string, value: unknown) => {
        filters.push([key, value, "eq"]);
        return chain;
      };
      chain.is = (key: string, value: unknown) => {
        filters.push([key, value, "is"]);
        return chain;
      };
      chain.order = (key: string) => {
        orderKey = key;
        return chain;
      };
      const flush = (limit?: number, from?: number, to?: number) => {
        if (pendingInsert) {
          const rows = pendingInsert.map((row) => {
            const keys = Object.keys(row);
            const values = keys.map((key) => quote(row[key])).join(", ");
            const raw = psql(`insert into ${table} (${keys.join(", ")}) values (${values}) returning row_to_json(${table}.*)`);
            return JSON.parse(raw) as LooseRow;
          });
          pendingInsert = null;
          return { data: rows, error: null };
        }
        if (pendingUpsert) {
          const keys = Object.keys(pendingUpsert);
          const values = keys.map((key) => quote(pendingUpsert?.[key])).join(", ");
          const updates = keys.filter((key) => key !== "deal_id").map((key) => `${key} = excluded.${key}`).join(", ");
          const raw = psql(`insert into ${table} (${keys.join(", ")}) values (${values}) on conflict (deal_id) do update set ${updates} returning row_to_json(${table}.*)`);
          pendingUpsert = null;
          return { data: [JSON.parse(raw) as LooseRow], error: null };
        }
        if (pendingUpdate) {
          const sets = Object.entries(pendingUpdate).map(([key, value]) => `${key} = ${quote(value)}`).join(", ");
          const raw = psql(`with updated as (update ${table} set ${sets} where ${where()} returning *) select coalesce(json_agg(row_to_json(updated)), '[]'::json) from updated`);
          pendingUpdate = null;
          return { data: JSON.parse(raw || "[]") as LooseRow[], error: null };
        }
        return runSelect(limit, from, to);
      };
      chain.limit = (count?: number) => {
        try {
          return Promise.resolve(flush(count));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return Promise.resolve({ data: null, error: { message } });
        }
      };
      chain.range = (from: number, to: number) => {
        try {
          return Promise.resolve(flush(undefined, from, to));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return Promise.resolve({ data: null, error: { message } });
        }
      };
      chain.insert = (value: LooseRow | LooseRow[]) => {
        pendingInsert = Array.isArray(value) ? value : [value];
        return chain;
      };
      chain.update = (patch: LooseRow) => {
        pendingUpdate = patch;
        return chain;
      };
      chain.upsert = (value: LooseRow) => {
        pendingUpsert = value;
        return chain;
      };
      chain.then = (resolve: (value: unknown) => void) => {
        try {
          resolve(flush());
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          resolve({ data: null, error: { message } });
        }
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const ready = schemaReady();

describe.skipIf(!ready)("v0.16.29 workbook save against the Elevate-OS schema", () => {
  it("saves, reloads, and lets a web-side read see the desktop figure", async () => {
    ensureSchema();
    seed(false);
    const client = pgClient();
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(100);
    const saved = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "FY2024", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { FY2024: 500 } } },
      lineBaselines: loaded?.lineBaselines,
      syncPending: false,
    }, "Example Advisor");
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("50000");
    expect(psql(`select amount_cents from workbook_lines where page = 'monthly' and line_key = 'Jan'`)).toBe("250000");
    expect(psql(`select amount_cents from workbook_lines where page = 'loan' and line_key = 'request'`)).toBe("120000000");
    expect(psql(`select action || '|' || old_value || '|' || new_value || '|' || detail from workbook_audit where deal_id = '${DEAL}'`))
      .toBe("edited|100|500|Revenue changed from 100 to 500.");
    const reloaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    expect(reloaded?.cells.income?.revenue?.FY2024).toBe(500);
  });

  it("leaves a locked workbook unchanged", async () => {
    ensureSchema();
    seed(true);
    const client = pgClient();
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    await expect(saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "FY2024", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { FY2024: 500 } } },
      lineBaselines: loaded?.lineBaselines,
      syncPending: false,
    })).rejects.toThrow(/locked/);
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("10000");
    expect(psql(`select count(*) from workbook_audit`)).toBe("0");
  });

  it("keeps a newer web edit and reports the conflict", async () => {
    ensureSchema();
    seed(false);
    const client = pgClient();
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    psql(`update workbook_lines set amount_cents = 25000, highlight = '250' where id = '${LINE}'`);
    const blocked = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "FY2024", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { FY2024: 500 } } },
      lineBaselines: loaded?.lineBaselines,
      syncPending: false,
    });
    expect(blocked.syncConflict).toBe(true);
    expect(blocked.syncMessage).toMatch(/newer web edit was kept/);
    expect(blocked.lineBaselines?.[LINE]).toBe(10000);
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("25000");
    expect(psql(`select count(*) from workbook_audit`)).toBe("0");
  });

  it("imports a new engagement, reloads every statement, and undoes without deleting rows", async () => {
    ensureSchema();
    seedEmpty();
    const client = pgClient();
    const imported = {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "p2022", label: "2022", kind: "historical" as const, sortOrder: 0 }],
      cells: {
        income: {
          revenue: { p2022: 800 },
          net_income: { p2022: 120 },
          taxes: { p2022: 30 },
          interest: { p2022: 10 },
          depreciation: { p2022: 20 },
        },
        balance: { current_assets: { p2022: 400 }, cash: { p2022: 90 }, total_debt: { p2022: 150 } },
        cashflow: { cfo: { p2022: 110 }, capex: { p2022: 25 } },
        debt: { principal: { p2022: 40 }, interest: { p2022: 8 } },
      },
      addBacks: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", label: "Owner auto", values: { p2022: 12 } }],
      assumptions: { annualDebtService: 48, valuationMultipleLow: 3.5, valuationMultipleHigh: 5.5 },
      advisorNote: "Confirm the 2022 add-back.",
      syncPending: false,
    };
    const saved = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, imported, "Example Advisor", {
      companyName: "Example operating company",
    });
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(saved.syncPending).toBe(false);
    expect(psql("select count(*) from workbook_companies")).toBe("1");
    expect(psql("select locked from workbook_locks")).toBe("f");
    expect(psql("select amount_cents from workbook_lines where line_key = 'revenue' and period = 'FY2022'")).toBe("80000");
    expect(psql("select amount_cents from workbook_lines where line_key = 'net_income'")).toBe("12000");
    expect(psql("select amount_cents from workbook_lines where page = 'balance' and line_key = 'cash'")).toBe("9000");
    expect(psql("select amount_cents from workbook_lines where page = 'cashflow' and line_key = 'cfo'")).toBe("11000");
    expect(psql("select text_value from workbook_lines where line_key = 'advisor_note'")).toBe("Confirm the 2022 add-back.");
    expect(psql("select amount_cents from workbook_lines where line_key = 'annual_debt_service'")).toBe("4800");
    expect(psql("select text_value from workbook_lines where line_key = 'valuation_multiple_low'")).toBe("3.5");
    expect(psql("select count(*) from workbook_lines where page = 'addbacks' and label = 'Owner auto'")).toBe("1");

    const fresh = await loadFinancialWorkbook(pgClient(), {}, WS, DEAL);
    expect(fresh?.cells.income?.revenue?.FY2022).toBe(800);
    expect(fresh?.cells.income?.net_income?.FY2022).toBe(120);
    expect(fresh?.cells.balance?.cash?.FY2022).toBe(90);
    expect(fresh?.cells.cashflow?.cfo?.FY2022).toBe(110);
    expect(fresh?.cells.debt?.principal?.FY2022).toBe(40);
    expect(fresh?.advisorNote).toBe("Confirm the 2022 add-back.");
    expect(fresh?.assumptions.annualDebtService).toBe(48);
    expect(fresh?.assumptions.valuationMultipleLow).toBe(3.5);
    expect(fresh?.assumptions.valuationMultipleHigh).toBe(5.5);
    expect(fresh?.addBacks[0]?.label).toBe("Owner auto");

    const edited = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...fresh!,
      cells: {
        ...fresh!.cells,
        income: { ...fresh!.cells.income, revenue: { ...fresh!.cells.income?.revenue, FY2022: 850 } },
      },
      syncPending: false,
    }, "Example Advisor");
    expect(edited.cells.income?.revenue?.FY2022).toBe(850);
    expect(psql("select amount_cents from workbook_lines where line_key = 'revenue'")).toBe("85000");

    const createdIds = Object.keys(edited.lineBaselines ?? {});
    const undone = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      lineBaselines: edited.lineBaselines,
      textBaselines: edited.textBaselines,
      advisorNote: "",
      assumptions: { annualDebtService: null, valuationMultipleLow: 4, valuationMultipleHigh: 6 },
      syncPending: false,
    }, "Example Advisor", { clearLineIds: createdIds });
    expect(undone.sharedWorkbookSynced).toBe(true);
    expect(psql("select count(*) from workbook_lines where line_key = 'revenue'")).toBe("1");
    expect(psql("select amount_cents from workbook_lines where line_key = 'revenue'")).toBe("");
    expect(psql("select coalesce(text_value, '') from workbook_lines where line_key = 'advisor_note'")).toBe("");
    const afterUndo = await loadFinancialWorkbook(pgClient(), {}, WS, DEAL);
    expect(afterUndo?.cells.income?.revenue?.FY2022 ?? null).toBe(null);
  });

  it("saves a note on a multi-company workbook and leaves company totals unchanged", async () => {
    ensureSchema();
    seed(false);
    psql(`
      insert into workbook_companies (id, workspace_id, deal_id, code, name, kind, included, sample, position)
        values ('99999999-9999-4999-8999-999999999999', '${WS}', '${DEAL}', 'EAST', 'Example operating east', 'operating', true, false, 1);
      insert into workbook_lines (
        id, workspace_id, deal_id, company_id, page, line_key, period, label, amount_cents, bucket, sign, editable, position, highlight
      ) values (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', '${WS}', '${DEAL}', '99999999-9999-4999-8999-999999999999',
        'sde', 'revenue', 'FY2024', 'Revenue', 20000, 'revenue', 1, true, 2, '200'
      );
    `);
    const client = pgClient();
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    expect(loaded?.cells.income?.revenue?.FY2024).toBe(300);
    const saved = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...loaded!,
      advisorNote: "Need the consolidating schedule",
      syncPending: false,
    }, "Example Advisor");
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(saved.advisorNote).toBe("Need the consolidating schedule");
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("10000");
    expect(psql("select amount_cents from workbook_lines where company_id = '99999999-9999-4999-8999-999999999999' and line_key = 'revenue'")).toBe("20000");
  });

  it("unlocks a locked workbook and then saves", async () => {
    ensureSchema();
    seed(true);
    const client = pgClient();
    await setWorkbookLock(client, {}, WS, DEAL, USER, false, "Example Advisor");
    expect(psql("select locked from workbook_locks")).toBe("f");
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    const saved = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "FY2024", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { FY2024: 500 } } },
      lineBaselines: loaded?.lineBaselines,
      textBaselines: loaded?.textBaselines,
      syncPending: false,
    }, "Example Advisor");
    expect(saved.sharedWorkbookSynced).toBe(true);
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("50000");
  });

  it("does not load excluded or real-estate lines when no operating company is included", async () => {
    ensureSchema();
    seed(false);
    psql(`
      update workbook_companies set included = false where id = '${COMPANY}';
      insert into workbook_companies (id, workspace_id, deal_id, code, name, kind, included, sample, position)
        values ('99999999-9999-4999-8999-999999999999', '${WS}', '${DEAL}', 'PROP', 'Example property company', 'real_estate', true, false, 1);
      insert into workbook_lines (
        id, workspace_id, deal_id, company_id, page, line_key, period, label, amount_cents, bucket, sign, editable, position, highlight
      ) values (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac', '${WS}', '${DEAL}', '99999999-9999-4999-8999-999999999999',
        'sde', 'revenue', 'FY2024', 'Revenue', 77000, 'revenue', 1, true, 3, '770'
      );
    `);
    const loaded = await loadFinancialWorkbook(pgClient(), {}, WS, DEAL);
    expect(loaded?.cells.income?.revenue?.FY2024 ?? null).toBe(null);
  });

  it("saves a matched company import, keeps annual debt service conflicts, and lists debt service without double-counting", async () => {
    ensureSchema();
    seed(false);
    psql(`
      insert into workbook_companies (id, workspace_id, deal_id, code, name, kind, included, sample, position)
        values ('99999999-9999-4999-8999-999999999999', '${WS}', '${DEAL}', 'EAST', 'Example operating east', 'operating', true, false, 1);
      insert into workbook_lines (
        id, workspace_id, deal_id, company_id, page, line_key, period, label, amount_cents, bucket, sign, editable, position, highlight
      ) values (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', '${WS}', '${DEAL}', '99999999-9999-4999-8999-999999999999',
        'sde', 'revenue', 'FY2024', 'Revenue', 20000, 'revenue', 1, true, 2, '200'
      );
    `);
    const client = pgClient();
    const loaded = await loadFinancialWorkbook(client, {}, WS, DEAL);
    const imported = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...loaded!,
      cells: { ...loaded!.cells, balance: { cash: { FY2024: 90 } } },
      importSourceName: "Example operating east balance.pdf",
      syncPending: false,
    }, "Example Advisor");
    expect(imported.sharedWorkbookSynced).toBe(true);
    expect(psql("select amount_cents from workbook_lines where company_id = '99999999-9999-4999-8999-999999999999' and line_key = 'cash'")).toBe("9000");
    expect(psql(`select count(*) from workbook_lines where company_id = '${COMPANY}' and line_key = 'cash'`)).toBe("0");

    const ambiguous = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...imported,
      cells: { ...imported.cells, cashflow: { cfo: { FY2024: 40 } } },
      importSourceName: "statements.pdf",
      syncPending: false,
    }, "Example Advisor");
    expect(ambiguous.needsCompanyChoice).toBe(true);
    expect(psql("select count(*) from workbook_lines where line_key = 'cfo'")).toBe("0");

    const debt = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...imported,
      cells: {
        ...imported.cells,
        debt: { principal: { FY2024: 40 }, interest: { FY2024: 8 }, total_debt_service: { FY2024: 48 } },
      },
      importCompanyId: "99999999-9999-4999-8999-999999999999",
      syncPending: false,
    }, "Example Advisor", { companyId: "99999999-9999-4999-8999-999999999999" });
    expect(debt.sharedWorkbookSynced).toBe(true);
    expect(psql("select bucket from workbook_lines where line_key = 'interest'")).toBe("debt");
    expect(psql("select amount_cents from workbook_lines where line_key = 'interest'")).toBe("800");
    expect(psql("select bucket from workbook_lines where line_key = 'total_debt_service'")).toBe("debt");
    expect(psql("select coalesce(amount_cents::text, '') from workbook_lines where line_key = 'total_debt_service'")).toBe("");
    expect(psql("select text_value from workbook_lines where line_key = 'total_debt_service'")).toBe("48");
    expect(psql("select source_label from workbook_lines where line_key = 'total_debt_service'")).toBe("48");
    expect(psql("select coalesce(sum(amount_cents), 0) from workbook_lines where bucket = 'debt'")).toBe("4800");
    const reloaded = await loadFinancialWorkbook(pgClient(), {}, WS, DEAL);
    expect(reloaded?.cells.debt?.total_debt_service?.FY2024).toBe(48);

    const withAssumption = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...reloaded!,
      assumptions: { ...reloaded!.assumptions, annualDebtService: 48 },
      syncPending: false,
    }, "Example Advisor");
    expect(withAssumption.assumptions.annualDebtService).toBe(48);
    psql("update workbook_lines set amount_cents = 6000, highlight = '60' where line_key = 'annual_debt_service'");
    const conflicted = await saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...withAssumption,
      assumptions: { ...withAssumption.assumptions, annualDebtService: 48 },
      syncPending: false,
    }, "Example Advisor");
    expect(conflicted.syncConflict).toBe(true);
    expect(psql("select amount_cents from workbook_lines where line_key = 'annual_debt_service'")).toBe("6000");
  });
});
