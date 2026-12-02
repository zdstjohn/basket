-- 0023: this week's store prices for "Cook from the sales" (family phase d).
-- Only adds: two extensions, three tables, ten functions, their grants and three scheduled jobs. Depends on 0006
-- (kroger_global_calls) and 0008 (households.trusted, kroger_global_calls.untrusted_calls) and nothing after 0022.
-- Safe to run twice: it is applied by hand on the live database, which holds data. Nothing that exists is altered.
--
-- Extensions: pg_cron (schema pg_catalog, as Supabase requires) and pg_net (schema extensions; its functions and its
-- queue live in the schema `net`). If either is not available on the server, the guard below stops with a plain message
-- and nothing is applied.
--
-- Tables: store_basket_prices (one row per store, food, product and day), basket_misses (a food a store had nothing
-- for) and cron_tokens (sha256 of each single-use cron token). All three have row-level security on, no policy and
-- NO grant at all: anon and signed-in people cannot touch them. They are read and written only through the
-- security definer functions below.
--
-- Four functions are granted to anon ON PURPOSE: cron_ok, basket_due, basket_spend and basket_write. The cron route
-- (/api/cron/basket) has no session and uses the publishable key only, so anon is the role it runs as. A signed-in
-- person (authenticated) may call none of them. The advisors will list the four as "anon can execute a security
-- definer function"; that is expected. Their lock is a claimed single-use token, not the role:
--   * cron_ok(token, job) is the only way to claim a token. Anyone holding the publishable key may call it, which is
--     why it is shaped the way it is: it takes a token, looks it up by its sha256 digest (an index lookup on the hash,
--     so the time it takes says nothing about any stored token: the caller cannot steer the digest), marks that one
--     row claimed if it is unclaimed, unexpired and for that job, and returns true or false. Nothing else, no error
--     text, no row data. A wrong guess costs the caller one round trip and changes nothing.
--   * basket_due, basket_spend and basket_write do nothing (no rows, false, 0) unless their token is claimed and
--     unexpired (cron_run_ok). They write only store prices, misses and the shared Kroger counter.
--
-- No long-lived secret exists. Each tick (basket_tick -> cron_call) makes a fresh random token from 32 random bytes,
-- stores only its sha256, good for 10 minutes and one claim, and posts the token to the app as a bearer header. Its
-- only copy outside the hash sits in net.http_request_queue for the seconds until pg_net sends it (Supabase: any role
-- that can connect may read that queue). NEVER add `net` to the API's exposed schemas (config.jsonc and the
-- dashboard's Data API settings): that would let anyone read the queued token while it waits.
--
-- The jobs do nothing until vault holds `app_url` (the app's origin, not a secret), which is set on production only.
-- Vault holds nothing else for this; there is no cron_secret.
--
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0023_store_sales.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction). The old app does not use any of this, so it keeps working against it.
-- The lock_timeout below makes it give up after 5 s instead of queueing behind a long transaction and blocking the
-- live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0023', 'store_sales') on conflict do nothing;
-- Check with `select jobname, schedule from cron.job where jobname like 'basket-%';` before deploying (three rows).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    raise exception '0023 needs the pg_cron and pg_net extensions, and this server does not offer both. Nothing was applied.';
  end if;
end $$;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables (no policy and no grant: only the definer functions below touch them)
-- ---------------------------------------------------------------------------

-- One row per store, basket food, product and Pacific day it was seen. Shared per store, not per household.
create table if not exists public.store_basket_prices (
  location_id text not null,
  food text not null check (char_length(food) between 1 and 60),
  upc text not null check (upc ~ '^[0-9]{13}$'),
  name text not null check (char_length(name) between 1 and 200),
  size_text text not null default '' check (char_length(size_text) <= 60),
  size jsonb,
  sold_by text not null check (sold_by in ('UNIT', 'WEIGHT')),
  regular_cents int not null check (regular_cents between 1 and 100000),
  promo_cents int check (promo_cents is null or (promo_cents > 0 and promo_cents < regular_cents)),
  seen_on date not null,
  created_at timestamptz not null default now(),
  primary key (location_id, food, upc, seen_on)
);

create index if not exists store_basket_prices_location_seen_idx
  on public.store_basket_prices (location_id, seen_on);
