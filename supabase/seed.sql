-- LOCAL AND CI ONLY. Never run against a hosted project. Supabase preview branches run seed files: do not enable
-- branching while this file defines test_cron_token.
--
-- `supabase start` and `supabase db reset` run this file on the local stack (and in CI) after the migrations.
-- test_cron_token mints a cron token the same way cron_call (0023) does, so e2e can call the real
-- /api/cron/basket route without pg_net or vault. Anyone holding the publishable key can call it, which is fine on a
-- throwaway local database and must never be true on production: the release checks that production has no
-- function by this name. This file stores no vault entry and no secret.

create or replace function public.test_cron_token(job text default 'basket') returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  t text;
begin
  t := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.cron_tokens (token_hash, job, expires_at)
  values (extensions.digest(t, 'sha256'), test_cron_token.job, now() + interval '10 minutes');
  return t;
end;
$$;

revoke execute on function public.test_cron_token(text) from public, authenticated;
grant execute on function public.test_cron_token(text) to anon;
