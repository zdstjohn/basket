-- Row-level security tests for Basket (pgTAP).
-- Runs with `supabase test db` and also as one SQL call; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(567);

-- ---------------------------------------------------------------------------
-- Fixtures (as the superuser)
-- ---------------------------------------------------------------------------
create temp table t_kv (k text primary key, v text not null);
grant all on t_kv to public;

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'b@example.test', 'authenticated', 'authenticated'),
  ('cccccccc-0000-4000-8000-00000000000c', 'c@example.test', 'authenticated', 'authenticated'),
  ('dddddddd-0000-4000-8000-00000000000d', 'd@example.test', 'authenticated', 'authenticated');

-- Switch identity. Always called as the superuser (after `reset role`).
create function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
begin
  if uid is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', uid::text, true);
    execute 'set local role authenticated';
  end if;
end $$;

-- Seed one row in every household table, as the superuser.
create function pg_temp.seed(key text, h uuid) returns void language plpgsql as $$
declare m uuid; w uuid;
begin
  insert into public.people (household_id, name, age) values (h, 'P-' || key, 30);
  insert into public.meals (household_id, name) values (h, 'M-' || key) returning id into m;
  insert into public.weeks (household_id, week_start) values (h, '2026-11-29') returning id into w;
  insert into public.week_meals (household_id, week_id, day, slot, meal_id)
    values (h, w, 'mon', 'dinner', m);
  insert into public.week_item_state (household_id, week_id, item_key) values (h, w, 'rice');
  insert into public.staples (household_id, canonical, amount, unit, role)
    values (h, 'milk', 1, 'l', 'dairy');
  insert into public.always_have (household_id, canonical) values (h, 'salt');
  insert into public.item_store (household_id, canonical, store) values (h, 'milk', 'costco');
  insert into public.price_estimates (household_id, canonical, store, kind, cents_per_base)
    values (h, 'milk', 'costco', 'unit', 0.5);
  insert into public.ai_usage (household_id, kind, model, input_tokens, output_tokens, cost_cents)
    values (h, 'parse', 'test', 10, 10, 1);
  insert into public.kroger_matches (household_id, location_id, canonical, term)
    values (h, '70100001', 'milk', 'whole milk');
  insert into public.item_product_choice (household_id, canonical, upc)
    values (h, 'milk', '0001111041700');
  insert into public.price_observations (household_id, location_id, upc, regular_cents)
    values (h, '70100001', '0001111041700', 399);
  insert into public.cart_sends (household_id, week_id, user_id, modality)
    values (h, w, (select user_id from public.members where household_id = h limit 1), 'PICKUP');
  insert into public.meal_verdicts (household_id, meal_id, eaten_on, status) values (h, m, '2026-11-25', 'skipped');
  insert into t_kv values ('M_' || key, m::text), ('W_' || key, w::text);
end $$;

-- A and B each create their own household through the function.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
insert into t_kv select 'HA', public.create_household('Alpha family')::text;
reset role;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
insert into t_kv select 'HB', public.create_household('Bravo family')::text;
reset role;

select pg_temp.seed('A', (select v::uuid from t_kv where k = 'HA'));
select pg_temp.seed('B', (select v::uuid from t_kv where k = 'HB'));

-- One private photo in each household's folder, plus used/expired/valid invites.
insert into storage.objects (bucket_id, name)
select 'meal-photos', v || '/seed.jpg' from t_kv where k in ('HA', 'HB');
insert into public.invites (household_id, token, created_by, expires_at, used_by) values
  ((select v::uuid from t_kv where k = 'HA'), 'expired-token',
   'aaaaaaaa-0000-4000-8000-00000000000a', now() - interval '1 hour', null),
  ((select v::uuid from t_kv where k = 'HA'), 'used-token',
   'aaaaaaaa-0000-4000-8000-00000000000a', now() + interval '1 day',
   'dddddddd-0000-4000-8000-00000000000d'),
  ((select v::uuid from t_kv where k = 'HA'), 'valid-2',
   'aaaaaaaa-0000-4000-8000-00000000000a', now() + interval '1 day', null);

-- ---------------------------------------------------------------------------
-- As A (owner of HA): isolation from HB
-- ---------------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

select ok(public.is_member((select v::uuid from t_kv where k = 'HA')), 'A is a member of HA');
select ok(not public.is_member((select v::uuid from t_kv where k = 'HB')), 'A is not a member of HB');
select is((select count(*)::int from public.households), 1, 'A sees only one household');
select is((select count(*)::int from public.households where id = (select v::uuid from t_kv where k = 'HB')), 0, 'A cannot see household HB');

select is((select count(*)::int from public.people where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB people');
select is((select count(*)::int from public.meals where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB meals');
select is((select count(*)::int from public.weeks where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB weeks');
select is((select count(*)::int from public.week_meals where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB week_meals');
select is((select count(*)::int from public.week_item_state where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB week_item_state');
select is((select count(*)::int from public.price_estimates where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB price_estimates');
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB ai_usage');
select is((select count(*)::int from public.staples where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB staples');
select is((select count(*)::int from public.always_have where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB always_have');
select is((select count(*)::int from public.item_store where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB item_store');
select is((select count(*)::int from public.members where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB members');
select is((select count(*)::int from public.invites where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB invites');

-- Positive controls: A does see HA's own rows.
select is((select count(*)::int from public.people where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees HA people');
select is((select count(*)::int from public.meals where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees HA meals');
select is((select count(*)::int from public.week_meals where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees HA week_meals');
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees HA ai_usage');
select is((select count(*)::int from public.members), 1, 'A sees only the HA roster');

-- Writes into HB are refused.
select throws_ok($q$insert into public.people (household_id, name) values ((select v::uuid from t_kv where k = 'HB'), 'intruder')$q$, '42501', null, 'A cannot insert a person into HB');
select throws_ok($q$insert into public.meals (household_id, name) values ((select v::uuid from t_kv where k = 'HB'), 'intruder')$q$, '42501', null, 'A cannot insert a meal into HB');
select throws_ok($q$insert into public.ai_usage (household_id, kind, model) values ((select v::uuid from t_kv where k = 'HB'), 'parse', 'x')$q$, '42501', null, 'A cannot insert ai_usage into HB');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'tue', 'dinner', (select v::uuid from t_kv where k = 'M_B'))$q$, '42501', null, 'A cannot insert a week_meal into HB');
select throws_ok($q$update public.people set household_id = (select v::uuid from t_kv where k = 'HB') where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '42501', null, 'A cannot move a person into HB');

-- Writes to HA work.
select lives_ok($q$insert into public.people (household_id, name) values ((select v::uuid from t_kv where k = 'HA'), 'Extra')$q$, 'A can insert a person into HA');
select lives_ok($q$insert into public.ai_usage (household_id, kind, model) values ((select v::uuid from t_kv where k = 'HA'), 'parse', 'x')$q$, 'A can insert ai_usage into HA');
update public.households set budget_cents = 30000 where id = (select v::uuid from t_kv where k = 'HA');
select is((select budget_cents from public.households where id = (select v::uuid from t_kv where k = 'HA')), 30000, 'A can update the HA budget');
-- Attempt on HB: filtered by the policy (0 rows); verified as B below.
update public.households set budget_cents = 1 where id = (select v::uuid from t_kv where k = 'HB');

-- Choosing a Fred Meyer store: members of the household may; nobody else can.
update public.households set kroger_location_id = '70100390', kroger_location_name = 'Fred Meyer - Tacoma-Stevens' where id = (select v::uuid from t_kv where k = 'HA');
select is((select kroger_location_id from public.households where id = (select v::uuid from t_kv where k = 'HA')), '70100390', 'A can set the HA Fred Meyer store');
select is((select kroger_location_name from public.households where id = (select v::uuid from t_kv where k = 'HA')), 'Fred Meyer - Tacoma-Stevens', 'A can set the HA store name');
-- Attempt on HB: filtered by the policy (0 rows); verified as B below.
update public.households set kroger_location_id = '99999999', kroger_location_name = 'Rogue store' where id = (select v::uuid from t_kv where k = 'HB');

-- Prefer organic (0018): off by default; members of the household may turn it on; nobody else can.
select is((select prefer_organic from public.households where id = (select v::uuid from t_kv where k = 'HA')), false, 'prefer_organic starts off');
update public.households set prefer_organic = true where id = (select v::uuid from t_kv where k = 'HA');
select is((select prefer_organic from public.households where id = (select v::uuid from t_kv where k = 'HA')), true, 'A can turn on prefer organic for HA');
-- Attempt on HB: filtered by the policy (0 rows); verified as B below.
update public.households set prefer_organic = true where id = (select v::uuid from t_kv where k = 'HB');

-- ai_usage is append-only.
select throws_ok($q$delete from public.ai_usage$q$, '42501', null, 'A cannot delete ai_usage');
select throws_ok($q$update public.ai_usage set cost_cents = 0$q$, '42501', null, 'A cannot update ai_usage');

-- Membership and household rows are only written through the functions.
select throws_ok($q$insert into public.members (household_id, user_id, role) values ((select v::uuid from t_kv where k = 'HB'), 'aaaaaaaa-0000-4000-8000-00000000000a', 'owner')$q$, '42501', null, 'A cannot add themself to HB');
select throws_ok($q$update public.members set role = 'owner'$q$, '42501', null, 'A cannot update members');
select throws_ok($q$delete from public.members$q$, '42501', null, 'A cannot delete members');
select throws_ok($q$insert into public.households (name) values ('Rogue')$q$, '42501', null, 'A cannot insert a household directly');
select throws_ok($q$delete from public.households$q$, '42501', null, 'A cannot delete a household');
select throws_ok($q$insert into public.invites (household_id, token, created_by, expires_at) values ((select v::uuid from t_kv where k = 'HA'), 'forged', 'aaaaaaaa-0000-4000-8000-00000000000a', now() + interval '1 day')$q$, '42501', null, 'A cannot insert an invite directly');

-- Uniqueness and cross-household references.
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'mon', 'dinner', (select v::uuid from t_kv where k = 'M_A'))$q$, '23505', null, 'duplicate (week_id, day, slot) is a unique violation');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_B'), 'tue', 'dinner', (select v::uuid from t_kv where k = 'M_A'))$q$, '23503', null, 'a week_meal cannot point at HB''s week');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_B'))$q$, '23503', null, 'a week_meal cannot point at HB''s meal');
select throws_ok($q$insert into public.week_item_state (household_id, week_id, item_key) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_B'), 'beans')$q$, '23503', null, 'a week_item_state cannot point at HB''s week');

-- Household functions.
select throws_ok($q$select public.create_household('Second')$q$, 'P0001', 'already_in_household', 'create_household fails for a user already in a household');

select lives_ok($q$insert into t_kv select 'TOKEN_A', public.create_invite()$q$, 'owner A can create an invite');
select matches((select v from t_kv where k = 'TOKEN_A'), '^[0-9a-f]{64}$', 'invite token is 32 random bytes of hex');
select is((select count(*)::int from public.invites where token = (select v from t_kv where k = 'TOKEN_A')), 1, 'owner A can read the invite');

-- Storage.
select is((select count(*)::int from storage.objects where bucket_id = 'meal-photos' and name like (select v from t_kv where k = 'HB') || '/%'), 0, 'A cannot see HB photos');
select is((select count(*)::int from storage.objects where bucket_id = 'meal-photos' and name like (select v from t_kv where k = 'HA') || '/%'), 1, 'A can see HA photos');
select throws_ok($q$insert into storage.objects (bucket_id, name) values ('meal-photos', (select v from t_kv where k = 'HB') || '/evil.jpg')$q$, '42501', null, 'A cannot upload into HB''s photo folder');
select lives_ok($q$insert into storage.objects (bucket_id, name) values ('meal-photos', (select v from t_kv where k = 'HA') || '/new.jpg')$q$, 'A can upload into HA''s photo folder');
select throws_ok($q$insert into storage.objects (bucket_id, name) values ('meal-photos', 'not-a-uuid/evil.jpg')$q$, '42501', null, 'a non-uuid folder is refused, not an error');
select throws_ok($q$insert into storage.objects (bucket_id, name) values ('meal-photos', 'loose.jpg')$q$, '42501', null, 'a photo outside any household folder is refused');
-- Storage blocks raw deletes unless this is set; the policy must still filter.
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'meal-photos' and name like (select v from t_kv where k = 'HB') || '/%';
update storage.objects set name = (select v from t_kv where k = 'HB') || '/renamed.jpg' where bucket_id = 'meal-photos' and name like (select v from t_kv where k = 'HB') || '/%';

reset role;

-- ---------------------------------------------------------------------------
-- As B: A's attempts left HB untouched, and B cannot see HA
-- ---------------------------------------------------------------------------
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');

select is((select budget_cents from public.households where id = (select v::uuid from t_kv where k = 'HB')), 20000, 'B cannot be changed by A: HB budget is untouched');
select is((select kroger_location_id from public.households where id = (select v::uuid from t_kv where k = 'HB')), null, 'A cannot set the HB Fred Meyer store');
select is((select prefer_organic from public.households where id = (select v::uuid from t_kv where k = 'HB')), false, 'A cannot turn on prefer organic for HB');
select is((select kroger_location_name from public.households where id = (select v::uuid from t_kv where k = 'HA')), null, 'B cannot see the HA store name');
select is((select count(*)::int from public.people where household_id = (select v::uuid from t_kv where k = 'HA')), 0, 'B sees no HA people');
select is((select count(*)::int from public.invites where household_id = (select v::uuid from t_kv where k = 'HA')), 0, 'B cannot read A''s invites');
select is((select count(*)::int from public.ai_usage), 1, 'B still has exactly its own ai_usage row');
select is((select count(*)::int from storage.objects where bucket_id = 'meal-photos' and name = (select v from t_kv where k = 'HB') || '/seed.jpg'), 1, 'B''s photo survived A''s delete and rename attempts');
select throws_ok($q$select public.accept_invite('valid-2')$q$, 'P0001', 'already_in_household', 'a user in a household cannot accept an invite');

reset role;

-- ---------------------------------------------------------------------------
-- As C: joining HA through an invite
-- ---------------------------------------------------------------------------
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');

select ok(not public.is_member((select v::uuid from t_kv where k = 'HA')), 'C is not yet a member of HA');
select is((select count(*)::int from public.people), 0, 'C sees no people before joining');
select throws_ok($q$select public.accept_invite('expired-token')$q$, 'P0001', 'invite_expired', 'an expired invite raises');
select throws_ok($q$select public.accept_invite('used-token')$q$, 'P0001', 'invite_used', 'a used invite raises');
select throws_ok($q$select public.accept_invite('no-such-token')$q$, 'P0001', 'invite_not_found', 'an unknown invite raises');
select throws_ok($q$select public.create_invite()$q$, 'P0001', 'not_owner', 'a user with no household cannot create invites');
select is((select public.accept_invite((select v from t_kv where k = 'TOKEN_A')))::text, (select v from t_kv where k = 'HA'), 'a valid invite joins C to HA');
select is((select count(*)::int from public.people), 2, 'C now sees HA''s people');
select is((select role from public.members where user_id = 'cccccccc-0000-4000-8000-00000000000c'), 'member', 'C joined as a member, not an owner');
select throws_ok($q$select public.create_invite()$q$, 'P0001', 'not_owner', 'a non-owner member cannot create invites');
select is((select count(*)::int from public.invites), 0, 'a non-owner member cannot read invites');
select throws_ok($q$select public.accept_invite('valid-2')$q$, 'P0001', 'already_in_household', 'C cannot accept a second invite');
select lives_ok($q$insert into public.people (household_id, name) values ((select v::uuid from t_kv where k = 'HA'), 'Added by C')$q$, 'a member can write household data');
update public.households set budget_cents = 12345 where id = (select v::uuid from t_kv where k = 'HA');
select is((select budget_cents from public.households), 12345, 'a member can update the household');
select lives_ok($q$update public.households set week_start = 'wed' where id = (select v::uuid from t_kv where k = 'HA')$q$, 'a member can set week_start to any day');
select throws_ok($q$update public.households set week_start = 'xyz' where id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'an invalid week_start violates the check');

reset role;

select is((select used_by from public.invites where token = (select v from t_kv where k = 'TOKEN_A')), 'cccccccc-0000-4000-8000-00000000000c'::uuid, 'the accepted invite is marked used by C');
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HA')), 2, 'A''s delete attempt left HA ai_usage intact');

-- ---------------------------------------------------------------------------
-- Busy nights and linked leftover nights (0020)
-- ---------------------------------------------------------------------------
create function pg_temp.rows_changed(q text) returns int language plpgsql as $$
declare n int;
begin
  execute q;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function pg_temp.rows_changed(text) to public;

insert into public.meals (household_id, name) values ((select v::uuid from t_kv where k = 'HA'), 'M-A2');
insert into t_kv select 'M_A2', id::text from public.meals where name = 'M-A2';
insert into public.weeks (household_id, week_start) values ((select v::uuid from t_kv where k = 'HA'), '2026-12-06');
insert into t_kv select 'W_A2', id::text from public.weeks where week_start = '2026-12-06';
insert into t_kv select 'MON_A', id::text from public.week_meals where week_id = (select v::uuid from t_kv where k = 'W_A') and day = 'mon';
insert into t_kv select 'MON_B', id::text from public.week_meals where week_id = (select v::uuid from t_kv where k = 'W_B') and day = 'mon';

select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

select is(pg_temp.rows_changed($q$update public.households set busy_days = array['tue'] where id = (select v::uuid from t_kv where k = 'HA')$q$), 1, 'A sets busy_days on HA');
select is((select busy_days from public.households where id = (select v::uuid from t_kv where k = 'HA')), array['tue'], 'HA busy_days reads back');
select is(pg_temp.rows_changed($q$update public.households set busy_days = array['tue'] where id = (select v::uuid from t_kv where k = 'HB')$q$), 0, 'A changes no HB household row');
reset role;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select busy_days from public.households where id = (select v::uuid from t_kv where k = 'HB')), '{}'::text[], 'HB busy_days is still empty');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$update public.households set busy_days = array['someday'] where id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'an unknown day violates the household check');
select throws_ok($q$update public.weeks set busy_days = array['someday'] where id = (select v::uuid from t_kv where k = 'W_A')$q$ , '23514', null, 'an unknown day violates the week check');
select throws_ok($q$update public.households set busy_days = array['sun','mon','tue','wed','thu','fri','sat','sun'] where id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'eight busy days violate the check');
select is(pg_temp.rows_changed($q$update public.weeks set busy_days = array['thu'] where id = (select v::uuid from t_kv where k = 'W_A')$q$), 1, 'A sets busy_days on an HA week');
select is(pg_temp.rows_changed($q$update public.weeks set busy_days = array['thu'] where id = (select v::uuid from t_kv where k = 'W_B')$q$), 0, 'A changes no HB week');

select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, '23514', null, 'leftovers need a doubled cooking night');
update public.week_meals set servings_override = 7.6 where id = (select v::uuid from t_kv where k = 'MON_A');
select lives_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, 'A adds a leftovers night');
reset role;
insert into t_kv select 'LEFT_A', id::text from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A');
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 1, 'C reads the leftovers night');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'thu', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, '23505', null, 'a cooking night gets one leftovers night');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'thu', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_B'))$q$, '23514', null, 'A cannot link leftovers to an HB night');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'thu', 'dinner', (select v::uuid from t_kv where k = 'M_A2'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, '23514', null, 'leftovers must be the same meal as the cooking night');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A2'), 'thu', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, '23514', null, 'leftovers must be in the same week as the cooking night');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'fri', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'LEFT_A'))$q$, '23514', null, 'leftovers cannot follow a leftovers night');
select throws_ok($q$update public.week_meals set leftover_of = id where id = (select v::uuid from t_kv where k = 'MON_A')$q$, '23514', null, 'a night cannot be its own leftovers');
reset role;
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'thu', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'))$q$, null, null, 'the superuser cannot cross households either');

select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
update public.week_meals set meal_id = (select v::uuid from t_kv where k = 'M_A2') where id = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 0, 'changing the cooking meal drops its leftovers night');
update public.week_meals set meal_id = (select v::uuid from t_kv where k = 'M_A') where id = (select v::uuid from t_kv where k = 'MON_A');

insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'));
update public.week_meals set meal_id = (select v::uuid from t_kv where k = 'M_A2'), servings_override = null where day = 'wed' and week_id = (select v::uuid from t_kv where k = 'W_A');
select is((select count(*)::int from public.week_meals where day = 'wed' and week_id = (select v::uuid from t_kv where k = 'W_A') and meal_id = (select v::uuid from t_kv where k = 'M_A2')), 1, 'a different dinner on a leftovers night stays');
select is((select leftover_of from public.week_meals where day = 'wed' and week_id = (select v::uuid from t_kv where k = 'W_A')), null, 'and becomes an ordinary dinner');

-- The cooking night's servings: doubling keeps the leftovers night, lowering or clearing cancels it.
delete from public.week_meals where day = 'wed' and week_id = (select v::uuid from t_kv where k = 'W_A');
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'));
update public.week_meals set servings_override = 8 where id = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 1, 'raising the cooking night servings keeps its leftovers night');
update public.week_meals set servings_override = 5.8 where id = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 0, 'lowering the cooking night servings cancels its leftovers night');
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'));
update public.week_meals set servings_override = null where id = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 0, 'clearing the cooking night servings cancels its leftovers night');
update public.week_meals set servings_override = 7.6 where id = (select v::uuid from t_kv where k = 'MON_A');
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'wed', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 0, (select v::uuid from t_kv where k = 'MON_A'));
update public.week_meals set updated_by = null where id = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 1, 'an unrelated update of the cooking night keeps its leftovers night');
update public.week_meals set day = 'thu' where leftover_of = (select v::uuid from t_kv where k = 'MON_A');
select is((select day from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 'thu', 'moving the leftovers night keeps it linked');
update public.week_meals set servings_override = 1.5 where leftover_of = (select v::uuid from t_kv where k = 'MON_A');
select is((select count(*)::int from public.week_meals where leftover_of = (select v::uuid from t_kv where k = 'MON_A')), 0, 'a leftovers night given servings becomes an ordinary dinner');
select is((select count(*)::int from public.week_meals where day = 'thu' and week_id = (select v::uuid from t_kv where k = 'W_A') and servings_override = 1.5), 1, 'and the row stays');
delete from public.week_meals where day = 'thu' and week_id = (select v::uuid from t_kv where k = 'W_A');

insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'tue', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 7.6);
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of)
  select household_id, week_id, 'thu', 'dinner', meal_id, 0, id from public.week_meals where day = 'tue' and week_id = (select v::uuid from t_kv where k = 'W_A');
delete from public.week_meals where day = 'tue' and week_id = (select v::uuid from t_kv where k = 'W_A');
select is((select count(*)::int from public.week_meals where day = 'thu' and week_id = (select v::uuid from t_kv where k = 'W_A')), 0, 'deleting a cooking night deletes its leftovers night');
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'tue', 'dinner', (select v::uuid from t_kv where k = 'M_A'), 7.6);
insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of)
  select household_id, week_id, 'thu', 'dinner', meal_id, 0, id from public.week_meals where day = 'tue' and week_id = (select v::uuid from t_kv where k = 'W_A');
update public.week_meals set week_id = (select v::uuid from t_kv where k = 'W_A2') where day = 'tue' and week_id = (select v::uuid from t_kv where k = 'W_A');
select is((select count(*)::int from public.week_meals where day = 'thu' and week_id = (select v::uuid from t_kv where k = 'W_A')), 0, 'moving a cooking night to another week drops its leftovers night');
reset role;

select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.week_meals where leftover_of is not null), 0, 'B sees no leftovers rows');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select busy_days from public.weeks$q$, '42501', null, 'anon cannot read weeks.busy_days');
reset role;
select ok(not has_function_privilege('authenticated', 'public.week_meals_leftover_check()', 'execute'), 'the leftover check function is not callable');
select ok(not has_function_privilege('authenticated', 'public.week_meals_leftover_tidy()', 'execute'), 'the leftover tidy function is not callable');

