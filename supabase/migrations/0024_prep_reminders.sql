-- 0024: prep reminders (family phase g).
-- Only adds: four columns (meals.prep, meals.prep_by_hand, households.dinner_time, week_meals.prep_done), three tables,
-- nine functions (two of them trigger functions), two triggers, their grants and one scheduled job. Depends on 0023
-- (cron_tokens, cron_ok, cron_run_ok, cron_call, pg_cron, pg_net) and nothing after it.
-- Safe to run twice: it is applied by hand on the live database, which holds data. Nothing that exists is altered.
--
-- Columns: meals.prep (the worked-out prep steps, a JSON array; null means not worked out yet), meals.prep_by_hand,
-- households.dinner_time (quarter hours only; members may change it) and week_meals.prep_done (the ids of prep steps
-- marked done, shared by the household, cleared when the dinner's meal changes). Members already have table-level
-- update on week_meals, so prep_done's size and shape are table checks, not only prep_mark's.
--
-- Tables: push_subscriptions (a person's linked phones; only real push services' https endpoints, at most 8 each),
-- reminder_prefs (a person's reminder settings) and reminder_sends (one row per reminder sent, so none is sent twice;
-- also counts test pushes). The first two are personal: a person reads and writes only their own rows, never another
-- member's. reminder_sends has row-level security on, no policy and NO grant: only the definer functions touch it.
--
-- Three functions are granted to anon ON PURPOSE: reminders_material, reminders_claim and reminders_report. The cron
-- route (/api/cron/reminders) has no session and uses the publishable key only, so anon is the role it runs as, as with
-- 0023's four. A signed-in person (authenticated) may call none of them. The advisors will list the three as "anon can
-- execute a security definer function"; that is expected. Their lock is 0023's claimed single-use token, unchanged:
-- each returns nothing ('[]', '{}', 0) unless cron_run_ok(token, 'reminders') is true, and a 'basket' token does not
-- open them. The token is minted by reminders_tick -> cron_call every 15 minutes, only when some household has a
-- linked phone and a dinner with prep today or tomorrow, so most ticks make no call and mint no token.
--
-- prep_mark runs as the caller (row-level security decides who may mark); push_test_allowed is a narrow definer
-- function that only counts and records the caller's own test pushes (five a UTC day).
--
-- No secret is added: the job does nothing until vault holds `app_url` (0023), which is set on production only.
--
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0024_prep_reminders.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not use any of this, so it keeps working against it.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0024', 'prep_reminders') on conflict do nothing;
-- Check with `select jobname, schedule from cron.job where jobname = 'reminders-tick';` before deploying (one row).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

-- True when every element is a short lower-case id (a prep step's id); a null element is not. Runs as the writer in week_meals' check, so its
-- default execute grant stays.
create or replace function public.prep_ids_ok(a text[]) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(bool_and(x is not null and x ~ '^[a-z0-9]{1,12}$'), true) from unnest(a) x;
$$;

alter table public.meals add column if not exists prep jsonb;
alter table public.meals add column if not exists prep_by_hand boolean not null default false;
alter table public.households add column if not exists dinner_time time not null default '18:00';
alter table public.week_meals add column if not exists prep_done text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'meals_prep_shape'
                 and conrelid = 'public.meals'::regclass) then
    alter table public.meals add constraint meals_prep_shape
      check (prep is null or (jsonb_typeof(prep) = 'array' and pg_column_size(prep) < 8192));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'households_dinner_time_quarter'
                 and conrelid = 'public.households'::regclass) then
    alter table public.households add constraint households_dinner_time_quarter
      check (extract(second from dinner_time) = 0 and extract(minute from dinner_time)::int % 15 = 0);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'week_meals_prep_done_size'
                 and conrelid = 'public.week_meals'::regclass) then
    alter table public.week_meals add constraint week_meals_prep_done_size check (cardinality(prep_done) <= 40);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'week_meals_prep_done_ids'
                 and conrelid = 'public.week_meals'::regclass) then
    alter table public.week_meals add constraint week_meals_prep_done_ids check (public.prep_ids_ok(prep_done));
  end if;
end $$;

