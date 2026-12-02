-- 0025: the usual breakfasts and lunchboxes, and days off (family phase h).
-- Only adds: one unique constraint on people, one table (basics) with four indexes, row-level security with four
-- policies and grants, one column on weeks (days_off), and the table in the realtime publication. Depends on 0001
-- (households, people, weeks, is_member) and 0020 (the realtime publication) only. It does not depend on 0024, so it
-- can be applied before or after it.
-- Safe to run twice: it is applied by hand on the live database, which holds data. The policies are dropped and created
-- again, so a re-run also brings an earlier copy of this file up to date.
-- basics holds one breakfast row per household (person_id null) and one lunchbox row per person (under 18 is enforced
-- by the app): the days and the picks, nothing else. Since 0009, new tables get no default grants, so the grants below
-- are the only access: signed-in members of the household may read, add, change and remove its rows, and anon gets
-- nothing. A lunchbox names a person of the same household (the composite key), and goes when the person goes.
-- weeks.days_off needs no new grant or policy: members already hold update on weeks (0001), and weeks is in the
-- realtime publication (0020).
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0025_breakfasts_lunchboxes.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not read the table or the column, so it keeps working against them.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later. The key and the foreign key briefly
-- lock people and households; the column briefly locks weeks.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0025', 'breakfasts_lunchboxes') on conflict do nothing;
-- Check with `select count(*) from public.basics;` before deploying.

set local lock_timeout = '5s';

-- The target of basics' composite key. `id` is already unique, so this refuses no row.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'people_id_household_key' and conrelid = 'public.people'::regclass) then
    alter table public.people add constraint people_id_household_key unique (id, household_id);
  end if;
end $$;

create table if not exists public.basics (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  household_id uuid not null references public.households (id) on delete cascade,
  slot text not null check (slot in ('breakfast', 'lunch')),
  person_id uuid,
  days text[] not null default '{mon,tue,wed,thu,fri}'
    check (days <@ array['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] and cardinality(days) <= 7),
  picks jsonb not null default '[]'
    check (jsonb_typeof(picks) = 'array' and octet_length(picks::text) <= 32768),
  constraint basics_slot_person check ((slot = 'breakfast' and person_id is null) or (slot = 'lunch' and person_id is not null)),
  foreign key (person_id, household_id) references public.people (id, household_id) on delete cascade
);

create unique index if not exists basics_one_breakfast on public.basics (household_id) where slot = 'breakfast';
create unique index if not exists basics_one_per_person on public.basics (person_id) where person_id is not null;
create index if not exists basics_household_id_idx on public.basics (household_id);
-- Keeps the advisors from listing an unindexed foreign key.
create index if not exists basics_person_household_idx on public.basics (person_id, household_id);

alter table public.basics enable row level security;

revoke all on public.basics from anon, authenticated;
grant select, insert, update, delete on public.basics to authenticated;

drop policy if exists basics_select on public.basics;
create policy basics_select on public.basics
  for select to authenticated using (public.is_member(household_id));

drop policy if exists basics_insert on public.basics;
create policy basics_insert on public.basics
  for insert to authenticated with check (public.is_member(household_id));

drop policy if exists basics_update on public.basics;
create policy basics_update on public.basics
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

drop policy if exists basics_delete on public.basics;
create policy basics_delete on public.basics
  for delete to authenticated using (public.is_member(household_id));

-- Days this week nobody is home for breakfast and lunch (school holiday, a trip).
alter table public.weeks add column if not exists days_off text[] not null default '{}'
  check (days_off <@ array['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] and cardinality(days_off) <= 7);

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'basics') then
    alter publication supabase_realtime add table public.basics;
  end if;
end $$;