-- Put the household back as the later sections expect it.
delete from public.week_meals where household_id = (select v::uuid from t_kv where k = 'HA') and day <> 'mon';
delete from public.weeks where id = (select v::uuid from t_kv where k = 'W_A2');
delete from public.meals where id = (select v::uuid from t_kv where k = 'M_A2');
update public.households set busy_days = '{}' where id = (select v::uuid from t_kv where k = 'HA');
update public.weeks set busy_days = '{}' where id = (select v::uuid from t_kv where k = 'W_A');

-- ---------------------------------------------------------------------------
-- Family phase a (0009): allergies, meal facts, person changes, meal verdicts
-- ---------------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

select is((select count(*)::int from public.meal_verdicts), 1, 'A sees exactly the HA verdict');
select is((select count(*)::int from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB verdicts');
select throws_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'M_B'), '2026-11-24', 'skipped')$q$, '42501', null, 'A cannot insert a verdict into HB');
select throws_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'M_B'), '2026-11-24', 'skipped')$q$, '23503', null, 'a verdict cannot point at HB''s meal');
update public.meal_verdicts set status = 'answered', votes = '{"x":"up"}' where household_id = (select v::uuid from t_kv where k = 'HB');
update public.meal_verdicts set status = 'answered', votes = '{"x":"up"}' where household_id = (select v::uuid from t_kv where k = 'HA');
select is((select status from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HA')), 'answered', 'A can answer the HA verdict');

reset role;
-- An old time on A's answer (the trigger would stamp now()), so a skip that touched it would show.
alter table public.meal_verdicts disable trigger meal_verdicts_keep_answer;
update public.meal_verdicts set updated_at = '2000-01-01' where household_id = (select v::uuid from t_kv where k = 'HA');
alter table public.meal_verdicts enable trigger meal_verdicts_keep_answer;
insert into t_kv select 'V_A_CTID', ctid::text from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HA');
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');
select is((select status from public.meal_verdicts), 'answered', 'C, in the same household, reads the answer');
update public.meal_verdicts set status = 'skipped';
select is((select status from public.meal_verdicts), 'answered', 'a skip never downgrades an answer');
select is((select votes from public.meal_verdicts), '{"x":"up"}'::jsonb, 'the votes survive the skip');
select is((select updated_by from public.meal_verdicts), 'aaaaaaaa-0000-4000-8000-00000000000a'::uuid, '0019 a refused skip leaves who wrote the answer alone');
select is((select updated_at from public.meal_verdicts), '2000-01-01'::timestamptz, '0019 a refused skip leaves when it was written alone');
select is((select ctid::text from public.meal_verdicts), (select v from t_kv where k = 'V_A_CTID'), '0019 a refused skip writes no new row version');
update public.meal_verdicts set votes = '{"x":"down"}';
select is((select updated_by from public.meal_verdicts), 'cccccccc-0000-4000-8000-00000000000c'::uuid, 'the update is stamped with whoever made it');
select ok((select updated_at > '2000-01-01' from public.meal_verdicts), '0019 a real change is stamped with its time');
reset role;

select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'M_A'), '2026-11-25', 'answered')$q$, '23505', null, 'a second verdict for the same meal and day is a unique violation');
select throws_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'M_A'), '2026-11-24', 'maybe')$q$, '23514', null, 'an unknown verdict status violates the check');
select throws_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status, votes) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'M_A'), '2026-11-24', 'answered', '[]')$q$, '23514', null, 'votes must be an object');
select lives_ok($q$insert into public.meal_verdicts (household_id, meal_id, eaten_on, status, updated_by) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'M_A'), '2026-11-20', 'skipped', 'cccccccc-0000-4000-8000-00000000000c')$q$, 'A can insert a verdict even while naming someone else');
select is((select updated_by from public.meal_verdicts where eaten_on = '2026-11-20'), 'aaaaaaaa-0000-4000-8000-00000000000a'::uuid, 'the insert is stamped with whoever made it, not who the client named');
select throws_ok($q$delete from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '42501', null, 'nobody can delete a verdict, even in their own household');
select throws_ok($q$delete from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HB')$q$, '42501', null, 'A cannot delete an HB verdict');
select throws_ok($q$update public.meal_verdicts set household_id = (select v::uuid from t_kv where k = 'HB') where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '42501', null, 'A cannot move an HA verdict into HB');
select throws_ok($q$update public.meal_verdicts set meal_id = (select v::uuid from t_kv where k = 'M_B') where household_id = (select v::uuid from t_kv where k = 'HA') and eaten_on = '2026-11-20'$q$, '23503', null, 'A cannot point an HA verdict at an HB meal');

update public.people set allergies = array['tree nuts'] where household_id = (select v::uuid from t_kv where k = 'HA');
select is((select allergies from public.people where household_id = (select v::uuid from t_kv where k = 'HA') limit 1), array['tree nuts'], 'A can set allergies on HA people');
update public.people set allergies = array['tree nuts'] where household_id = (select v::uuid from t_kv where k = 'HB');
select throws_ok($q$update public.people set allergies = (select array_agg('f' || i) from generate_series(1, 31) i) where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, '31 allergies violate the check');

select throws_ok($q$update public.meals set method = 'microwave' where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'an unknown cook method violates the check');
select throws_ok($q$update public.meals set total_minutes = 0 where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'zero total minutes violates the check');
select throws_ok($q$update public.meals set rating = 9.2 where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'a rating above 5 violates the check');
select throws_ok($q$update public.meals set steps = '{}' where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'steps must be an array');
select throws_ok($q$update public.meals set person_changes = '{}' where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'person_changes must be an array');
select lives_ok($q$update public.meals set method = 'oven', total_minutes = 45, make_ahead = true, rating = 4.5, rating_count = 812, likes = 3, steps = '["Mix","Bake"]', person_changes = '[{"personId":"x","change":"leave_out"}]', facts_checked_at = now() where household_id = (select v::uuid from t_kv where k = 'HA')$q$, 'valid meal facts are accepted');
select is((select method || total_minutes::text || rating::text from public.meals where household_id = (select v::uuid from t_kv where k = 'HA')), 'oven454.5', 'the meal facts read back');
select is((select jsonb_array_length(steps) from public.meals where household_id = (select v::uuid from t_kv where k = 'HA')), 2, 'steps read back');
select lives_ok($q$update public.meals set photo_preview = 'data:image/webp;base64,AAAA', photo_width = 800 where household_id = (select v::uuid from t_kv where k = 'HA')$q$, '0017 a member can write a meal''s photo preview and width');
select is((select photo_width from public.meals where household_id = (select v::uuid from t_kv where k = 'HA')), 800, '0017 the photo width reads back');

reset role;

select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select status from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HB')), 'skipped', 'A''s update left the HB verdict alone');
select is((select votes from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HB')), '{}'::jsonb, 'A''s update left the HB votes alone');
select is((select count(*)::int from public.meals where household_id = (select v::uuid from t_kv where k = 'HB') and method is not null), 0, 'A''s update did not reach an HB meal');
select is((select count(*)::int from public.meals where household_id = (select v::uuid from t_kv where k = 'HB') and photo_preview is not null), 0, '0017 A''s preview write did not reach an HB meal (checked as B, who owns those rows)');
select throws_ok($q$update public.meals set photo_preview = 'http://x.test/a.png' where household_id = (select v::uuid from t_kv where k = 'HB')$q$, '23514', null, '0017 a preview must be a data:image/ URL');
select throws_ok($q$update public.meals set photo_width = -1 where household_id = (select v::uuid from t_kv where k = 'HB')$q$, '23514', null, '0017 a negative photo width violates the check');
select throws_ok($q$update public.meal_verdicts set household_id = (select v::uuid from t_kv where k = 'HA') where household_id = (select v::uuid from t_kv where k = 'HB')$q$, '42501', null, 'B cannot move an HB verdict into HA');
select is((select count(*)::int from public.meal_verdicts where household_id = (select v::uuid from t_kv where k = 'HA')), 0, 'B sees no HA verdicts');
select is((select allergies from public.people where household_id = (select v::uuid from t_kv where k = 'HB') limit 1), '{}'::text[], 'A''s update left HB allergies alone');
reset role;

select pg_temp.act_as(null);
select throws_ok($q$select count(*) from public.meal_verdicts$q$, '42501', null, 'anon cannot read meal_verdicts');
reset role;

-- New tables are not granted to anon or authenticated by default (audit SEC-9).
create table public.t_probe (id int);
select ok(not has_table_privilege('authenticated', 'public.t_probe', 'select'), 'a new table is not readable by authenticated by default');
select ok(not has_table_privilege('anon', 'public.t_probe', 'select'), 'a new table is not readable by anon by default');
drop table public.t_probe;

-- ---------------------------------------------------------------------------
-- Fred Meyer products and cart (0006)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

select is((select count(*)::int from public.kroger_matches where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees the HA kroger_matches row');
select is((select count(*)::int from public.item_product_choice where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees the HA item_product_choice row');
select is((select count(*)::int from public.price_observations where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees the HA price_observations row');
select is((select count(*)::int from public.cart_sends where household_id = (select v::uuid from t_kv where k = 'HA')), 1, 'A sees the HA cart_sends row');
select is((select count(*)::int from public.kroger_matches where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB kroger_matches');
select is((select count(*)::int from public.item_product_choice where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB item_product_choice');
select is((select count(*)::int from public.price_observations where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB price_observations');
select is((select count(*)::int from public.cart_sends where household_id = (select v::uuid from t_kv where k = 'HB')), 0, 'A sees no HB cart_sends');

select throws_ok($q$insert into public.kroger_matches (household_id, location_id, canonical, term) values ((select v::uuid from t_kv where k = 'HB'), '1', 'x', 'x')$q$, '42501', null, 'A cannot insert a kroger_matches row into HB');
select throws_ok($q$insert into public.item_product_choice (household_id, canonical, upc) values ((select v::uuid from t_kv where k = 'HB'), 'x', '0001111041700')$q$, '42501', null, 'A cannot insert an item_product_choice row into HB');
select throws_ok($q$insert into public.price_observations (household_id, location_id, upc, regular_cents) values ((select v::uuid from t_kv where k = 'HB'), '1', '0001111041700', 100)$q$, '42501', null, 'A cannot insert a price_observations row into HB');
select throws_ok($q$insert into public.cart_sends (household_id, week_id, modality) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'PICKUP')$q$, '42501', null, 'A cannot insert a cart_sends row into HB');
select throws_ok($q$delete from public.kroger_matches$q$, '42501', null, 'A cannot delete kroger_matches');
select throws_ok($q$delete from public.cart_sends$q$, '42501', null, 'A cannot delete cart_sends');

-- kroger_links: private to the person.
select lives_ok($q$insert into public.kroger_links (sealed, profile_id) values ('sealed-a', 'prof-a')$q$, 'A can store a kroger link');
select is((select count(*)::int from public.kroger_links), 1, 'A reads its own kroger link');
select throws_ok($q$insert into public.kroger_links (user_id, sealed) values ('bbbbbbbb-0000-4000-8000-00000000000b', 'x')$q$, '42501', null, 'A cannot store a link for B');

-- cart_sends: only the sender writes.
select throws_ok($q$insert into public.cart_sends (household_id, week_id, user_id, modality) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'cccccccc-0000-4000-8000-00000000000c', 'PICKUP')$q$, '42501', null, 'A cannot record a send as C');
select throws_ok($q$update public.cart_sends set profile_id = 'x'$q$, '42501', null, 'profile_id is not a granted column');
select lives_ok($q$insert into public.cart_sends (household_id, week_id, modality) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'DELIVERY')$q$, 'A can record its own send');
select throws_ok($q$insert into public.cart_sends (household_id, week_id, modality) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'DRONE')$q$, '23514', null, 'an unknown modality violates the check');
select lives_ok($q$update public.cart_sends set status = 'sent', total_cents = 500 where modality = 'DELIVERY'$q$, 'A can update its own send');

-- Spend guard for Kroger calls.
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 5), 5, 'kroger_spend counts 5');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 5), 10, 'kroger_spend adds to today''s total');
select throws_ok($q$select public.kroger_spend((select v::uuid from t_kv where k = 'HB'), 1)$q$, 'P0001', 'not_member', 'kroger_spend refuses another household');
select throws_ok($q$select public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 61)$q$, 'P0001', 'bad_count', 'kroger_spend refuses more than 60');
select throws_ok($q$select public.kroger_spend((select v::uuid from t_kv where k = 'HA'), -1)$q$, 'P0001', 'bad_count', 'kroger_spend refuses a negative count');
select throws_ok($q$insert into public.kroger_calls (household_id, day, calls) values ((select v::uuid from t_kv where k = 'HA'), '2000-01-01', 0)$q$, '42501', null, 'A cannot write kroger_calls');
select throws_ok($q$update public.kroger_calls set calls = 0$q$, '42501', null, 'A cannot reset kroger_calls');
select is((select calls from public.kroger_calls where household_id = (select v::uuid from t_kv where k = 'HA') and day = (now() at time zone 'utc')::date), 10, 'A can read its own call count');
select is(public.kroger_limited(), false, 'the all-households total is under the ceiling');
reset role;
update public.kroger_calls set calls = 395 where household_id = (select v::uuid from t_kv where k = 'HA');
update public.kroger_global_calls set calls = 395;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 10), 395, 'at 395 a request for 10 adds nothing and returns the current total');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 5), 400, 'a request that reaches exactly 400 is allowed');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HA'), 1), 400, 'at 400 nothing more is added');
reset role;
select is((select calls from public.kroger_global_calls), 400, 'one household never pushes the global total past its own 400');
update public.kroger_calls set calls = 10 where household_id = (select v::uuid from t_kv where k = 'HA');
update public.kroger_global_calls set calls = 10;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

-- Fulfillment and pack size.
update public.households set fulfillment = 'DELIVERY' where id = (select v::uuid from t_kv where k = 'HA');
select is((select fulfillment from public.households), 'DELIVERY', 'a member can set fulfillment');
select throws_ok($q$update public.households set fulfillment = 'DRONE' where id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'an unknown fulfillment violates the check');
select throws_ok($q$update public.week_item_state set pack_count = 100$q$, '23514', null, 'pack_count above 99 violates the check');
select lives_ok($q$update public.week_item_state set pack_count = 3$q$, 'pack_count 3 is accepted');

-- Size limits.
select throws_ok($q$insert into public.kroger_links (user_id, sealed) values ('aaaaaaaa-0000-4000-8000-00000000000a', repeat('x', 4000)) on conflict (user_id) do update set sealed = excluded.sealed$q$, '23514', null, 'a sealed token of 4000 characters is refused');
select throws_ok($q$insert into public.kroger_matches (household_id, location_id, canonical, term, candidates) values ((select v::uuid from t_kv where k = 'HA'), '70100001', 'big', 'big', (select jsonb_agg(md5(i::text)) from generate_series(1, 4000) i))$q$, '23514', null, 'oversized candidates are refused');

reset role;

-- The ceiling flips above 8,000 (superuser sets up the total).
update public.kroger_global_calls set calls = 8001;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.kroger_limited(), true, 'above 8,000 calls a day the ceiling reports limited');
reset role;

-- C is in HA: the link is private, the send is not C's to change.
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');
select is((select count(*)::int from public.kroger_links), 0, 'C cannot see A''s kroger link');
update public.kroger_links set sealed = 'x';
update public.cart_sends set status = 'failed';
select is((select count(*)::int from public.cart_sends where household_id = (select v::uuid from t_kv where k = 'HA')), 2, 'C sees HA''s sends');
reset role;
select is((select sealed from public.kroger_links where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 'sealed-a', 'C''s update left A''s link alone');
select is((select count(*)::int from public.cart_sends where status = 'failed'), 0, 'C''s update left A''s sends alone');

select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.kroger_links), 0, 'B cannot see A''s kroger link');
reset role;

