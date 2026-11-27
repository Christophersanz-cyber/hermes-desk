import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const WORKER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const TABLES = [
  "profiles",
  "bots",
  "chats",
  "messages",
  "devices",
  "laptop_workers",
  "worker_link_codes",
  "jobs",
  "job_events",
  "usage_log",
];

function migrationSql(): string {
  return readFileSync(new URL("../supabase/migrations/20261126120000_init.sql", import.meta.url), "utf8");
}

describe("row level security", () => {
  it("keeps the migration additive and free of anon grants", () => {
    const sql = migrationSql();
    expect(sql).not.toMatch(/\bdrop\b/i);
    expect(sql).not.toMatch(/\btruncate\b/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    for (const table of TABLES) {
      expect(sql).toMatch(new RegExp(`create table public\\.${table}\\b`, "i"));
      expect(sql).toContain(`'${table}'`);
    }
    expect(sql).toContain("id = auth.uid()");
    expect(sql).toContain("user_id = auth.uid()");
    expect(sql).toContain("for update skip locked");
    expect(sql).toContain("status = 'queued'");
    for (const statement of sql.split(";")) {
      if (/^\s*grant\b/i.test(statement)) {
        expect(statement.toLowerCase()).not.toContain(" to anon");
        expect(statement.toLowerCase()).not.toContain(" to public");
      }
    }
  });

  it("lets user A read only their rows and gives anon no table privileges", async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table auth.users (
        id uuid primary key,
        email text,
        raw_user_meta_data jsonb not null default '{}'::jsonb
      );
      create or replace function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      grant usage on schema auth to authenticated, service_role;
      grant execute on function auth.uid() to authenticated, service_role;
    `);
    await db.exec(migrationSql());

    await db.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${USER_A}', 'a@example.com', '{"display_name":"Ada"}'),
        ('${USER_B}', 'b@example.com', '{"display_name":"Bea"}');
    `);

    await db.exec(`select set_config('request.jwt.claim.sub', '${USER_A}', false); set role authenticated;`);
    await db.exec(`insert into public.bots (user_id, slug, display_name) values ('${USER_A}', 'alpha', 'Alpha');`);
    await db.exec("reset role;");
    await db.exec(`
      insert into public.bots (user_id, slug, display_name) values ('${USER_B}', 'beta', 'Beta');
      insert into public.chats (user_id, bot_id, title)
        select '${USER_B}', id, 'Hidden' from public.bots where slug = 'beta';
    `);

    await db.exec(`select set_config('request.jwt.claim.sub', '${USER_A}', false); set role authenticated;`);
    const seenByA = await db.query<{ slug: string }>("select slug from public.bots order by slug");
    expect(seenByA.rows.map((row) => row.slug)).toEqual(["alpha"]);
    const hiddenChats = await db.query<{ title: string }>("select title from public.chats");
    expect(hiddenChats.rows).toEqual([]);
    const stolen = await db.query("update public.bots set display_name = 'stolen' where slug = 'beta'");
    expect(stolen.affectedRows ?? 0).toBe(0);

    await expect(db.query("delete from public.bots where slug = 'alpha'")).rejects.toThrow(/permission denied|42501/i);
    await expect(db.exec(`insert into public.usage_log (user_id, provider) values ('${USER_A}', 'claude')`)).rejects.toThrow(/permission denied|42501/i);

    await db.exec("reset role;");
    const names = await db.query<{ display_name: string }>("select display_name from public.bots where slug = 'beta'");
    expect(names.rows[0]?.display_name).toBe("Beta");
    const profiles = await db.query<{ display_name: string }>("select display_name from public.profiles order by display_name");
    expect(profiles.rows.map((row) => row.display_name)).toEqual(["Ada", "Bea"]);

    await db.exec("set role anon;");
    await expect(db.query("select * from public.bots")).rejects.toThrow(/permission denied|42501/i);
    await db.exec("reset role;");

    const anonGrants = await db.query("select privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'");
    expect(anonGrants.rows).toEqual([]);
    const unlocked = await db.query<{ relname: string }>(`
      select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = false
    `);
    expect(unlocked.rows).toEqual([]);

    await db.exec(`
      insert into public.laptop_workers (id, user_id, token_hash)
        values ('${WORKER}', '${USER_A}', repeat('ab', 32));
      insert into public.jobs (user_id, kind, payload) values
        ('${USER_A}', 'chat', '{"slug":"alpha"}'),
        ('${USER_A}', 'chat', '{"slug":"later"}');
    `);
    const first = await db.query<{ kind: string }>(`select (public.claim_next_job('${WORKER}', '${USER_A}') ->> 'kind') as kind`);
    const second = await db.query<{ kind: string }>(`select (public.claim_next_job('${WORKER}', '${USER_A}') ->> 'kind') as kind`);
    const third = await db.query<{ kind: string | null }>(`select (public.claim_next_job('${WORKER}', '${USER_A}') ->> 'kind') as kind`);
    expect(first.rows[0]?.kind).toBe("chat");
    expect(second.rows[0]?.kind).toBe("chat");
    expect(third.rows[0]?.kind ?? null).toBeNull();
    const queued = await db.query<{ count: string }>("select count(*)::text as count from public.jobs where status = 'queued'");
    expect(queued.rows[0]?.count).toBe("0");

    await db.exec(`select set_config('request.jwt.claim.sub', '${USER_A}', false); set role authenticated;`);
    await expect(db.query(`select public.claim_next_job('${WORKER}', '${USER_A}')`)).rejects.toThrow(/permission denied|42501/i);
    await db.close();
  });
});
