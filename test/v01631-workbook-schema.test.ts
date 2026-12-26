import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assignWorkbookPageFile,
  loadWorkbookPages,
  setWorkbookCompanyIncluded,
  updateWorkbookPageLine,
} from "../src/elevation/data-shared-workbook";
import { setWorkbookLock } from "../src/elevation/data-workbook";
import { rollup } from "../src/elevation/web-workbook/compute";
import { debtScheduleTotals } from "../src/elevation/web-workbook/statements";
import type { LooseRow } from "../src/elevation/row-map";

const MIGRATIONS = process.env.ELEVATE_OS_MIGRATIONS ?? "/tmp/elevate-os/supabase/migrations";
const DB = "elevate_workbook_pages_schema";
const WS = "11111111-1111-4111-8111-111111111111";
const DEAL = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const ENTITY = "66666666-6666-4666-8666-666666666666";
const NPS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ND = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const NH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const FILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const REV = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const DEBT = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";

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
    try {
      psql(`create database ${DB}`, "postgres");
    } catch (error) {
      if (psql(`select 1 from pg_database where datname = '${DB}'`, "postgres") !== "1") throw error;
    }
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

function seed(locked: boolean): void {
  psql(`
    truncate workbook_audit, workbook_files, workbook_lines, workbook_locks, workbook_companies, deals, entities, workspace_members, workspaces restart identity cascade;
    insert into workspaces (id, name, slug) values ('${WS}', 'Example workspace', 'example');
    insert into workspace_members (workspace_id, user_id, email, display_name, role)
      values ('${WS}', '${USER}', 'advisor@example.test', 'Example Advisor', 'advisor');
    insert into entities (id, workspace_id, kind, name) values ('${ENTITY}', '${WS}', 'business', 'Example operating company');
    insert into deals (id, workspace_id, business_entity_id, contact_name, stage)
      values ('${DEAL}', '${WS}', '${ENTITY}', 'Example contact', 'Diligence');
    insert into workbook_companies (id, workspace_id, deal_id, code, name, kind, included, sample, position) values
      ('${NPS}', '${WS}', '${DEAL}', 'NPS', 'Northshore Pump Services, Inc.', 'operating', true, true, 0),
      ('${ND}', '${WS}', '${DEAL}', 'ND', 'Northshore Dewatering, LLC', 'operating', true, true, 1),
      ('${NH}', '${WS}', '${DEAL}', 'NH', 'Northshore Holdings, LLC', 'real_estate', false, true, 2);
    insert into workbook_lines (id, workspace_id, deal_id, company_id, page, line_key, period, label, amount_cents, bucket, sign, editable, position, highlight, source_label) values
      ('${REV}', '${WS}', '${DEAL}', '${NPS}', 'sde', 'revenue', 'FY2025', 'Revenue', 190500000, 'revenue', 1, true, 0, '1,905,000', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', '${WS}', '${DEAL}', '${NPS}', 'sde', 'net_income', 'FY2025', 'Net income (book)', 21000000, 'ebitda', 1, true, 1, '210,000', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd2', '${WS}', '${DEAL}', '${NPS}', 'sde', 'taxes', 'FY2025', 'Income taxes', 1840000, 'ebitda', 1, false, 2, '18,400', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd3', '${WS}', '${DEAL}', '${NPS}', 'sde', 'interest', 'FY2025', 'Interest expense', 2210000, 'ebitda', 1, true, 3, '22,100', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd4', '${WS}', '${DEAL}', '${NPS}', 'sde', 'depreciation', 'FY2025', 'Depreciation', 5150000, 'ebitda', 1, true, 4, '51,500', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd5', '${WS}', '${DEAL}', '${NPS}', 'sde', 'amortization', 'FY2025', 'Amortization', 0, 'ebitda', 1, true, 5, '0', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd6', '${WS}', '${DEAL}', '${NPS}', 'sde', 'other_income', 'FY2025', 'Other income (excluded)', 750000, 'ebitda', -1, true, 6, '7,500', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd7', '${WS}', '${DEAL}', '${NPS}', 'addbacks', 'officers', 'FY2025', 'Compensation of officers', 18000000, 'addback', 1, true, 0, '180,000', 'NPS 2025 1120.pdf'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd8', '${WS}', '${DEAL}', '${NPS}', 'addbacks', 'rents', 'FY2025', 'Rents', 18000000, 'addback', 1, true, 1, '180,000', 'NPS 2025 1120.pdf'),
      ('${DEBT}', '${WS}', '${DEAL}', '${NPS}', 'debt', 'equipment', 'FY2025', 'Harbor Bank equipment loan', 18650000, 'debt', 1, true, 0, '186,500', 'Harbor Bank statement'),
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd9', '${WS}', '${DEAL}', '${NPS}', 'debt', 'revolver', 'FY2025', 'Harbor Bank line of credit', 4200000, 'debt', 1, true, 1, '42,000', 'Harbor Bank statement'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', '${WS}', '${DEAL}', '${ND}', 'sde', 'revenue', 'FY2025', 'Revenue', 70200000, 'revenue', 1, true, 0, '702,000', 'NDW 2025 1065.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', '${WS}', '${DEAL}', '${ND}', 'sde', 'net_income', 'FY2025', 'Net income (book)', 6200000, 'ebitda', 1, true, 1, '62,000', 'NDW 2025 1065.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3', '${WS}', '${DEAL}', '${ND}', 'sde', 'taxes', 'FY2025', 'Income taxes', 420000, 'ebitda', 1, false, 2, '4,200', 'NDW 2025 1065.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4', '${WS}', '${DEAL}', '${ND}', 'sde', 'interest', 'FY2025', 'Interest expense', 840000, 'ebitda', 1, true, 3, '8,400', 'NDW 2025 1065.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5', '${WS}', '${DEAL}', '${ND}', 'sde', 'depreciation', 'FY2025', 'Depreciation', 3340000, 'ebitda', 1, true, 4, '33,400', 'NDW 2025 1065.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6', '${WS}', '${DEAL}', '${NH}', 'real-estate', 'intercompany_rent', 'FY2025', 'Intercompany rent', 18000000, 'elimination', 1, true, 1, '180,000', 'Holdings 2025.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee7', '${WS}', '${DEAL}', '${NH}', 'real-estate', 're_depreciation', 'FY2025', 'Real-estate depreciation', 4400000, 'elimination', 1, true, 2, '44,000', 'Holdings 2025.pdf'),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee8', '${WS}', '${DEAL}', '${NH}', 'real-estate', 're_interest', 'FY2025', 'Real-estate interest', 2900000, 'elimination', 1, true, 3, '29,000', 'Holdings 2025.pdf');
    update workbook_lines set status = 'accepted' where line_key in ('officers', 'rents') and bucket = 'addback';
    insert into workbook_files (id, workspace_id, deal_id, company_id, name, period, note)
      values ('${FILE}', '${WS}', '${DEAL}', null, 'Sales export.xlsx', 'YTD Jan-Sep 2026', 'Officer compensation of 135,000 and meals of 9,900.');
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
        const order = orderKey ? ` order by ${orderKey} asc` : "";
        const bounds = typeof from === "number" && typeof to === "number"
          ? ` offset ${from} limit ${to - from + 1}`
          : typeof limit === "number" ? ` limit ${limit}` : "";
        const raw = psql(`select coalesce(json_agg(row_to_json(q)), '[]'::json) from (select ${columns} from ${table} where ${where()}${order}${bounds}) q`);
        return { data: JSON.parse(raw || "[]") as LooseRow[], error: null };
      };
      const chain: Record<string, unknown> = {};
      chain.select = (value?: string) => { columns = value && value !== "*" ? value : "*"; return chain; };
      chain.eq = (key: string, value: unknown) => { filters.push([key, value, "eq"]); return chain; };
      chain.is = (key: string, value: unknown) => { filters.push([key, value, "is"]); return chain; };
      chain.order = (key: string) => { orderKey = key; return chain; };
      const flush = (limit?: number, from?: number, to?: number) => {
        if (pendingInsert) {
          const rows = pendingInsert.map((row) => {
            const keys = Object.keys(row);
            const values = keys.map((key) => quote(row[key])).join(", ");
            return JSON.parse(psql(`insert into ${table} (${keys.join(", ")}) values (${values}) returning row_to_json(${table}.*)`)) as LooseRow;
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
          return Promise.resolve({ data: null, error: { message: error instanceof Error ? error.message : String(error) } });
        }
      };
      chain.range = (from: number, to: number) => {
        try {
          return Promise.resolve(flush(undefined, from, to));
        } catch (error) {
          return Promise.resolve({ data: null, error: { message: error instanceof Error ? error.message : String(error) } });
        }
      };
      chain.insert = (value: LooseRow | LooseRow[]) => { pendingInsert = Array.isArray(value) ? value : [value]; return chain; };
      chain.update = (patch: LooseRow) => { pendingUpdate = patch; return chain; };
      chain.upsert = (value: LooseRow) => { pendingUpsert = value; return chain; };
      chain.then = (resolve: (value: unknown) => void) => {
        try {
          resolve(flush());
        } catch (error) {
          resolve({ data: null, error: { message: error instanceof Error ? error.message : String(error) } });
        }
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const ready = schemaReady();

describe.skipIf(!ready)("v0.16.31 shared workbook pages against the Elevate-OS schema", () => {
  it("loads web pages, edits a figure, and leaves the same row for a web read", async () => {
    ensureSchema();
    seed(true);
    const client = pgClient();
    const loaded = await loadWorkbookPages(client, {}, WS, DEAL, "Example HVAC", "Example contact");
    expect(loaded?.companies).toHaveLength(3);
    expect(loaded?.contactName).toBe("Example contact");
    expect(loaded?.lock.locked).toBe(true);
    const totals = rollup(loaded!.companies, loaded!.lines, "FY2025");
    expect(totals.revenue).toBe(260_700_000);
    expect(totals.operatingSde).toBe(65_450_000 + (6_200_000 + 420_000 + 840_000 + 3_340_000));
    expect(debtScheduleTotals(loaded!.lines, loaded!.companies, "FY2025").loanBalances).toBe(22_850_000);

    await expect(updateWorkbookPageLine(client, {}, WS, DEAL, DEBT, { amountCents: 19_000_000 }, USER, "Example Advisor")).rejects.toThrow(/locked/);
    expect(psql(`select amount_cents from workbook_lines where id = '${DEBT}'`)).toBe("18650000");

    await setWorkbookLock(client, {}, WS, DEAL, USER, false, "Example Advisor");
    await updateWorkbookPageLine(client, {}, WS, DEAL, DEBT, { amountCents: 19_000_000 }, USER, "Example Advisor");
    expect(psql(`select amount_cents from workbook_lines where id = '${DEBT}'`)).toBe("19000000");
    expect(psql(`select action || '|' || new_value from workbook_audit where field_label = 'Harbor Bank equipment loan'`)).toContain("edited|190,000");

    await setWorkbookCompanyIncluded(client, {}, WS, DEAL, NH, true, USER, "Example Advisor");
    const included = await loadWorkbookPages(client, {}, WS, DEAL, "Example HVAC", "Example contact");
    const after = rollup(included!.companies, included!.lines, "FY2025");
    expect(after.realEstateIncluded).toBe(true);
    expect(after.globalSde).toBe(after.operatingSde - 18_000_000 + 4_400_000 + 2_900_000);

    await assignWorkbookPageFile(client, {}, WS, DEAL, FILE, NPS, USER, "Example Advisor");
    expect(psql(`select company_id from workbook_files where id = '${FILE}'`)).toBe(NPS);
    expect(psql(`select amount_cents from workbook_lines where id = '${REV}'`)).toBe("190500000");
    const webRead = await loadWorkbookPages(client, {}, WS, DEAL, "Example HVAC", "Example contact");
    expect(webRead?.lines.find((line) => line.id === DEBT)?.amountCents).toBe(19_000_000);
    expect(webRead?.files.find((file) => file.id === FILE)?.companyId).toBe(NPS);
  });
});