select pg_temp.act_as(null);
select throws_ok($q$select count(*) from public.kroger_links$q$, '42501', null, 'anon cannot read kroger_links');
select throws_ok($q$select public.kroger_spend(gen_random_uuid(), 1)$q$, '42501', null, 'anon cannot call kroger_spend');
select throws_ok($q$select public.kroger_limited()$q$, '42501', null, 'anon cannot call kroger_limited');
reset role;


-- ---------------------------------------------------------------------------
-- As anon: nothing at all
-- ---------------------------------------------------------------------------
select pg_temp.act_as(null);

select throws_ok($q$select count(*) from public.people$q$, '42501', null, 'anon cannot read people');
select throws_ok($q$select count(*) from public.households$q$, '42501', null, 'anon cannot read households');
select throws_ok($q$select count(*) from public.invites$q$, '42501', null, 'anon cannot read invites');
select throws_ok($q$select public.create_household('Anon')$q$, '42501', null, 'anon cannot create a household');
select throws_ok($q$select public.accept_invite('valid-2')$q$, '42501', null, 'anon cannot accept an invite');
select throws_ok($q$select public.is_member(gen_random_uuid())$q$, '42501', null, 'anon cannot call is_member');
select is((select count(*)::int from storage.objects where bucket_id = 'meal-photos'), 0, 'anon sees no photos');
select throws_ok($q$insert into storage.objects (bucket_id, name) values ('meal-photos', 'x/y.jpg')$q$, '42501', null, 'anon cannot upload photos');

reset role;

-- ---------------------------------------------------------------------------
-- Spend guard (0003): non-negative usage, locked cap, ai_spend_since
-- ---------------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');

select throws_ok($q$insert into public.ai_usage (household_id, kind, model, cost_cents) values ((select v::uuid from t_kv where k = 'HA'), 'parse', 'x', -5)$q$, '23514', null, 'a negative cost_cents row is rejected');
select throws_ok($q$insert into public.ai_usage (household_id, kind, model, input_tokens) values ((select v::uuid from t_kv where k = 'HA'), 'parse', 'x', -1)$q$, '23514', null, 'negative input_tokens is rejected');
select throws_ok($q$insert into public.ai_usage (household_id, kind, model, output_tokens) values ((select v::uuid from t_kv where k = 'HA'), 'parse', 'x', -1)$q$, '23514', null, 'negative output_tokens is rejected');
select throws_ok($q$update public.households set ai_cap_cents = 999999 where id = (select v::uuid from t_kv where k = 'HA')$q$, '42501', null, 'a member cannot change ai_cap_cents');
select is(public.ai_spend_since((select v::uuid from t_kv where k = 'HA'), '-infinity'), (select coalesce(sum(cost_cents), 0) from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HA')), 'ai_spend_since sums the own household usage');
select throws_ok($q$select public.ai_spend_since((select v::uuid from t_kv where k = 'HB'), '-infinity')$q$, 'P0001', 'not_member', 'ai_spend_since refuses another household');

reset role;
select pg_temp.act_as(null);
select throws_ok($q$select public.ai_spend_since(gen_random_uuid(), '-infinity')$q$, '42501', null, 'anon cannot call ai_spend_since');
reset role;

-- ---------------------------------------------------------------------------
-- One spend guard for every paid call (0008): ai_gate, trusted, the untrusted Kroger pool
-- ---------------------------------------------------------------------------
reset role;
-- The local database may hold other untrusted usage from today: lift the pool so only the pool test hits it.
update public.spend_limits set untrusted_day_cents = 1000000000;
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
insert into t_kv select 'HD', public.create_household('Delta family')::text;
reset role;
select is((select ai_cap_cents from public.households where id = (select v::uuid from t_kv where k = 'HD')), 50, 'a new household starts with a 50 cent AI cap');
select is((select trusted from public.households where id = (select v::uuid from t_kv where k = 'HD')), false, 'a new household is not trusted');

select pg_temp.act_as(null);
select throws_ok($q$select public.ai_gate(gen_random_uuid(), 1)$q$, '42501', null, 'anon cannot call ai_gate');
select throws_ok($q$select public.create_invite()$q$, '42501', null, 'anon cannot call create_invite');
reset role;

select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'not_member', 'ai_gate refuses a household the caller is not in');
select throws_ok($q$select public.ai_gate((select v::uuid from t_kv where k = 'HA'), -1)$q$, 'P0001', 'bad_hold', 'ai_gate refuses a negative hold');
select throws_ok($q$update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HA')$q$, '42501', null, 'a member cannot make their own household trusted');
select throws_ok($q$select * from public.spend_limits$q$, '42501', null, 'members cannot read spend_limits');
reset role;

-- With 1 cent left: the first call holds it, the second is refused, and no real usage row appears.
update public.households set ai_cap_cents = 10 where id = (select v::uuid from t_kv where k = 'HB');
delete from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HB');
insert into public.ai_usage (household_id, kind, model, cost_cents) values ((select v::uuid from t_kv where k = 'HB'), 'parse', 'test', 9);
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'ok', 'with 1 cent left the first call is ok');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'cap', 'the second call is over the cap (the hold counts)');
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HB') and kind <> 'hold'), 1, 'the gate wrote no real usage row');
select throws_ok($q$delete from public.ai_usage$q$, '42501', null, 'a member cannot erase a hold');
reset role;
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HB') and kind = 'hold'), 1, 'exactly one hold was made');
update public.ai_usage set created_at = now() - interval '91 seconds' where household_id = (select v::uuid from t_kv where k = 'HB') and kind = 'hold';
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'ok', 'a hold 91 seconds old is no longer counted');
reset role;

-- Rate: per minute, then per day. D's zone is also unknown to Postgres: it falls back to Pacific.
update public.spend_limits set per_minute = 2;
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'ok', 'per_minute: first call ok');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'ok', 'per_minute: second call ok');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'slow', 'per_minute: the third call in a minute is slow');
reset role;
update public.spend_limits set per_minute = 20, per_day = 2;
update public.ai_usage set created_at = greatest(date_trunc('day', now() at time zone 'utc') at time zone 'utc', now() - interval '5 minutes')
  where household_id = (select v::uuid from t_kv where k = 'HD') and kind = 'hold';
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'slow', 'per_day: two holds today is the daily limit');
reset role;
update public.spend_limits set per_day = 300;
-- A name Postgres does not list can only be an old row now (a trigger refuses new ones): plant one.
set local session_replication_role = replica;
update public.households set time_zone = 'nonsense' where id = (select v::uuid from t_kv where k = 'HD');
set local session_replication_role = origin;
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'ok', 'an unknown time zone falls back instead of failing');
reset role;

-- The untrusted pool: busy for an untrusted household, ok for a trusted one.
update public.households set ai_cap_cents = 2000000000 where id = (select v::uuid from t_kv where k = 'HA');
update public.spend_limits set untrusted_day_cents = 1 + (
  select coalesce(sum(u.cost_cents), 0) from public.ai_usage u join public.households x on x.id = u.household_id
  where not x.trusted and u.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' and u.created_at <= now()
    and (u.kind <> 'hold' or u.created_at > now() - interval '90 seconds'));
insert into public.ai_usage (household_id, kind, model, cost_cents) values ((select v::uuid from t_kv where k = 'HA'), 'parse', 'test', 5);
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HA'), 1), 'busy', 'untrusted pool full: busy for an untrusted household');
reset role;
update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HA');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HA'), 1), 'ok', 'untrusted pool full: ok for a trusted household');
reset role;

-- Spoonacular searches count: strangers fill the shared pool with them, and then get busy; a trusted one searches on.
update public.households set trusted = false where id = (select v::uuid from t_kv where k = 'HA');
update public.spend_limits set untrusted_day_cents = 1 + (
  select coalesce(sum(u.cost_cents), 0) from public.ai_usage u join public.households x on x.id = u.household_id
  where not x.trusted and u.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' and u.created_at <= now()
    and (u.kind <> 'hold' or u.created_at > now() - interval '90 seconds'));
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select lives_ok($q$insert into public.ai_usage (household_id, kind, model, cost_cents) values ((select v::uuid from t_kv where k = 'HD'), 'search', 'spoonacular', 0.5), ((select v::uuid from t_kv where k = 'HD'), 'search', 'spoonacular', 0.5)$q$, 'a member records two Spoonacular searches');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'busy', 'two Spoonacular searches fill the untrusted pool: busy');
reset role;
update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HA');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HA'), 1), 'ok', 'a trusted household still gets through the full pool');
reset role;
update public.spend_limits set untrusted_day_cents = 1000000000;
update public.households set trusted = false where id = (select v::uuid from t_kv where k = 'HD');

-- Members cannot choose created_at or id, and a future-dated row counts for nothing.
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select throws_ok($q$insert into public.ai_usage (household_id, kind, model, created_at) values ((select v::uuid from t_kv where k = 'HD'), 'parse', 'x', now() + interval '1 day')$q$, '42501', null, 'a member cannot set created_at on a usage row');
select throws_ok($q$insert into public.ai_usage (id, household_id, kind, model) values (gen_random_uuid(), (select v::uuid from t_kv where k = 'HD'), 'parse', 'x')$q$, '42501', null, 'a member cannot set the id of a usage row');
reset role;
update public.spend_limits set untrusted_day_cents = 1 + (
  select coalesce(sum(u.cost_cents), 0) from public.ai_usage u join public.households x on x.id = u.household_id
  where not x.trusted and u.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' and u.created_at <= now()
    and (u.kind <> 'hold' or u.created_at > now() - interval '90 seconds'));
insert into public.ai_usage (household_id, kind, model, cost_cents, created_at) values ((select v::uuid from t_kv where k = 'HD'), 'parse', 'test', 50, now() + interval '1 day');
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'ok', 'a future-dated row does not count toward the pool');
reset role;
update public.spend_limits set untrusted_day_cents = 1000000000;

-- A direct call cannot hold more than 5 cents.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HA'), 100), 'ok', 'a big hold is accepted');
reset role;
select is((select count(*)::int from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HA') and kind = 'hold' and cost_cents = 5), 1, 'and clamped to 5 cents');

-- One row cannot cost more than 50 cents, so one inserted row cannot fill the shared pool.
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select throws_ok($q$insert into public.ai_usage (household_id, kind, model, cost_cents) values ((select v::uuid from t_kv where k = 'HD'), 'parse', 'x', 51)$q$, '23514', null, 'a usage row over 50 cents is refused');
reset role;
select ok(not has_function_privilege('anon', 'public.households_check_time_zone()', 'execute') and not has_function_privilege('authenticated', 'public.households_check_time_zone()', 'execute') and not has_function_privilege('public', 'public.households_check_time_zone()', 'execute'), 'nobody can call the time zone trigger function directly');

-- Trusted households get the higher rate limits.
delete from public.ai_usage where household_id = (select v::uuid from t_kv where k = 'HB') and kind = 'hold';
update public.households set trusted = true, ai_cap_cents = 2000000000 where id = (select v::uuid from t_kv where k = 'HB');
update public.spend_limits set per_minute = 1, trusted_per_minute = 2;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'ok', 'trusted per_minute: first call ok');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'ok', 'trusted per_minute: the second is ok where an untrusted household would be slow');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HB'), 1), 'slow', 'trusted per_minute: the third is slow');
reset role;
update public.spend_limits set per_minute = 20, trusted_per_minute = 60;

-- A time zone Postgres does not list cannot be stored.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$update public.households set time_zone = 'nonsense' where id = (select v::uuid from t_kv where k = 'HA')$q$, '23514', null, 'a member cannot set an unknown time zone');
select lives_ok($q$update public.households set time_zone = 'Europe/Paris' where id = (select v::uuid from t_kv where k = 'HA')$q$, 'a listed time zone is accepted');
reset role;

