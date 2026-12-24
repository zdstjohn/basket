-- 0030: sides for a dinner (cook it all together).
-- Only adds: one unique constraint on week_meals, one table (week_sides) with three indexes, row-level security with three
-- policies and grants, two columns on meals (is_side, side_key) with one index, and the table in the realtime publication.
-- Depends on 0001 (households, meals, week_meals, is_member) and 0020 (the realtime publication) only. The number leaves
-- room for other work in progress; it does not depend on anything between 0026 and 0030.
-- Safe to run twice: it is applied by hand on the live database, which holds data.
-- A side names a night and a meal of the same household (the composite keys), and goes when the night's dinner is taken
-- off. Since 0009, new tables get no default grants, so the grants below are the only access. A side is added or taken
-- off, never changed, so there is no update.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0030_dinner_sides.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not read the table or the columns, so it keeps working against them.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0030', 'dinner_sides') on conflict do nothing;
-- Check with `select count(*) from public.week_sides;` before deploying.

set local lock_timeout = '5s';

-- The target of week_sides' composite key. `id` is already unique, so this refuses no row.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'week_meals_id_household_key' and conrelid = 'public.week_meals'::regclass) then
    alter table public.week_meals add constraint week_meals_id_household_key unique (id, household_id);
  end if;
end $$;

create table if not exists public.week_sides (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  household_id uuid not null references public.households (id) on delete cascade,
  week_meal_id uuid not null,
  meal_id uuid not null,
  unique (week_meal_id, meal_id),
  foreign key (week_meal_id, household_id) references public.week_meals (id, household_id) on delete cascade,
  foreign key (meal_id, household_id) references public.meals (id, household_id)
);
create index if not exists week_sides_household_id_idx on public.week_sides (household_id);
create index if not exists week_sides_night_idx on public.week_sides (week_meal_id, household_id);
create index if not exists week_sides_meal_idx on public.week_sides (meal_id, household_id);

alter table public.week_sides enable row level security;

revoke all on public.week_sides from anon, authenticated;
grant select, insert, delete on public.week_sides to authenticated;

drop policy if exists week_sides_select on public.week_sides;
create policy week_sides_select on public.week_sides
  for select to authenticated using (public.is_member(household_id));

drop policy if exists week_sides_insert on public.week_sides;
create policy week_sides_insert on public.week_sides
  for insert to authenticated with check (public.is_member(household_id));

drop policy if exists week_sides_delete on public.week_sides;
create policy week_sides_delete on public.week_sides
  for delete to authenticated using (public.is_member(household_id));

-- is_side: saved as a side, so it is never planned as a dinner. side_key: one of Basket's own quick sides, once per household.
alter table public.meals add column if not exists is_side boolean not null default false;
alter table public.meals add column if not exists side_key text check (side_key ~ '^[a-z-]{1,32}$');
create unique index if not exists meals_one_quick_side on public.meals (household_id, side_key) where side_key is not null;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_sides') then
    alter publication supabase_realtime add table public.week_sides;
  end if;
end $$;
