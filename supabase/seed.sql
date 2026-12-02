-- LOCAL AND CI ONLY. Never run against a hosted project. Supabase preview branches run seed files: do not enable
-- branching while this file defines test_cron_token.
--
-- `supabase start` and `supabase db reset` (local) run this file on the local stack and in CI after the migrations.
-- test_cron_token mints a cron token the same way cron_call (0023) does, so e2e can call the real
-- /api/cron/basket route without pg_net or vault. Anyone holding the publishable key can call it. That is fine on a
-- throwaway local database and must never be true on production: there it would let anyone forge store prices and
-- burn the day's Kroger lookups.
--
-- What could carry this file to a hosted project, and must not be run:
--   * `supabase db push --include-seed`
--   * `supabase db reset --linked`
--   * a Supabase preview branch (branches run seed files)
--   * a stray `psql -f supabase/seed.sql` against the wrong database URL
-- Two guards stop it anyway. vault `app_url` exists only on a real deployment (0023's jobs need it there), so:
--   1. the `do` block below aborts this file before it creates anything when vault holds app_url;
--   2. test_cron_token itself refuses to run (raises `test_only`) when vault holds app_url, in case the function got
--      there before app_url did.
-- The release also checks that production has no function by this name. This file stores no vault entry and no secret.

do $$
begin
  if exists (select 1 from vault.secrets s where s.name = 'app_url') then
    raise exception 'seed.sql is for local and CI databases only. This database holds app_url in vault, which marks a real deployment. Nothing was created.';
  end if;
end $$;

create or replace function public.test_cron_token(job text default 'basket') returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  t text;
begin
  if exists (select 1 from vault.secrets s where s.name = 'app_url') then
    raise exception 'test_only'
      using detail = 'test_cron_token runs only on local and CI databases; this one holds app_url, which marks a real deployment.';
  end if;
  t := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.cron_tokens (token_hash, job, expires_at)
  values (extensions.digest(t, 'sha256'), test_cron_token.job, now() + interval '10 minutes');
  return t;
end;
$$;

revoke execute on function public.test_cron_token(text) from public, authenticated;
grant execute on function public.test_cron_token(text) to anon;