-- No spend_limits row means the defaults, not no limits.
delete from public.spend_limits;
-- (trusted, so the answer does not depend on how much untrusted usage the local database holds today)
update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HD');
update public.ai_usage set created_at = now() - interval '2 days' where household_id = (select v::uuid from t_kv where k = 'HD') and kind = 'hold';
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.ai_gate((select v::uuid from t_kv where k = 'HD'), 1), 'ok', 'with no spend_limits row ai_gate still answers, on the defaults');
reset role;
insert into public.spend_limits default values;
update public.spend_limits set untrusted_day_cents = 1000000000;
update public.households set trusted = false where id = (select v::uuid from t_kv where k = 'HD');

-- The untrusted Kroger pool (600 a day for all untrusted households together).
update public.kroger_global_calls set untrusted_calls = 598 where day = (now() at time zone 'utc')::date;
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HD'), 3), 0, 'Kroger pool: 3 more past 598 is refused, the household total is unchanged');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HD'), 2), 2, 'Kroger pool: exactly 600 is allowed');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HD'), 1), 2, 'Kroger pool: full, nothing more is added');
reset role;
update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HD');
select pg_temp.act_as('dddddddd-0000-4000-8000-00000000000d');
select is(public.kroger_spend((select v::uuid from t_kv where k = 'HD'), 1), 3, 'Kroger pool: a trusted household is not held by it');
reset role;
select is((select untrusted_calls from public.kroger_global_calls where day = (now() at time zone 'utc')::date), 600, 'a trusted household adds nothing to the untrusted pool');

-- Every table in public has row-level security, and none is granted to anon or PUBLIC.
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity), 0, 'every table in public has row-level security');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace,
  lateral aclexplode(c.relacl) a
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and a.grantee in (0, (select oid from pg_roles where rolname = 'anon'))), 0, 'no table in public is granted to anon or PUBLIC');

-- ---------------------------------------------------------------------------
-- Photo bucket limits (0005)
-- ---------------------------------------------------------------------------
select is((select file_size_limit from storage.buckets where id = 'meal-photos'), 5242880::bigint, 'meal-photos is capped at 5 MB');
select is((select allowed_mime_types from storage.buckets where id = 'meal-photos'), array['image/jpeg'], 'meal-photos accepts only JPEG');

-- Migration 0007: old 'food#kind' flag rows fold into one row per food (the statement is repeated here,
-- since migrations have already run by now).
reset role;
insert into public.week_item_state (household_id, week_id, item_key, have_it) values
  ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'beans#mass', true);
insert into public.week_item_state (household_id, week_id, item_key, checked) values
  ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'beans#count:can', true);
with old as (
  delete from public.week_item_state
  where item_key ~ '#(mass|volume|count(:.*)?)$'
  returning household_id, week_id,
            regexp_replace(item_key, '#(mass|volume|count(:.*)?)$', '') as food,
            have_it, checked, outside_budget
), folded as (
  select household_id, week_id, food,
         bool_or(have_it) as have_it, bool_or(checked) as checked, bool_or(outside_budget) as outside_budget
  from old group by household_id, week_id, food
)
insert into public.week_item_state (household_id, week_id, item_key, have_it, checked, outside_budget)
select household_id, week_id, food, have_it, checked, outside_budget from folded
on conflict (week_id, item_key) do nothing;
select is((select count(*)::int from public.week_item_state where item_key like 'beans%'), 1, '0007 folds the old beans rows into one row');
select ok((select have_it and checked from public.week_item_state where item_key = 'beans'), '0007 keeps both flags on the folded beans row');
select is((select count(*)::int from public.week_item_state where item_key like '%#%'), 0, '0007 leaves no row keyed food#kind');

-- 0016: tidy stored food names (NFC, collapsed spaces, trimmed, lower case); a clash keeps the newest row.
insert into public.always_have (household_id, canonical, created_at) values
  ((select v::uuid from t_kv where k = 'HA'), E'Olive   Oil ', now() - interval '2 days'),
  ((select v::uuid from t_kv where k = 'HA'), 'olive oil', now() - interval '1 day'),
  ((select v::uuid from t_kv where k = 'HA'), E'jalapen\u0303o', now());
insert into public.item_product_choice (household_id, canonical, search_term, updated_at) values
  ((select v::uuid from t_kv where k = 'HA'), E'black  pepper', 'old words', now() - interval '3 days'),
  ((select v::uuid from t_kv where k = 'HA'), 'black pepper', 'new words', now() - interval '1 day');
insert into public.item_product_choice (household_id, canonical, search_term, updated_at) values
  ((select v::uuid from t_kv where k = 'HA'), E'brown  sugar', 'kept words', now()),
  ((select v::uuid from t_kv where k = 'HA'), 'brown sugar', 'older words', now() - interval '5 days');
insert into public.week_item_state (household_id, week_id, item_key, have_it) values
  ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), E'Sea  Salt', true);
insert into public.item_product_choice (household_id, canonical, upc, search_term, updated_at) values
  ((select v::uuid from t_kv where k = 'HA'), E'red  lentils', '1111111111111', 'old lentils', now() - interval '4 days'),
  ((select v::uuid from t_kv where k = 'HA'), 'red lentils', null, null, now());
insert into public.week_item_state (household_id, week_id, item_key, have_it, checked, outside_budget, pack_count, created_at) values
  ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), E'oat  milk', true, false, false, 3, now() - interval '2 days'),
  ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'oat milk', false, true, false, null, now());
insert into public.item_product_choice (household_id, canonical, upc, search_term, updated_at) values
  ((select v::uuid from t_kv where k = 'HA'), E'black  beans', '1231231231231', null, now() - interval '2 days'),
  ((select v::uuid from t_kv where k = 'HA'), 'black beans', null, 'organic black beans', now());
select public.tidy_food_names();
select is((select count(*)::int from public.always_have where canonical = 'olive oil' and household_id = (select v::uuid from t_kv where k = 'HA')), 1, '0016 merges the two olive oil rows into one');
select is((select count(*)::int from public.always_have where canonical = E'jalape\u00f1o'), 1, '0016 rewrites an NFD name as NFC');
select is((select count(*)::int from public.always_have where canonical <> public.tidy_food(canonical)), 0, '0016 leaves no untidy always_have name');
select is((select search_term from public.item_product_choice where canonical = 'black pepper' and household_id = (select v::uuid from t_kv where k = 'HA')), 'new words', '0016 keeps the newest row when names clash (tidy row newer)');
select is((select search_term from public.item_product_choice where canonical = 'brown sugar' and household_id = (select v::uuid from t_kv where k = 'HA')), 'kept words', '0016 keeps the newest row when names clash (untidy row newer)');
select is((select have_it from public.week_item_state where item_key = 'sea salt'), true, '0016 tidies a week_item_state key');
create temp table t_tidy_before as
  select (select count(*) from public.always_have) a, (select count(*) from public.item_product_choice) c, (select count(*) from public.week_item_state) w,
         (select string_agg(canonical, ',' order by canonical) from public.always_have) names;
select public.tidy_food_names();
select is((select upc from public.item_product_choice where canonical = 'red lentils' and household_id = (select v::uuid from t_kv where k = 'HA')), '1111111111111', '0016 keeps a chosen product when the newest row has none');
select is((select search_term from public.item_product_choice where canonical = 'red lentils' and household_id = (select v::uuid from t_kv where k = 'HA')), 'old lentils', '0016 keeps the wording when the newest row has none');
select is((select search_term from public.item_product_choice where canonical = 'black beans' and household_id = (select v::uuid from t_kv where k = 'HA')), 'organic black beans', '0016 keeps a newer search wording');
select is((select upc from public.item_product_choice where canonical = 'black beans' and household_id = (select v::uuid from t_kv where k = 'HA')), null, '0016 does not bring back a product a newer search cleared');
select is((select count(*)::int from public.week_item_state where item_key = 'oat milk'), 1, '0016 folds two oat milk rows into one');
select ok((select have_it and checked and not outside_budget and pack_count = 3 from public.week_item_state where item_key = 'oat milk'), '0016 keeps every tick and the pack count when folding');
select ok((select a = (select count(*) from public.always_have) and c = (select count(*) from public.item_product_choice)
                  and w = (select count(*) from public.week_item_state)
                  and names = (select string_agg(canonical, ',' order by canonical) from public.always_have) from t_tidy_before),
          '0016 run twice changes nothing');

select ok(not has_function_privilege('anon', 'public.tidy_food(text)', 'execute') and not has_function_privilege('authenticated', 'public.tidy_food(text)', 'execute') and not has_function_privilege('public', 'public.tidy_food(text)', 'execute'), '0016 tidy_food is not callable by anon or signed-in people');
select ok((select 'search_path=""' = any(proconfig) from pg_catalog.pg_proc where oid = 'public.tidy_food_names()'::regprocedure),
          '0016 tidy_food_names runs with an empty search_path');
select ok(not has_function_privilege('anon', 'public.tidy_food_names()', 'execute') and not has_function_privilege('authenticated', 'public.tidy_food_names()', 'execute') and not has_function_privilege('public', 'public.tidy_food_names()', 'execute'), '0016 tidy_food_names is not callable by anon or signed-in people');

-- 0018: the column is there, a boolean, never null, false by default.
select col_type_is('public', 'households', 'prefer_organic', 'boolean', '0018 adds households.prefer_organic as a boolean');
select col_not_null('public', 'households', 'prefer_organic', '0018 prefer_organic is not null');
select col_default_is('public', 'households', 'prefer_organic', 'false', '0018 prefer_organic defaults to false');
select col_not_null('public', 'kroger_matches', 'organic_fallback', '0018 kroger_matches.organic_fallback is not null');
select col_default_is('public', 'kroger_matches', 'organic_fallback', 'false', '0018 organic_fallback defaults to false');

-- 0019: people.updated_at moves on every save, is never the client's, and a save made from a stale read matches nothing.
select col_not_null('public', 'people', 'updated_at', '0019 people.updated_at is not null');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
insert into t_kv select 'P_A_READ', updated_at::text from public.people where name = 'P-A';
update public.people set appetite = 1.25, updated_at = '2000-01-01' where name = 'P-A';
select ok((select updated_at > (select v::timestamptz from t_kv where k = 'P_A_READ') from public.people where name = 'P-A'),
          '0019 a save moves updated_at on, whatever the client sent');
-- The other phone saves from the read it made before that save: it matches no row and changes nothing.
update public.people set appetite = 0.75
  where name = 'P-A' and updated_at = (select v::timestamptz from t_kv where k = 'P_A_READ');
select is((select appetite from public.people where name = 'P-A'), 1.25::numeric, '0019 a save from a stale read changes nothing');
-- A save from the current read goes through.
insert into t_kv select 'P_A_NOW', updated_at::text from public.people where name = 'P-A';
update public.people set appetite = 0.75
  where name = 'P-A' and updated_at = (select v::timestamptz from t_kv where k = 'P_A_NOW');
select is((select appetite from public.people where name = 'P-A'), 0.75::numeric, '0019 a save from the current read goes through');
select lives_ok($q$insert into public.people (household_id, name, updated_at) values ((select v::uuid from t_kv where k = 'HA'), 'Guest', '2000-01-01')$q$, '0019 a person can be added');
select ok((select updated_at > '2001-01-01' from public.people where name = 'Guest'), '0019 a new person''s updated_at is the database''s, not the client''s');
delete from public.people where name = 'Guest';
-- 0019: each won't-eat food and each allergy is 1 to 40 characters, in the database too.
select throws_ok($q$update public.people set dislikes = array['olives', repeat('x', 41)] where name = 'P-A'$q$, '23514', null, '0019 a won''t-eat food over 40 characters is refused');
select throws_ok($q$update public.people set allergies = array['']::text[] where name = 'P-A'$q$, '23514', null, '0019 an empty allergy is refused');
select throws_ok($q$update public.people set allergies = array['   ']::text[] where name = 'P-A'$q$, '23514', null, '0019 an allergy of only spaces is refused');
select throws_ok($q$insert into public.people (household_id, name, allergies) values ((select v::uuid from t_kv where k = 'HA'), 'Guest', array[repeat('y', 41)])$q$, '23514', null, '0019 a new person with an allergy over 40 characters is refused');
select lives_ok($q$update public.people set dislikes = array[repeat('x', 40)], allergies = array['tree nuts'] where name = 'P-A'$q$, '0019 40 characters is allowed');
reset role;
select ok((select 'search_path=""' = any(proconfig) from pg_catalog.pg_proc where oid = 'public.people_touch()'::regprocedure),
          '0019 people_touch runs with an empty search_path');
select ok(not has_function_privilege('anon', 'public.people_touch()', 'execute') and not has_function_privilege('authenticated', 'public.people_touch()', 'execute') and not has_function_privilege('public', 'public.people_touch()', 'execute'), '0019 people_touch is not callable by anon or signed-in people');
select ok((select 'search_path=""' = any(proconfig) from pg_catalog.pg_proc where oid = 'public.people_food_lists_check()'::regprocedure),
          '0019 people_food_lists_check runs with an empty search_path');
select ok(not has_function_privilege('anon', 'public.people_food_lists_check()', 'execute') and not has_function_privilege('authenticated', 'public.people_food_lists_check()', 'execute') and not has_function_privilege('public', 'public.people_food_lists_check()', 'execute'), '0019 people_food_lists_check is not callable by anon or signed-in people');

-- 0021: a household marks its own dinner as a regular, and only its own.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is(pg_temp.rows_changed($q$update public.meals set is_regular = true where id = (select v::uuid from t_kv where k = 'M_A')$q$), 1, '0021 A marks an HA meal as a regular');
select is((select is_regular from public.meals where id = (select v::uuid from t_kv where k = 'M_A')), true, '0021 the regular mark reads back');
select is(pg_temp.rows_changed($q$update public.meals set is_regular = true where id = (select v::uuid from t_kv where k = 'M_B')$q$), 0, '0021 A changes no HB meal');
reset role;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select is_regular from public.meals where id = (select v::uuid from t_kv where k = 'M_B')), false, '0021 the HB meal is still not a regular');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$update public.meals set is_regular = true$q$, '42501', null, '0021 anon cannot mark a meal as a regular');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
insert into public.meals (household_id, name) values ((select v::uuid from t_kv where k = 'HA'), 'M-A-0021');
select is((select is_regular from public.meals where name = 'M-A-0021'), false, '0021 a new meal is not a regular');
reset role;

-- 0022: this week's use-it-up foods. Members of the household only, at most 12 a week, lower case and trimmed.
-- The 0020 section removed its second HA week, so W_A2 points at a fresh one here.
insert into public.weeks (household_id, week_start) values ((select v::uuid from t_kv where k = 'HA'), '2026-12-06');
update t_kv set v = (select id::text from public.weeks where household_id = (select v::uuid from t_kv where k = 'HA') and week_start = '2026-12-06') where k = 'W_A2';
insert into public.week_use_up (household_id, week_id, food)
  values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'zucchini');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'zucchini')$q$, '0022 A adds a food to an HA week');
select is((select count(*)::int from public.week_use_up), 1, '0022 A sees only its own household''s food');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'brie')$q$, '42501', null, '0022 A cannot add a food to HB');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_B'), 'brie')$q$, '23503', null, '0022 A cannot put an HA food on another household''s week');
select is(pg_temp.rows_changed($q$delete from public.week_use_up where week_id = (select v::uuid from t_kv where k = 'W_B')$q$), 0, '0022 A removes no HB food');
reset role;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.week_use_up where food = 'zucchini'), 1, '0022 HB''s food is still there');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'zucchini')$q$, '23505', null, '0022 a food is on a week once');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'Zucchini')$q$, '23514', null, '0022 a food is stored lower case');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), repeat('x', 41))$q$, '23514', null, '0022 a food over 40 characters is refused');
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), '')$q$, '23514', null, '0022 an empty food is refused');
insert into public.week_use_up (household_id, week_id, food, added_by)
  values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'brie', 'cccccccc-0000-4000-8000-00000000000c');
select is((select added_by from public.week_use_up where food = 'brie' and week_id = (select v::uuid from t_kv where k = 'W_A')), 'aaaaaaaa-0000-4000-8000-00000000000a'::uuid, '0022 who added a food is whoever is signed in, not the client''s value');
reset role;
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');
select is(pg_temp.rows_changed($q$delete from public.week_use_up where food = 'brie' and week_id = (select v::uuid from t_kv where k = 'W_A')$q$), 1, '0022 another member takes a food off');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$update public.week_use_up set food = 'kale'$q$, '42501', null, '0022 a food cannot be changed, only added or taken off');
insert into public.week_use_up (household_id, week_id, food)
  select (select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'f' || lpad(n::text, 2, '0')
  from generate_series(1, 11) n;
select throws_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'f12')$q$, '23514', 'use_up_full', '0022 a 13th food on a week is refused');
select lives_ok($q$insert into public.week_use_up (household_id, week_id, food) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A2'), 'zucchini')$q$, '0022 a new week has its own list');
select is((select count(*)::int from (select 1 from public.weeks where id = (select v::uuid from t_kv where k = 'W_A') for no key update) s), 1, '0022 a member can take the week lock the 12-food trigger takes');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.week_use_up$q$, '42501', null, '0022 anon cannot read use-it-up foods');
reset role;
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_use_up'), '0022 week_use_up is in the realtime publication');
select ok((select 'search_path=""' = any(proconfig) and not prosecdef from pg_catalog.pg_proc where oid = 'public.week_use_up_limit()'::regprocedure)
          and not has_function_privilege('anon', 'public.week_use_up_limit()', 'execute') and not has_function_privilege('authenticated', 'public.week_use_up_limit()', 'execute') and not has_function_privilege('public', 'public.week_use_up_limit()', 'execute'),
          '0022 week_use_up_limit runs as the caller, with an empty search_path, and nobody can call it directly');
