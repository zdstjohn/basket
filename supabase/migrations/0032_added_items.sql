-- 0032: things a household adds to a week's shopping list by hand ("milk", "foil"), beside what the dinners need.
-- Only adds: one table (week_added) with two indexes, one trigger function and its trigger, row-level security with three
-- policies, grants, and the table in the realtime publication. Depends on 0001 (households, weeks (id, household_id),
-- is_member) and 0020 (the realtime publication) only. Safe to run twice: it is applied by hand on the live database,
-- which holds data. No row that exists changes.
-- Since 0009, new tables get no default grants, so the grants below are the only access: signed-in members may read, add
-- and take off their own household's things (no update: a thing is added or taken off), and anon gets nothing.
-- The 100-a-week trigger locks the week row as the signed-in member, as 0022 does.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0032_added_items.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not read the table, so it keeps working against it.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0032', 'added_items') on conflict do nothing;
-- Check with `select count(*) from public.week_added;` before deploying (0).

set local lock_timeout = '5s';

create table if not exists public.week_added (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  household_id uuid not null references public.households (id) on delete cascade,
  week_id uuid not null,
  canonical text not null check (char_length(canonical) between 1 and 80 and canonical = lower(btrim(canonical))),
  amount numeric not null default 1 check (amount > 0 and amount <= 10000),
  unit text not null default 'each' check (char_length(unit) between 1 and 20),
  role text not null default 'other' check (role in ('meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other')),
  added_by uuid references auth.users (id) on delete set null default auth.uid(),
  unique (week_id, canonical),
  foreign key (week_id, household_id) references public.weeks (id, household_id) on delete cascade
);

create index if not exists week_added_household_id_idx on public.week_added (household_id);
-- Keeps the advisors from listing an unindexed foreign key.
create index if not exists week_added_added_by_idx on public.week_added (added_by);

-- At most 100 things a week. Who added one is whoever is signed in, never a value the client sent.
create or replace function public.week_added_limit() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.added_by := auth.uid();
  perform 1 from public.weeks w where w.id = new.week_id for no key update;
  if (select count(*) from public.week_added a where a.week_id = new.week_id) >= 100 then
    raise exception 'added_full' using errcode = '23514';
  end if;
  return new;
end $$;

revoke all on function public.week_added_limit() from public, anon, authenticated;

drop trigger if exists week_added_limit on public.week_added;
create trigger week_added_limit
  before insert on public.week_added
  for each row execute function public.week_added_limit();

alter table public.week_added enable row level security;

revoke all on public.week_added from anon, authenticated;
grant select, insert, delete on public.week_added to authenticated;

drop policy if exists week_added_select on public.week_added;
create policy week_added_select on public.week_added
  for select to authenticated using (public.is_member(household_id));

drop policy if exists week_added_insert on public.week_added;
create policy week_added_insert on public.week_added
  for insert to authenticated with check (public.is_member(household_id));

drop policy if exists week_added_delete on public.week_added;
create policy week_added_delete on public.week_added
  for delete to authenticated using (public.is_member(household_id));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_added') then
    alter publication supabase_realtime add table public.week_added;
  end if;
end $$;