grant update (dinner_time) on public.households to authenticated;

-- A dinner whose meal changes starts with nothing marked done.
create or replace function public.week_meals_prep_reset() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.meal_id is distinct from old.meal_id then
    new.prep_done := '{}';
  end if;
  return new;
end;
$$;

drop trigger if exists week_meals_prep_reset on public.week_meals;
create trigger week_meals_prep_reset
  before update on public.week_meals
  for each row execute function public.week_meals_prep_reset();

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- A person's linked phones. Only https endpoints on a real push service (or a subdomain of one).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique
    check (char_length(endpoint) between 20 and 1000
           and endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  device text not null default 'other' check (device in ('iphone', 'android', 'other')),
  last_ok_at timestamptz
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;

drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_insert on public.push_subscriptions;
create policy push_subscriptions_insert on public.push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- At most 8 phones a person. The per-person advisory lock (held to the end of the transaction) makes two inserts at
-- the same moment take turns, so the second one counts the first.
create or replace function public.push_subscriptions_cap() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('push_subscriptions_cap:' || new.user_id::text, 0));
  if (select count(*) from public.push_subscriptions s where s.user_id = new.user_id) >= 8 then
    raise exception 'too_many_devices';
  end if;
  return new;
end;
$$;

drop trigger if exists push_subscriptions_cap on public.push_subscriptions;
create trigger push_subscriptions_cap
  before insert on public.push_subscriptions
  for each row execute function public.push_subscriptions_cap();

-- A person's reminder settings. No row means the defaults.
create table if not exists public.reminder_prefs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  evening_on boolean not null default true,
  evening_time time not null default '19:30'
    check (extract(second from evening_time) = 0 and extract(minute from evening_time)::int % 15 = 0),
  timed_on boolean not null default true,
  quiet_start time not null default '21:00'
    check (extract(second from quiet_start) = 0 and extract(minute from quiet_start)::int % 15 = 0),
  quiet_end time not null default '07:00'
    check (extract(second from quiet_end) = 0 and extract(minute from quiet_end)::int % 15 = 0),
  updated_at timestamptz not null default now()
);

alter table public.reminder_prefs enable row level security;
revoke all on public.reminder_prefs from anon, authenticated;
grant select, insert, update on public.reminder_prefs to authenticated;