create index if not exists store_basket_prices_location_upc_seen_idx
  on public.store_basket_prices (location_id, upc, seen_on);

-- A basket food the store had nothing for. It is not looked up again for 2 days.
create table if not exists public.basket_misses (
  location_id text not null,
  food text not null,
  missed_on date not null,
  primary key (location_id, food, missed_on)
);

-- Single-use cron tokens: only the sha256 of each token, never the token.
create table if not exists public.cron_tokens (
  token_hash bytea primary key,
  job text not null check (job ~ '^[a-z_]{1,30}$'),
  expires_at timestamptz not null,
  claimed_at timestamptz
);

create index if not exists cron_tokens_expires_at_idx on public.cron_tokens (expires_at);

alter table public.store_basket_prices enable row level security;
alter table public.basket_misses enable row level security;
alter table public.cron_tokens enable row level security;

revoke all on public.store_basket_prices, public.basket_misses, public.cron_tokens from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Weeks
-- ---------------------------------------------------------------------------

-- The ad week starts on Wednesday: the Wednesday on or before d.
create or replace function public.ad_week_start(d date) returns date
language sql immutable set search_path = ''
as $$
  select d - ((extract(isodow from d)::int + 4) % 7);
$$;

-- This ad week, Pacific, turning at 4 AM Wednesday (so nothing is due before 4 AM Pacific Wednesday).
create or replace function public.basket_week() returns date
language sql stable set search_path = ''
as $$
  select public.ad_week_start(((now() at time zone 'America/Los_Angeles') - interval '4 hours')::date);
$$;

-- ---------------------------------------------------------------------------
-- Cron tokens
-- ---------------------------------------------------------------------------

-- Claim a single-use token. Callable by anon only (the cron route; see the header). Returns true when this call
-- claimed an unclaimed, unexpired token for this job, else false. Its only effect is setting that row's claimed_at.
-- Phase (g) reuses it unchanged.
create or replace function public.cron_ok(token text, job text) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  n int;
begin
  if token is null or job is null or token !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update public.cron_tokens c set claimed_at = now()
  where c.token_hash = extensions.digest(token, 'sha256')
    and c.job = cron_ok.job
    and c.claimed_at is null
    and c.expires_at > now();
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- True when the token was claimed (by cron_ok) for this job and has not expired. Never null. Internal: only the
-- definer functions below call it.
create or replace function public.cron_run_ok(token text, job text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    cron_run_ok.token ~ '^[0-9a-f]{64}$'
    and cron_run_ok.job is not null
    and exists (
      select 1 from public.cron_tokens c
      where c.token_hash = extensions.digest(cron_run_ok.token, 'sha256')
        and c.job = cron_run_ok.job
        and c.claimed_at is not null
        and c.expires_at > now()
    ),
    false);
$$;

