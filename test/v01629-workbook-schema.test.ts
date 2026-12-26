import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadFinancialWorkbook, saveFinancialWorkbook } from "../src/elevation/data-workbook";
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
      const filters: Array<[string, unknown]> = [];
      let columns = "*";
      let orderKey = "";
      let pendingInsert: LooseRow[] | null = null;
      let pendingUpdate: LooseRow | null = null;
      const where = () => filters.map(([key, value]) => `${key} = ${quote(value)}`).join(" and ") || "true";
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
        filters.push([key, value]);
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
        if (pendingUpdate) {
          const sets = Object.entries(pendingUpdate).map(([key, value]) => `${key} = ${quote(value)}`).join(", ");
          psql(`update ${table} set ${sets} where ${where()}`);
          pendingUpdate = null;
          return { data: null, error: null };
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
    await expect(saveFinancialWorkbook(client, {}, WS, DEAL, USER, {
      ...emptyWorkbook(DEAL),
      periods: [{ id: "FY2024", label: "FY2024", kind: "historical", sortOrder: 0 }],
      cells: { income: { revenue: { FY2024: 500 } } },
      lineBaselines: loaded?.lineBaselines,
      syncPending: false,
    })).rejects.toThrow(/newer web edit was kept/);
    expect(psql(`select amount_cents from workbook_lines where id = '${LINE}'`)).toBe("25000");
    expect(psql(`select count(*) from workbook_audit`)).toBe("0");
  });
});