drop policy if exists reminder_prefs_select on public.reminder_prefs;
create policy reminder_prefs_select on public.reminder_prefs
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists reminder_prefs_insert on public.reminder_prefs;
create policy reminder_prefs_insert on public.reminder_prefs
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists reminder_prefs_update on public.reminder_prefs;
create policy reminder_prefs_update on public.reminder_prefs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- One row per reminder (or test push) sent, so none is sent twice. No policy and no grant.
create table if not exists public.reminder_sends (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (char_length(key) between 3 and 200),
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.reminder_sends enable row level security;
revoke all on public.reminder_sends from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The reminders run (callable by anon with a claimed 'reminders' token only)
-- ---------------------------------------------------------------------------

-- Everything the cron route needs to decide and send reminders: at most 500 people who have a linked phone and a
-- household, each with their household's zone (Pacific when the stored zone is unknown), dinner time, their settings
-- (the defaults when they have none), their phones, and the household's dinners with prep dated its local today or
-- tomorrow (a dinner's date follows dinnerDate in lib/domain/weeks.ts). '[]' unless the token is claimed.
create or replace function public.reminders_material(token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with zones as materialized (
    select z.name from pg_catalog.pg_timezone_names z
  ),
  people as (
    select mb.user_id, mb.household_id, h.dinner_time,
           case when exists (select 1 from zones z where z.name = h.time_zone) then h.time_zone
                else 'America/Los_Angeles' end as tz
    from public.members mb
    join public.households h on h.id = mb.household_id
    where public.cron_run_ok(reminders_material.token, 'reminders')
      and exists (select 1 from public.push_subscriptions s where s.user_id = mb.user_id)
    order by mb.user_id
    limit 500
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', p.user_id,
           'time_zone', p.tz,
           'dinner_time', to_char(p.dinner_time, 'HH24:MI'),
           'prefs', jsonb_build_object(
             'evening_on', coalesce(rp.evening_on, true),
             'evening_time', to_char(coalesce(rp.evening_time, '19:30'::time), 'HH24:MI'),
             'timed_on', coalesce(rp.timed_on, true),
             'quiet_start', to_char(coalesce(rp.quiet_start, '21:00'::time), 'HH24:MI'),
             'quiet_end', to_char(coalesce(rp.quiet_end, '07:00'::time), 'HH24:MI')),
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)
                                              order by s.created_at, s.id), '[]'::jsonb)
                    from public.push_subscriptions s where s.user_id = p.user_id),
           'dinners', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'week_meal_id', d.id, 'meal_id', d.meal_id, 'date', to_char(d.dt, 'YYYY-MM-DD'),
                                 'name', d.name, 'prep', d.prep, 'prep_done', to_jsonb(d.prep_done))
                               order by d.dt, d.id), '[]'::jsonb)
                       from (
                         select wm.id, wm.meal_id, wm.prep_done, m.name, m.prep,
                                w.week_start + ((array_position(array['sun','mon','tue','wed','thu','fri','sat'], wm.day) - 1
                                                 - extract(dow from w.week_start)::int + 7) % 7) as dt
                         from public.weeks w
                         join public.week_meals wm on wm.week_id = w.id
                         join public.meals m on m.id = wm.meal_id
                         where w.household_id = p.household_id
                           and w.week_start between (now() at time zone p.tz)::date - 6 and (now() at time zone p.tz)::date + 1
                           and wm.slot = 'dinner'
                           and wm.leftover_of is null
                           and jsonb_typeof(m.prep) = 'array'
                           and jsonb_array_length(m.prep) > 0
                       ) d
                       where d.dt between (now() at time zone p.tz)::date and (now() at time zone p.tz)::date + 1)
         ) order by p.user_id), '[]'::jsonb)
  from people p
  left join public.reminder_prefs rp on rp.user_id = p.user_id;
$$;

-- Claim reminder keys for one person before sending: returns the keys this call recorded (a key already sent is left
-- out). '{}' unless the token is claimed, there are 1 to 20 keys and each is 3 to 200 characters.
create or replace function public.reminders_claim(token text, p_user uuid, p_keys text[]) returns text[]
language plpgsql volatile security definer set search_path = ''
as $$
declare
  got text[];
begin
  if public.cron_run_ok(token, 'reminders') is not true
     or p_user is null
     or coalesce(cardinality(p_keys), 0) not between 1 and 20
     or exists (select 1 from unnest(p_keys) k where k is null or char_length(k) not between 3 and 200)
     or not exists (select 1 from auth.users u where u.id = p_user) then
    return '{}';
  end if;
  with ins as (
    insert into public.reminder_sends (user_id, key)
    select distinct p_user, k from unnest(p_keys) k
    on conflict do nothing
    returning key
  )
  select coalesce(array_agg(ins.key order by ins.key), '{}') into got from ins;
  return got;
end;
$$;

-- After sending: stamp the phones that took a push and delete the ones the push service says are gone. Returns the
-- number deleted; 0 unless the token is claimed and each list has at most 500 entries.
create or replace function public.reminders_report(token text, p_ok text[], p_gone text[]) returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  n int;
begin
  if public.cron_run_ok(token, 'reminders') is not true
     or coalesce(cardinality(p_ok), 0) > 500
     or coalesce(cardinality(p_gone), 0) > 500 then
    return 0;
  end if;
  update public.push_subscriptions s set last_ok_at = now() where s.endpoint = any(p_ok);
  delete from public.push_subscriptions s where s.endpoint = any(p_gone);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- The tick
-- ---------------------------------------------------------------------------

