-- 0021: mark a saved dinner as one of the household's regulars (family phase c, "Plan my week").
-- Only adds one column. Depends on nothing after 0001. Safe to run twice: it is applied by hand on the live database, which holds data.
-- The table-level grants from 0001 cover the new column (0017 notes the same), so signed-in members can read and set it
-- under the existing row-level security, and anon still gets nothing. meals is already in the realtime publication.
-- Apply BEFORE deploying the code that uses it, in one transaction: `psql -1 -v ON_ERROR_STOP=1 -f 0021_plan_my_week.sql`
-- (the file has no begin/commit of its own, because `supabase db push` and `supabase start` already run each migration
-- in a transaction).
-- The lock_timeout below makes the alter table give up after 5 s instead of queueing behind a long transaction and
-- blocking the live app; if it gives up, nothing was applied, so run it again a little later.
-- After applying by hand, record it so a later `supabase db push` does not replay it (a replay is harmless, but tidy):
--   insert into supabase_migrations.schema_migrations (version, name) values ('0021', 'plan_my_week') on conflict do nothing;
-- Check with `select is_regular from public.meals limit 1;` before deploying.

set local lock_timeout = '5s';

alter table public.meals add column if not exists is_regular boolean not null default false;