select ok((select count(*) = 3 and bool_and(roles = '{authenticated}'::name[]) from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'week_use_up'),
          '0022 the three week_use_up policies apply to signed-in members only');

-- 0023: store prices behind a single-use cron token. Fixtures as the superuser: HA and HB share store 70100001; HX
-- (no members, not trusted) uses 70100002. Tokens are inserted as digests: T1 basket, T2 basket but expired, T3 for
-- another job, T4 basket and never claimed. PT is Pacific today and AW its ad week.
-- The 0008 section above leaves HA and HB trusted; they are made untrusted here so the store-cap tests below know which
-- stores rank first (trusted stores first, then the oldest).
update public.households set kroger_location_id = '70100001', trusted = false where id in ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'HB'));
with x as (insert into public.households (name, kroger_location_id) values ('X family', '70100002') returning id)
insert into t_kv select 'HX', id::text from x;
insert into t_kv values ('T1', repeat('a', 64)), ('T2', repeat('b', 64)), ('T3', repeat('c', 64)), ('T4', repeat('e', 64)),
  ('PT', ((now() at time zone 'America/Los_Angeles')::date)::text);
insert into t_kv select 'AW', public.ad_week_start((select v::date from t_kv where k = 'PT'))::text;
insert into public.cron_tokens (token_hash, job, expires_at) values
  (extensions.digest(repeat('a', 64), 'sha256'), 'basket', now() + interval '10 minutes'),
  (extensions.digest(repeat('b', 64), 'sha256'), 'basket', now() - interval '1 minute'),
  (extensions.digest(repeat('c', 64), 'sha256'), 'reminders', now() + interval '10 minutes'),
  (extensions.digest(repeat('e', 64), 'sha256'), 'basket', now() + interval '10 minutes');
create temp table t_rows (k text primary key, j jsonb not null);
grant all on t_rows to public;
insert into t_rows values
  ('good', '[{"food":"chicken thighs","upc":"0020000000101","name":"Heritage Farm Boneless Skinless Chicken Thighs","sizeText":"1 lb","size":null,"soldBy":"WEIGHT","regularCents":399,"promoCents":299}]'),
  ('good_and_bad', '[{"food":"chicken thighs","upc":"0020000000101","name":"Heritage Farm Boneless Skinless Chicken Thighs","sizeText":"1 lb","size":null,"soldBy":"WEIGHT","regularCents":399,"promoCents":299},
                     {"food":"chicken thighs","upc":"002000000010","name":"Twelve digit UPC","sizeText":"1 lb","size":null,"soldBy":"WEIGHT","regularCents":399,"promoCents":null}]'),
  ('eggs', '[{"food":"eggs","upc":"0001111060933","name":"Kroger Grade A Large Eggs","sizeText":"12 ct","size":{"amount":12,"kind":"count"},"soldBy":"UNIT","regularCents":349,"promoCents":349}]');

-- Nobody reads or writes the three tables through the API.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$select * from public.store_basket_prices$q$, '42501', null, '0023 a member cannot read store_basket_prices');
select throws_ok($q$insert into public.store_basket_prices (location_id, food, upc, name, sold_by, regular_cents, seen_on) values ('70100001', 'eggs', '0001111060933', 'Eggs', 'UNIT', 1, current_date)$q$, '42501', null, '0023 a member cannot write store_basket_prices');
select throws_ok($q$select * from public.basket_misses$q$, '42501', null, '0023 a member cannot read basket_misses');
select throws_ok($q$select * from public.cron_tokens$q$, '42501', null, '0023 a member cannot read cron_tokens');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.store_basket_prices$q$, '42501', null, '0023 anon cannot read store_basket_prices');

-- cron_ok: a token is claimed once, for its own job, before it expires; anything else is false.
select ok(public.cron_ok((select v from t_kv where k = 'T1'), 'basket'), '0023 cron_ok claims a fresh token');
select ok(not public.cron_ok((select v from t_kv where k = 'T1'), 'basket'), '0023 cron_ok claims a token only once');
select ok(not public.cron_ok((select v from t_kv where k = 'T2'), 'basket'), '0023 cron_ok refuses an expired token');
select ok(not public.cron_ok((select v from t_kv where k = 'T3'), 'basket'), '0023 cron_ok refuses a token made for another job');
select ok(not public.cron_ok(repeat('d', 64), 'basket') and not public.cron_ok(null, 'basket')
          and not public.cron_ok(upper((select v from t_kv where k = 'T4')), 'basket'),
          '0023 cron_ok refuses an unknown, a null and an upper-case token');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$select public.cron_ok(repeat('e', 64), 'basket')$q$, '42501', null, '0023 a member cannot call cron_ok');
reset role;

-- basket_write: only with a claimed, unexpired token, only for a household's store; bad rows are skipped.
select pg_temp.act_as(null);
select is(public.basket_write((select v from t_kv where k = 'T4'), '70100001', (select j from t_rows where k = 'good'), '{}'), 0, '0023 basket_write writes nothing with an unclaimed token');
select is(public.basket_write((select v from t_kv where k = 'T1'), '70100001', (select j from t_rows where k = 'good_and_bad'), '{}'), 1, '0023 basket_write skips a 12-digit UPC row and writes the good one');
reset role;
select is((select count(*)::int from public.store_basket_prices where location_id = '70100001'), 1, '0023 exactly one price row for the store');
select pg_temp.act_as(null);
insert into t_kv select 'W_EGGS', public.basket_write((select v from t_kv where k = 'T1'), '70100001', (select j from t_rows where k = 'eggs'), '{}')::text;
reset role;
select ok((select v from t_kv where k = 'W_EGGS') = '1'
          and (select promo_cents is null from public.store_basket_prices where location_id = '70100001' and upc = '0001111060933'),
          '0023 a promo equal to the regular price is stored as no promo');
select pg_temp.act_as(null);
select is(public.basket_write((select v from t_kv where k = 'T1'), '99999998', (select j from t_rows where k = 'good'), '{}'), 0, '0023 basket_write writes nothing for a store no household uses');
select is(public.basket_write((select v from t_kv where k = 'T2'), '70100001', (select j from t_rows where k = 'good'), '{}'), 0, '0023 basket_write writes nothing with an expired token');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select throws_ok($q$select public.basket_write(repeat('a', 64), '70100001', '[]', '{}')$q$, '42501', null, '0023 a member cannot call basket_write');
select throws_ok($q$select * from public.basket_due(repeat('a', 64), array['eggs'], 10)$q$, '42501', null, '0023 a member cannot call basket_due');
reset role;

-- basket_due: what is still to look up this week, per store.
select pg_temp.act_as(null);
select is((select count(*)::int from public.basket_due((select v from t_kv where k = 'T1'), array['chicken thighs', 'bell peppers', 'eggs'], 10, '70100002')), 3, '0023 basket_due lists every food for a store with no prices');
select is((select array_agg(food) from public.basket_due((select v from t_kv where k = 'T1'), array['chicken thighs', 'bell peppers', 'eggs'], 10, '70100001')), array['bell peppers'], '0023 basket_due leaves out foods the store already has this week');
select public.basket_write((select v from t_kv where k = 'T1'), '70100001', '[]', array['bell peppers']);
select is((select count(*)::int from public.basket_due((select v from t_kv where k = 'T1'), array['chicken thighs', 'bell peppers', 'eggs'], 10, '70100001')), 0, '0023 a fresh miss is not looked up again');
reset role;
update public.basket_misses set missed_on = (select v::date from t_kv where k = 'PT') - 3 where location_id = '70100001' and food = 'bell peppers';
select pg_temp.act_as(null);
select is((select count(*)::int from public.basket_due((select v from t_kv where k = 'T1'), array['chicken thighs', 'bell peppers', 'eggs'], 10, '70100001')), 1, '0023 a miss from 3 days ago is looked up again');
select is((select count(*)::int from public.basket_due(repeat('d', 64), array['chicken thighs', 'bell peppers', 'eggs'], 10, '70100002')), 0, '0023 basket_due returns nothing for a wrong token');
select is((select count(*)::int from public.basket_due((select v from t_kv where k = 'T1'), array['chicken thighs', 'bell peppers', 'eggs'], 61, '70100002')), 0, '0023 basket_due returns nothing for more than 60 rows');
select is((select count(*)::int from public.basket_due((select v from t_kv where k = 'T1'), array(select 'food ' || g from generate_series(1, 201) g), 10, '70100002')), 0, '0023 basket_due returns nothing for more than 200 foods');
reset role;
-- The store cap and its order: 11 untrusted households on their own stores, older than every household there is, so
-- with HA, HB and HX all untrusted the 10 oldest of them fill the list. Once HX is trusted, its store comes first and
-- the 9 oldest follow: the 11th fixture store (70109011) and 70100001 (HA and HB, made today) are left out. The food is one no store has a price or a miss for.
insert into public.households (name, kroger_location_id, created_at)
select 'Old store ' || g, '701090' || lpad(g::text, 2, '0'), (select min(created_at) from public.households) - (12 - g) * interval '1 day'
from generate_series(1, 11) g;
select pg_temp.act_as(null);
insert into t_kv select 'DUE_ALL', coalesce(string_agg(distinct location_id, ','), '') from public.basket_due((select v from t_kv where k = 'T1'), array['pgtap only food'], 60);
reset role;
select ok((select cardinality(string_to_array(nullif(v, ''), ',')) = 10
                  and not exists (select 1 from unnest(string_to_array(nullif(v, ''), ',')) l
                                  where l not in (select kroger_location_id from public.households where kroger_location_id is not null))
                  and not ('70100002' = any (string_to_array(v, ',')))
           from t_kv where k = 'DUE_ALL'),
          '0023 basket_due covers exactly 10 stores, all households'' stores, and not the newest untrusted one');
update public.households set trusted = true where id = (select v::uuid from t_kv where k = 'HX');
select pg_temp.act_as(null);
insert into t_kv select 'DUE_TRUSTED', coalesce(string_agg(distinct location_id, ','), '') from public.basket_due((select v from t_kv where k = 'T1'), array['pgtap only food'], 60);
reset role;
select ok((select '70100002' = any (string_to_array(v, ',')) from t_kv where k = 'DUE_TRUSTED'),
          '0023 a trusted household''s store comes first, ahead of older untrusted stores');
select ok((select cardinality(string_to_array(v, ',')) = 10 and not ('70100001' = any (string_to_array(v, ',')))
                  and not ('70109011' = any (string_to_array(v, ',')))
           from t_kv where k = 'DUE_TRUSTED'),
          '0023 still 10 stores, and the newest untrusted stores are left out');

-- basket_spend: counts into the all-households total, never past 6,000 a day, never into the untrusted pool.
insert into public.kroger_global_calls (day, calls) values ((now() at time zone 'utc')::date, 100)
  on conflict (day) do update set calls = 100;
insert into t_kv select 'UNTRUSTED', untrusted_calls::text from public.kroger_global_calls where day = (now() at time zone 'utc')::date;
select pg_temp.act_as(null);
select ok(public.basket_spend((select v from t_kv where k = 'T1'), 40), '0023 basket_spend counts 40 lookups');
reset role;
select ok((select calls = 140 and untrusted_calls = (select v::int from t_kv where k = 'UNTRUSTED') from public.kroger_global_calls where day = (now() at time zone 'utc')::date),
          '0023 basket_spend adds to the total and not to the untrusted pool');
update public.kroger_global_calls set calls = 5990 where day = (now() at time zone 'utc')::date;
select pg_temp.act_as(null);
select is(public.basket_spend((select v from t_kv where k = 'T1'), 40), false, '0023 basket_spend refuses past 6,000 a day');
reset role;
select is((select calls from public.kroger_global_calls where day = (now() at time zone 'utc')::date), 5990, '0023 a refused basket_spend adds nothing');
update public.kroger_global_calls set calls = 100 where day = (now() at time zone 'utc')::date;
select pg_temp.act_as(null);
select is(public.basket_spend(repeat('d', 64), 1), false, '0023 basket_spend refuses a wrong token');
select is(public.basket_spend((select v from t_kv where k = 'T1'), 61), false, '0023 basket_spend refuses more than 60 at once');
reset role;

-- store_sales: your own store's latest ad week, and nobody else's.
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.store_sales((select v::uuid from t_kv where k = 'HA'))), 2, '0023 A reads its store''s two products');
reset role;
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select array_agg(upc order by upc) from public.store_sales((select v::uuid from t_kv where k = 'HB'))), array['0001111060933', '0020000000101'], '0023 B reads the same store''s same two products');
reset role;
insert into public.store_basket_prices (location_id, food, upc, name, sold_by, regular_cents, seen_on)
  values ('70100002', 'chicken thighs', '0020000000999', 'Other store thighs', 'WEIGHT', 399, (select v::date from t_kv where k = 'PT'));
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.store_sales((select v::uuid from t_kv where k = 'HA')) where upc = '0020000000999'), 0, '0023 A never reads another store''s prices');
select throws_ok($q$select * from public.store_sales((select v::uuid from t_kv where k = 'HB'))$q$, 'P0001', 'not_member', '0023 A cannot read HB''s store sales');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.store_sales((select v::uuid from t_kv where k = 'HA'))$q$, '42501', null, '0023 anon cannot call store_sales');
reset role;
update public.households set kroger_location_id = null where id = (select v::uuid from t_kv where k = 'HB');
select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.store_sales((select v::uuid from t_kv where k = 'HB'))), 0, '0023 a household with no store reads no sales');
reset role;
insert into public.store_basket_prices (location_id, food, upc, name, sold_by, regular_cents, promo_cents, seen_on)
select '70100001', 'ground turkey', '0000000000777', 'Ground Turkey', 'UNIT', r, p, (select v::date from t_kv where k = 'AW') + d
from (values (-28, 299, null::int), (-21, 289, null), (-14, 299, null), (-13, 299, 199), (-7, 279, null), (-70, 150, null)) v(d, r, p);
insert into public.store_basket_prices (location_id, food, upc, name, sold_by, regular_cents, promo_cents, seen_on)
  values ('70100001', 'ground turkey', '0000000000777', 'Ground Turkey', 'UNIT', 299, 199, (select v::date from t_kv where k = 'PT')),
         ('70100001', 'tofu', '0000000000888', 'Firm Tofu', 'UNIT', 249, 199, (select v::date from t_kv where k = 'AW') - 7);
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select is((select history from public.store_sales((select v::uuid from t_kv where k = 'HA')) where upc = '0000000000777'), array[299, 289, 199, 279],
          '0023 history is each earlier week''s lowest price in the last 60 days, oldest first');
select is((select count(*)::int from public.store_sales((select v::uuid from t_kv where k = 'HA')) where food = 'tofu'), 0, '0023 a product seen only in an earlier week is not listed');
reset role;

-- The functions themselves.
select ok(public.ad_week_start('2026-11-26') = '2026-11-25' and public.ad_week_start('2026-11-25') = '2026-11-25'
          and public.ad_week_start('2026-11-24') = '2026-11-18', '0023 the ad week starts on the Wednesday on or before the day');
select ok(not exists (select 1
                      from unnest(array['public.ad_week_start(date)', 'public.basket_week()', 'public.cron_run_ok(text,text)',
                                        'public.cron_call(text,text)', 'public.basket_tick()']) f,
                           unnest(array['anon', 'authenticated', 'public']) r
                      where has_function_privilege(r, f, 'execute')),
          '0023 the internal functions are not callable by anon, signed-in people or public');
select ok((select count(*) = 10 and bool_and('search_path=""' = any(proconfig))
                  and bool_and(prosecdef = (proname not in ('ad_week_start', 'basket_week')))
           from pg_catalog.pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('ad_week_start', 'basket_week', 'cron_ok', 'cron_run_ok', 'cron_call', 'basket_due',
                             'basket_spend', 'basket_write', 'store_sales', 'basket_tick')),
          '0023 all ten functions have an empty search_path, and all but the two week functions are security definer');
select lives_ok($q$do $d$
  declare n int := (select count(*) from public.cron_tokens);
  begin
    perform public.cron_call('basket', '/api/cron/basket');
    if (select count(*) from public.cron_tokens) <> n then
      raise exception 'cron_call made a token without app_url';
    end if;
  end $d$$q$, '0023 cron_call does nothing, and makes no token, while vault has no app_url');
select vault.create_secret('http://127.0.0.1:9', 'app_url');
create temp table t_tok_before as select token_hash from public.cron_tokens;
select public.cron_call('basket', '/api/cron/basket');
select ok((select count(*) = 1 and bool_and(c.job = 'basket' and c.claimed_at is null and c.expires_at > now() and c.expires_at <= now() + interval '10 minutes')
           from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok_before))
          and (select q.url = 'http://127.0.0.1:9/api/cron/basket'
                      and q.headers->>'authorization' ~ '^Bearer [0-9a-f]{64}$'
                      and extensions.digest(substr(q.headers->>'authorization', 8), 'sha256')
                          = (select c.token_hash from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok_before))
               from net.http_request_queue q order by q.id desc limit 1),
          '0023 cron_call stores only the hash of one fresh 10-minute token and posts the token to app_url');