-- Make a fresh single-use token for one job and post it to the app at app_url || path. Does nothing when vault has
-- no app_url (every database but production). The token is never stored, logged or returned: only its sha256 is
-- kept, and the request sits in net.http_request_queue until pg_net sends it. Internal: run by the scheduled jobs.
create or replace function public.cron_call(job text, path text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  base text;
  t text;
begin
  if job is null or job !~ '^[a-z_]{1,30}$' then
    raise exception 'bad_job';
  end if;
  if path is null or path !~ '^/[a-z0-9/_-]{1,100}$' then
    raise exception 'bad_path';
  end if;
  select s.decrypted_secret into base from vault.decrypted_secrets s where s.name = 'app_url' limit 1;
  if base is null or base = '' then
    return;
  end if;
  t := encode(extensions.gen_random_bytes(32), 'hex');
  delete from public.cron_tokens c where c.expires_at < now() - interval '1 hour';
  insert into public.cron_tokens (token_hash, job, expires_at)
  values (extensions.digest(t, 'sha256'), cron_call.job, now() + interval '10 minutes');
  perform net.http_post(
    url := base || path,
    body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || t),
    timeout_milliseconds := 55000
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- The weekly basket check (callable by anon with a claimed token only)
-- ---------------------------------------------------------------------------

-- The (store, food) pairs still to look up this ad week, at most max_rows, family stores first. At most 10 stores:
-- trusted households' stores first, then the oldest. A food is due at a store when the store has no price for it
-- this ad week and no miss for it in the last 2 days.
create or replace function public.basket_due(token text, foods text[], max_rows int, only_loc text default null)
returns table (location_id text, food text)
language sql stable security definer set search_path = ''
as $$
  with ok as (
    select public.cron_run_ok(basket_due.token, 'basket')
      and coalesce(cardinality(basket_due.foods), 0) between 1 and 200
      and not exists (
        select 1 from unnest(basket_due.foods) f(food)
        where f.food is null or char_length(f.food) not between 1 and 60
      )
      and coalesce(basket_due.max_rows between 1 and 60, false) as yes
  ),
  stores as (
    select h.kroger_location_id as loc,
           row_number() over (order by bool_or(h.trusted) desc, min(h.created_at), h.kroger_location_id) as rnk
    from public.households h
    where (select ok.yes from ok)
      and h.kroger_location_id is not null
      and (basket_due.only_loc is null or h.kroger_location_id = basket_due.only_loc)
    group by h.kroger_location_id
    order by rnk
    limit 10
  ),
  wanted as (
    select f.food, min(f.pos) as pos
    from unnest(basket_due.foods) with ordinality f(food, pos)
    group by f.food
  ),
  wk as (select public.basket_week() as week_from, (now() at time zone 'America/Los_Angeles')::date - 2 as miss_after)
  select s.loc, w.food
  from stores s cross join wanted w cross join wk
  where (select ok.yes from ok)
    and not exists (
      select 1 from public.store_basket_prices p
      where p.location_id = s.loc and p.food = w.food and p.seen_on >= wk.week_from
    )
    and not exists (
      select 1 from public.basket_misses m
      where m.location_id = s.loc and m.food = w.food and m.missed_on > wk.miss_after
    )
  order by s.rnk, w.pos
  limit basket_due.max_rows;
$$;

-- Count n Kroger lookups into today's (UTC) all-households total before they run. False, adding nothing, when the
-- token is not claimed, n is not 1 to 60, or n more would pass 6,000 for the day (leaving the rest of kroger_limited's
-- 8,000 for people). Never touches untrusted_calls.
create or replace function public.basket_spend(token text, n int) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  total int;
begin
  if public.cron_run_ok(token, 'basket') is not true or n is null or n < 1 or n > 60 then
    return false;
  end if;
  insert into public.kroger_global_calls (day, calls) values (today, 0)
  on conflict (day) do nothing;
  select g.calls into total from public.kroger_global_calls g
  where g.day = today for update;
  if total + n > 6000 then
    return false;
  end if;
  update public.kroger_global_calls g set calls = g.calls + n
  where g.day = today;
  return true;
end;
$$;

-- Write one store's prices (seen today, Pacific) and misses. A row that breaks a table check is skipped and the rest
-- go in; a row already there for today is left as it is. Returns the number of price rows written; 0 when the token
-- is not claimed, the store is no household's, or the batch is too big.
create or replace function public.basket_write(token text, loc text, rows jsonb, missed text[]) returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/Los_Angeles')::date;
  n int := 0;
begin
  if public.cron_run_ok(token, 'basket') is not true
     or loc is null
     or not exists (select 1 from public.households h where h.kroger_location_id = loc)
     or basket_write.rows is null
     or jsonb_typeof(basket_write.rows) <> 'array'
     or jsonb_array_length(basket_write.rows) > 200
     or coalesce(cardinality(missed), 0) > 60 then
    return 0;
  end if;

  insert into public.store_basket_prices
    (location_id, food, upc, name, size_text, size, sold_by, regular_cents, promo_cents, seen_on)
  select loc, x.food, x.upc, left(x.name, 200), left(coalesce(x."sizeText", ''), 60), x.size, x."soldBy",
         x."regularCents",
         case when x."promoCents" > 0 and x."promoCents" < x."regularCents" then x."promoCents" end,
         today
  from jsonb_to_recordset(basket_write.rows) as x(food text, upc text, name text, "sizeText" text, size jsonb,
                                                  "soldBy" text, "regularCents" int, "promoCents" int)
  where x.food is not null and char_length(x.food) between 1 and 60
    and x.upc is not null and x.upc ~ '^[0-9]{13}$'
    and x.name is not null and char_length(x.name) >= 1
    and x."soldBy" in ('UNIT', 'WEIGHT')
    and x."regularCents" between 1 and 100000
  on conflict do nothing;
  get diagnostics n = row_count;

  insert into public.basket_misses (location_id, food, missed_on)
  select distinct loc, m.food, today
  from unnest(missed) m(food)
  where m.food is not null and char_length(m.food) between 1 and 60
  on conflict do nothing;

  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading your own store's sales (signed-in members only)
-- ---------------------------------------------------------------------------

-- The household's store's latest ad week (within the last 3 weeks): each product's latest row that week, with
-- history = the lowest price paid (promo if any, else regular) in each earlier ad week of the last 60 days, oldest
-- first. Only a member of h may call it; nothing from any other store is returned.
create or replace function public.store_sales(h uuid)
returns table (food text, upc text, name text, size_text text, size jsonb, sold_by text, regular_cents int,
               promo_cents int, seen_on date, history int[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  loc text;
  today date := (now() at time zone 'America/Los_Angeles')::date;
  wk date;
begin
  if not public.is_member(h) then
    raise exception 'not_member';
  end if;
  select hh.kroger_location_id into loc from public.households hh where hh.id = h;
  if loc is null then
    return;
  end if;
  select max(public.ad_week_start(p.seen_on)) into wk
  from public.store_basket_prices p
  where p.location_id = loc and p.seen_on >= today - 21;
  if wk is null then
    return;
  end if;
  return query
    select distinct on (p.food, p.upc)
      p.food, p.upc, p.name, p.size_text, p.size, p.sold_by, p.regular_cents, p.promo_cents, p.seen_on,
      coalesce((
        select array_agg(w.low order by w.aw)
        from (
          select public.ad_week_start(q.seen_on) as aw, min(coalesce(q.promo_cents, q.regular_cents)) as low
          from public.store_basket_prices q
          where q.location_id = loc and q.upc = p.upc
            and q.seen_on >= wk - 66 and q.seen_on < wk
          group by 1
        ) w
        where w.aw >= wk - 60
      ), '{}'::int[])
    from public.store_basket_prices p
    where p.location_id = loc and p.seen_on >= wk
    order by p.food, p.upc, p.seen_on desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- The tick
-- ---------------------------------------------------------------------------

-- Run by the scheduled jobs. Posts one fresh token to the basket route, unless no household has a store.
create or replace function public.basket_tick() returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.households h where h.kroger_location_id is not null) then
    return;
  end if;
  perform public.cron_call('basket', '/api/cron/basket');
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- The cron route (anon, no session) only. Not for signed-in people.
revoke execute on function public.cron_ok(text, text), public.basket_due(text, text[], int, text),
  public.basket_spend(text, int), public.basket_write(text, text, jsonb, text[])
  from public, authenticated;
grant execute on function public.cron_ok(text, text), public.basket_due(text, text[], int, text),
  public.basket_spend(text, int), public.basket_write(text, text, jsonb, text[])
  to anon;

-- Signed-in members only (it checks membership itself).
revoke execute on function public.store_sales(uuid) from public, anon;
grant execute on function public.store_sales(uuid) to authenticated;

-- Internal: nobody calls these through the API.
revoke execute on function public.ad_week_start(date), public.basket_week(), public.cron_run_ok(text, text),
  public.cron_call(text, text), public.basket_tick()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Jobs (pg_cron runs in UTC; cron.schedule replaces a job of the same name)
-- ---------------------------------------------------------------------------

-- Hourly through UTC Wednesday and Thursday (the new ad week), then once a day at 14:37 UTC on the other days.
select cron.schedule('basket-hourly', '7 * * * 3,4', 'select public.basket_tick()');
select cron.schedule('basket-daily', '37 14 * * 0,1,2,5,6', 'select public.basket_tick()');
select cron.schedule('basket-cleanup', '11 9 * * 1',
  'delete from public.store_basket_prices where seen_on < current_date - 120; '
  || 'delete from public.basket_misses where missed_on < current_date - 21; '
  || 'delete from public.cron_tokens where expires_at < now() - interval ''1 day''; '
  || 'delete from cron.job_run_details where end_time < now() - interval ''14 days''');
