-- My Bot cloud, additive schema. No drops, no deletes, no destructive alters.
-- RLS is on for every table. Policies use user_id = auth.uid(), or id = auth.uid() on profiles.
-- anon receives no table privileges. The worker API uses the service role inside Vercel only.
-- gen_random_uuid() is built into Postgres 13+, which Supabase uses.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  slug text not null,
  display_name text not null default '',
  title text not null default '',
  avatar_url text not null default '',
  system_prompt text not null default '',
  model text,
  needs_laptop boolean not null default false,
  pinned boolean not null default false,
  protected boolean not null default false,
  source text not null default 'cloud' check (source in ('cloud', 'laptop')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, slug)
);

create table public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_id uuid not null references public.bots (id) on delete cascade,
  title text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  chat_id uuid not null references public.chats (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system', 'tool')),
  text text not null default '',
  status text not null default 'pending' check (status in ('pending', 'streaming', 'done', 'error', 'stopped')),
  provider text,
  model text,
  tokens_in integer not null default 0 check (tokens_in >= 0),
  tokens_out integer not null default 0 check (tokens_out >= 0),
  job_id uuid,
  client_id text,
  created_at timestamptz not null default now()
);

create unique index messages_user_client_id_uidx
  on public.messages (user_id, client_id)
  where client_id is not null;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('android', 'web')),
  label text not null default '',
  last_seen_at timestamptz not null default now(),
  push_token text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.laptop_workers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default '',
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  capabilities jsonb not null default '[]'::jsonb,
  version text not null default '',
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (token_hash)
);

create table public.worker_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (code_hash)
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  worker_id uuid references public.laptop_workers (id),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'claimed', 'running', 'done', 'error', 'cancelled', 'expired')),
  result jsonb,
  claimed_at timestamptz,
  finished_at timestamptz,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  created_at timestamptz not null default now()
);

create table public.job_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  seq integer not null check (seq > 0),
  event jsonb not null,
  created_at timestamptz not null default now(),
  unique (job_id, seq)
);

create table public.usage_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  model text not null default '',
  tokens_in integer not null default 0 check (tokens_in >= 0),
  tokens_out integer not null default 0 check (tokens_out >= 0),
  est_cost_usd numeric(14, 6) not null default 0 check (est_cost_usd >= 0),
  created_at timestamptz not null default now()
);

alter table public.messages
  add constraint messages_job_id_fkey foreign key (job_id) references public.jobs (id) on delete set null;

create index chats_user_bot_idx on public.chats (user_id, bot_id, created_at);
create index messages_chat_idx on public.messages (chat_id, created_at, id);
create index devices_user_idx on public.devices (user_id, created_at);
create index laptop_workers_user_seen_idx on public.laptop_workers (user_id, last_seen_at desc);
create index jobs_claim_idx on public.jobs (user_id, created_at) where status = 'queued';
create index job_events_job_seq_idx on public.job_events (job_id, seq);
create index usage_log_user_created_idx on public.usage_log (user_id, created_at);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

create trigger bots_touch_updated_at
  before update on public.bots
  for each row execute function public.touch_updated_at();

create trigger chats_touch_updated_at
  before update on public.chats
  for each row execute function public.touch_updated_at();

-- Signup inserts the profile. Security definer is required because auth.uid() is not set yet.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'My Bot'
    ), 80)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- One statement claims the oldest queued job. Skip locked keeps two workers from taking the same row.
create or replace function public.claim_next_job(p_worker uuid, p_user uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  claimed public.jobs%rowtype;
begin
  if not exists (
    select 1 from public.laptop_workers
    where id = p_worker and user_id = p_user and revoked_at is null
  ) then
    return null;
  end if;

  update public.jobs
    set status = 'expired'
    where user_id = p_user
      and status = 'queued'
      and expires_at <= now();

  update public.jobs
    set status = 'claimed',
        worker_id = p_worker,
        claimed_at = now()
    where id = (
      select id from public.jobs
      where user_id = p_user
        and status = 'queued'
        and expires_at > now()
      order by created_at
      for update skip locked
      limit 1
    )
    returning * into claimed;

  if claimed.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', claimed.id,
    'user_id', claimed.user_id,
    'worker_id', claimed.worker_id,
    'kind', claimed.kind,
    'payload', claimed.payload,
    'status', claimed.status,
    'result', claimed.result,
    'claimed_at', claimed.claimed_at,
    'finished_at', claimed.finished_at,
    'expires_at', claimed.expires_at,
    'created_at', claimed.created_at
  );
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.claim_next_job(uuid, uuid) from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon;
grant execute on function public.touch_updated_at() to authenticated, service_role;
grant execute on function public.claim_next_job(uuid, uuid) to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.handle_new_user() to supabase_auth_admin;
  end if;
end $$;

grant usage on schema public to authenticated, service_role;
grant usage on schema auth to authenticated, service_role;
grant execute on function auth.uid() to authenticated, service_role;

do $$
declare
  t text;
  tables text[] := array[
    'profiles', 'bots', 'chats', 'messages', 'devices',
    'laptop_workers', 'worker_link_codes', 'jobs', 'job_events', 'usage_log'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.bots to authenticated;
grant select, insert, update on public.chats to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, insert, update on public.devices to authenticated;
grant select, insert, update on public.laptop_workers to authenticated;
grant select, insert, update on public.worker_link_codes to authenticated;
grant select, insert, update on public.jobs to authenticated;
grant select, insert, update on public.job_events to authenticated;
grant select on public.usage_log to authenticated;

create policy profiles_select on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_insert on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy profiles_update on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

do $$
declare
  t text;
begin
  foreach t in array array['bots', 'chats', 'messages', 'devices', 'laptop_workers', 'worker_link_codes', 'jobs', 'job_events']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = auth.uid())',
      t || '_select', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())',
      t || '_insert', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t || '_update', t
    );
  end loop;
end $$;

create policy usage_log_select on public.usage_log
  for select to authenticated using (user_id = auth.uid());