-- seed.sql's test_cron_token refuses to run where vault holds app_url (a real deployment). app_url was created above,
-- in this transaction, and rolls back with it.
select pg_temp.act_as(null);
select throws_ok($q$select public.test_cron_token()$q$, 'P0001', 'test_only', '0023 test_cron_token refuses to run where vault holds app_url');
reset role;
select is((select count(*)::int from vault.secrets where name = 'cron_secret'), 0, '0023 vault holds no cron_secret');
select is((select string_agg(jobname || ' ' || schedule, ', ' order by jobname) from cron.job where jobname like 'basket-%'),
          'basket-cleanup 11 9 * * 1, basket-daily 37 14 * * 0,1,2,5,6, basket-hourly 7 * * * 3,4', '0023 the three basket jobs are scheduled');
select ok((select count(*) = 2 from pg_catalog.pg_extension where extname in ('pg_cron', 'pg_net')), '0023 pg_cron and pg_net are installed');

-- 0024: prep reminders. Fixtures as the superuser. A and C (HA) and B (HB) are the shared users and are never deleted;
-- E (owner of the throwaway household HE) and F (a member of HE) are made here, and E is deleted in the cascade test.
-- HA gets dinners dated its local today (DA), tomorrow and the day after in week WR (week_start DA), a lunch today, an
-- empty-prep dinner dated today in WR6 (week_start DA - 6), and in WR5 (week_start DA - 5) a doubled night dated DA - 5
-- whose leftovers night is dated tomorrow (two dinners cannot share one day of one week, so the leftovers that would
-- otherwise fall in the window live in their own week). Tokens: TR1 reminders (claimed), TR2 reminders (unclaimed),
-- TB1 basket (claimed).
reset role;
create function pg_temp.kv(key text) returns text language sql stable as $$ select v from t_kv where k = key $$;
create function pg_temp.id(key text) returns uuid language sql stable as $$ select v::uuid from t_kv where k = key $$;
create function pg_temp.dname(d date) returns text language sql immutable as $$
  select (array['sun','mon','tue','wed','thu','fri','sat'])[extract(dow from d)::int + 1] $$;
grant execute on function pg_temp.kv(text), pg_temp.id(text), pg_temp.dname(date) to public;
create temp table t_json (k text primary key, j jsonb);
grant all on t_json to public;

insert into auth.users (id, email, aud, role) values
  ('eeeeeeee-0000-4000-8000-00000000000e', 'e@example.test', 'authenticated', 'authenticated'),
  ('ffffffff-0000-4000-8000-00000000000f', 'f@example.test', 'authenticated', 'authenticated');
insert into t_kv values ('UA', 'aaaaaaaa-0000-4000-8000-00000000000a'), ('UB', 'bbbbbbbb-0000-4000-8000-00000000000b'),
  ('UC', 'cccccccc-0000-4000-8000-00000000000c'), ('UE', 'eeeeeeee-0000-4000-8000-00000000000e'),
  ('UF', 'ffffffff-0000-4000-8000-00000000000f'),
  ('P', '[{"id":"soak","kind":"soak","text":"Soak the dried beans","when":"night_before","hours":null,"on":true}]');
select pg_temp.act_as(pg_temp.id('UE'));
insert into t_kv select 'HE', public.create_household('Echo family')::text;
reset role;
insert into public.members (household_id, user_id, role) values (pg_temp.id('HE'), pg_temp.id('UF'), 'member');
update public.households set time_zone = 'Europe/Paris' where id = pg_temp.id('HE');
update public.households set slots = '{dinner,lunch}' where id = pg_temp.id('HA');
insert into t_kv
  select 'DA', (now() at time zone case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = h.time_zone)
                                      then h.time_zone else 'America/Los_Angeles' end)::date::text
  from public.households h where h.id = pg_temp.id('HA');
insert into t_kv select 'DE', (now() at time zone 'Europe/Paris')::date::text;

-- Weeks: found or made (made ones are removed at the end).
create function pg_temp.week(key text, h uuid, d date) returns void language plpgsql as $$
declare made int;
begin
  insert into public.weeks (household_id, week_start) values (h, d) on conflict (household_id, week_start) do nothing;
  get diagnostics made = row_count;
  insert into t_kv select key, w.id::text from public.weeks w where w.household_id = h and w.week_start = d;
  insert into t_kv values (key || '_MADE', made::text);
end $$;
select pg_temp.week('WR', pg_temp.id('HA'), pg_temp.kv('DA')::date);
select pg_temp.week('WR6', pg_temp.id('HA'), pg_temp.kv('DA')::date - 6);
select pg_temp.week('WR5', pg_temp.id('HA'), pg_temp.kv('DA')::date - 5);
select pg_temp.week('WE', pg_temp.id('HE'), pg_temp.kv('DE')::date);

with m as (insert into public.meals (household_id, name, prep) values (pg_temp.id('HA'), 'Bean chili', pg_temp.kv('P')::jsonb) returning id)
insert into t_kv select 'MP', id::text from m;
with m as (insert into public.meals (household_id, name, prep) values (pg_temp.id('HA'), 'Quick pasta', '[]') returning id)
insert into t_kv select 'MZ', id::text from m;
with m as (insert into public.meals (household_id, name, prep) values (pg_temp.id('HE'), 'Echo stew', pg_temp.kv('P')::jsonb) returning id)
insert into t_kv select 'ME', id::text from m;

create function pg_temp.wm(key text, h uuid, w uuid, d text, s text, m uuid, so numeric, lo uuid) returns void language sql as $$
  with x as (
    insert into public.week_meals (household_id, week_id, day, slot, meal_id, servings_override, leftover_of)
    values (h, w, d, s, m, so, lo) returning id)
  insert into t_kv select key, x.id::text from x;
$$;
select pg_temp.wm('WM_TODAY', pg_temp.id('HA'), pg_temp.id('WR'), pg_temp.dname(pg_temp.kv('DA')::date), 'dinner', pg_temp.id('MP'), null, null);
select pg_temp.wm('WM_TOMO', pg_temp.id('HA'), pg_temp.id('WR'), pg_temp.dname(pg_temp.kv('DA')::date + 1), 'dinner', pg_temp.id('MP'), 8, null);
select pg_temp.wm('WM_AFTER', pg_temp.id('HA'), pg_temp.id('WR'), pg_temp.dname(pg_temp.kv('DA')::date + 2), 'dinner', pg_temp.id('MP'), null, null);
select pg_temp.wm('WM_LUNCH', pg_temp.id('HA'), pg_temp.id('WR'), pg_temp.dname(pg_temp.kv('DA')::date), 'lunch', pg_temp.id('MP'), null, null);
select pg_temp.wm('WM_EMPTY', pg_temp.id('HA'), pg_temp.id('WR6'), pg_temp.dname(pg_temp.kv('DA')::date), 'dinner', pg_temp.id('MZ'), null, null);
select pg_temp.wm('WM_COOK', pg_temp.id('HA'), pg_temp.id('WR5'), pg_temp.dname(pg_temp.kv('DA')::date - 5), 'dinner', pg_temp.id('MP'), 8, null);
select pg_temp.wm('WM_LEFT', pg_temp.id('HA'), pg_temp.id('WR5'), pg_temp.dname(pg_temp.kv('DA')::date + 1), 'dinner', pg_temp.id('MP'), 0, pg_temp.id('WM_COOK'));
select pg_temp.wm('WM_E', pg_temp.id('HE'), pg_temp.id('WE'), pg_temp.dname(pg_temp.kv('DE')::date), 'dinner', pg_temp.id('ME'), null, null);

insert into t_kv values ('TR1', repeat('1', 64)), ('TR2', repeat('2', 64)), ('TB1', repeat('3', 64)),
  ('EP_A', 'https://web.push.apple.com/a-0123456789'), ('EP_C', 'https://fcm.googleapis.com/fcm/send/c-0123456789'),
  ('EP_F', 'https://fcm.googleapis.com/fcm/send/f-0123456789');
insert into public.cron_tokens (token_hash, job, expires_at) values
  (extensions.digest(repeat('1', 64), 'sha256'), 'reminders', now() + interval '10 minutes'),
  (extensions.digest(repeat('2', 64), 'sha256'), 'reminders', now() + interval '10 minutes'),
  (extensions.digest(repeat('3', 64), 'sha256'), 'basket', now() + interval '10 minutes');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (pg_temp.id('UF'), pg_temp.kv('EP_F'), repeat('p', 40), repeat('k', 16));
select pg_temp.act_as(null);
insert into t_kv select 'CLAIMED', (public.cron_ok(pg_temp.kv('TR1'), 'reminders') and public.cron_ok(pg_temp.kv('TB1'), 'basket'))::text;
reset role;
select is(pg_temp.kv('CLAIMED'), 'true', '0024 the fixture tokens TR1 and TB1 are claimed');

-- push_subscriptions: your own phones only.
select pg_temp.act_as(pg_temp.id('UA'));
select lives_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth, device) values (pg_temp.kv('EP_A'), repeat('p', 40), repeat('k', 16), 'iphone')$q$, '0024 A links a phone');
reset role;
select pg_temp.act_as(pg_temp.id('UC'));
select lives_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth, device) values (pg_temp.kv('EP_C'), repeat('p', 40), repeat('k', 16), 'android')$q$, '0024 C links a phone');
select throws_ok($q$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (pg_temp.id('UA'), 'https://fcm.googleapis.com/fcm/send/c-for-a-0123', repeat('p', 40), repeat('k', 16))$q$, '42501', null, '0024 C cannot link a phone for A');
select is((select count(*)::int from public.push_subscriptions where user_id = pg_temp.id('UA')), 0, '0024 C, in A''s household, reads none of A''s phones');
select is(pg_temp.rows_changed($q$delete from public.push_subscriptions where user_id = pg_temp.id('UA')$q$), 0, '0024 C deletes none of A''s phones');
reset role;
select pg_temp.act_as(pg_temp.id('UA'));
select is((select count(*)::int from public.push_subscriptions where user_id = pg_temp.id('UA')), 1, '0024 A reads its own phone');
reset role;
select pg_temp.act_as(pg_temp.id('UB'));
select is((select count(*)::int from public.push_subscriptions where user_id = pg_temp.id('UA')), 0, '0024 B reads none of A''s phones');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.push_subscriptions$q$, '42501', null, '0024 anon cannot read push_subscriptions');
reset role;
select pg_temp.act_as(pg_temp.id('UA'));
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://evil.example/x0123456789012345', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 an endpoint on another host is refused');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('http://fcm.googleapis.com/x0123456789', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 a plain http endpoint is refused');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com.evil.example/x01234', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 a push host as a prefix of another host is refused');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://push.apple.com.evil.example/x0123456', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 push.apple.com as a prefix of another host is refused');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com@evil.example/x0123', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 a push host as user info is refused');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://user@fcm.googleapis.com/x01234567', repeat('p', 40), repeat('k', 16))$q$, '23514', null, '0024 user info before a push host is refused');
select lives_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://updates.push.services.mozilla.com/wpush/v2/abc', repeat('p', 40), repeat('k', 16))$q$, '0024 a Mozilla push endpoint is accepted');
select lives_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://wns2-by3p.notify.windows.com/w/?token=abc', repeat('p', 40), repeat('k', 16))$q$, '0024 a Windows push endpoint is accepted');
select lives_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) select 'https://fcm.googleapis.com/fcm/send/a-extra-' || g, repeat('p', 40), repeat('k', 16) from generate_series(1, 5) g$q$, '0024 A links up to 8 phones');
select throws_ok($q$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/a-extra-9', repeat('p', 40), repeat('k', 16))$q$, 'P0001', 'too_many_devices', '0024 a 9th phone is refused');
select throws_ok($q$update public.push_subscriptions set endpoint = 'https://fcm.googleapis.com/fcm/send/a-moved-0' where user_id = pg_temp.id('UA')$q$, '42501', null, '0024 a phone cannot be updated');
select is(pg_temp.rows_changed($q$delete from public.push_subscriptions where endpoint <> pg_temp.kv('EP_A')$q$), 7, '0024 A unlinks its own extra phones');
reset role;

-- reminder_prefs: your own settings only.
select pg_temp.act_as(pg_temp.id('UA'));
select lives_ok($q$insert into public.reminder_prefs (evening_time) values ('20:00')$q$, '0024 A saves its reminder settings');
select is(pg_temp.rows_changed($q$update public.reminder_prefs set evening_on = false, updated_at = now() where user_id = pg_temp.id('UA')$q$), 1, '0024 A updates its reminder settings');
select throws_ok($q$update public.reminder_prefs set evening_time = '19:40' where user_id = pg_temp.id('UA')$q$, '23514', null, '0024 a time off the quarter hour is refused');
reset role;
select pg_temp.act_as(pg_temp.id('UC'));
select is((select count(*)::int from public.reminder_prefs where user_id = pg_temp.id('UA')), 0, '0024 C reads none of A''s settings');
select is(pg_temp.rows_changed($q$update public.reminder_prefs set timed_on = false where user_id = pg_temp.id('UA')$q$), 0, '0024 C updates none of A''s settings');
select throws_ok($q$insert into public.reminder_prefs (user_id) values (pg_temp.id('UA'))$q$, '42501', null, '0024 C cannot save settings for A');
reset role;
select pg_temp.act_as(pg_temp.id('UB'));
select is((select count(*)::int from public.reminder_prefs where user_id = pg_temp.id('UA')), 0, '0024 B reads none of A''s settings');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.reminder_prefs$q$, '42501', null, '0024 anon cannot read reminder_prefs');
reset role;

-- reminder_sends: nobody through the API.
select pg_temp.act_as(pg_temp.id('UA'));
select throws_ok($q$select * from public.reminder_sends$q$, '42501', null, '0024 a member cannot read reminder_sends');
select throws_ok($q$insert into public.reminder_sends (user_id, key) values (pg_temp.id('UA'), 'evening:x')$q$, '42501', null, '0024 a member cannot write reminder_sends');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.reminder_sends$q$, '42501', null, '0024 anon cannot read reminder_sends');
select throws_ok($q$insert into public.reminder_sends (user_id, key) values (pg_temp.id('UA'), 'evening:x')$q$, '42501', null, '0024 anon cannot write reminder_sends');
reset role;

-- households.dinner_time
select is((select to_char(dinner_time, 'HH24:MI') from public.households where id = pg_temp.id('HB')), '18:00', '0024 dinner_time defaults to 18:00');
select pg_temp.act_as(pg_temp.id('UA'));
select is(pg_temp.rows_changed($q$update public.households set dinner_time = '17:30' where id = pg_temp.id('HA')$q$), 1, '0024 A sets HA''s dinner time');
select throws_ok($q$update public.households set dinner_time = '17:40' where id = pg_temp.id('HA')$q$, '23514', null, '0024 a dinner time off the quarter hour is refused');
select is(pg_temp.rows_changed($q$update public.households set dinner_time = '17:00' where id = pg_temp.id('HB')$q$), 0, '0024 A changes no HB dinner time');

-- meals.prep and prep_by_hand
select throws_ok($q$update public.meals set prep = '{"a":1}' where id = pg_temp.id('M_A')$q$, '23514', null, '0024 prep that is not an array is refused');
select is(pg_temp.rows_changed($q$update public.meals set prep_by_hand = true where id = pg_temp.id('M_A')$q$), 1, '0024 A marks an HA meal''s prep as written by hand');

