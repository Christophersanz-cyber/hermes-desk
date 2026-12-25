-- Additive archive support for Elevation engagements.
-- Does not drop policies, does not grant to anon, and does not replace is_elevation_full_advisor.

alter table if exists public.deals
  add column if not exists archived_at timestamptz;

comment on column public.deals.archived_at is
  'When set, the engagement is archived and hidden from the default Active list. Restore clears this column.';

create index if not exists deals_archived_at_idx on public.deals (archived_at);
