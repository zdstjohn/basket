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