-- prep_mark and the reset trigger
select is(public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', true), array['soak'], '0024 A marks soak done');
select is(public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', true), array['soak'], '0024 marking soak again changes nothing');
update public.week_meals set servings_override = 5 where id = pg_temp.id('WM_TODAY');
select is((select prep_done from public.week_meals where id = pg_temp.id('WM_TODAY')), array['soak'], '0024 changing the servings keeps the done marks');
update public.week_meals set meal_id = pg_temp.id('M_A') where id = pg_temp.id('WM_TODAY');
select is((select prep_done from public.week_meals where id = pg_temp.id('WM_TODAY')), '{}'::text[], '0024 changing the meal clears the done marks');
update public.week_meals set meal_id = pg_temp.id('MP'), servings_override = null where id = pg_temp.id('WM_TODAY');
select throws_ok($q$update public.week_meals set prep_done = '{Bad!}' where id = pg_temp.id('WM_TODAY')$q$, '23514', null, '0024 a direct write of a bad prep id is refused');
select throws_ok($q$update public.week_meals set prep_done = '{soak,""}' where id = pg_temp.id('WM_TODAY')$q$, '23514', null, '0024 a direct write of an empty prep id is refused');
select throws_ok($q$update public.week_meals set prep_done = '{soak,NULL}' where id = pg_temp.id('WM_TODAY')$q$, '23514', null, '0024 a direct write of a null prep id is refused');
select throws_ok($q$update public.week_meals set prep_done = (select array_agg('x' || g) from generate_series(1, 41) g) where id = pg_temp.id('WM_TODAY')$q$, '23514', null, '0024 more than 40 done marks are refused');
select is(public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', true), array['soak'], '0024 A marks soak done on the restored dinner');
reset role;
select pg_temp.act_as(pg_temp.id('UC'));
select is(public.prep_mark(pg_temp.id('WM_TODAY'), 'slow', true), array['soak', 'slow'], '0024 C, in the same household, shares the done marks');
reset role;
select pg_temp.act_as(pg_temp.id('UA'));
select is(public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', false), array['slow'], '0024 A unmarks soak');
select throws_ok($q$select public.prep_mark(pg_temp.id('WM_TODAY'), 'Bad!', true)$q$, 'P0001', 'bad_request', '0024 prep_mark refuses a bad id');
reset role;
select pg_temp.act_as(pg_temp.id('UB'));
select throws_ok($q$select public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', true)$q$, 'P0001', 'not_found', '0024 B cannot mark HA''s dinner');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select public.prep_mark(pg_temp.id('WM_TODAY'), 'soak', true)$q$, '42501', null, '0024 anon cannot call prep_mark');
select throws_ok($q$select public.push_test_allowed()$q$, '42501', null, '0024 anon cannot call push_test_allowed');
reset role;

-- push_test_allowed: five tests a day.
select pg_temp.act_as(pg_temp.id('UA'));
select is((select array_agg(public.push_test_allowed()) from generate_series(1, 5)), array[true, true, true, true, true], '0024 A may send five test pushes');
select is(public.push_test_allowed(), false, '0024 the sixth test push is refused');
reset role;
-- Race (S9): C has two; another tap took :3 while this one counted two (:1 is moved out of the count to stand for that).
select pg_temp.act_as(pg_temp.id('UC'));
select is((select array_agg(public.push_test_allowed()) from generate_series(1, 2)), array[true, true], '0024 C sends two test pushes');
reset role;
insert into t_kv values ('TD', 'test:' || ((now() at time zone 'utc')::date)::text || ':');
delete from public.reminder_sends where user_id = pg_temp.id('UC') and key = pg_temp.kv('TD') || '1';
insert into public.reminder_sends (user_id, key) values (pg_temp.id('UC'), pg_temp.kv('TD') || '3');
select pg_temp.act_as(pg_temp.id('UC'));
select is(public.push_test_allowed(), false, '0024 a test push whose number another tap took returns false instead of raising');
reset role;

-- The cron functions are not for signed-in people.
select pg_temp.act_as(pg_temp.id('UA'));
select throws_ok($q$select public.reminders_material(pg_temp.kv('TR1'))$q$, '42501', null, '0024 a member cannot call reminders_material');
select throws_ok($q$select public.reminders_claim(pg_temp.kv('TR1'), pg_temp.id('UA'), array['evening:x:y'])$q$, '42501', null, '0024 a member cannot call reminders_claim');
select throws_ok($q$select public.reminders_report(pg_temp.kv('TR1'), '{}', '{}')$q$, '42501', null, '0024 a member cannot call reminders_report');
reset role;

-- reminders_material
select pg_temp.act_as(null);
select is(public.reminders_material(repeat('d', 64)), '[]'::jsonb, '0024 reminders_material returns nothing for a wrong token');
select is(public.reminders_material(pg_temp.kv('TB1')), '[]'::jsonb, '0024 a basket token cannot read reminders');
select is(public.reminders_material(pg_temp.kv('TR2')), '[]'::jsonb, '0024 reminders_material returns nothing for an unclaimed token');
insert into t_json select 'MAT', public.reminders_material(pg_temp.kv('TR1'));
reset role;
select ok((select jsonb_array_length(j) = 3
                  and (select array_agg(e->>'user_id' order by e->>'user_id') from jsonb_array_elements(j) e)
                      = array[pg_temp.kv('UA'), pg_temp.kv('UC'), pg_temp.kv('UF')]
           from t_json where k = 'MAT'),
          '0024 material lists A, C and F (B has no phone)');
select is((select array_agg(d->>'week_meal_id' order by d->>'date')
           from t_json, jsonb_array_elements(j) e, jsonb_array_elements(e->'dinners') d
           where k = 'MAT' and e->>'user_id' = pg_temp.kv('UA')),
          array[pg_temp.kv('WM_TODAY'), pg_temp.kv('WM_TOMO')],
          '0024 A''s dinners are today''s and tomorrow''s only: not the day after, lunch, an empty prep or leftovers');
select ok((select bool_and((select array_agg(x order by x) from jsonb_object_keys(e) x)
                           = array['dinner_time', 'dinners', 'prefs', 'subs', 'time_zone', 'user_id'])
           from t_json, jsonb_array_elements(j) e where k = 'MAT'),
          '0024 each person has exactly the six top-level keys');
select ok((select bool_and((select array_agg(x order by x) from jsonb_object_keys(d) x)
                           = array['date', 'meal_id', 'name', 'prep', 'prep_done', 'week_meal_id'])
                  and count(*) >= 3
           from t_json, jsonb_array_elements(j) e, jsonb_array_elements(e->'dinners') d where k = 'MAT'),
          '0024 each dinner has exactly the six keys');
select is((select e->'prefs' from t_json, jsonb_array_elements(j) e where k = 'MAT' and e->>'user_id' = pg_temp.kv('UC')),
          '{"evening_on":true,"evening_time":"19:30","timed_on":true,"quiet_start":"21:00","quiet_end":"07:00"}'::jsonb,
          '0024 C, with no settings row, gets the defaults');
select ok((select e->>'dinner_time' = '17:30'
                  and e->'prefs' = '{"evening_on":false,"evening_time":"20:00","timed_on":true,"quiet_start":"21:00","quiet_end":"07:00"}'::jsonb
                  and e->'subs' = jsonb_build_array(jsonb_build_object('endpoint', pg_temp.kv('EP_A'), 'p256dh', repeat('p', 40), 'auth', repeat('k', 16)))
                  and (select d->>'date' = pg_temp.kv('DA') and d->>'name' = 'Bean chili' and d->>'meal_id' = pg_temp.kv('MP')
                              and d->'prep' = pg_temp.kv('P')::jsonb and d->'prep_done' = '["slow"]'::jsonb
                       from jsonb_array_elements(e->'dinners') d where d->>'week_meal_id' = pg_temp.kv('WM_TODAY'))
           from t_json, jsonb_array_elements(j) e where k = 'MAT' and e->>'user_id' = pg_temp.kv('UA')),
          '0024 A''s dinner time, settings, phone and today''s dinner read back as stored');
select ok((select e->>'time_zone' = 'Europe/Paris'
                  and (select array_agg(d->>'week_meal_id') from jsonb_array_elements(e->'dinners') d) = array[pg_temp.kv('WM_E')]
           from t_json, jsonb_array_elements(j) e where k = 'MAT' and e->>'user_id' = pg_temp.kv('UF')),
          '0024 F gets HE''s zone and HE''s dinner');
-- A zone Postgres does not list can only be an old row (0008's trigger refuses new ones): plant one.
set local session_replication_role = replica;
update public.households set time_zone = 'Not/AZone' where id = pg_temp.id('HE');
set local session_replication_role = origin;
select pg_temp.act_as(null);
insert into t_json select 'MAT_ZONE', public.reminders_material(pg_temp.kv('TR1'));
reset role;
select is((select e->>'time_zone' from t_json, jsonb_array_elements(j) e where k = 'MAT_ZONE' and e->>'user_id' = pg_temp.kv('UF')),
          'America/Los_Angeles', '0024 an unknown stored zone falls back to Pacific');
delete from public.members where user_id = pg_temp.id('UF');
select pg_temp.act_as(null);
insert into t_json select 'MAT_LEFT', public.reminders_material(pg_temp.kv('TR1'));
reset role;
select ok((select jsonb_array_length(j) = 2 and not exists (select 1 from jsonb_array_elements(j) e where e->>'user_id' = pg_temp.kv('UF'))
           from t_json where k = 'MAT_LEFT'),
          '0024 someone who left their household is not listed');

-- reminders_claim
select pg_temp.act_as(null);
select is(public.reminders_claim(pg_temp.kv('TR1'), pg_temp.id('UA'), array['evening:2026-12-03:x']), array['evening:2026-12-03:x'], '0024 a key is claimed once');
select is(public.reminders_claim(pg_temp.kv('TR1'), pg_temp.id('UA'), array['evening:2026-12-03:x']), '{}'::text[], '0024 the same key is not claimed twice');
select is(public.reminders_claim(pg_temp.kv('TR1'), pg_temp.id('UA'), (select array_agg('evening:k' || g) from generate_series(1, 21) g)), '{}'::text[], '0024 21 keys at once claim nothing');
select is(public.reminders_claim(pg_temp.kv('TR1'), pg_temp.id('UA'), array['ab']), '{}'::text[], '0024 a key under 3 characters claims nothing');
select ok(public.reminders_claim(repeat('d', 64), pg_temp.id('UA'), array['evening:2026-12-04:x']) = '{}'::text[]
          and public.reminders_claim(pg_temp.kv('TB1'), pg_temp.id('UA'), array['evening:2026-12-04:x']) = '{}'::text[],
          '0024 a wrong or basket token claims nothing');
select is(public.reminders_claim(pg_temp.kv('TR1'), '99999999-0000-4000-8000-000000000099', array['evening:2026-12-04:x']), '{}'::text[], '0024 a key for an unknown person claims nothing');

-- reminders_report
select is(public.reminders_report(pg_temp.kv('TB1'), '{}', array[pg_temp.kv('EP_C')]), 0, '0024 a basket token cannot report');
select is(public.reminders_report(pg_temp.kv('TR2'), '{}', array[pg_temp.kv('EP_C')]), 0, '0024 an unclaimed token cannot report');
select is(public.reminders_report(pg_temp.kv('TR1'), (select array_agg('https://fcm.googleapis.com/fcm/send/n-' || g) from generate_series(1, 501) g), array[pg_temp.kv('EP_C')]), 0, '0024 more than 500 working phones report nothing');
select is(public.reminders_report(pg_temp.kv('TR1'), '{}', array[pg_temp.kv('EP_C')] || (select array_agg('https://fcm.googleapis.com/fcm/send/n-' || g) from generate_series(1, 500) g)), 0, '0024 more than 500 gone phones report nothing');
select is(public.reminders_report(pg_temp.kv('TR1'), array[pg_temp.kv('EP_A')], array[pg_temp.kv('EP_C')]), 1, '0024 reminders_report removes one gone phone');
select is(public.reminders_report(repeat('d', 64), array[pg_temp.kv('EP_A')], array[pg_temp.kv('EP_A')]), 0, '0024 reminders_report does nothing for a wrong token');
reset role;
select ok((select count(*) = 0 from public.push_subscriptions where endpoint = pg_temp.kv('EP_C'))
          and (select last_ok_at is not null from public.push_subscriptions where endpoint = pg_temp.kv('EP_A')),
          '0024 the gone phone is deleted and the working one is stamped');

-- reminders_tick (as the superuser; vault holds app_url from 0023's block). pg_temp.tick() runs one tick and records
-- the queue's last id before it (Q0), the number of new queue rows (TICK_N) and the tokens that existed before it.
create temp table t_tok24 (token_hash bytea);
create function pg_temp.tick() returns void language plpgsql as $$
declare q0 bigint;
begin
  select coalesce(max(id), 0) into q0 from net.http_request_queue;
  delete from t_tok24;
  insert into t_tok24 select token_hash from public.cron_tokens;
  perform public.reminders_tick();
  delete from t_kv where k in ('Q0', 'TICK_N');
  insert into t_kv values ('Q0', q0::text),
    ('TICK_N', (select count(*) from net.http_request_queue where id > q0)::text);
end $$;
insert into public.reminder_sends (user_id, key, sent_at) values
  (pg_temp.id('UA'), 'old:15', now() - interval '15 days'), (pg_temp.id('UA'), 'old:13', now() - interval '13 days');
select pg_temp.tick();
select is(pg_temp.kv('TICK_N'), '1', '0024 a tick with a phone and a prep dinner posts once');
select ok((select q.url like '%/api/cron/reminders' and q.headers->>'authorization' ~ '^Bearer [0-9a-f]{64}$'
                  and extensions.digest(substr(q.headers->>'authorization', 8), 'sha256')
                      = (select c.token_hash from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok24))
           from net.http_request_queue q where q.id > pg_temp.kv('Q0')::bigint)
          and (select count(*) = 1 and bool_and(c.job = 'reminders') from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok24)),
          '0024 the tick posts one fresh reminders token to /api/cron/reminders');
select ok((select count(*) = 0 from public.reminder_sends where key = 'old:15')
          and (select count(*) = 1 from public.reminder_sends where key = 'old:13'),
          '0024 the tick drops sends older than 14 days and keeps newer ones');
update public.meals set prep = '[]' where id in (pg_temp.id('MP'), pg_temp.id('ME'));
select pg_temp.tick();
select ok(pg_temp.kv('TICK_N') = '0' and (select count(*) = 0 from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok24)),
          '0024 with no prep due, a tick makes no call and no token');
update public.meals set prep = pg_temp.kv('P')::jsonb where id in (pg_temp.id('MP'), pg_temp.id('ME'));
delete from public.push_subscriptions where user_id in (pg_temp.id('UA'), pg_temp.id('UC'), pg_temp.id('UF'));
select pg_temp.tick();
select ok(pg_temp.kv('TICK_N') = '0' and (select count(*) = 0 from public.cron_tokens c where c.token_hash not in (select token_hash from t_tok24)),
          '0024 with no phones, a tick makes no call and no token');

-- Privileges and settings.
select ok(not exists (select 1
                      from unnest(array['public.reminders_tick()', 'public.week_meals_prep_reset()', 'public.push_subscriptions_cap()']) f,
                           unnest(array['anon', 'authenticated', 'public']) r
                      where has_function_privilege(r, f, 'execute')),
          '0024 the tick and the two trigger functions are not callable by anon, signed-in people or public');
select ok((select bool_and(has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
                           and not has_function_privilege('public', f, 'execute'))
           from unnest(array['public.reminders_material(text)', 'public.reminders_claim(text,uuid,text[])',
                             'public.reminders_report(text,text[],text[])']) f),
          '0024 the three cron functions are callable by anon only');
select ok(not exists (select 1
                      from unnest(array['public.reminders_material(text)', 'public.reminders_claim(text,uuid,text[])',
                                        'public.reminders_report(text,text[],text[])', 'public.reminders_tick()',
                                        'public.prep_mark(uuid,text,boolean)', 'public.push_test_allowed()',
                                        'public.week_meals_prep_reset()', 'public.push_subscriptions_cap()']) f
                      where has_function_privilege('service_role', f, 'execute')),
          '0024 the service role can call none of the new functions');
select ok(not public.prep_ids_ok(array['soak', null]) and public.prep_ids_ok('{}') and public.prep_ids_ok(array['soak', 'x1']),
          '0024 prep_ids_ok refuses a null element and accepts an empty or well-formed list');
select ok((select prosrc like '%pg_advisory_xact_lock%' from pg_catalog.pg_proc where oid = 'public.push_subscriptions_cap()'::regprocedure),
          '0024 the device cap takes a per-person lock, so two inserts at once cannot both pass it');
select ok((select bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                           and not has_function_privilege('public', f, 'execute'))
           from unnest(array['public.prep_mark(uuid,text,boolean)', 'public.push_test_allowed()']) f),
          '0024 prep_mark and push_test_allowed are for signed-in people only');
select ok((select count(*) = 9 and bool_and('search_path=""' = any(proconfig))
                  and bool_and(prosecdef = (proname in ('reminders_material', 'reminders_claim', 'reminders_report',
                                                        'reminders_tick', 'push_test_allowed')))
           from pg_catalog.pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('prep_ids_ok', 'reminders_material', 'reminders_claim', 'reminders_report', 'reminders_tick',
                             'prep_mark', 'push_test_allowed', 'week_meals_prep_reset', 'push_subscriptions_cap')),
          '0024 the new functions have an empty search_path, and exactly five are security definer');
select ok((select bool_and(c.relrowsecurity) from pg_catalog.pg_class c
           where c.oid in ('public.push_subscriptions'::regclass, 'public.reminder_prefs'::regclass, 'public.reminder_sends'::regclass))
          and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'reminder_sends')
          and not has_table_privilege('authenticated', 'public.reminder_sends', 'select,insert,update,delete')
          and not has_table_privilege('anon', 'public.reminder_sends', 'select,insert,update,delete'),
          '0024 the three tables have row-level security, and reminder_sends has no policy and no grant');
select is((select schedule from cron.job where jobname = 'reminders-tick'), '*/15 * * * *', '0024 the reminders tick runs every 15 minutes');

-- Deleting a person removes their phones, settings and sends (the throwaway E only).
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (pg_temp.id('UE'), 'https://fcm.googleapis.com/fcm/send/e-0123456789', repeat('p', 40), repeat('k', 16));
insert into public.reminder_prefs (user_id) values (pg_temp.id('UE'));
insert into public.reminder_sends (user_id, key) values (pg_temp.id('UE'), 'evening:2026-12-03:e');
delete from auth.users where id = pg_temp.id('UE');
select ok((select count(*) = 0 from public.push_subscriptions where user_id = pg_temp.id('UE'))
          and (select count(*) = 0 from public.reminder_prefs where user_id = pg_temp.id('UE'))
          and (select count(*) = 0 from public.reminder_sends where user_id = pg_temp.id('UE')),
          '0024 deleting a person removes their phones, settings and sends');

-- Put the shared fixtures back as they were.
delete from public.week_meals where id in (pg_temp.id('WM_LEFT'), pg_temp.id('WM_COOK'), pg_temp.id('WM_TODAY'), pg_temp.id('WM_TOMO'),
                                           pg_temp.id('WM_AFTER'), pg_temp.id('WM_LUNCH'), pg_temp.id('WM_EMPTY'));
delete from public.weeks where (id = pg_temp.id('WR') and pg_temp.kv('WR_MADE') = '1')
                            or (id = pg_temp.id('WR6') and pg_temp.kv('WR6_MADE') = '1')
                            or (id = pg_temp.id('WR5') and pg_temp.kv('WR5_MADE') = '1');
delete from public.meals where id in (pg_temp.id('MP'), pg_temp.id('MZ'));
delete from public.reminder_sends where user_id in (pg_temp.id('UA'), pg_temp.id('UC'));
delete from public.reminder_prefs where user_id = pg_temp.id('UA');
update public.meals set prep_by_hand = false where id = pg_temp.id('M_A');
update public.households set slots = '{dinner}', dinner_time = '18:00' where id = pg_temp.id('HA');
select ok((select count(*) = 3 from public.members m
           where (m.user_id, m.household_id, m.role) in ((pg_temp.id('UA'), pg_temp.id('HA'), 'owner'),
                                                         (pg_temp.id('UC'), pg_temp.id('HA'), 'member'),
                                                         (pg_temp.id('UB'), pg_temp.id('HB'), 'owner')))
          and (select count(*) = 3 from auth.users where id in (pg_temp.id('UA'), pg_temp.id('UB'), pg_temp.id('UC')))
          and (select slots = '{dinner}' from public.households where id = pg_temp.id('HA')),
          '0024 A, B and C and their memberships are still there, and HA''s slots are back');
-- 0025: usual breakfasts and lunchboxes (basics) and days off (weeks.days_off). Members of the household only.
-- Fixtures as the superuser: one extra person per household (so shared tests don't depend on them), and HB's breakfast.
with a as (insert into public.people (household_id, name, age) values ((select v::uuid from t_kv where k = 'HA'), '0025 P_A', 8) returning id),
     b as (insert into public.people (household_id, name, age) values ((select v::uuid from t_kv where k = 'HB'), '0025 P_B', 8) returning id)
insert into t_kv select 'P_A', id::text from a union all select 'P_B', id::text from b;
insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HB'), 'breakfast');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HA'), 'breakfast')$q$, '0025 A saves a breakfast for HA');
select is((select count(*)::int from public.basics), 1, '0025 A sees only HA''s basics');
select is((select count(*)::int from public.basics where household_id = (select v::uuid from t_kv where k = 'HB')), 0, '0025 A sees no HB basics');
select throws_ok($q$insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HB'), 'breakfast')$q$, '42501', null, '0025 A cannot save a breakfast for HB');
select is(pg_temp.rows_changed($q$update public.basics set days = array['sat'] where household_id = (select v::uuid from t_kv where k = 'HB')$q$), 0, '0025 A changes no HB basic');
select is(pg_temp.rows_changed($q$delete from public.basics where household_id = (select v::uuid from t_kv where k = 'HB')$q$), 0, '0025 A deletes no HB basic');
reset role;
select is((select count(*)::int from public.basics where household_id = (select v::uuid from t_kv where k = 'HB') and slot = 'breakfast' and days = '{mon,tue,wed,thu,fri}'), 1, '0025 HB''s breakfast is still there, unchanged');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.basics (household_id, slot, person_id) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_A'))$q$, '0025 A saves a lunchbox for an HA person');
reset role;
select pg_temp.act_as('cccccccc-0000-4000-8000-00000000000c');
select is((select count(*)::int from public.basics where slot = 'lunch'), 1, '0025 C, the other HA member, reads the lunchbox');
select is(pg_temp.rows_changed($q$update public.basics set days = array['mon'] where slot = 'lunch'$q$), 1, '0025 C updates the HA lunchbox');
select is(pg_temp.rows_changed($q$delete from public.basics where slot = 'lunch'$q$), 1, '0025 C deletes the HA lunchbox');
reset role;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.basics (household_id, slot, person_id) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_A'))$q$, '0025 A saves the lunchbox again');
select throws_ok($q$insert into public.basics (household_id, slot, person_id) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_A'))$q$, '23505', null, '0025 a person has one lunchbox');
select throws_ok($q$insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HA'), 'breakfast')$q$, '23505', null, '0025 a household has one breakfast');
select throws_ok($q$insert into public.basics (household_id, slot, person_id) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_B'))$q$, '23503', null, '0025 a lunchbox cannot name another household''s person');
select throws_ok($q$insert into public.basics (household_id, slot, person_id) values ((select v::uuid from t_kv where k = 'HA'), 'breakfast', (select v::uuid from t_kv where k = 'P_A'))$q$, '23514', null, '0025 a breakfast names no person');
select throws_ok($q$insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HA'), 'lunch')$q$, '23514', null, '0025 a lunchbox names a person');
select throws_ok($q$insert into public.basics (household_id, slot) values ((select v::uuid from t_kv where k = 'HA'), 'dinner')$q$, '23514', null, '0025 the slot is breakfast or lunch');
select throws_ok($q$insert into public.basics (household_id, slot, person_id, days) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_B'), array['someday'])$q$, '23514', null, '0025 days are weekday names');
select throws_ok($q$insert into public.basics (household_id, slot, person_id, picks) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_B'), '{}')$q$, '23514', null, '0025 picks are a list');
select throws_ok($q$insert into public.basics (household_id, slot, person_id, picks) values ((select v::uuid from t_kv where k = 'HA'), 'lunch', (select v::uuid from t_kv where k = 'P_B'), jsonb_build_array(repeat('x', 40000)))$q$, '23514', null, '0025 picks over 32,768 bytes are refused');
select throws_ok($q$update public.basics set household_id = (select v::uuid from t_kv where k = 'HB') where slot = 'breakfast'$q$, '42501', null, '0025 A cannot move a breakfast into HB');
reset role;
select is((select count(*)::int from public.basics where household_id = (select v::uuid from t_kv where k = 'HA') and slot = 'breakfast'), 1, '0025 the moved breakfast is unchanged');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
delete from public.people where id = (select v::uuid from t_kv where k = 'P_A');
select is((select count(*)::int from public.basics where slot = 'lunch'), 0, '0025 deleting a person deletes their lunchbox');
select is((select count(*)::int from public.basics where slot = 'breakfast'), 1, '0025 and leaves the breakfast');
select is(pg_temp.rows_changed($q$update public.weeks set days_off = array['thu','fri'] where id = (select v::uuid from t_kv where k = 'W_A')$q$), 1, '0025 A sets days off on an HA week');
select is(pg_temp.rows_changed($q$update public.weeks set days_off = array['thu','fri'] where id = (select v::uuid from t_kv where k = 'W_B')$q$), 0, '0025 A sets no days off on an HB week');
select throws_ok($q$update public.weeks set days_off = array['someday'] where id = (select v::uuid from t_kv where k = 'W_A')$q$, '23514', null, '0025 days off are weekday names');
reset role;
select pg_temp.act_as(null);
select throws_ok($q$select * from public.basics$q$, '42501', null, '0025 anon cannot read basics');
select throws_ok($q$update public.weeks set days_off = '{mon}'$q$, '42501', null, '0025 anon cannot set days off');
reset role;
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'basics'), '0025 basics is in the realtime publication');
select ok((select relrowsecurity from pg_class where oid = 'public.basics'::regclass), '0025 basics has row-level security on');

-- 0027: the family cookbook's columns on meals. Fixture: one meal per household, as the superuser.
insert into public.meals (household_id, name, recipe_from) values ((select v::uuid from t_kv where k = 'HB'), '0027 B card', 'Nana');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.meals (household_id, name, recipe_from, card_note, card_paths) values ((select v::uuid from t_kv where k = 'HA'), '0027 A card', 'Grandma', 'Good with salad', array['a/1.jpg','a/2.jpg'])$q$, '0027 A saves a family recipe with its card');
select is((select card_paths from public.meals where name = '0027 A card'), array['a/1.jpg','a/2.jpg'], '0027 the photos keep their order');
select is((select count(*)::int from public.meals where recipe_from = 'Nana'), 0, '0027 A sees no HB card');
select throws_ok($q$update public.meals set card_paths = array['1','2','3','4','5'] where name = '0027 A card'$q$, '23514', null, '0027 at most four photos');
select throws_ok($q$update public.meals set card_paths = array['1', null] where name = '0027 A card'$q$, '23514', null, '0027 no empty photo');
select throws_ok($q$update public.meals set recipe_from = '' where name = '0027 A card'$q$, '23514', null, '0027 who it is from is never blank');
select throws_ok($q$update public.meals set card_note = repeat('x', 501) where name = '0027 A card'$q$, '23514', null, '0027 a note is at most 500 characters');
reset role;
select is((select card_paths from public.meals where name = '0027 B card'), '{}'::text[], '0027 a meal without a card has no photos');

-- ---------------------------------------------------------------------------
-- 0030: sides for a dinner
-- ---------------------------------------------------------------------------
insert into t_kv (k, v)
  select 'N30_' || x.key, w.id::text from (values ('A', 'HA'), ('B', 'HB')) as x(key, h)
  cross join lateral (select id from public.week_meals where household_id = (select v::uuid from t_kv where k = x.h) order by created_at, id limit 1) w;
with made as (insert into public.meals (household_id, name, is_side)
  select v::uuid, 'Side ' || k, true from t_kv where k in ('HA', 'HB') returning id, household_id)
insert into t_kv (k, v) select 'S30_' || right(t.k, 1), made.id::text from made join t_kv t on t.v = made.household_id::text and t.k in ('HA', 'HB');
insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'N30_B'), (select v::uuid from t_kv where k = 'S30_B'));
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'N30_A'), (select v::uuid from t_kv where k = 'S30_A'))$q$, '0030 A adds a side to an HA dinner');
select is((select count(*)::int from public.week_sides), 1, '0030 A sees only its own household''s sides');
select throws_ok($q$insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'N30_A'), (select v::uuid from t_kv where k = 'S30_A'))$q$, '23505', null, '0030 a side is on a dinner once');
select throws_ok($q$insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'N30_B'), (select v::uuid from t_kv where k = 'S30_B'))$q$, '42501', null, '0030 A cannot add a side to HB');
select throws_ok($q$insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'N30_B'), (select v::uuid from t_kv where k = 'S30_A'))$q$, '23503', null, '0030 A cannot put an HA side on another household''s dinner');
select throws_ok($q$insert into public.week_sides (household_id, week_meal_id, meal_id) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'N30_A'), (select v::uuid from t_kv where k = 'S30_B'))$q$, '23503', null, '0030 A cannot use another household''s meal as a side');
select is(pg_temp.rows_changed($q$delete from public.week_sides where week_meal_id = (select v::uuid from t_kv where k = 'N30_B')$q$), 0, '0030 A takes off no HB side');
select throws_ok($q$update public.week_sides set meal_id = (select v::uuid from t_kv where k = 'S30_A')$q$, '42501', null, '0030 a side cannot be changed, only added or taken off');
select lives_ok($q$insert into public.meals (household_id, name, is_side, side_key) values ((select v::uuid from t_kv where k = 'HA'), 'Garlic bread', true, 'garlic-bread')$q$, '0030 A saves a quick side');
select throws_ok($q$insert into public.meals (household_id, name, is_side, side_key) values ((select v::uuid from t_kv where k = 'HA'), 'Garlic bread', true, 'garlic-bread')$q$, '23505', null, '0030 a household has each quick side once');
delete from public.week_meals where id = (select v::uuid from t_kv where k = 'N30_A');
select is((select count(*)::int from public.week_sides), 0, '0030 taking a dinner off takes its sides off');
reset role;
select is((select count(*)::int from public.week_sides where household_id = (select v::uuid from t_kv where k = 'HB')), 1, '0030 HB''s side is still there');
select pg_temp.act_as(null);
select throws_ok($q$select * from public.week_sides$q$, '42501', null, '0030 anon cannot read sides');
reset role;
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_sides'), '0030 week_sides is in the realtime publication');
select ok((select relrowsecurity from pg_class where oid = 'public.week_sides'::regclass), '0030 week_sides has row-level security on');

