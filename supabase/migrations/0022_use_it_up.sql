-- 0022: this week's "use it up" foods (family phase e). Up to 12 foods a household wants to use up this week.
-- Only adds: one table with two indexes, one trigger function and its trigger, row-level security with three policies,
-- grants, and the table in the realtime publication. Depends on nothing after 0020 (it uses weeks (id, household_id)
-- from 0001). Safe to run twice: it is applied by hand on the live database, which holds data.
-- The three policies are `to authenticated`, as the repo's others are; they are dropped and created again, so a re-run
-- also brings an earlier copy of this file up to date.
-- Since 0009, new tables get no default grants, so the grants below are the only access: signed-in members may read,
-- add and remove their own household's foods (no update: a food is added or taken off), and anon gets nothing.
-- The 12-food trigger locks the week row as the signed-in member (for no key update). That relies on members holding
-- update on weeks (the grant and the weeks_update policy, 0001); pgTAP asserts the lock can be taken.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0022_use_it_up.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not read the table, so it keeps working against it.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later. The foreign keys briefly lock
-- households, weeks and auth.users.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0022', 'use_it_up') on conflict do nothing;
-- Check with `select count(*) from public.week_use_up;` before deploying.

set local lock_timeout = '5s';

create table if not exists public.week_use_up (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  household_id uuid not null references public.households (id) on delete cascade,
  week_id uuid not null,
  food text not null check (char_length(food) between 1 and 40 and food = lower(btrim(food))),
  added_by uuid references auth.users (id) on delete set null default auth.uid(),
  unique (week_id, food),
  foreign key (week_id, household_id) references public.weeks (id, household_id) on delete cascade
);

create index if not exists week_use_up_household_id_idx on public.week_use_up (household_id);
-- Keeps the advisors from listing an unindexed foreign key.
create index if not exists week_use_up_added_by_idx on public.week_use_up (added_by);

-- At most 12 foods a week. Who added a food is whoever is signed in, never a value the client sent.
create or replace function public.week_use_up_limit() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.added_by := auth.uid();
  -- Two phones adding the 12th and 13th at once queue up on the week row; a dinner being added does not wait behind it.
  perform 1 from public.weeks w where w.id = new.week_id for no key update;
  if (select count(*) from public.week_use_up u where u.week_id = new.week_id) >= 12 then
    raise exception 'use_up_full' using errcode = '23514';
  end if;
  return new;
end $$;

revoke all on function public.week_use_up_limit() from public, anon, authenticated;

drop trigger if exists week_use_up_limit on public.week_use_up;
create trigger week_use_up_limit
  before insert on public.week_use_up
  for each row execute function public.week_use_up_limit();

alter table public.week_use_up enable row level security;

revoke all on public.week_use_up from anon, authenticated;
grant select, insert, delete on public.week_use_up to authenticated;

drop policy if exists week_use_up_select on public.week_use_up;
create policy week_use_up_select on public.week_use_up
  for select to authenticated using (public.is_member(household_id));

drop policy if exists week_use_up_insert on public.week_use_up;
create policy week_use_up_insert on public.week_use_up
  for insert to authenticated with check (public.is_member(household_id));

drop policy if exists week_use_up_delete on public.week_use_up;
create policy week_use_up_delete on public.week_use_up
  for delete to authenticated using (public.is_member(household_id));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_use_up') then
    alter publication supabase_realtime add table public.week_use_up;
  end if;
end $$;