-- Run by the scheduled job. Forgets sends older than 14 days, then posts one fresh token to the reminders route only
-- when some household has a member with a linked phone and a dinner with prep dated its local today or tomorrow.
create or replace function public.reminders_tick() returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from public.reminder_sends r where r.sent_at < now() - interval '14 days';
  if not exists (
    select 1
    from (
      select h.id,
             case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = h.time_zone) then h.time_zone
                  else 'America/Los_Angeles' end as tz
      from public.households h
      where exists (select 1 from public.members mb join public.push_subscriptions s on s.user_id = mb.user_id
                    where mb.household_id = h.id)
    ) hh
    join public.weeks w on w.household_id = hh.id
      and w.week_start between (now() at time zone hh.tz)::date - 6 and (now() at time zone hh.tz)::date + 1
    join public.week_meals wm on wm.week_id = w.id
    join public.meals m on m.id = wm.meal_id
    where wm.slot = 'dinner'
      and wm.leftover_of is null
      and jsonb_typeof(m.prep) = 'array'
      and jsonb_array_length(m.prep) > 0
      and w.week_start + ((array_position(array['sun','mon','tue','wed','thu','fri','sat'], wm.day) - 1
                           - extract(dow from w.week_start)::int + 7) % 7)
          between (now() at time zone hh.tz)::date and (now() at time zone hh.tz)::date + 1
  ) then
    return;
  end if;
  perform public.cron_call('reminders', '/api/cron/reminders');
end;
$$;

-- ---------------------------------------------------------------------------
-- Signed-in members
-- ---------------------------------------------------------------------------

-- Mark one prep step done (or not) on a dinner. Runs as the caller: row-level security decides who may.
create or replace function public.prep_mark(p_week_meal uuid, p_item text, p_done boolean) returns text[]
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  result text[];
begin
  if p_item is null or p_item !~ '^[a-z0-9]{1,12}$' then
    raise exception 'bad_request';
  end if;
  update public.week_meals
  set prep_done = case when p_done
                       then (case when p_item = any(prep_done) or cardinality(prep_done) >= 40 then prep_done
                                  else array_append(prep_done, p_item) end)
                       else array_remove(prep_done, p_item) end
  where id = p_week_meal
  returning prep_done into result;
  if not found then
    raise exception 'not_found';
  end if;
  return result;
end;
$$;

-- May the caller send a test push now? Five a UTC day. Records the test when it says yes; two taps at once that
-- count the same number get one yes and one no, never an error.
create or replace function public.push_test_allowed() returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  prefix text := 'test:' || ((now() at time zone 'utc')::date)::text || ':';
  n int;
  made int;
begin
  if uid is null then
    return false;
  end if;
  select count(*) into n from public.reminder_sends r where r.user_id = uid and starts_with(r.key, prefix);
  if n >= 5 then
    return false;
  end if;
  insert into public.reminder_sends (user_id, key) values (uid, prefix || (n + 1)::text)
  on conflict do nothing;
  get diagnostics made = row_count;
  return made > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- The cron route (anon, no session) only. Not for signed-in people.
revoke execute on function public.reminders_material(text), public.reminders_claim(text, uuid, text[]),
  public.reminders_report(text, text[], text[])
  from public, authenticated;
grant execute on function public.reminders_material(text), public.reminders_claim(text, uuid, text[]),
  public.reminders_report(text, text[], text[])
  to anon;

-- Signed-in members only.
revoke execute on function public.prep_mark(uuid, text, boolean), public.push_test_allowed() from public, anon;
grant execute on function public.prep_mark(uuid, text, boolean), public.push_test_allowed() to authenticated;

-- Internal: nobody calls these through the API.
revoke execute on function public.reminders_tick(), public.week_meals_prep_reset(), public.push_subscriptions_cap()
  from public, anon, authenticated;

-- Nothing uses the service role (no service-role key anywhere in the app). prep_ids_ok keeps its default grants: the
-- week_meals check runs it as whoever writes.
revoke execute on function public.reminders_material(text), public.reminders_claim(text, uuid, text[]),
  public.reminders_report(text, text[], text[]), public.reminders_tick(), public.prep_mark(uuid, text, boolean),
  public.push_test_allowed(), public.week_meals_prep_reset(), public.push_subscriptions_cap()
  from service_role;

-- ---------------------------------------------------------------------------
-- Job (pg_cron runs in UTC; cron.schedule replaces a job of the same name)
-- ---------------------------------------------------------------------------

select cron.schedule('reminders-tick', '*/15 * * * *', 'select public.reminders_tick()');