-- 0031: the kids' pick (week_meals.picked_by). Names a person of the same household; empties with the person or the dinner.
with a as (insert into public.people (household_id, name, age) values ((select v::uuid from t_kv where k = 'HA'), '0031 K_A', 8) returning id),
     b as (insert into public.people (household_id, name, age) values ((select v::uuid from t_kv where k = 'HB'), '0031 K_B', 8) returning id)
insert into t_kv select 'K_A', id::text from a union all select 'K_B', id::text from b;
with m as (insert into public.meals (household_id, name, base_servings) values ((select v::uuid from t_kv where k = 'HA'), '0031 M1', 4), ((select v::uuid from t_kv where k = 'HA'), '0031 M2', 4) returning id, name)
insert into t_kv select right(name, 2) || '_31', id::text from m;
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
insert into public.weeks (household_id, week_start) values ((select v::uuid from t_kv where k = 'HA'), '2031-01-05');
select lives_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, picked_by) select w.household_id, w.id, 'mon', 'dinner', (select v::uuid from t_kv where k = 'M1_31'), (select v::uuid from t_kv where k = 'K_A') from public.weeks w where w.week_start = '2031-01-05'$q$, '0031 A saves an HA kid''s pick');
select throws_ok($q$insert into public.week_meals (household_id, week_id, day, slot, meal_id, picked_by) select w.household_id, w.id, 'tue', 'dinner', (select v::uuid from t_kv where k = 'M1_31'), (select v::uuid from t_kv where k = 'K_B') from public.weeks w where w.week_start = '2031-01-05'$q$, '23503', null, '0031 a pick cannot name another household''s person');
update public.week_meals set day = 'wed' where picked_by = (select v::uuid from t_kv where k = 'K_A');
select is((select day from public.week_meals where picked_by = (select v::uuid from t_kv where k = 'K_A')), 'wed', '0031 a pick moves with its dinner');
update public.week_meals set meal_id = (select v::uuid from t_kv where k = 'M2_31') where picked_by = (select v::uuid from t_kv where k = 'K_A');
select is((select count(picked_by)::int from public.week_meals), 0, '0031 another dinner on the night is nobody''s pick');
update public.week_meals set picked_by = (select v::uuid from t_kv where k = 'K_A') where week_id in (select id from public.weeks where week_start = '2031-01-05');
delete from public.people where id = (select v::uuid from t_kv where k = 'K_A');
select is((select count(*)::int from public.week_meals m join public.weeks w on w.id = m.week_id where w.week_start = '2031-01-05' and m.picked_by is null), 1, '0031 taking the kid off the household keeps the dinner');
reset role;

-- 0032: things added to a week's list by hand. Members of the household only, at most 100 a week, lower case and trimmed.
insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'milk');
select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000000a');
select lives_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'milk')$q$, '0032 A adds a thing to an HA week');
select is((select count(*)::int from public.week_added), 1, '0032 A sees only its own household''s things');
select throws_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HB'), (select v::uuid from t_kv where k = 'W_B'), 'foil')$q$, '42501', null, '0032 A cannot add a thing to HB');
select throws_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_B'), 'foil')$q$, '23503', null, '0032 A cannot put an HA thing on another household''s week');
select is(pg_temp.rows_changed($q$delete from public.week_added where week_id = (select v::uuid from t_kv where k = 'W_B')$q$), 0, '0032 A removes no HB thing');
select throws_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'milk')$q$, '23505', null, '0032 a thing is on a week once');
select throws_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'Foil')$q$, '23514', null, '0032 a thing is stored lower case');
select throws_ok($q$update public.week_added set amount = 2$q$, '42501', null, '0032 a thing cannot be changed, only added or taken off');
insert into public.week_added (household_id, week_id, canonical) select (select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'f' || n from generate_series(1, 99) n;
select throws_ok($q$insert into public.week_added (household_id, week_id, canonical) values ((select v::uuid from t_kv where k = 'HA'), (select v::uuid from t_kv where k = 'W_A'), 'foil')$q$, '23514', 'added_full', '0032 a 101st thing on a week is refused');
select is(pg_temp.rows_changed($q$delete from public.week_added where canonical = 'milk'$q$), 1, '0032 A takes a thing off');
reset role;
select is((select count(*)::int from public.week_added where household_id = (select v::uuid from t_kv where k = 'HB')), 1, '0032 HB''s thing is still there');
select pg_temp.act_as(null);
select throws_ok($q$select * from public.week_added$q$, '42501', null, '0032 anon cannot read added things');
reset role;
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'week_added'), '0032 week_added is in the realtime publication');
select ok((select relrowsecurity from pg_class where oid = 'public.week_added'::regclass), '0032 week_added has row-level security on');

select * from finish();
rollback;
