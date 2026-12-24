-- 0031: the kids' pick (who chose a dinner).
-- Only adds: one column on week_meals (picked_by) with its foreign key and index, and one trigger function with its trigger.
-- Depends on 0001 (people, week_meals) and 0025 (people_id_household_key). The number leaves room for other work in
-- progress; it does not depend on anything between 0026 and 0031.
-- Safe to run twice: it is applied by hand on the live database, which holds data. No row that exists changes.
-- picked_by names a person of the same household (the composite key). It empties when that person is taken off the
-- household, and when the night gets another dinner. Members already have table-level insert and update on week_meals,
-- and its row-level security is unchanged.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0031_kids_pick.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app never writes the column, so it keeps working against it.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0031', 'kids_pick') on conflict do nothing;
-- Check with `select count(picked_by) from public.week_meals;` before deploying (0).

set local lock_timeout = '5s';

alter table public.week_meals add column if not exists picked_by uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'week_meals_picked_by_household_id_fkey' and conrelid = 'public.week_meals'::regclass) then
    alter table public.week_meals add constraint week_meals_picked_by_household_id_fkey
      foreign key (picked_by, household_id) references public.people (id, household_id) on delete set null (picked_by);
  end if;
end $$;
create index if not exists week_meals_picked_by_idx on public.week_meals (picked_by, household_id) where picked_by is not null;

-- A night that gets another dinner is no longer anyone's pick, unless the same change says whose it is.
create or replace function public.week_meals_pick_reset() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.meal_id is distinct from old.meal_id and new.picked_by is not distinct from old.picked_by then
    new.picked_by := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.week_meals_pick_reset() from public, anon, authenticated;

drop trigger if exists week_meals_pick_reset on public.week_meals;
create trigger week_meals_pick_reset before update of meal_id on public.week_meals
  for each row execute function public.week_meals_pick_reset();
