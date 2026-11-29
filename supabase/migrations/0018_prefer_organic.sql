-- Prefer organic: a household switch that makes Fred Meyer picks favour organic for produce, dairy and eggs,
-- meat, fish, and beans and tofu. Off by default. Only adds, and safe to run twice (applied by hand before deploy).
alter table public.households
  add column if not exists prefer_organic boolean not null default false;

-- Members may turn it on and off (column grants add to the ones in 0001, 0004 and 0006).
grant update (prefer_organic) on public.households to authenticated;

-- A saved search made when the organic-first search found no organic: its term is "organic <food>" but its
-- products come from the plain search. It answers that organic-first ask only, never the household's own
-- words. kroger_matches already grants select, insert and update to authenticated at table level (0006).
alter table public.kroger_matches
  add column if not exists organic_fallback boolean not null default false;
