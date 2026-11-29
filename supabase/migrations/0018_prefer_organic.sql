-- Prefer organic: a household switch that makes Fred Meyer picks favour organic for produce, dairy and eggs,
-- meat, fish, and beans and tofu. Off by default. Only adds, and safe to run twice (applied by hand before deploy).
alter table public.households
  add column if not exists prefer_organic boolean not null default false;

-- Members may turn it on and off (column grants add to the ones in 0001, 0004 and 0006).
grant update (prefer_organic) on public.households to authenticated;
