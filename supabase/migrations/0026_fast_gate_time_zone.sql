-- 0026: the spend gate checks the household's time zone without reading pg_timezone_names (about 270 ms a call
-- on production, measured Dec 18). Everything else in ai_gate is unchanged from the live definition.
CREATE OR REPLACE FUNCTION public.ai_gate(h uuid, hold_cents numeric)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  lim public.spend_limits%rowtype;
  lim_minute int;
  lim_day int;
  lim_pool numeric;
  cap numeric;
  tz text;
  is_trusted boolean;
  month_start timestamptz;
  day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  spent numeric;
  pool numeric;
  last_minute int;
  today int;
begin
  if h is null or not coalesce(public.is_member(h), false) then
    return 'not_member';
  end if;
  if hold_cents is null or hold_cents < 0 then
    raise exception 'bad_hold';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai_gate:' || h::text, 0));
  select hh.ai_cap_cents, hh.time_zone, hh.trusted into cap, tz, is_trusted
  from public.households hh where hh.id = h;
  if not is_trusted then
    perform pg_advisory_xact_lock(hashtextextended('ai_gate:untrusted', 0));
  end if;
  select * into lim from public.spend_limits;
  lim_pool := coalesce(lim.untrusted_day_cents, 50);
  if is_trusted then
    lim_minute := coalesce(lim.trusted_per_minute, 60);
    lim_day := coalesce(lim.trusted_per_day, 1500);
  else
    lim_minute := coalesce(lim.per_minute, 20);
    lim_day := coalesce(lim.per_day, 300);
  end if;

  -- The zone was checked against the full list when it was saved (households_check_time_zone), so it is
  -- trusted here: reading pg_timezone_names on every call cost about 270 ms. A zone Postgres no longer
  -- knows still falls back to Pacific.
  tz := coalesce(tz, 'America/Los_Angeles'); -- as before: no zone read means Pacific
  begin
    month_start := date_trunc('month', now() at time zone tz) at time zone tz;
  exception when others then
    tz := 'America/Los_Angeles';
    month_start := date_trunc('month', now() at time zone tz) at time zone tz;
  end;

  select coalesce(sum(u.cost_cents), 0) into spent
  from public.ai_usage u
  where u.household_id = h and u.created_at >= month_start and u.created_at <= now()
    and (u.kind <> 'hold' or u.created_at > now() - interval '90 seconds');
  if spent >= cap then
    return 'cap';
  end if;

  select count(*) filter (where u.created_at > now() - interval '1 minute'),
         count(*) filter (where u.created_at >= day_start)
  into last_minute, today
  from public.ai_usage u
  where u.household_id = h and u.kind = 'hold' and u.created_at <= now()
    and u.created_at >= least(day_start, now() - interval '1 minute');
  if last_minute >= lim_minute or today >= lim_day then
    return 'slow';
  end if;

  if not is_trusted then
    select coalesce(sum(u.cost_cents), 0) into pool
    from public.ai_usage u
    join public.households x on x.id = u.household_id
    where not x.trusted and u.created_at >= day_start and u.created_at <= now()
      and (u.kind <> 'hold' or u.created_at > now() - interval '90 seconds');
    if pool >= lim_pool then
      return 'busy';
    end if;
  end if;

  insert into public.ai_usage (household_id, kind, model, cost_cents)
  values (h, 'hold', 'hold', least(hold_cents, 5));
  return 'ok';
end;
$function$;
