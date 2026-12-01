-- 0020: busy nights and linked leftover nights (family phase b). Written as 0010 on the family-b branch and renumbered
-- to 0020 when it was brought up to date with main (0016-0019 were live by then). The objects are unchanged; only the guards that let it run twice are new.
-- Only adds: three columns, one index, two trigger functions and their triggers, and weeks in the realtime publication.
-- Depends on nothing after 0001. Safe to run twice: it is applied by hand on the live database, which holds data, and on
-- a local database that may already hold the same objects from the old 0010 file.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0020_family_phase_b.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The app that reads leftover_of and busy_days must not go live before these columns exist.
-- The lock_timeout below makes the alter tables give up after 5 s instead of queueing behind a long transaction and
-- blocking the live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0020', 'family_phase_b') on conflict do nothing;
-- Check with `select busy_days from public.weeks limit 1;` before deploying.

set local lock_timeout = '5s';

alter table public.households
  add column if not exists busy_days text[] not null default '{}'
  check (busy_days <@ array['sun','mon','tue','wed','thu','fri','sat'] and cardinality(busy_days) <= 7);
grant update (busy_days) on public.households to authenticated;

alter table public.weeks
  add column if not exists busy_days text[] not null default '{}'
  check (busy_days <@ array['sun','mon','tue','wed','thu','fri','sat'] and cardinality(busy_days) <= 7);

alter table public.week_meals
  add column if not exists leftover_of uuid references public.week_meals (id) on delete cascade;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'week_meals_leftover_not_self' and conrelid = 'public.week_meals'::regclass) then
    alter table public.week_meals
      add constraint week_meals_leftover_not_self check (leftover_of is null or leftover_of <> id);
  end if;
end $$;

-- One leftovers night per cooking night; it also serves lookups by leftover_of.
create unique index if not exists week_meals_one_leftover on public.week_meals (leftover_of) where leftover_of is not null;

-- A leftovers row must follow a cooking night of the same meal in the same week.
create or replace function public.week_meals_leftover_check() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare parent public.week_meals;
begin
  -- A different dinner put on a leftovers night (by any version of the app) becomes an ordinary dinner.
  if tg_op = 'UPDATE'
     and new.meal_id is distinct from old.meal_id
     and new.leftover_of is not distinct from old.leftover_of
     and new.leftover_of is not null then
    new.leftover_of := null;
    return new;
  end if;
  -- A leftovers night whose own servings are no longer 0 (an older app's + stepper, or a cleared amount)
  -- would buy a dinner on that app, so it becomes an ordinary dinner on every phone.
  if tg_op = 'UPDATE'
     and old.leftover_of is not null
     and new.leftover_of is not null
     and new.servings_override is distinct from 0 then
    new.leftover_of := null;
    return new;
  end if;
  if new.leftover_of is not null then
    -- Lock the cooking night so a phone that lowers or changes it at the same moment cannot slip past this check.
    select * into parent from public.week_meals where id = new.leftover_of for update;
    if not found
       or parent.week_id <> new.week_id
       or parent.meal_id <> new.meal_id
       or parent.leftover_of is not null
       or parent.servings_override is null then
      raise exception 'leftovers must follow a cooking night of the same meal in the same week'
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists week_meals_leftover_check on public.week_meals;
create trigger week_meals_leftover_check
  before insert or update on public.week_meals
  for each row execute function public.week_meals_leftover_check();

-- Leftovers of a dinner that is no longer that dinner or has moved to another week, of a night that became leftovers itself,
-- or of a cooking night whose servings were lowered or cleared (so it is no longer a double), are dropped.
create or replace function public.week_meals_leftover_tidy() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (tg_op = 'UPDATE' and (new.meal_id is distinct from old.meal_id or new.week_id is distinct from old.week_id))
     or new.leftover_of is not null
     or (tg_op = 'UPDATE'
         and new.servings_override is distinct from old.servings_override
         and (new.servings_override is null or new.servings_override < old.servings_override)) then
    delete from public.week_meals where leftover_of = new.id;
  end if;
  return null;
end $$;

drop trigger if exists week_meals_leftover_tidy on public.week_meals;
create trigger week_meals_leftover_tidy
  after insert or update on public.week_meals
  for each row execute function public.week_meals_leftover_tidy();

revoke all on function public.week_meals_leftover_check() from public, anon, authenticated;
revoke all on function public.week_meals_leftover_tidy() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'weeks') then
    alter publication supabase_realtime add table public.weeks;
  end if;
end $$;
