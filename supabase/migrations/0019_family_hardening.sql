-- 0019: family phase (a) hardening. Only adds (one function body is replaced, see the end), and safe to run
-- twice: it is applied by hand on the live database, which holds data.

-- ---------------------------------------------------------------------------
-- people.updated_at: a save from one phone never silently overwrites a save from the other.
-- The editor sends back the updated_at it read and the update only matches while the row still has it.
-- now() is evaluated once by the alter, so existing rows get one value and the table is not rewritten.
-- Phones still on the old app send no updated_at and keep saving as before (last write wins).
-- ---------------------------------------------------------------------------
alter table public.people
  add column if not exists updated_at timestamptz not null default now();

-- Set by the database on every insert and update, never by the client. clock_timestamp(), not now(), so two
-- updates in one transaction still differ.
create or replace function public.people_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end $$;

-- Re-created only so this file can run twice; the trigger is new in 0019.
drop trigger if exists people_touch on public.people;
create trigger people_touch
  before insert or update on public.people
  for each row execute function public.people_touch();

-- ---------------------------------------------------------------------------
-- Each won't-eat food and each allergy is 1 to 40 characters (the app's own cap), in the database too.
-- An array's elements need a trigger: a check cannot look inside. Fires on insert and update only, so rows
-- already stored are not re-read when this is applied. Checked before applying on production (2026-11-30):
-- 5 people, no entry blank or over 40 characters, so every existing row also passes on its next save.
-- To re-check:
--   select id from public.people p where exists (
--     select 1 from unnest(p.dislikes || p.allergies) f
--     where f is null or btrim(f) = '' or char_length(f) > 40);
-- ---------------------------------------------------------------------------
create or replace function public.people_food_lists_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(new.dislikes || new.allergies) as f(food)
    where food is null or btrim(food) = '' or char_length(food) > 40
  ) then
    raise exception 'each won''t-eat food and allergy is 1 to 40 characters' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists people_food_lists_check on public.people;
create trigger people_food_lists_check
  before insert or update of dislikes, allergies on public.people
  for each row execute function public.people_food_lists_check();

-- ---------------------------------------------------------------------------
-- meal_verdicts: a skip refused because the dinner is already answered leaves the row exactly as it was. 0009
-- kept the answer but still stamped updated_by and updated_at with the skipper. This replaces that function's
-- body only; the trigger, the table and the rule (an answer is never downgraded) are unchanged.
-- Returning null skips the update of that row altogether: no new row version and no realtime event. The app's
-- skip is an insert that meets the unique (meal_id, eaten_on) as 23505, so it never reaches this branch.
-- ---------------------------------------------------------------------------
create or replace function public.meal_verdicts_keep_answer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'answered' and new.status = 'skipped' then
    return null;
  end if;
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- The new trigger functions are run by their triggers only, never called by anyone.
-- (A trigger needs no execute grant to fire.)
-- ---------------------------------------------------------------------------
revoke execute on function public.people_touch() from public, anon, authenticated;
revoke execute on function public.people_food_lists_check() from public, anon, authenticated;
