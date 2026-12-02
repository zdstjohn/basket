# Family Phase (g) — Prep Reminders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each meal knows what has to be done ahead (thaw, marinate, soak, start the slow cooker by a time), found by plain patterns and editable per meal. This week shows what is due for tonight's and tomorrow's dinner, with one Done for the whole household. Each person can turn on notifications on their own phone: one evening summary, plus a timed reminder only when timing matters. Nothing is sent in quiet hours, nothing is sent twice, and nothing is sent for something done.

**Architecture:**
- **Finding.** A pure `findPrep()` runs when a meal is saved and stores the list on the meal (`meals.prep`). Meals saved earlier get theirs when they first load on This week. Hand edits set `meals.prep_by_hand`, and after that nothing re-finds them.
- **Deciding.** A pure `dueFor()` takes one person's settings and their household's next two dinners and decides what is due at a given moment. The in-app card is drawn from the same dinners by the pure `cardRows()`.
- **Sending.** It reuses 0023's scheduler pattern unchanged. A `pg_cron` job runs `reminders_tick()` every 15 minutes. If anyone has a phone linked, the tick calls `cron_call('reminders', '/api/cron/reminders')`, which mints a single-use token and posts it with `pg_net` to vault `app_url`. The route claims the token with `cron_ok(token, 'reminders')` and reads and writes only through three definer functions that check `cron_run_ok(token, 'reminders')`. It claims each message in `reminder_sends` before sending, then sends with `web-push` 4.0.0 in the declarative Web Push form.
- **Data.** One additive migration, **0024**.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3, strict TypeScript, Tailwind v4 (`--bk-*` tokens, `components/ui`), Supabase (Postgres, RLS, Realtime, `pg_cron`, `pg_net`, Vault), zod, Vitest, Playwright, pgTAP. **One new dependency: `web-push@4.0.0`.**

**Spec:** `/home/claude/basket-redesign/family/g/design.md` and `/home/claude/basket-redesign/family/g/questions.md`, with the owner's answers (Dec 2): 1A plain patterns only, no AI; 2A one Done clears both phones; 3A a timed reminder that would land in quiet hours is not sent; the contact email is asked for at release. Mockups: `g-mockups.png` and `canvas/project/01…09-*.dc.html` in the same folder. Use them for layout and words only; their hex colours and "light only" note are superseded by the shipped Butter/Cast Iron tokens. Task 11 copies the two spec files into `docs/superpowers/specs/`. **The spec binds.** This plan decides only what the spec leaves open. If an executor finds the two disagree, stop and tell the controller.

**Base.** `family-g` from live `main` at `12b8364` (0.7.0). Migrations 0001–0023 are in production and frozen. This phase takes **0024**. Phase (h) is planned in parallel and takes **0025**. Never use 0025.

**What changed since the designers' plan (2026-11-26), checked against today's code:**
- **Migration number.** It was 0014; it is now **0024**. 0010–0015 were never used.
- **Scheduler.** It no longer uses a `CRON_SECRET` and Vault `cron_secret`. It now uses **0023's single-use token**: `cron_call(job, path)`, `cron_ok(token, job)` and `cron_run_ok(token, job)`, all reused unchanged. Vault holds only `app_url`, which is already set on production. There is no new secret and no `secretMatches`.
- **Anon client.** `lib/db/anon.ts` (`createAnonClient`) already exists. `tests/unit/sales-guard.test.ts` pins its callers and must be widened by name.
- **Look.** The redesign shipped (Butter / Cast Iron). There are no inline hex values. The design guard and the accent rule apply (accent only on a screen's main action, the active tab and the "Tonight" label).
- **Switch.** `components/ui/Switch.tsx` already exists (checkbox `role="switch"`, 48 px). There is no new `Switch`; it only gains `disabled`.
- **Leftovers (phase b).** A leftovers night is a `week_meals` row with `leftover_of` set and the **same** `meal_id`, not a row with no meal. Readers filter `leftover_of is null`.
- **Service worker.** `public/sw.js` (with `/cook` offline in `sw-nav.js`) has no `sw-pages.js`. The push handlers go in a new `public/sw-push.js`, loaded through the existing `importScripts`.
- **Header test.** `next.config.ts` has one `headers()` rule, pinned by `tests/unit/next-config-headers.test.ts`.
- **Week reload.** `useWeekData` already exposes `changes` (the week's one subscription counter). `useDinnerToAsk` shows the pattern to copy.
- **Cron history.** 0023's `basket-cleanup` already prunes `cron.job_run_details` weekly, so no second clean-up job is needed. 0023's pgTAP pins the set of `basket-%` jobs, so this phase's job is named **`reminders-tick`**.
- **e2e.** The seed's `test_cron_token(job)` lets e2e call the real `/api/cron/reminders`.
- **web-push.** `npm view web-push`: `4.0.0` (2026-11-06), `"type": "module"`, named exports only (`sendNotification`, `WebPushError`, `generateVAPIDKeys`), no bundled types, Node ≥ 16. The installed Next.js guide (`node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md`) shows `import webpush from 'web-push'`, which fails on 4.0.0 (no default export). Use named imports and a local `types/web-push.d.ts`. `@types/web-push` is 3.6.4: do not install it.
- **Ingredient names.** The ingredient-name hotfix (`lib/domain/food-name.ts`) cleans names at save. `findPrep` reads the cleaned lines.
- **Fable's review** (`.superpowers/sdd/plan-review-g.md`): M1–M8 and S1–S12 are applied, and so are its rulings on the seven open items.
- **Controller ruling on thaw (M1).** A thaw step is made only when the recipe says to thaw, defrost or move the food to the fridge. A frozen ingredient alone never makes one. Foods that cook from frozen never get a thaw step: nuggets, fish sticks, frozen pizza, edamame, and veggie burgers cooked from frozen. The design's line "a recipe with no steps still gets thaw reminders from its ingredients" is overruled by this; the release note says so.

## Global Constraints

- Read `AGENTS.md` first. Before writing a route handler, `headers()` or anything for the service worker, check `node_modules/next/dist/docs/`.
- **Secrets and files.**
  - Never open, cat, grep or source any `.env*` file. Search only `app`, `components`, `lib`, `public`, `tests`, `e2e`, `supabase`, `scripts`, `docs` and `types`.
  - No secret in a client bundle, a migration, a committed fixture, a log line or an error body.
  - `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are read only in `lib/push/send.ts` (`import 'server-only'` first).
  - The controller generates the VAPID keys at release, and they never appear in chat or a file.
  - Env names, exactly: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (public), `VAPID_PRIVATE_KEY` (secret), `VAPID_SUBJECT` (`mailto:` the owner's address), `PUSH_FAKE` (`1`, local and CI only, read through `fakeOn`).
- **Database access.**
  - No service-role key. Members use their own session and RLS.
  - The cron route uses `createAnonClient()` and may call only `cron_ok`, `reminders_material`, `reminders_claim` and `reminders_report`. The three `reminders_*` functions return nothing (`'[]'`, `'{}'`, `0`) unless `cron_run_ok(token, 'reminders')` is true.
  - Every function uses `set search_path = ''` and fully qualified names.
- **Migrations only add.** 0024 is re-runnable (`if not exists`, `create or replace`, `drop … if exists` before `create trigger` and `create policy`), starts with `set local lock_timeout = '5s'`, and has no `begin`/`commit`. Every new table gets RLS and pgTAP proving that another household, and another member of the same household where the data is personal, can't read or write it.
- **No AI and no paid call.** If a task seems to need one, stop. Web push is free; the spend guard is not involved.
- **Never twice, never in quiet hours, never for done or off.** Every send is claimed in `reminder_sends` first, and only claimed keys are sent.
- **Only real push services.** An endpoint is accepted only over `https` with host `push.apple.com`, `fcm.googleapis.com`, `push.services.mozilla.com` or `notify.windows.com`, or a subdomain of one. This is checked by the table check **and** by `allowedEndpoint` right before sending, with one shared list of cases in both test files.
- **A push always shows something.** The worker's `push` handler calls `showNotification` even when the data can't be read. Payloads are declarative: `{"web_push":8030,"notification":{"title","body","navigate","tag","silent":false}}`. A `showNotification` from the worker replaces the declarative one (WebKit), and the same `tag` collapses repeats.
- **What a notification may say.** The dinner's name, the thing to do and a time. Never a person's name, age, allergy, or anything about the kids. Log lines: `reminders <n> sent, <n> gone, <n> failed` and `push test <status>` only.
- **Permission** is asked only inside the tap on "Turn on reminders on this phone". Nothing prompts by itself.
- **Design guard.**
  - No hex, no rem and no `env()` in `.ts`/`.tsx`. Bracket values only as `--bk-` tokens. No new exemptions.
  - Accent only where allowed. AheadSheet's Save is the sheet's main action (`Button variant="main"`). Household and card buttons are `ghost`.
  - Targets at least 44 × 44. Inputs and selects use `TextField`/`SelectField`. No sideways scroll at 360 px.
  - Butter and Cast Iron both. Reduced motion: no new motion beyond `components/ui`'s own.
  - `design-guard.test.ts`, `allergy-wording.test.ts` and `typography.test.ts` stay green.
- **Copy** is fixed where quoted, with curly apostrophes and quotes. Times read "10:00 am" / "7:30 pm".
- **Old shapes keep working.** `meals.prep` null means not worked out yet. Anything read from `prep` or `prep_done` goes through `cleanPrep` / `cleanDone`.
- **Dinners only.** Readers use `slot = 'dinner'` (literal) and `leftover_of is null`. Phase (h) adds other slots.
- **Tests.**
  - Existing tests keep passing. An existing assertion changes only where a task says so, and each change is listed in that commit's body.
  - Every task ends with `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks") and one commit ending with the two trailer lines below.
  - pgTAP runs with `npx supabase test db` when the local stack is up, otherwise in CI.
  - e2e runs only through `scripts/e2e-local.sh <spec>`.
- **Version 0.8.0** (Task 11). If phase (h) ships first, use the next minor after it.
- Steps marked **controller** or **owner** are not the implementer's.

**Commit trailers** (last paragraph of every commit):

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **A wrong or missing reminder from the patterns.** The cases that matter:
   - A frozen food is a thaw only when a step says thaw, defrost or "move to the fridge". Frozen chicken thighs with no such step, nuggets, fish sticks, frozen pizza, edamame and veggie burgers cooked from frozen are never thaws, and "cook from frozen, no need to thaw" is not one either.
   - "marinate 20 minutes" is just cooking.
   - "low for 6 to 8 hours" is 8.
   - "Slow-cooker …" in the title with no steps is still a slow cooker.
   - "Leftovers keep overnight in the fridge" is not a step to do ahead.
   - A soak phrase longer than four words falls back.

   A person expects the reminder they would have written themselves, or none. *(Task 2 table tests.)*
2. **Time edges.**
   - Quiet hours that cross midnight.
   - An evening time equal to the quiet start.
   - A "by" time whose send moment (by − 30) is in quiet hours, even when the run happens after quiet ends.
   - The 90-minute late window.
   - The night daylight saving ends.
   - Saturday evening when tomorrow is in next week's row.
   - A bad stored time zone.
   - A phone that is offline when a message is sent: the TTL must end before quiet hours start, or before the "by" time (M5).
   - `dinner_time` read as `"18:00:00"`, or missing on a household loaded before the deploy (M7).

   A person expects silence at night, never a stale "start by" after its time, and the right weekday. *(Task 3 tests; pgTAP date case in Task 1.)*
3. **Twice, or to the wrong phone.**
   - Two overlapping runs, and a replayed or expired token.
   - One person with two phones; two people one after the other on one phone (`'taken'`).
   - A member who left the household.
   - A push service answering 404/410.
   - A deploy missing a VAPID value: nothing may be claimed (M4).
   - A sign-out whose unlink failed, followed by a different person signing in on the same phone (S2).

   A person expects one message per phone, and nothing after leaving. *(Tasks 1, 7, 9.)*
4. **Done on one phone while the other is open, or while a run is under way.** Done must leave the other card within the week's existing realtime reload, and a later run must not send for it. Swapping the dinner for another clears its Done marks (trigger). *(Tasks 1, 5, 10.)*
5. **An endpoint that is not a push service:**
   - `https://evil.example/`
   - `http://fcm.googleapis.com/…`
   - `https://fcm.googleapis.com.evil.example/…`
   - `https://push.apple.com.evil.example/`
   - `https://fcm.googleapis.com@evil.example/x` and `https://user@fcm.googleapis.com/x`
   - an IP address

   The table refuses it, and the sender treats it as gone. *(Tasks 1, 6.)*

## Review tiers

`full` means the task gets its own review. `batched` means it is reviewed together with the task named beside it, in that task's review.

| Task | Tier |
|---|---|
| 1 Migration 0024, pgTAP, types | full |
| 2 What a dinner needs ahead (pure) | full |
| 3 What is due now, and the words (pure) | full |
| 4 Prep kept with the meal; the Ahead line and sheet | full |
| 5 "To do ahead" on This week, one Done for both phones | full |
| 6 Push plumbing: sender, host list, worker handlers, guards | full |
| 7 Linking a phone; the test route; sign-out unlinks | full |
| 8 The Reminders section in Household | batched (with Task 7; the shared review runs after Task 8, not during Task 7) |
| 9 The cron route sends what is due, once | full |
| 10 End to end on fakes, both browsers | full |
| 11 Docs, spec copy, version | batched (docs only) |

**Faster, at no cost to the result:** Tasks 2 and 6 touch no shared files and need nothing from Task 1, so they can run alongside it.

## File Structure

```
supabase/migrations/0024_prep_reminders.sql    columns, 3 tables, 1 trigger, 6 functions, 1 job
supabase/tests/rls_test.sql                    (mod) 0024 block before finish()
lib/db/types.ts, lib/db/rows.ts                (mod) generated style; PushSubscriptionRow, ReminderPrefsRow
lib/domain/prep.ts                             PrepItem, findPrep, cleanPrep, cleanDone, byTime, clockWords, aheadLine, newPrepItem
lib/reminders/due.ts                           PrepDinner, Prefs, UserMaterial, parseMaterial, localNow, inQuiet, openItems, dueFor
lib/reminders/message.ts                       eveningMessage, timedMessage, testMessage, pushPayload, cardRows
lib/reminders/run.ts                           runReminders (server-only, injected deps)
lib/push/hosts.ts                              allowedEndpoint
lib/push/send.ts                               sendPush, sentByFake (server-only)
lib/push/client.ts                             pushState, keyBytes, deviceKind, turnOn, turnOff, turnOffQuietly, syncSubscription
types/web-push.d.ts                            the three names used from web-push 4.0.0
lib/db/queries/reminders.ts                    listPrepDinners, markPrep, getPrefs, savePrefs, DEFAULT_PREFS, mySubscriptions, saveSubscription, deleteSubscription
lib/db/queries/meals.ts                        (mod) saveMeal writes prep; setMealPrep; refreshPrep; setMealSteps/setMealFacts call refreshPrep
lib/db/queries/household.ts                    (mod) HouseholdPatch gains dinner_time
lib/list/prep-client.ts                        fillPrep
app/api/meals/facts/route.ts                   (mod) refreshPrep after steps or method are written
app/api/cron/reminders/route.ts                the scheduler's door
app/api/push/test/route.ts                     "Send a test"
app/api/test/push/route.ts                     e2e only: what the fake sender recorded
public/sw-push.js                              notificationFrom, openTarget
public/sw.js                                   (mod) importScripts + push and notificationclick
proxy.ts, next.config.ts, lib/signout.ts, lib/db/anon.ts (comment), components/RegisterServiceWorker.tsx, components/household/SignOutButton.tsx   (mod)
components/ui/Switch.tsx                       (mod) optional disabled
components/prep/AheadLine.tsx, AheadSheet.tsx, PrepCard.tsx, usePrepToDo.ts
components/household/RemindersSection.tsx
components/WeekScreen.tsx, components/MealSheet.tsx, components/useWeekData.ts, components/FavoritesBrowser.tsx, app/(app)/household/HouseholdScreen.tsx   (mod, one or two lines each)
tests/unit/sales-guard.test.ts, tests/unit/next-config-headers.test.ts   (mod, assertions listed)
scripts/e2e-local.sh, .github/workflows/ci.yml (mod) PUSH_FAKE and a test public key
e2e/reminders.spec.ts, e2e/helpers/reminders.ts
```

**Files shared with phase (h)** (planned in parallel): `components/WeekScreen.tsx`, `app/(app)/household/HouseholdScreen.tsx`, `supabase/tests/rls_test.sql` (`plan(N)` line), `lib/db/types.ts`, `package.json` (version). Each g edit there is one line or one block. g never edits a 0025 file.

**Merge rule with (h)** (Fable's ruling):
- Whichever phase lands second runs `git merge origin/main`.
- It takes `plan(N)` from the file's own count, and regenerates `lib/db/types.ts` from the local stack instead of merging it by hand.
- The 0024 pgTAP block leaves the shared fixtures as it found them (M8), so the two blocks stay independent.

---

### Task 1: Migration 0024, its pgTAP tests, types — review tier: **full**

**Files:**
- Create: `supabase/migrations/0024_prep_reminders.sql`
- Modify: `supabase/tests/rls_test.sql` (a new block just before `select * from finish();`, after 0023's block, so Vault `app_url` already exists in the transaction; raise `plan(391)` by the count added, with the file's own count as the authority), `lib/db/types.ts` (generated style), `lib/db/rows.ts`

**Interfaces — produces (SQL):**
- **Columns** (`add column if not exists`):
  - `meals.prep jsonb` with constraint `meals_prep_shape check (prep is null or (jsonb_typeof(prep) = 'array' and pg_column_size(prep) < 8192))`.
  - `meals.prep_by_hand boolean not null default false`.
  - `households.dinner_time time not null default '18:00'`, with check `extract(second from dinner_time) = 0 and extract(minute from dinner_time)::int % 15 = 0`. Then `grant update (dinner_time) on public.households to authenticated;`.
  - `week_meals.prep_done text[] not null default '{}'`, with checks `cardinality(prep_done) <= 40` and `public.prep_ids_ok(prep_done)` (S10).
    - Members have table-level update on `week_meals`, so `prep_mark`'s own check can be bypassed. The table check closes that.
    - `public.prep_ids_ok(a text[]) returns boolean` is `language sql immutable`, with `set search_path = ''`: `select coalesce(bool_and(x ~ '^[a-z0-9]{1,12}$'), true) from unnest(a) x`. Its default execute grant stays, because the check runs as the writer.
- **Trigger** `week_meals_prep_reset` (before update, security invoker): when `new.meal_id is distinct from old.meal_id`, set `new.prep_done := '{}'`. Revoke execute on its function from public, anon and authenticated.
- **`push_subscriptions`:**
  - Columns: `id uuid pk default gen_random_uuid()`, `created_at timestamptz not null default now()`, `user_id uuid not null default auth.uid() references auth.users on delete cascade`, `endpoint text not null unique`, `p256dh text not null`, `auth text not null`, `device text not null default 'other'`, `last_ok_at timestamptz`.
  - `endpoint` check: `char_length between 20 and 1000 and endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'`.
  - Other checks: `p256dh` 20–200 characters; `auth` 8–100 characters; `device in ('iphone','android','other')`.
  - Index on `user_id`. RLS on. `revoke all … from anon, authenticated`; `grant select, insert, delete … to authenticated` (no update).
  - Three policies, each `user_id = (select auth.uid())`.
  - Before-insert trigger `push_subscriptions_cap`: 8 or more existing rows for `new.user_id` → `raise exception 'too_many_devices'`.
- **`reminder_prefs`:**
  - Columns: `user_id uuid pk default auth.uid() references auth.users on delete cascade`, `evening_on boolean not null default true`, `evening_time time not null default '19:30'`, `timed_on boolean not null default true`, `quiet_start time not null default '21:00'`, `quiet_end time not null default '07:00'`, `updated_at timestamptz not null default now()`.
  - Each time column has the same quarter-hour check as `dinner_time`.
  - RLS on; revoke; `grant select, insert, update`. Policies `user_id = (select auth.uid())`; update has both `using` and `with check`.
- **`reminder_sends`:** `user_id uuid not null references auth.users on delete cascade`, `key text not null check (char_length(key) between 3 and 200)`, `sent_at timestamptz not null default now()`, `primary key (user_id, key)`. RLS on, **no policy, no grant**.
- **Functions** (`set search_path = ''`):
  - `public.reminders_material(token text) returns jsonb`
    - Security definer, stable.
    - Returns `'[]'` unless `public.cron_run_ok(token, 'reminders')`.
    - Otherwise returns at most 500 objects, one per user who has at least one `push_subscriptions` row **and** a `members` row, shaped exactly:
      `{"user_id","time_zone","dinner_time":"HH:MM","prefs":{"evening_on","evening_time","timed_on","quiet_start","quiet_end"},"subs":[{"endpoint","p256dh","auth"}],"dinners":[{"week_meal_id","meal_id","date":"YYYY-MM-DD","name","prep","prep_done"}]}`
    - Times are `to_char(t, 'HH24:MI')`. `prefs` falls back to the column defaults when the person has no row.
    - `time_zone` is the household's when `exists (select 1 from pg_catalog.pg_timezone_names where name = h.time_zone)`, else `'America/Los_Angeles'`.
    - `dinners` are that household's `week_meals` with `slot = 'dinner'` and `leftover_of is null`, joined to `meals`, where `jsonb_typeof(m.prep) = 'array' and jsonb_array_length(m.prep) > 0`, dated the household's local today or tomorrow.
    - Local today is `(now() at time zone tz)::date`. The date is `w.week_start + ((dow(day) - extract(dow from w.week_start)::int + 7) % 7)`, with `'sun'…'sat'` = 0…6. This is the same rule as `dinnerDate` in `lib/domain/weeks.ts`.
  - `public.reminders_claim(token text, p_user uuid, p_keys text[]) returns text[]`
    - Security definer, volatile.
    - Returns `'{}'` unless the token is OK, `cardinality(p_keys)` is 1–20, and every key is 3–200 characters.
    - Otherwise inserts `(p_user, key)` for each key with `on conflict do nothing`, and returns the keys it inserted.
  - `public.reminders_report(token text, p_ok text[], p_gone text[]) returns int`
    - Security definer, volatile.
    - Returns 0 unless the token is OK and each array has at most 500 entries.
    - Sets `last_ok_at = now()` where `endpoint = any(p_ok)`, deletes where `endpoint = any(p_gone)`, and returns the number deleted.
  - `public.reminders_tick() returns void`, security definer:
    1. Deletes `reminder_sends` older than 14 days.
    2. Returns unless there is a reason to call (S8: most ticks then make no HTTP call and mint no token). A reason is a household that has both a member with a `push_subscriptions` row and a `slot = 'dinner'`, `leftover_of is null` dinner whose meal has a non-empty `prep` array, dated within that household's local today or tomorrow. The date uses the same rule as `reminders_material`.
    3. Otherwise `perform public.cron_call('reminders', '/api/cron/reminders')`.
  - `public.prep_mark(p_week_meal uuid, p_item text, p_done boolean) returns text[]`
    - **Security invoker**: RLS decides who may mark.
    - `raise exception 'bad_request'` unless `p_item ~ '^[a-z0-9]{1,12}$'`.
    - One `update public.week_meals set prep_done = case when p_done then (case when p_item = any(prep_done) or cardinality(prep_done) >= 40 then prep_done else array_append(prep_done, p_item) end) else array_remove(prep_done, p_item) end where id = p_week_meal returning prep_done`.
    - No row → `raise exception 'not_found'`.
  - `public.push_test_allowed() returns boolean`, security definer:
    - Returns false when `auth.uid()` is null, or when the user already has 5 `reminder_sends` keys starting with `'test:' || (now() at time zone 'utc')::date || ':'`.
    - Otherwise inserts `'test:<date>:<n+1>'` with `on conflict do nothing` (S9: two taps at once count the same `n`). It returns true only when a row was inserted, and false otherwise.
- **Grants:**
  - `reminders_material`, `reminders_claim`, `reminders_report`: revoke from public and authenticated; grant to **anon** (the cron route, like 0023's four).
  - `prep_mark`, `push_test_allowed`: revoke from public and anon; grant to authenticated.
  - `reminders_tick`, `week_meals_prep_reset()`, `push_subscriptions_cap()`: revoke from public, anon and authenticated.
- **Job:** `select cron.schedule('reminders-tick', '*/15 * * * *', 'select public.reminders_tick()');`.
- **Header comment** (as in 0023's): what is added and why the three are anon-executable (the advisors will list them). Name the apply-by-hand line, `insert into supabase_migrations.schema_migrations (version, name) values ('0024', 'prep_reminders') on conflict do nothing;`, and the check `select jobname, schedule from cron.job where jobname = 'reminders-tick';`.
- **TypeScript:** regenerated `Database` types (four columns, three tables, five callable functions). In `rows.ts`: `export type PushSubscriptionRow = Row<"push_subscriptions">; export type ReminderPrefsRow = Row<"reminder_prefs">;`.

- [ ] **Step 0: Check the base.** `ls supabase/migrations | tail -1` prints `0023_store_sales.sql`. No `0024_*` or `0025_*` exists. `grep -c "cron_run_ok" supabase/migrations/0023_store_sales.sql` is at least 1. Note the current `plan(N)`. Otherwise stop and tell the controller.
- [ ] **Step 1: Write the failing pgTAP block.**

  **Fixtures** (as the superuser).
  - **The block leaves the shared fixtures as it found them (M8).** It never deletes A, B or C, or their memberships, and it puts HA's `slots` back at the end. Phase (h) appends its block after this one.
  - **Who.** The read-only cases use the shared users: A and C are members of HA, B is in HB. The destructive cases use users created inside this block:
    - **E**, a throwaway owner of a new household HE (`create_household` as E). E is deleted in the cascade test.
    - **F**, who joins HE as a member and is used for the "person left" case.
  - **Dinners on HA.**
    - Find or insert a `weeks` row whose `week_start` is HA's local today.
    - Insert dinners on the day names of today, tomorrow and the day after, each a meal with `prep = '[{"id":"soak","kind":"soak","text":"Soak the dried beans","when":"night_before","hours":null,"on":true}]'`.
    - A `lunch`-slot row on **today's** day name in that same week, after `update households set slots = '{dinner,lunch}'` for HA. Its meal has a non-empty prep, so only the slot excludes it.
    - A meal with `prep = '[]'` on a second week row whose `week_start` is HA's local today − 6, on **today's** day name, so that its date is today and only the empty prep excludes it.
    - Tomorrow's dinner doubled (`servings_override = 8`) with a leftovers row (`leftover_of` = it) on the day after tomorrow.
  - **Phones.** A gets one `push_subscriptions` row (`https://web.push.apple.com/a-0123456789`), C gets one (`https://fcm.googleapis.com/fcm/send/c-0123456789`) and F gets one. HE gets a dinner today with a non-empty prep.
  - **Tokens.** Mint them by inserting `cron_tokens` rows with `extensions.digest(t, 'sha256')`, job `'reminders'`, 10-minute expiry, as 0023's block does (`TR1`, `TR2`). Add `TB1` for job `'basket'`. Claim `TR1` and `TB1` with `cron_ok` as anon.

  **Tests**, each with a `'0024 …'` description:
  - `push_subscriptions`:
    - A reads own row (1); C, in A's household, reads 0 of A's rows; B reads 0.
    - C's `delete … where user_id = A` affects 0 rows. anon select → `42501`.
    - Inserting as A with endpoint `https://evil.example/x0123456789012345`, `http://fcm.googleapis.com/x0123456789`, `https://fcm.googleapis.com.evil.example/x01234`, `https://push.apple.com.evil.example/x0123456`, `https://fcm.googleapis.com@evil.example/x0123` or `https://user@fcm.googleapis.com/x01234567` → `23514`.
    - `https://updates.push.services.mozilla.com/wpush/v2/abc` and `https://wns2-by3p.notify.windows.com/w/?token=abc` → ok.
    - A's 9th row → `P0001 too_many_devices`.
    - `update … set endpoint` as A → `42501`.
  - `reminder_prefs`:
    - A inserts and updates own; C reads 0 of A's and updates 0 of A's.
    - `evening_time = '19:40'` → `23514`. anon → `42501`.
  - `reminder_sends`: as A and as anon, select and insert → `42501`.
  - `households.dinner_time`: A sets HA `'17:30'` (ok); `'17:40'` → `23514`; A's update on HB affects 0 rows.
  - `meals.prep`: `'{"a":1}'` → `23514`. A can set `prep_by_hand = true` on an HA meal.
  - Trigger: after A marks `soak` on today's dinner, updating `servings_override` keeps `{soak}`; updating `meal_id` to another HA meal gives `{}`.
  - Element check (S10): A's direct `update week_meals set prep_done = '{Bad!}'` → `23514`, and so does `'{soak,""}'`.
  - `prep_mark`:
    - A marks `soak` → `{soak}`; again → `{soak}`.
    - C (same household) marks `slow` → `{soak,slow}` (shared Done); A unmarks `soak` → `{slow}`.
    - B on HA's row → `P0001 not_found`. `'Bad!'` → `P0001 bad_request`. anon → `42501`.
  - `push_test_allowed()` as A: true five times, false the sixth. As anon → `42501`.
    - Race (S9): with a `test:<today>:3` row inserted by hand after two calls, the third call returns false instead of raising.
  - As A (authenticated): `reminders_material`, `reminders_claim` and `reminders_report` each → `42501`.
  - As anon:
    - `reminders_material(repeat('d',64))` = `'[]'`. `reminders_material(TB1)` = `'[]'`: a basket token can't read reminders.
    - `reminders_material(TR2)` = `'[]'`: unclaimed.
    - With `TR1`:
      - a three-element array (A, C and F; B has no phone);
      - A's `dinners` holds exactly today's and tomorrow's `week_meal_id`s: not the day after, not lunch, not the `[]` meal, not the leftovers row;
      - the top-level keys are exactly `user_id, time_zone, dinner_time, prefs, subs, dinners`;
      - each dinner's keys are exactly `week_meal_id, meal_id, date, name, prep, prep_done`;
      - C's `prefs` equals the defaults `{"evening_on":true,"evening_time":"19:30","timed_on":true,"quiet_start":"21:00","quiet_end":"07:00"}`.
    - **Bad stored zone (M3).** 0008's `households_time_zone` trigger refuses an invalid zone, even for the superuser. So the update on HE runs inside `set local session_replication_role = replica; update households set time_zone = 'Not/AZone' where id = HE; set local session_replication_role = origin;`. Material still returns, with HE's `time_zone` = `'America/Los_Angeles'`.
    - **Person left.** After `delete from members where user_id = F`, F is absent from material.
  - `reminders_claim`:
    - `(TR1, A, array['evening:2026-12-03:x'])` → that key; again → `'{}'`.
    - 21 keys → `'{}'`; wrong token → `'{}'`.
  - `reminders_report(TR1, array[A's endpoint], array[C's endpoint])` → 1. C's row is gone, and A's `last_ok_at` is not null.
  - `reminders_tick()` as superuser:
    - With A's subscription and HA's prep dinners present: exactly one new `net.http_request_queue` row whose url ends in `/api/cron/reminders`, an `authorization` header matching `^Bearer [0-9a-f]{64}$`, and one new `cron_tokens` row with `job = 'reminders'`.
    - With subscriptions present but every today and tomorrow dinner's meal set to `prep = '[]'` (S8): no new queue row and no new token. Restore the prep afterwards.
    - After `delete from push_subscriptions` (this block's own rows): no new queue row.
    - A `reminder_sends` row with `sent_at = now() - interval '15 days'` is gone after a tick, and one from 13 days ago is kept.
  - Privileges and settings:
    - `reminders_tick`, `week_meals_prep_reset` and `push_subscriptions_cap` are not executable by anon, authenticated or public.
    - The seven new functions (including `prep_ids_ok`) have `search_path=""`. `prosecdef` is true for exactly `reminders_material`, `reminders_claim`, `reminders_report`, `reminders_tick` and `push_test_allowed`.
  - `select schedule from cron.job where jobname = 'reminders-tick'` = `'*/15 * * * *'`.
  - Deleting the throwaway user E (superuser) removes E's rows in all three new tables. It never deletes A, B or C.
  - Last: `update households set slots = '{dinner}'` for HA. Check that A, B and C still exist with their memberships.
- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL (relations and functions missing).
- [ ] **Step 3: Write the migration.** Follow 0023's layout: header, tables, RLS and grants, functions, grants, job. Use no secret and no `vault.create_secret`.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all pass, including "every table in public has row-level security" and 0023's unchanged `basket-%` job assertion.
  - Regenerate `lib/db/types.ts`: `npx supabase gen types typescript --local > lib/db/types.ts`, or by hand in generated style when the stack is down. Add the two row types, then run the four checks.
- [ ] **Step 5: Commit** `feat(db): prep reminders, linked phones and a 15-minute tick on 0023's single-use token (0024)`.

---

### Task 2: What a dinner needs ahead (pure) — review tier: **full**

**Files:**
- Create: `lib/domain/prep.ts`
- Test: `tests/unit/prep.test.ts`

**Interfaces:**
- Consumes: `IngredientLine`, `CookMethod` (`lib/domain/types.ts`).
- Produces:
  ```ts
  export type PrepKind = 'thaw' | 'marinate' | 'soak' | 'slow_cooker' | 'other';
  export interface PrepItem { id: string; kind: PrepKind; text: string; when: 'night_before' | 'hours_before'; hours: number | null; on: boolean }
  export const MAX_PREP = 8;
  export function findPrep(r: { name: string; steps: string[] | null; ingredients: IngredientLine[]; method: CookMethod | null; totalMinutes: number | null }): PrepItem[];
  export function cleanPrep(raw: unknown): PrepItem[];
  export function cleanDone(raw: unknown): string[];               // strings matching ^[a-z0-9]{1,12}$, unique, at most 40
  export function byTime(item: PrepItem, dinnerTime: string): string | null;   // "HH:MM"; null for night_before, or when it would fall before 00:00
  export function clockWords(hhmm: string): string;                // "10:00 am", "12:30 pm", "12:00 am"; accepts "HH:MM" or "HH:MM:SS"
  export const DEFAULT_DINNER = '18:00';
  export function dinnerClock(raw: unknown): string;               // M7: "HH:MM" from "HH:MM" or "HH:MM:SS"; DEFAULT_DINNER for anything missing or malformed. Every boundary that reads households.dinner_time goes through it.
  export function aheadLine(items: PrepItem[], dinnerTime: string): string | null;
  export function newPrepItem(): PrepItem;                         // id 'u' + 6 random [a-z0-9], kind 'other', text '', night_before, hours null, on
  ```
- **`findPrep` rules.** Item ids are `thaw`, `marinate`, `soak`, `slow` and `other`, at most one of each, in that order, all `on: true`. No AI.
  - **Length of time in a step.** `overnight`, or hours: digits, decimals, `½`, `1 1/2`, and ranges `6 to 8` / `6-8` / `6–8`, where a range takes the longer. They come before `hour(s)` / `hr(s)`, optionally after `at least` or `up to`. Minutes are ignored.
  - **When.** Overnight or ≥ 8 h → `night_before`. 1 h to under 8 h → `hours_before`, rounded up to a half. Under 1 h, or no length → no item (for marinate and soak).
  - **The food phrase.** The words after the verb (`thaw|defrost|move|marinate|soak`), skipping a leading `the`, up to the first of: `for`, `in`, `overnight`, `until`, `at`, `with`, `then`, `and`, `or`, `to`, `from`, `under`, a digit, or punctuation. It must be 1–4 words; otherwise there is no phrase (M2).
  - **thaw** (controller ruling on M1). Only when the recipe says so; a frozen ingredient alone never makes one.
    - **Trigger.** A step with `thaw`/`thawed`/`thawing`/`defrost`, or with `move` … `to the fridge` / `from the freezer`. A step that also says `from frozen`, `no need to thaw`, `do not thaw`, `don't thaw` or `without thawing` never counts.
    - **Text.** `Move the ${food} from the freezer to the fridge`. `food` is:
      1. the step's food phrase;
      2. else the first ingredient whose `canonical` or `note` holds "frozen" and whose role is `meat`, `fish` or `veg_protein`, with "frozen" removed;
      3. else the first `meat`/`fish`/`veg_protein` ingredient;
      4. with none of those, there is no item.
    - Always `night_before`. Frozen vegetables and foods that cook from frozen (nuggets, fish sticks, frozen pizza, edamame, veggie burgers) get nothing, because no step tells you to thaw them.
  - **marinate:** a step with a word starting `marinat` and a length of time. Text `Marinate the ${phrase}`; with no phrase, the first `meat`/`fish`/`veg_protein` ingredient's canonical; with none, `Start the marinade`.
  - **soak:** a step with a word starting `soak` and a length of time. Text `Soak the ${phrase}`; with no phrase, `Soak what the recipe says to`.
  - **slow cooker:**
    - **Found when** `method === 'slow_cooker'`, or the name or a step contains `slow cooker` / `slow-cooker` / `crock pot` / `crock-pot` / `crockpot`.
    - **Hours:** a step's `low for N hours` (a range takes the longer); else `high for N hours`; else `totalMinutes / 60` rounded up to a half; else 8. Clamped to 2–12.
    - Text `Start the slow cooker`, `hours_before`.
  - **other:**
    - **Which step.** The first step not already used above that contains `overnight`, `the night before`, `a day ahead` or `the day before`, and contains none of `leftover`, `keeps`, `store`.
    - **Text.** That step's first sentence, cut at a word to 80 characters with `…` when longer.
    - `night_before`.
- **`cleanPrep`:**
  - Not an array → `[]`. At most `MAX_PREP` items.
  - Each item needs:
    - a `kind` from the list;
    - `text` trimmed to 1–80 characters (cut, not dropped);
    - `id` matching `^[a-z0-9]{1,12}$` and unique (a later duplicate is dropped);
    - `when` one of the two values.
  - `hours_before` needs `hours` in 0.5–12 in halves; otherwise the item becomes `night_before` with `hours: null`. `night_before` always has `hours: null`. A `boolean` `on` is kept; anything else becomes `true`.
- **`aheadLine`:**
  - Covers the items that are on. Each is its text with the first letter lower-cased, plus `" the night before"`, or `` ` by ${clockWords(byTime)}` `` when `byTime` is not null, or `` ` ${hours} hours before dinner` `` when it is null.
  - The parts are joined with `" · "`.
  - No items on → `null`.

- [ ] **Step 1: Write the failing tests**

```ts
const ing = (canonical: string, role: Role, note?: string): IngredientLine => ({ canonical, amount: 1, unit: 'each', role, note });
const base = { name: 'Dinner', steps: null, ingredients: [], method: null, totalMinutes: null };
const row = (p: PrepItem) => [p.id, p.text, p.when, p.hours];
it.each([
  // thaw: only when the recipe says so (controller ruling)
  ['thaw named in a step', { ...base, steps: ['Thaw the shrimp overnight in the fridge.'], ingredients: [ing('shrimp', 'fish')] }, [['thaw', 'Move the shrimp from the freezer to the fridge', 'night_before', null]]],
  ['defrost, food from the frozen ingredient', { ...base, steps: ['Defrost overnight.'], ingredients: [ing('frozen chicken thighs', 'meat')] }, [['thaw', 'Move the chicken thighs from the freezer to the fridge', 'night_before', null]]],
  ['frozen in the note, and a thaw step', { ...base, steps: ['Let it thaw in the fridge overnight.'], ingredients: [ing('cod fillets', 'fish', 'frozen')] }, [['thaw', 'Move the cod fillets from the freezer to the fridge', 'night_before', null]]],
  ['move to the fridge', { ...base, steps: ['Move the veggie burgers from the freezer to the fridge the night before.'], ingredients: [ing('frozen veggie burgers', 'veg_protein')] }, [['thaw', 'Move the veggie burgers from the freezer to the fridge', 'night_before', null]]],
  ['frozen chicken with no thaw step', { ...base, ingredients: [ing('frozen chicken thighs', 'meat')] }, []],
  ['frozen nuggets cook from frozen', { ...base, steps: ['Bake 15 minutes.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
  ['frozen fish sticks', { ...base, ingredients: [ing('frozen fish sticks', 'fish')] }, []],
  ['frozen pizza', { ...base, ingredients: [ing('frozen pepperoni pizza', 'frozen')] }, []],
  ['frozen edamame', { ...base, ingredients: [ing('frozen edamame', 'veg_protein')] }, []],
  ['veggie burgers cooked from frozen', { ...base, steps: ['Cook the veggie burgers from frozen, no need to thaw.'], ingredients: [ing('frozen veggie burgers', 'veg_protein')] }, []],
  ['frozen peas are not a thaw', { ...base, ingredients: [ing('frozen peas', 'frozen')] }, []],
  ['marinate 4 hours', { ...base, steps: ['Marinate the tofu for at least 4 hours.'], ingredients: [ing('extra firm tofu', 'veg_protein')] }, [['marinate', 'Marinate the tofu', 'hours_before', 4]]],
  ['marinate overnight', { ...base, steps: ['Marinate the chicken overnight.'], ingredients: [ing('chicken thighs', 'meat')] }, [['marinate', 'Marinate the chicken', 'night_before', null]]],
  ['marinate 20 minutes is cooking', { ...base, steps: ['Marinate the shrimp for 20 minutes.'], ingredients: [ing('shrimp', 'fish')] }, []],
  ['marinate 4 to 24 hours', { ...base, steps: ['Marinate 4 to 24 hours.'], ingredients: [ing('chicken thighs', 'meat')] }, [['marinate', 'Marinate the chicken thighs', 'night_before', null]]],
  ['soak overnight', { ...base, steps: ['Soak the dried beans overnight, then drain.'] }, [['soak', 'Soak the dried beans', 'night_before', null]]],
  ['soak 1 1/2 hours', { ...base, steps: ['Soak the cashews in hot water for 1 1/2 hours.'] }, [['soak', 'Soak the cashews', 'hours_before', 1.5]]],
  ['soak with a long phrase falls back', { ...base, steps: ['Soak everything you set aside earlier in the big bowl overnight.'] }, [['soak', 'Soak what the recipe says to', 'night_before', null]]],
  ['slow cooker: low time wins', { ...base, method: 'slow_cooker' as const, steps: ['Cook on low for 6 to 8 hours or high for 3 to 4 hours.'] }, [['slow', 'Start the slow cooker', 'hours_before', 8]]],
  ['slow cooker from the title alone', { ...base, name: 'Slow-cooker three-bean chili' }, [['slow', 'Start the slow cooker', 'hours_before', 8]]],
  ['slow cooker from the total time', { ...base, method: 'slow_cooker' as const, totalMinutes: 380 }, [['slow', 'Start the slow cooker', 'hours_before', 6.5]]],
  ['slow cooker clamped', { ...base, name: 'Crockpot beans', steps: ['Cook on low for 14 hours.'] }, [['slow', 'Start the slow cooker', 'hours_before', 12]]],
  ['a day ahead', { ...base, steps: ['Make the dough the day before and chill it. Roll it out on a floured board.'] }, [['other', 'Make the dough the day before and chill it.', 'night_before', null]]],
  ['leftovers keep overnight is not prep', { ...base, steps: ['Leftovers keep overnight in the fridge.'] }, []],
  ['nothing', { ...base, steps: ['Simmer 20 minutes.'], ingredients: [ing('white beans', 'veg_protein')] }, []],
])('findPrep: %s', (_n, input, want) => expect(findPrep(input).map(row)).toEqual(want));

it('finds several, in a fixed order', () => {
  const got = findPrep({ ...base, name: 'Slow cooker chili', steps: ['Thaw the ground beef overnight.', 'Soak the dried beans overnight.', 'Cook on low for 8 hours.'], ingredients: [ing('frozen ground beef', 'meat')] });
  expect(got.map((p) => p.id)).toEqual(['thaw', 'soak', 'slow']);
});
it('reads times of day', () => {
  const slow: PrepItem = { id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true };
  expect(byTime(slow, '18:00')).toBe('10:00');
  expect(byTime({ ...slow, hours: 6.5 }, '17:30')).toBe('11:00');
  expect(byTime({ ...slow, hours: 12 }, '11:00')).toBeNull();
  expect(['10:00', '12:30', '00:00', '19:30', '18:00:00'].map(clockWords)).toEqual(['10:00 am', '12:30 pm', '12:00 am', '7:30 pm', '6:00 pm']);
  expect(byTime(slow, dinnerClock('18:00:00'))).toBe('10:00');
});
it('reads the household’s dinner time safely (M7)', () => {
  expect(['18:00:00', '17:30', undefined, null, 'soon', '25:00', 1800].map(dinnerClock)).toEqual(['18:00', '17:30', '18:00', '18:00', '18:00', '18:00', '18:00']);
});
it('writes the line on the dinner’s sheet', () => {
  const soak: PrepItem = { id: 'soak', kind: 'soak', text: 'Soak the dried beans', when: 'night_before', hours: null, on: true };
  const slow: PrepItem = { id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true };
  expect(aheadLine([soak, slow], '18:00')).toBe('soak the dried beans the night before · start the slow cooker by 10:00 am');
  expect(aheadLine([{ ...soak, on: false }], '18:00')).toBeNull();
  expect(aheadLine([slow], dinnerClock('18:00:00'))).toBe('start the slow cooker by 10:00 am');
});
it('cleans whatever is stored', () => {
  expect(cleanPrep('nope')).toEqual([]);
  expect(cleanPrep([
    { id: 'a', kind: 'soak', text: '  Soak  ', when: 'night_before', hours: 3, on: true },
    { id: 'a', kind: 'soak', text: 'dup', when: 'night_before', hours: null, on: true },
    { id: 'b', kind: 'other', text: 'x'.repeat(200), when: 'hours_before', hours: 30, on: false },
    { id: 'c', kind: 'magic', text: 'no', when: 'night_before', hours: null, on: true },
    { id: 'Bad!', kind: 'other', text: 'no', when: 'night_before', hours: null, on: true }, 7,
  ])).toEqual([
    { id: 'a', kind: 'soak', text: 'Soak', when: 'night_before', hours: null, on: true },
    { id: 'b', kind: 'other', text: 'x'.repeat(80), when: 'night_before', hours: null, on: false },
  ]);
  expect(cleanPrep(Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, kind: 'other', text: 't', when: 'night_before', hours: null, on: true })))).toHaveLength(8);
  expect(cleanDone(['soak', 'soak', 'Bad!', 3, 'u1a2b3c'])).toEqual(['soak', 'u1a2b3c']);
  expect(newPrepItem().id).toMatch(/^u[a-z0-9]{6}$/);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/prep.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/domain/prep.ts`. Pure: no imports outside `lib/domain`. The hours reader is its own small function. `lib/cook/timers.ts`'s `findTimes` deliberately ignores "overnight" and anything over 12 hours, and `lib/domain` may not import `lib/cook`, so the reviewer should not flag the duplication.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(prep): find what a dinner needs ahead with plain patterns`.

---

### Task 3: What is due now, and the words (pure) — review tier: **full**

**Files:**
- Create: `lib/reminders/due.ts`, `lib/reminders/message.ts`
- Test: `tests/unit/reminders-due.test.ts`, `tests/unit/reminders-message.test.ts`

**Interfaces:**
- Consumes: Task 2 (`PrepItem`, `cleanPrep`, `cleanDone`, `byTime`, `clockWords`), `addDays` (`lib/week/format.ts`).
- Produces:
  ```ts
  // due.ts
  export interface PrepDinner { weekMealId: string; mealId: string; date: string; name: string; prep: PrepItem[]; prepDone: string[] }
  export interface Prefs { eveningOn: boolean; eveningTime: string; timedOn: boolean; quietStart: string; quietEnd: string }
  export interface PushSub { endpoint: string; p256dh: string; auth: string }
  export interface UserMaterial { userId: string; timeZone: string; dinnerTime: string; prefs: Prefs; subs: PushSub[]; dinners: PrepDinner[] }
  export interface DueMessage { key: string; title: string; body: string; tag: string; ttlSeconds: number; urgency: 'normal' | 'high' }
  export const EVENING_LATE_MIN = 90; export const TIMED_LEAD_MIN = 30;
  export function parseMaterial(raw: unknown): UserMaterial[];      // zod per person; a malformed person is dropped, the rest kept; prep via cleanPrep, prep_done via cleanDone; dinner_time via dinnerClock; times HH:MM
  export function localNow(now: Date, timeZone: string): { date: string; tomorrow: string; minutes: number };   // bad zone → America/Los_Angeles
  export function inQuiet(minutes: number, quietStart: string, quietEnd: string): boolean;   // start inclusive, end exclusive, wraps midnight; start === end → never
  export function openItems(d: PrepDinner): PrepItem[];             // on, and id not in prepDone
  export function dueFor(u: UserMaterial, now: Date): DueMessage[];
  // message.ts
  export function eveningMessage(name: string, items: PrepItem[], dinnerTime: string): { title: string; body: string };
  export function timedMessage(name: string, item: PrepItem, dinnerTime: string): { title: string; body: string };
  export function testMessage(): { title: string; body: string };
  export function pushPayload(m: { title: string; body: string; tag: string }, origin: string): string;
  export interface CardRow { key: string; weekMealId: string; itemId: string; when: string; soon: boolean; what: string; forMeal: string }
  export function cardRows(dinners: PrepDinner[], at: { date: string; tomorrow: string; minutes: number }, dinnerTime: string): CardRow[];
  ```
- **Rules.** Let `m` be the minutes now (local time) and `E` the evening time in minutes.
  - **Evening.**
    - Sent only when all of these hold:
      - `prefs.eveningOn`;
      - a dinner dated `tomorrow` has `openItems`;
      - `E ≤ m < min(E + 90, 1440)`;
      - `!inQuiet(m)`.
    - One message per such dinner, built with `eveningMessage`. Key and tag `evening:${tomorrow}:${weekMealId}`; `urgency: 'normal'`.
    - **TTL (M5)** is the smaller of the seconds until `E + 90` and the seconds until quiet hours next start, with a floor of 60. A phone that is offline is then never handed the summary inside quiet hours.
  - **Timed.**
    - When `prefs.timedOn`, for each dinner dated **today**, each open `hours_before` item with a non-null `byTime` is checked. `by` is its time in minutes and `send = by − 30`.
    - It is due when `send ≥ 0`, `send ≤ m < by`, `!inQuiet(send)` and `!inQuiet(m)`. Checking `send` means a reminder whose moment fell in quiet hours is never sent later (owner answer 3A).
    - Key and tag `timed:${date}:${weekMealId}:${item.id}`.
    - **TTL (M5)** is the seconds until `by`, with a floor of 60, so it never arrives after its time.
    - **Urgency** is `'high'` (S7). FCM may hold `normal` messages while an Android phone dozes, and Dad uses Android; confirm FCM's handling of the Urgency header at implementation and note it in the commit body.
  - **`eveningMessage`:**
    - Title: `Tomorrow: ${name}`.
    - Body: `Tonight: a, b and c.` from the night_before items (and hours_before items whose `byTime` is null), then ` Tomorrow: d by 10:00 am and e by 2:00 pm.` from the rest.
    - Each item's text has its first letter lower-cased. A part with no items is left out.
  - **`timedMessage`:** title `${item.text} by ${clockWords(by)}`, body `For tonight’s ${name}.`.
  - **`testMessage`:** title `Reminders are on`, body `Basket will tell you the evening before when a dinner needs a head start.`.
  - **`pushPayload`:** `JSON.stringify({ web_push: 8030, notification: { title, body, navigate: `${origin}/week`, tag, silent: false } })`. The title is cut to 80 characters and the body to 180, at a word, with `…`.
  - **`cardRows`:**
    - **Today's dinners** (dated `date`, only while `m <` dinner time). For each open item:
      - `when`: `Today by ${clockWords(by)}` for an hours_before item with a `byTime`, else `Today`.
      - `forMeal`: `For tonight’s ${name}`. `soon: true`.
    - **Tomorrow's dinners** (dated `tomorrow`).
      - Night_before items, and items with a null `byTime`: `Tonight`, `soon: true`.
      - Others: `Tomorrow by ${clockWords(by)}`, `soon: false`.
      - `forMeal`: `For ${weekday}’s ${name}`, with the weekday from `Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })` on the date.
    - `key = ${weekMealId}:${itemId}`.
    - **Order:** today's by time (plain "Today" first), then "Tonight", then tomorrow's by time.

- [ ] **Step 1: Write the failing tests.** Helpers:
  - `at(hhmm, date)` builds the instant of that local time in America/Los_Angeles.
  - `mat(o)` builds one `UserMaterial` with default prefs, dinner at 18:00, and two dinners: today's (`2026-11-25`, wm `wm-tofu`, "Crispy sesame tofu", marinate 4 h) and tomorrow's (`2026-11-26`, wm `wm-chili`, meal `meal-chili`, "Slow-cooker three-bean chili", soak + slow 8 h). `o` can override `prefs`, `dinnerTime`, `done` (tomorrow's `prepDone`), `itemsOff` or `dinners`.
  - `rawOk` is one person in the exact SQL shape of Task 1.
  - Item fixtures: `soak`, `slow` (8 h) and `thaw` ("Move the chicken thighs from the freezer to the fridge").
  - `chiliOn(date, over?)` is the chili dinner on that date, with optional field overrides. `tofuDoneOn(date)` is the tofu dinner with `prepDone: ['marinate']`. `dinnersWith(done)` is `mat().dinners` with tomorrow's `prepDone = done`.

```ts
// reminders-due.test.ts
const keys = (u: UserMaterial, t: Date) => dueFor(u, t).map((m) => m.key);
it.each([['19:29', 0], ['19:30', 1], ['19:44', 1], ['20:59', 1], ['21:00', 0], ['07:00', 0]])
  ('evening summary at %s → %s', (t, n) => expect(keys(mat(), at(t, '2026-11-25')).filter((k) => k.startsWith('evening:'))).toHaveLength(n));
it('says nothing when tomorrow needs nothing, is all done, or is switched off', () => {
  expect(keys(mat({ dinners: [] }), at('19:30', '2026-11-25'))).toEqual([]);
  expect(keys(mat({ done: ['soak', 'slow'] }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
  expect(keys(mat({ prefs: { eveningOn: false } }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
  expect(keys(mat({ itemsOff: ['soak', 'slow'] }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
});
it.each([['13:29', 0], ['13:30', 1], ['13:59', 1], ['14:00', 0]])
  ('timed marinate (by 2:00 pm) at %s → %s', (t, n) => expect(keys(mat(), at(t, '2026-11-25')).filter((k) => k.startsWith('timed:'))).toHaveLength(n));
it('drops a timed reminder whose moment is in quiet hours, even after quiet ends', () => {
  const early = mat({ dinners: [chiliOn('2026-11-26')], dinnerTime: '14:30' });          // slow 8 h → by 06:30, send 06:00
  expect(keys(early, at('06:15', '2026-11-26'))).toEqual([]);
  const edge = mat({ dinners: [chiliOn('2026-11-26')], dinnerTime: '15:15' });           // by 07:15, send 06:45 (quiet)
  expect(keys(edge, at('07:00', '2026-11-26'))).toEqual([]);
});
it('skips a done item and a switched-off kind', () => {
  expect(keys(mat({ dinners: [tofuDoneOn('2026-11-25')] }), at('13:30', '2026-11-25'))).toEqual([]);
  expect(keys(mat({ prefs: { timedOn: false } }), at('13:30', '2026-11-25'))).toEqual([]);
});
it.each([
  [0, '21:00', '07:00', true], [1260, '21:00', '07:00', true], [1259, '21:00', '07:00', false], [420, '21:00', '07:00', false], [419, '21:00', '07:00', true],
  [600, '09:00', '17:00', true], [1020, '09:00', '17:00', false], [600, '08:00', '08:00', false],
])('inQuiet(%s, %s, %s) = %s', (m, s, e, want) => expect(inQuiet(m, s, e)).toBe(want));
it('uses the household’s clock, across the clock change and a week boundary', () => {
  expect(localNow(new Date('2026-11-01T09:30:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-11-01', tomorrow: '2026-11-02', minutes: 90 });
  expect(localNow(new Date('2026-11-29T04:00:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-11-28', tomorrow: '2026-11-29', minutes: 1200 });
  expect(localNow(new Date('2026-11-29T04:00:00Z'), 'Not/AZone').date).toBe('2026-11-28');
});
it('never outlives its moment (M5)', () => {
  const ev = dueFor(mat(), at('20:45', '2026-11-25'))[0];
  expect(ev.ttlSeconds).toBe(15 * 60);                       // quiet starts at 21:00, before E + 90 (21:00 too)
  expect(dueFor(mat({ prefs: { quietStart: '23:00' } }), at('19:30', '2026-11-25'))[0].ttlSeconds).toBe(90 * 60);
  const timed = dueFor(mat(), at('13:45', '2026-11-25')).find((m) => m.key.startsWith('timed:'))!;
  expect(timed.ttlSeconds).toBe(15 * 60);                    // by 14:00
  expect(timed.urgency).toBe('high');
  expect(ev.urgency).toBe('normal');
  expect(dueFor(mat(), at('13:59', '2026-11-25')).find((m) => m.key.startsWith('timed:'))!.ttlSeconds).toBe(60);   // floor
});
it('takes dinner_time in either form (M7)', () => {
  expect(keys(mat({ dinnerTime: '18:00:00' }), at('13:30', '2026-11-25'))).toEqual(keys(mat(), at('13:30', '2026-11-25')));
});
it('keys are stable, so a second run claims nothing new', () => {
  expect(keys(mat(), at('19:30', '2026-11-25'))).toEqual(keys(mat(), at('19:44', '2026-11-25')));
  expect(keys(mat(), at('19:30', '2026-11-25'))).toEqual(['evening:2026-11-26:wm-chili']);
});
it('parses the SQL shape and drops a malformed person', () => {
  expect(parseMaterial([{ user_id: 'u1' }, rawOk]).map((u) => u.userId)).toEqual([rawOk.user_id]);
  expect(parseMaterial('nope')).toEqual([]);
  expect(parseMaterial([{ ...rawOk, dinners: [{ ...rawOk.dinners[0], prep: 'junk', prep_done: [1] }] }])[0].dinners[0]).toMatchObject({ prep: [], prepDone: [] });
});
// reminders-message.test.ts
it('writes the evening summary', () => {
  expect(eveningMessage('Slow-cooker three-bean chili', [soak, slow], '18:00')).toEqual({ title: 'Tomorrow: Slow-cooker three-bean chili', body: 'Tonight: soak the dried beans. Tomorrow: start the slow cooker by 10:00 am.' });
  expect(eveningMessage('Chili', [soak, thaw], '18:00').body).toBe('Tonight: soak the dried beans and move the chicken thighs from the freezer to the fridge.');
  expect(eveningMessage('Chili', [slow], '14:30').body).toBe('Tomorrow: start the slow cooker by 6:30 am.');
});
it('writes the timed reminder and the test', () => {
  expect(timedMessage('Slow-cooker three-bean chili', slow, '18:00')).toEqual({ title: 'Start the slow cooker by 10:00 am', body: 'For tonight’s Slow-cooker three-bean chili.' });
  expect(testMessage()).toEqual({ title: 'Reminders are on', body: 'Basket will tell you the evening before when a dinner needs a head start.' });
});
it('builds a declarative payload and keeps it short', () => {
  const p = JSON.parse(pushPayload({ title: 'T'.repeat(200), body: 'word '.repeat(100), tag: 'k' }, 'https://basket.test'));
  expect(p.web_push).toBe(8030);
  expect(p.notification).toMatchObject({ navigate: 'https://basket.test/week', tag: 'k', silent: false });
  expect(p.notification.title.length).toBeLessThanOrEqual(80);
  expect(p.notification.body.length).toBeLessThanOrEqual(180);
});
it('payload keeps the task first and stays within the cut for long words', () => {
  const task = { ...slow, text: 'Start the ' + 'big '.repeat(16) + 'pot' };   // 77 characters, hand-typed
  const m = timedMessage('Crispy sesame tofu with broccolini and brown rice and a very long name indeed', task, '18:00');
  const p = JSON.parse(pushPayload({ ...m, tag: 't' }, 'https://basket.test')).notification;
  expect(p.title.startsWith('Start the big')).toBe(true);
  expect(p.title.length).toBeLessThanOrEqual(80);
  expect(p.body.length).toBeLessThanOrEqual(180);
});
// Checks only that the code adds no person's details of its own; a dinner name or a hand-typed task is shown as the family typed it.
it('adds no person’s details of its own to a message', () => {
  const all = [eveningMessage('Chili', [soak, slow, thaw], '18:00'), timedMessage('Chili', slow, '18:00'), testMessage()].flatMap((m) => [m.title, m.body]).join(' ');
  for (const w of ['Mom', 'Dad', 'kid', 'allerg', 'year']) expect(all).not.toContain(w);
});
it('lists the card rows in order, with the words', () => {
  const rows = (min: number, done: string[] = []) => cardRows(dinnersWith(done), { date: '2026-11-25', tomorrow: '2026-11-26', minutes: min }, '18:00').map((r) => [r.when, r.what, r.forMeal, r.soon]);
  expect(rows(600)).toEqual([
    ['Today by 2:00 pm', 'Marinate the tofu', 'For tonight’s Crispy sesame tofu', true],
    ['Tonight', 'Soak the dried beans', 'For Thursday’s Slow-cooker three-bean chili', true],
    ['Tomorrow by 10:00 am', 'Start the slow cooker', 'For Thursday’s Slow-cooker three-bean chili', false],
  ]);
  expect(rows(1090).map((r) => r[1])).toEqual(['Soak the dried beans', 'Start the slow cooker']);
  expect(rows(600, ['soak']).map((r) => r[1])).toEqual(['Marinate the tofu', 'Start the slow cooker']);
  expect(cardRows(dinnersWith([]), { date: '2026-11-25', tomorrow: '2026-11-26', minutes: 600 }, '18:00:00').length).toBe(3);   // M7
});
it('one meal planned twice keeps separate Done marks', () => {
  const twice = [chiliOn('2026-11-25', { weekMealId: 'wm-a', prepDone: ['slow'] }), chiliOn('2026-11-26', { weekMealId: 'wm-b', prepDone: [] })];
  const r = cardRows(twice, { date: '2026-11-25', tomorrow: '2026-11-26', minutes: 600 }, '18:00');
  expect(r.filter((x) => x.weekMealId === 'wm-a').map((x) => x.itemId)).toEqual(['soak']);
  expect(r.filter((x) => x.weekMealId === 'wm-b').map((x) => x.itemId)).toEqual(['soak', 'slow']);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/reminders-due.test.ts tests/unit/reminders-message.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. They are pure, importing only `lib/domain`, `lib/week/format` and `zod`.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(reminders): decide what is due and word it`.

---

### Task 4: Prep kept with the meal; the Ahead line and sheet — review tier: **full**

**Files:**
- Create: `components/prep/AheadLine.tsx`, `components/prep/AheadSheet.tsx`, `lib/list/prep-client.ts`
- Modify:
  - `lib/db/queries/meals.ts`:
    - `saveMeal` writes `prep`;
    - append `setMealPrep` and `refreshPrep`;
    - `setMealSteps` and `setMealFacts` call `refreshPrep` after a successful write.
  - `app/api/meals/facts/route.ts`: after a write that included `steps` or `method`, `await refreshPrep(sb, id).catch(() => {})` before answering.
  - `components/MealSheet.tsx`: one line directly after `<MealFacts … />`, `<AheadLine sb={sb} meal={meal} dinnerTime={dinnerTime} onChanged={onChanged} />`, plus the new `dinnerTime: string` prop.
  - `components/WeekScreen.tsx`: passes `dinnerTime={dinnerClock(household.dinner_time)}` to `MealSheet` (M7: the column reads `"18:00:00"`, and a household loaded before the deploy has none).
  - `lib/db/queries/meals.ts` `updateMeal`: when the patch has `ingredients`, call `refreshPrep` after the write (S6). It already leaves a hand-edited list alone.
  - `components/useWeekData.ts`: next to `fillFacts`, `if (shown) void fillPrep(sb, shown);`.
  - `components/FavoritesBrowser.tsx`: the same next to its `fillFacts`.
  - `components/ui/Switch.tsx`: an optional `disabled?: boolean` passed to the input, with `opacity-60` on the track when set.
- Test: `tests/unit/meal-prep.test.ts`, `tests/unit/prep-client.test.ts`, `tests/unit/ahead-sheet.test.tsx`, plus one case each in `tests/unit/meals-save.test.ts`, `tests/unit/meal-steps.test.ts` and `tests/unit/facts-route.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  ```ts
  // meals.ts
  export function prepFor(row: Pick<MealRow, 'name' | 'steps' | 'ingredients' | 'method' | 'total_minutes'>): PrepItem[];   // findPrep over the row via toFacts/cleanLines
  export async function setMealPrep(sb: Sb, mealId: string, items: PrepItem[]): Promise<MealRow>;  // cleanPrep; writes prep and prep_by_hand: true
  export async function refreshPrep(sb: Sb, mealId: string): Promise<void>;  // reads the row; when prep_by_hand is false writes prepFor(row) with .eq('prep_by_hand', false); never touches a hand-edited list
  // prep-client.ts
  export async function fillPrep(sb: Sb, rows: MealRow[]): Promise<number>;   // rows with prep === null; at most 20 per call; once per meal per page (module Set); each update filtered .is('prep', null); stops at the first error; never throws
  ```
- **Layout and copy:** artboards 06, 07 and 08.
  - **`AheadLine`:**
    - While `meal.prep` is null, it renders nothing.
    - Otherwise a `data-testid="meal-ahead"` row styled like `MealFacts`: `<p className="text-small"><span className="font-semibold">Ahead:</span> {line}</p>`.
    - With `aheadLine` null, the line reads "nothing found".
    - A 44 px quiet-link button reads "Edit", or "Add" when nothing is found, and opens `AheadSheet`.
  - **`AheadSheet`:**
    - `Sheet` with label and title "To do ahead"; the first line is the meal name (`text-small text-ink-soft`).
    - With no items: "Nothing to do ahead for this one, as far as we can tell from the recipe."
    - **Each item:**
      - `TextField` labelled "What to do", max 80.
      - `Switch` with `label={"Remind us: " + text}`.
      - `SelectField` labelled "When", with "The night before" and "Hours before dinner".
      - For the second choice, `SelectField` labelled "Hours before dinner", with options 0.5–12 in halves reading "½ hour", "1 hour", "1½ hours" …
      - A 44 px `IconButton` X with `label={"Remove: " + text}`.
    - Under an hours item: "With dinner at {clockWords(dinnerTime)}, that’s by {clockWords(byTime)}." When switched off: "Off. With dinner at {…}, that would be by {…}." When `byTime` is null: "That’s before midnight; pick fewer hours."
    - A ghost "+ Add something to do ahead" adds `newPrepItem()` and focuses its text box. It is hidden at 8 items.
    - "Save" is `Button variant="main"`. It is disabled while saving, while any text is empty, and while offline (`useOffline`).
    - On failure, `role="alert"`: "That didn’t save. Try again."
    - Offline line: "You’re offline. Your changes will keep here until you’re back."
    - A successful save calls `onChanged()` and closes.

- [ ] **Step 1: Write the failing tests:**
  - `prepFor({ name: 'Slow-cooker three-bean chili', steps: null, … })` gives one `slow` item of 8 hours.
  - `setMealPrep` sends the cleaned array with `prep_by_hand: true`: a 200-character text is cut to 80 and a bad item is dropped.
  - `refreshPrep` on a row with `prep_by_hand: false` sends an update carrying `.eq('prep_by_hand', false)`. On `prep_by_hand: true` it sends no update.
  - `saveMeal`'s insert payload has `prep` (`[]` for the tacos fixture, one `slow` item for a draft named "Slow cooker chili") and no `prep_by_hand`.
  - `setMealSteps` with `['Soak the dried beans overnight.']` is followed by a `refreshPrep` update containing a `soak` item. `setMealFacts({ method: 'slow_cooker' })` is followed by a `refreshPrep` update.
  - `updateMeal` with new `ingredients` is followed by a `refreshPrep` read and update. With only a `name` patch, there is no `refreshPrep`.
  - The facts route calls `refreshPrep` after writing steps, and not when it wrote nothing.
  - `fillPrep`:
    - asks for at most 20;
    - asks once per meal across two calls;
    - every update has `.is('prep', null)`;
    - it resolves, never rejects, when the client throws.
  - `ahead-sheet.test.tsx` (jsdom):
    - With a slow item and dinner 18:00 it shows "With dinner at 6:00 pm, that’s by 10:00 am."
    - Switching it off shows "Off. With dinner at 6:00 pm, that would be by 10:00 am."
    - "+ Add something to do ahead" adds a row and Save is disabled until it has text.
    - Save calls `setMealPrep` with the edited list.
- [ ] **Step 2: Run** `npx vitest run tests/unit/meal-prep.test.ts tests/unit/prep-client.test.ts tests/unit/ahead-sheet.test.tsx tests/unit/meals-save.test.ts tests/unit/meal-steps.test.ts tests/unit/facts-route.test.ts`. Expected: FAIL on the new cases only.
- [ ] **Step 3: Implement.** Meal sheet order: photo, note, flags, facts line, **Ahead line**, "Last time", Start cooking, and the rest unchanged.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(prep): each meal keeps what to do ahead, and you can change it`.

---

### Task 5: "To do ahead" on This week, one Done for both phones — review tier: **full**

**Files:**
- Create: `components/prep/PrepCard.tsx`, `components/prep/usePrepToDo.ts`, `lib/db/queries/reminders.ts` (this task adds `listPrepDinners` and `markPrep`)
- Modify: `components/WeekScreen.tsx`. Add one line directly above the `VerdictCard` block, `<PrepCard household={household} sb={sb} changes={changes} />`, and nothing else.
- Test: `tests/unit/prep-queries.test.ts`, `tests/unit/prep-card.test.tsx`

**Interfaces:**
- Consumes: `cardRows`, `PrepDinner`, `localNow` (Task 3); `cleanPrep`, `cleanDone`, `prepFor` (Tasks 2, 4); `fillPrep` (Task 4); `prep_mark` (Task 1); `useOffline` (`components/verdicts/useDinnerToAsk.ts`); `dinnerDate`, `isDay`, `addDays`.
- Produces:
  ```ts
  // reminders.ts
  export async function listPrepDinners(sb: Sb, householdId: string, dates: [string, string]): Promise<{ dinners: PrepDinner[]; unworked: MealRow[] }>;
  //   weeks with week_start between dates[1]-6 and dates[1]; their week_meals with slot 'dinner' and leftover_of null; meals by id;
  //   date through dinnerDate; kept when it is one of the two dates; prep via cleanPrep (a null prep: prepFor in memory, and the row goes in `unworked`)
  export async function markPrep(sb: Sb, weekMealId: string, itemId: string, done: boolean): Promise<string[]>;   // rpc prep_mark; error throws
  // usePrepToDo.ts
  export function usePrepToDo(household: Household, sb: Sb, changes: number): { rows: CardRow[]; justDone: CardRow[]; mark(row: CardRow, done: boolean): Promise<void>; error: boolean; offline: boolean };
  ```
- **`usePrepToDo`:**
  - **Loading.** It loads on mount and whenever `changes` moves, like `useDinnerToAsk`, and opens **no second subscription**. A newer load replaces an older one.
    - The dates come from `localNow(new Date(), household.time_zone)`.
    - The dinner time is `dinnerClock(household.dinner_time)` (M7). Since `household` is as old as the page, it is read fresh with the load (`households.dinner_time`), as `useWeekData` reads `busy_days`.
  - **Old meals.** It calls `void fillPrep(sb, unworked)`.
  - **Errors.** A failed load keeps the last rows and shows nothing new.
  - **Ticking.** It recomputes `cardRows` once a minute, so a started dinner drops off.
  - **`mark(row, true)`** removes the row at once, keeps it in `justDone` for 6 s, and calls `markPrep`. On failure it puts the row back and sets `error`.
  - **"Undo"** calls `mark(row, false)`.
- **Layout and copy:** artboards 01 and 09.
  - `section aria-label="To do ahead"` in `bk-gutter mt-2`, with `h2` "To do ahead" in the same style as the verdict card's heading.
  - **Each row:**
    - `when`: `text-small font-semibold`, `text-ink` when `soon`, else `text-ink-soft`.
    - `what`: `text-body font-semibold text-ink`, wrapping.
    - `forMeal`: `text-small text-ink-soft`.
    - A 44 px `Button variant="ghost"` "Done" with `aria-label={"Done: " + what}`.
  - A just-done row reads "Done" on its `when` line and has a ghost "Undo".
  - **Offline.** Buttons are disabled, with a foot line "You’re offline. Mark it done when you’re back."
  - **Failed.** `role="alert"` "That didn’t save. Try again."
  - No rows and nothing just done → render `null`.
  - No accent.

- [ ] **Step 1: Write the failing tests:**
  - `listPrepDinners` with weeks starting Sunday `2026-11-22` and `2026-11-29`, and dates `['2026-11-28','2026-11-29']`, returns the Saturday dinner from the first week and the Sunday dinner from the second, each with the right `date`.
  - It drops:
    - a `lunch` row;
    - a leftovers row (`leftover_of` set);
    - a row whose meal is missing.
  - Junk in `prep` comes back as `[]`. A `prep: null` meal comes back computed and is listed in `unworked`.
  - `markPrep` calls `rpc('prep_mark', { p_week_meal, p_item, p_done })` and returns the array; an rpc error throws.
  - `prep-card.test.tsx`, with fake `listPrepDinners`/`markPrep` and fake timers:
    - Shows the three artboard-01/09 rows in order.
    - "Done" leaves a "Done" / "Undo" row for 6 s, then the row is gone.
    - `markPrep` rejecting brings the row back with the alert.
    - Offline disables "Done".
    - No rows renders nothing.
    - A household whose `dinner_time` reads `"18:00:00"`, or is missing, shows "Tomorrow by 10:00 am" (M7).
- [ ] **Step 2: Run** `npx vitest run tests/unit/prep-queries.test.ts tests/unit/prep-card.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(prep): what to do ahead on This week, done once for the household`.

---

### Task 6: Push plumbing: sender, host list, worker handlers, guards — review tier: **full**

**Files:**
- Create: `lib/push/hosts.ts`, `lib/push/send.ts`, `types/web-push.d.ts`, `public/sw-push.js`
- Modify:
  - `package.json` and the lockfile: `npm install web-push@4.0.0`, exact.
  - `public/sw.js`: add `"/sw-push.js"` to the existing `importScripts` line and append the two handlers below.
  - `proxy.ts`: add `sw-push.js` to the matcher's skip list.
  - `next.config.ts`: a second `headers()` entry `{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] }`, as the installed PWA guide recommends.
  - `tests/unit/next-config-headers.test.ts`: **changed assertion**, `toHaveLength(1)` → `toHaveLength(2)`, plus the sw.js entry.
  - `tests/unit/sales-guard.test.ts`: `secretish` gains `@/lib/push/send` and `@/lib/reminders/run`. It is a widening of a forbidden list, and the expected value stays `toEqual([])`.
- Test: `tests/unit/sw-push.test.ts`, `tests/unit/push-hosts.test.ts`, `tests/unit/push-send.test.ts`, `tests/unit/push-guard.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // types/web-push.d.ts — only what we use from web-push 4.0.0 (ESM, named exports)
  declare module 'web-push' {
    export class WebPushError extends Error { statusCode: number }
    export function sendNotification(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string,
      options: { TTL: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; timeout?: number;
        vapidDetails: { subject: string; publicKey: string; privateKey: string } }): Promise<{ statusCode: number }>;
  }
  // hosts.ts
  export const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'] as const;
  export function allowedEndpoint(url: string): boolean;   // https, no port, empty username and password (S4), hostname === one or endsWith('.' + one)
  // send.ts (import 'server-only' first)
  export type SendResult = 'ok' | 'gone' | 'failed';
  export function pushReady(): boolean;   // M4: PUSH_FAKE on, or both VAPID keys present and VAPID_SUBJECT starting mailto: or https:
  export async function sendPush(sub: PushSub, payload: string, opts: { ttlSeconds: number; urgency: 'normal' | 'high' }): Promise<SendResult>;
  export function sentByFake(): { endpoint: string; payload: string }[];   // globalThis-held list (shared across route bundles); PUSH_FAKE only
  ```
  ```js
  // public/sw-push.js — attached to self and to module.exports, like sw-nav.js
  function notificationFrom(data) // → { title, options: { body, tag, data: { url }, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' } }; never null
  function openTarget(url, origin) // the url when it is on origin, else origin + '/week'
  ```
- **`sendPush`:**
  1. `allowedEndpoint` false → `'gone'`.
  2. `fakeOn('PUSH_FAKE')` → push `{ endpoint, payload }` onto `globalThis.__basketPushFake` (at most 200 kept) and return `'ok'`.
  3. `!pushReady()` → throw `Error('push_not_configured')`. Callers check `pushReady()` first (M4), so this is only a backstop.
  4. Otherwise `sendNotification({ endpoint, keys }, payload, { TTL, urgency, timeout: 4000, vapidDetails })`:
     - `WebPushError` 404 or 410 → `'gone'`;
     - 400, 403 or 413 → `'failed'`;
     - anything else → one retry, then `'failed'`.
     - The timeout is 4 s (S5), so a send with its retry takes at most about 8 s.
  - Nothing about the payload or the endpoint is logged, and **the error object is never logged** (`WebPushError` carries the endpoint and the response body).
- **Worker handlers** (appended to `public/sw.js`):
  - **`push`:** `let data = null; try { data = event.data ? event.data.json() : null } catch {}`, then `const n = self.notificationFrom(data); event.waitUntil(self.registration.showNotification(n.title, n.options));`.
  - **`notificationclick`:**
    1. Close the notification.
    2. `url = self.openTarget(data.url, self.location.origin)`.
    3. Focus the first window client and navigate it to `url` when it can; otherwise `clients.openWindow(url)`.
- **`notificationFrom`:**
  - It reads `data.notification.{title, body, tag, navigate}`, with title and body as strings.
  - Anything unreadable gives the fallback title `Basket`, body `Open Basket to see what’s next.` and url `/week`.
- **`push-guard.test.ts`** (a grep, like `sales-guard`):
  - `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` appear only in `lib/push/send.ts` under `app/`, `components/`, `lib/` and `public/`.
  - `send.ts` starts with `import 'server-only'`.
  - No `"use client"` file imports `@/lib/push/send`, `@/lib/reminders/run` or `web-push`. Also extend `sales-guard.test.ts`'s existing client-import pattern (`secretish`) with `@/lib/push/send` and `@/lib/reminders/run`.
  - `public/*.js` contains no `VAPID`.

- [ ] **Step 1: Write the failing tests**

```ts
// push-hosts.test.ts — the same endpoint cases as the 0024 pgTAP block, plus:
it.each([
  ['https://web.push.apple.com/QGx', true], ['https://fcm.googleapis.com/fcm/send/abc', true], ['https://updates.push.services.mozilla.com/wpush/v2/a', true],
  ['https://wns2-by3p.notify.windows.com/w/?token=a', true], ['http://fcm.googleapis.com/x', false], ['https://fcm.googleapis.com.evil.example/x', false],
  ['https://evil.example/fcm.googleapis.com', false], ['https://127.0.0.1/x', false], ['https://fcm.googleapis.com:8443/x', false],
  ['not a url', false], ['https://push.apple.com.evil.example/', false],
  ['https://fcm.googleapis.com@evil.example/x', false], ['https://user@fcm.googleapis.com/x', false],
])('allowedEndpoint(%s) = %s', (u, want) => expect(allowedEndpoint(u)).toBe(want));
// sw-push.test.ts (createRequire, as sw-nav.test.ts)
it('reads a declarative message', () => {
  expect(notificationFrom({ web_push: 8030, notification: { title: 'Tomorrow: Chili', body: 'Tonight: soak the dried beans.', navigate: 'https://basket.test/week', tag: 'k' } }))
    .toEqual({ title: 'Tomorrow: Chili', options: { body: 'Tonight: soak the dried beans.', tag: 'k', data: { url: 'https://basket.test/week' }, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' } });
});
it('carries the payload’s tag, so a declarative copy and the worker’s collapse to one', () => {
  expect(notificationFrom({ web_push: 8030, notification: { title: 'T', body: 'B', navigate: 'https://basket.test/week', tag: 'evening:2026-11-26:wm' } }).options.tag).toBe('evening:2026-11-26:wm');
});
it.each([[null], ['text'], [{}], [{ notification: {} }], [{ notification: { title: 7 } }]])('always has something to show: %j', (d) => {
  const n = notificationFrom(d); expect(n.title).toBe('Basket'); expect(n.options.body).toBe('Open Basket to see what’s next.');
});
it('only opens our own pages', () => {
  expect(openTarget('https://basket.test/week', 'https://basket.test')).toBe('https://basket.test/week');
  expect(openTarget('https://evil.example/', 'https://basket.test')).toBe('https://basket.test/week');
  expect(openTarget(undefined, 'https://basket.test')).toBe('https://basket.test/week');
});
it('sw.js imports sw-push.js and has both handlers', () => {
  const sw = readFileSync('public/sw.js', 'utf8');
  expect(sw).toMatch(/importScripts\([^)]*"\/sw-push\.js"/);
  expect(sw).toContain('addEventListener("push"');
  expect(sw).toContain('addEventListener("notificationclick"');
});
// push-send.test.ts (vi.mock('web-push'); env stubbed with vi.stubEnv; never a real key)
//  - a disallowed endpoint → 'gone', sendNotification not called
//  - PUSH_FAKE=1 → 'ok', sentByFake() has it, sendNotification not called
//  - pushReady(): false with VAPID_PRIVATE_KEY missing, false with VAPID_SUBJECT 'me@example.com' (no mailto:), true with all three right, true with PUSH_FAKE=1
//  - missing VAPID_PRIVATE_KEY → sendPush rejects 'push_not_configured'
//  - WebPushError 410 → 'gone'; 404 → 'gone'; 413 → 'failed' with one call; 500 then 201 → 'ok' with two calls; 500 twice → 'failed'
//  - called with { TTL: 1800, urgency: 'high', timeout: 4000 } and the three vapidDetails
//  - console.log / console.error never called with the endpoint, the payload, or the WebPushError object (or its body)
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/push-hosts.test.ts tests/unit/sw-push.test.ts tests/unit/push-send.test.ts tests/unit/push-guard.test.ts tests/unit/next-config-headers.test.ts tests/unit/sales-guard.test.ts`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.** Import with `import { sendNotification, WebPushError } from 'web-push'`, never a default import. The route runs on the Node.js runtime, the default. If `npm run build` cannot bundle web-push, add `serverExternalPackages: ['web-push']` to `next.config.ts` and say so in the commit body.
- [ ] **Step 4: Run** the four checks, then `scripts/e2e-local.sh e2e/pwa.spec.ts e2e/cook.spec.ts`. The worker still registers and `/cook` still opens offline. Expected: green.
- [ ] **Step 5: Commit** `feat(push): web-push sender for the four push services, and the worker shows every message`. List the changed header assertion in the body.

---

### Task 7: Linking a phone; the test route; sign-out unlinks — review tier: **full**

**Files:**
- Create: `lib/push/client.ts`, `app/api/push/test/route.ts`. The e2e-only `app/api/test/push` route and the CI env move to Task 10 (S11).
- Modify:
  - `lib/db/queries/reminders.ts`: add the prefs and subscription functions.
  - `lib/db/queries/household.ts`: `HouseholdPatch` gains `"dinner_time"`.
  - `lib/signout.ts`:
    - `LeaveDeps.beforeSignOut?: () => Promise<void>`, awaited first with a 3 s cap and its errors swallowed.
    - `OWN_KEYS` gains `/^basket:push-on$/` (S2).
  - `components/household/SignOutButton.tsx`: passes `beforeSignOut: () => turnOffQuietly(sb)`.
  - `components/RegisterServiceWorker.tsx`: after `register` resolves, `void syncSubscription(createBrowserClient())`.
- Test: `tests/unit/push-client.test.ts`, `tests/unit/push-test-route.test.ts`, `tests/unit/reminder-prefs.test.ts`, one case added to `tests/unit/signout.test.ts`

**Interfaces:**
- Consumes: `sendPush`, `pushReady`, `allowedEndpoint` (Task 6); `testMessage`, `pushPayload` (Task 3); `requireHousehold` (`lib/api/household-context.ts`).
- Produces:
  ```ts
  // reminders.ts (added)
  export const DEFAULT_PREFS: Prefs;   // { eveningOn: true, eveningTime: '19:30', timedOn: true, quietStart: '21:00', quietEnd: '07:00' }
  export async function getPrefs(sb: Sb): Promise<Prefs>;                          // DEFAULT_PREFS when there is no row; HH:MM
  export async function savePrefs(sb: Sb, patch: Partial<Prefs>): Promise<Prefs>; // upsert on user_id; returns what is saved
  export async function mySubscriptions(sb: Sb): Promise<PushSubscriptionRow[]>;
  export async function saveSubscription(sb: Sb, s: PushSub & { device: 'iphone' | 'android' | 'other' }): Promise<'ok' | 'taken'>;   // plain insert; 23505 → 'taken'
  export async function deleteSubscription(sb: Sb, endpoint: string): Promise<void>;
  // client.ts
  export type PushState = 'unsupported' | 'needs_home_screen' | 'blocked' | 'off' | 'on';
  export const PUSH_ON_KEY = 'basket:push-on';   // value: the user id that turned it on (S2)
  export const READY_MS = 5000;                   // S3
  export function pushState(env: { hasPush: boolean; isIos: boolean; standalone: boolean; permission: NotificationPermission | null; linked: boolean }): PushState;
  export function readPushEnv(): Promise<Parameters<typeof pushState>[0]>;   // browser only; linked = a browser subscription whose endpoint is in mySubscriptions
  export function keyBytes(base64url: string): Uint8Array;
  export function deviceKind(ua: string): 'iphone' | 'android' | 'other';
  export async function turnOn(sb: Sb): Promise<'on' | 'blocked' | 'failed'>;
  export async function turnOff(sb: Sb): Promise<void>;
  export async function turnOffQuietly(sb: Sb): Promise<void>;   // never throws; gives up after 3 s
  export async function syncSubscription(sb: Sb): Promise<void>; // never prompts, never throws
  ```
- **`pushState`:**
  1. `isIos && !standalone` → `needs_home_screen`.
  2. `!hasPush` → `unsupported`.
  3. `permission === 'denied'` → `blocked`.
  4. `permission === 'granted' && linked` → `on`.
  5. Anything else → `off`.
  - `hasPush` means `serviceWorker`, `PushManager` and `Notification` all exist. `isIos` is an iPhone/iPad/iPod UA, or `Macintosh` with `maxTouchPoints > 1`. `standalone` is `matchMedia('(display-mode: standalone)')` or `navigator.standalone`.
- **`turnOn`** is called straight from the button's click handler. `Notification.requestPermission()` is its **first** await.
  1. If permission is not granted → `'blocked'`.
  2. `navigator.serviceWorker.ready`, raced against `READY_MS` (S3: it never settles when no worker is registered, as in dev or after a failed registration). If it doesn't settle → `'failed'`.
  3. `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!) })`, then `saveSubscription`.
  4. On `'taken'` (the endpoint belongs to whoever used this phone before): unsubscribe, subscribe again, save again.
  5. `savePrefs({})`, so the row exists, and `localStorage[PUSH_ON_KEY] = <the signed-in user id>`.
  6. `fetch('/api/push/test', { method: 'POST' })`. A failure here does not fail turning on.
  - Any throw → `'failed'`, and a subscription made in this call is unsubscribed.
- **`turnOff`** calls `deleteSubscription(endpoint)`, then `subscription.unsubscribe()`, and removes `PUSH_ON_KEY`.
- **`syncSubscription`** acts only when `localStorage[PUSH_ON_KEY]` equals the signed-in user's id (S2). Notification permission belongs to the site, not the account, so a different person on the same phone is never linked quietly. With that, and permission granted:
  - a browser subscription missing from `mySubscriptions` → `saveSubscription`; on `'taken'` it does nothing;
  - no browser subscription → try one `subscribe` + save, silently. This is the "phone dropped its link" row in design §4.
  - The worker-ready wait is capped at `READY_MS` here too.
- **`POST /api/push/test`:**
  - `requireHousehold()` (no gate: no paid call).
  - `!pushReady()` → `503 { error: 'not_configured' }`, before the daily count is touched (M4).
  - `rpc('push_test_allowed')` false → `429 { error: 'too_many' }`.
  - No rows → `409 { error: 'no_device' }`.
  - Otherwise `sendPush(pushPayload({ ...testMessage(), tag: 'test' }, origin), { ttlSeconds: 300, urgency: 'normal' })` to each row, deleting `'gone'` rows with the user's session.
  - `200 { sent: n }`.
  - `origin = new URL(req.url).origin`. Log line `push test <status>`.

- [ ] **Step 1: Write the failing tests**

```ts
// push-client.test.ts
it.each([
  [{ hasPush: false, isIos: false, standalone: false, permission: null, linked: false }, 'unsupported'],
  [{ hasPush: false, isIos: true, standalone: false, permission: null, linked: false }, 'needs_home_screen'],
  [{ hasPush: true, isIos: true, standalone: false, permission: 'default', linked: false }, 'needs_home_screen'],
  [{ hasPush: false, isIos: true, standalone: true, permission: null, linked: false }, 'unsupported'],
  [{ hasPush: true, isIos: true, standalone: true, permission: 'default', linked: false }, 'off'],
  [{ hasPush: true, isIos: false, standalone: false, permission: 'denied', linked: false }, 'blocked'],
  [{ hasPush: true, isIos: false, standalone: false, permission: 'granted', linked: true }, 'on'],
  [{ hasPush: true, isIos: false, standalone: false, permission: 'granted', linked: false }, 'off'],
])('pushState %j → %s', (env, want) => expect(pushState(env as never)).toBe(want));
//  - keyBytes of the test public key has length 65 and first byte 4
//  - deviceKind: iPhone UA → 'iphone'; Pixel UA → 'android'; desktop Chrome UA → 'other'
//  - turnOn: requestPermission is called before any other awaited call (call-order spy); 'denied' → 'blocked', subscribe never called
//  - turnOn: saveSubscription 'taken' then 'ok' → unsubscribe once, subscribe twice, 'on', PUSH_ON_KEY set, test route POSTed once
//  - turnOn: subscribe throws → 'failed'; save throws → 'failed' and the new subscription is unsubscribed
//  - turnOn: serviceWorker.ready never settles → 'failed' after READY_MS (fake timers), subscribe never called (S3)
//  - turnOn success stores the signed-in user id under PUSH_ON_KEY
//  - turnOffQuietly resolves when deleteSubscription rejects, and when it never settles (fake timers, 3 s)
//  - syncSubscription: PUSH_ON_KEY = this user, granted, browser sub not on the server → saveSubscription once
//  - syncSubscription: PUSH_ON_KEY holds a different user id (a sign-out whose unlink failed) → no saveSubscription, no subscribe (S2)
//  - syncSubscription: saveSubscription answers 'taken' → nothing more; permission 'default' → nothing; never calls requestPermission
// reminder-prefs.test.ts
//  - getPrefs with no row → DEFAULT_PREFS; with '20:15:00' stored → eveningTime '20:15'
//  - savePrefs({ eveningTime: '20:15' }) upserts { evening_time: '20:15' } on user_id
//  - saveSubscription maps code 23505 → 'taken'; other errors throw
// push-test-route.test.ts — each asserts status and body
//  - signed out → 401; push_test_allowed false → 429 { error: 'too_many' }; no rows → 409 { error: 'no_device' }
//  - two rows, one 'gone' → 200 { sent: 1 } and that endpoint deleted
//  - pushReady() false → 503 { error: 'not_configured' } and push_test_allowed never called
//  - the payload sent has web_push 8030 and title 'Reminders are on'; console never called with an endpoint or the payload
// signout.test.ts — add: beforeSignOut runs before auth.signOut; a rejecting or never-settling beforeSignOut still signs out within 3 s;
//   clearDeviceData removes 'basket:push-on'
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/push-client.test.ts tests/unit/reminder-prefs.test.ts tests/unit/push-test-route.test.ts tests/unit/signout.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the four checks, then `scripts/e2e-local.sh e2e/household.spec.ts e2e/pwa.spec.ts`. Expected: green.
- [ ] **Step 5: Commit** `feat(push): link and unlink a phone, a test message, sign-out unlinks`.

---

### Task 8: The Reminders section in Household — review tier: **batched** (with Task 7; the shared review runs after this task)

**Files:**
- Create: `components/household/RemindersSection.tsx`
- Modify: `app/(app)/household/HouseholdScreen.tsx`. Add one line directly after the Budget `</section>`, `<RemindersSection household={household} />`.
- Test: `tests/unit/reminders-section.test.tsx`

**Interfaces:**
- Consumes: Task 7's client and queries, `inQuiet` (Task 3), `dinnerClock` (Task 2), `updateHousehold`, `Switch`, `SelectField`, `Button`, `ErrorBanner`/`Banner`, `SkeletonLines`, `useOffline`.
- Produces: `export function RemindersSection({ household }: { household: Household }): JSX.Element`.
- **Layout and copy:** artboards 03, 04 and 05, word for word. The section is `section aria-labelledby="household-reminders"` with `h2` "Reminders", styled like the other Household sections.
  - **Loading:** `SkeletonLines` the height of the off card.
  - **`off`:**
    - "Get a heads-up when a dinner needs a head start: thaw, soak, marinate, or start the slow cooker by a set time."
    - "One message the evening before, and a timed one only when timing matters. Each of you turns it on on your own phone."
    - `Button variant="ghost"` "Turn on reminders on this phone", calling `turnOn(sb)` with nothing awaited before it in the handler.
    - "Either way, things to do ahead show on This week for everyone."
  - **`on`:**
    - "On for this phone", with the `Check` icon.
    - Rows, each with a title and a `text-small text-ink-soft` sub-line:
      - **Evening summary** / "The night before, if there’s something to do". It has a `Switch` (label "Evening summary"), and `SelectField` "At" with quarter hours 4:00 pm–10:00 pm, disabled when the switch is off.
      - **Timed reminders** / "Like “start the slow cooker by 10:00 am”". It has a `Switch` (label "Timed reminders").
      - **Quiet hours** / "Nothing is sent between these". It has two `SelectField`s, "Quiet from" and "Quiet until", each with all 96 quarter hours, and "to" between them.
      - **Dinner is usually at** / "For everyone in the household". It has `SelectField` with quarter hours 4:00 pm–9:00 pm, showing `dinnerClock(household.dinner_time)` and saved with `updateHousehold(sb, household.id, { dinner_time })`.
    - **Evening time inside quiet hours (M6).** When the saved evening time is inside the saved quiet hours (`inQuiet`), one `text-small text-ink-soft` line sits under the Evening summary row: "That’s inside your quiet hours, so it won’t be sent." This is new copy beyond the artboards; the release note tells the owner.
    - Ghost "Send a test" and ghost "Turn off on this phone". Turning off asks nothing and takes one tap.
    - Each change saves at once. A failed save puts the control back to what is saved, with `role="alert"` "That didn’t save. Try again."
  - **Send a test:**
    - 200 → `role="status"` "Sent. It should arrive within a minute. If it doesn’t, check that your phone isn’t on Do Not Disturb."
    - 429 → "That’s enough tests for today."
    - Anything else → "That didn’t send. Try again."
  - **`needs_home_screen`:**
    - **On iPhone, reminders need the Home Screen icon** / "In Safari, tap Share, then “Add to Home Screen”. Open Basket from that icon and come back here."
    - No button.
  - **`blocked`:** **Notifications are blocked for Basket on this phone** / "Allow them in your phone’s Settings, under Notifications, then Basket. Then come back and turn reminders on."
  - **`unsupported`:** "This phone can’t get notifications from Basket. Things to do ahead still show on This week."
  - **Turn on failed:** "That didn’t turn on. Try again." above the button.
  - **Offline:** "You’re offline. Reminders can be changed when you’re back." Every control is disabled.

- [ ] **Step 1: Write the failing tests** (jsdom, with `lib/push/client` and queries mocked):
  - Each of the five states shows its words, and `needs_home_screen` shows no button.
  - Tapping "Turn on reminders on this phone" calls `turnOn` once. `'failed'` shows "That didn’t turn on. Try again."
  - In the on state, changing "At" to 8:15 pm calls `savePrefs({ eveningTime: '20:15' })`. When it rejects, the select returns to 7:30 pm and the alert shows.
  - "Dinner is usually at" calls `updateHousehold` with `dinner_time: '17:30'`.
  - "Send a test" with 429 shows "That’s enough tests for today."
  - Evening at 9:15 pm with quiet from 9:00 pm shows "That’s inside your quiet hours, so it won’t be sent." Evening at 7:30 pm does not.
  - Offline disables every control.
- [ ] **Step 2: Run** `npx vitest run tests/unit/reminders-section.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the four checks. Expected: green, including `design-guard` and `typography`.
- [ ] **Step 5: Commit** `feat(household): Reminders, on each phone`.

---

### Task 9: The cron route sends what is due, once — review tier: **full**

**Files:**
- Create: `lib/reminders/run.ts`, `app/api/cron/reminders/route.ts`
- Modify:
  - `lib/db/anon.ts`: the comment names both cron routes.
  - `tests/unit/sales-guard.test.ts`, **changed assertions**:
    - "only the cron route claims a token (cron_ok)" expects `[BASKET_ROUTE, REMINDERS_ROUTE]`;
    - "only the cron route imports the anon client" expects the same two;
    - add "only lib/reminders/run.ts calls reminders_material, reminders_claim or reminders_report".
- Test: `tests/unit/reminders-run.test.ts`, `tests/unit/cron-reminders-route.test.ts`

**Interfaces:**
- Consumes: `parseMaterial`, `dueFor` (Task 3), `pushPayload` (Task 3), `sendPush`, `pushReady` (Task 6), `createAnonClient`, `fakeOn`.
- Produces:
  ```ts
  // run.ts (import 'server-only' first; every outside thing injected)
  export interface RunDeps {
    material: () => Promise<unknown>;
    claim: (userId: string, keys: string[]) => Promise<string[]>;
    report: (ok: string[], gone: string[]) => Promise<void>;
    send: (sub: PushSub, payload: string, opts: { ttlSeconds: number; urgency: 'normal' | 'high' }) => Promise<SendResult>;
    now: Date; origin: string;
    elapsedMs: () => number;   // time since the route started (injected for tests)
  }
  export const MAX_SENDS = 300; export const AT_ONCE = 10; export const STOP_CLAIMING_MS = 40_000;
  export async function runReminders(d: RunDeps): Promise<{ sent: number; gone: number; failed: number }>;
  export function dbDeps(sb: SupabaseClient<Database>, token: string): Pick<RunDeps, 'material' | 'claim' | 'report'>;   // the three rpc calls; an rpc error throws
  ```
- **`runReminders`:**
  1. `parseMaterial(await material())`.
  2. For each person, `dueFor`; nothing due → the next person.
  3. People are claimed only while `sends + messages × phones ≤ MAX_SENDS` **and** `elapsedMs() < STOP_CLAIMING_MS` (S5). With the 4 s send timeout and one retry, everything claimed finishes inside `maxDuration = 60`. Someone left unclaimed is picked up 15 minutes later if still due.
  4. `claim(userId, keys)` → send only the messages whose keys came back, each to every one of that person's phones, `AT_ONCE` at a time, with each message's own TTL and urgency.
  5. A throw from `claim` for one person skips that person.
  6. One `report(ok, gone)` at the end, skipped when both lists are empty. Return the counts.
- **`POST /api/cron/reminders`:**
  1. `export const maxDuration = 60`.
  2. `^Bearer ([0-9a-f]{64})$` on the authorization header, else `401 { error: 'unauthorized' }` **before any database call**.
  3. The body is empty or `{ at?: string }`; `at` is honoured only when `fakeOn('PUSH_FAKE')` (e2e clock) and ignored otherwise. Bad JSON → 400.
  4. `createAnonClient()`, then `rpc('cron_ok', { token, job: 'reminders' })`. Not `true` → 401.
  5. `!pushReady()` → `503 { error: 'not_configured' }` **before `material` or any claim** (M4). A misconfigured deploy then claims nothing, and that evening's summary still goes out once the env is fixed, within its window.
  6. `runReminders({ ...dbDeps(sb, token), send: sendPush, now, origin: new URL(req.url).origin, elapsedMs })`.
  7. A `push_not_configured` thrown anyway → 503; any other throw → `500 { error: 'failed' }`.
  8. Log one line, `reminders ${sent} sent, ${gone} gone, ${failed} failed`. Only `POST` is exported.

- [ ] **Step 1: Write the failing tests**

```ts
// reminders-run.test.ts — material: P1 (two phones) with the evening summary due at 19:30 LA, P2 with nothing due.
//  - claim called once, for P1, with ['evening:2026-11-26:wm-chili']; send called twice (both phones) with a payload whose JSON has
//    web_push 8030, title 'Tomorrow: Slow-cooker three-bean chili' and navigate `${origin}/week`, ttlSeconds 5400 and urgency 'normal' (from dueFor);
//    report(both endpoints, []); { sent: 2, gone: 0, failed: 0 }
//  - elapsedMs() past STOP_CLAIMING_MS before the second person → only the first is claimed (S5)
//  - claim returns [] (another run got there first) → send never called, report not called, { sent: 0, gone: 0, failed: 0 }
//  - one phone 'gone' → report's gone list has it, { sent: 1, gone: 1, failed: 0 }; 'failed' → counted, in neither list
//  - claim throws for P1 → no send for P1, P3 still sent, the run resolves
//  - material 'nope' → zeros, claim never called
//  - 400 people, each one message and one phone → send ≤ 300 times and claim ≤ 300 times
//  - console.log / console.error (spied) never receive a dinner name, an endpoint or the token
// cron-reminders-route.test.ts — each asserts status and body
//  - no header, 'Bearer short', 'bearer <64 hex>', upper-case hex → 401 and createAnonClient never called
//  - cron_ok false → 401; cron_ok error → 500 { error: 'failed' }
//  - cron_ok true → 200 { sent, gone, failed }, and every reminders_* rpc carried the same token
//  - body { at: '2026-11-26T03:30:00Z' } is used as now only with PUSH_FAKE=1; without it the real clock is used
//  - pushReady() false → 503 { error: 'not_configured' } and neither reminders_material nor reminders_claim is called (M4)
//  - sendPush throwing push_not_configured anyway → 503; a reminders_material rpc error → 500
// sales-guard.test.ts — the changed and added assertions above
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/reminders-run.test.ts tests/unit/cron-reminders-route.test.ts tests/unit/sales-guard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy the shape of `app/api/cron/basket/route.ts`.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(reminders): the scheduler's door sends what is due, once`. List the changed guard assertions in the body.

---

### Task 10: End to end on fakes, both browsers — review tier: **full**

**Files:**
- Create: `e2e/reminders.spec.ts`, `e2e/helpers/reminders.ts`, and `app/api/test/push/route.ts` (moved here from Task 7, S11).
  - The route answers `GET` with 404 unless `E2E === '1'`, `VERCEL !== '1'`, the Supabase URL is local (copy `app/api/test/login`'s guard) **and** `fakeOn('PUSH_FAKE')`.
  - It returns `sentByFake()` filtered by `?endpoint=`.
- Modify: `scripts/e2e-local.sh` and `.github/workflows/ci.yml` (the build step and both e2e steps). Add `PUSH_FAKE=1` and `NEXT_PUBLIC_VAPID_PUBLIC_KEY=<a P-256 public key generated once for tests with npx web-push generate-vapid-keys>`. Its private half is discarded and never committed. The fake sender needs no keys, because `pushReady()` is true under `PUSH_FAKE`.
- Test: itself, plus `tests/unit/test-push-route.test.ts`: 404 without each of the four conditions, and the list when all hold.

**Helpers** (`e2e/helpers/reminders.ts`, reusing `clientFor`, `getOrCreateWeek`, `setWeekMeal`, `mintToken`'s shape):
- `seedDinnerOn(email, date, { name, steps?, method? })` makes a meal and plans it as dinner on that date in the right week row, with the member's own session.
- `mintRemindersToken()` calls `rpc('test_cron_token', { job: 'reminders' })`.
- `runReminders(request, atIso)` POSTs `/api/cron/reminders` with a fresh token and `{ at }`.
  - **Clock caveat (S12).** `at` moves only the route's clock. `reminders_material` still picks dinners by the database's real local today and tomorrow, so `at` must fall on the household's **real** local today or tomorrow.
  - Use `localAt(timeZone, dayOffset, 'HH:MM')`, which computes that instant in the household's zone (`America/Los_Angeles`), not in the runner's UTC. Otherwise CI fails for a few hours each Pacific evening.
  - Seeded dates use `todayIn(household.time_zone)` and `addDays`.
- `fakeSends(request, endpoint)` calls `GET /api/test/push?endpoint=`.
- `stubPush(context, endpoint)` is an `addInitScript` that replaces `PushManager.prototype.subscribe`/`getSubscription` with a fake. The fake's `toJSON()` gives that endpoint, an 87-character `p256dh` and a 22-character `auth`. The endpoint is `https://fcm.googleapis.com/fcm/send/e2e-<random>`.

Every test makes its own household with `createHousehold`. The spec never contacts a real push service (`PUSH_FAKE=1`), never picks a store and never sends a cart.

- [ ] **Step 1: Write `e2e/reminders.spec.ts`:**
  1. **Prep is found, shown and editable** (both projects).
     - Add a meal by typing "Slow cooker chili" with one ingredient, put it on today and open it. The sheet reads "Ahead: start the slow cooker by 10:00 am".
     - Edit → "To do ahead" shows one item with "With dinner at 6:00 pm, that’s by 10:00 am."
     - "+ Add something to do ahead" → "Soak the dried beans" → Save. The line reads "start the slow cooker by 10:00 am · soak the dried beans the night before". It survives a reload.
     - Switch the slow cooker off → Save → only the soak part shows.
  2. **The card, and Done on both phones** (both projects).
     - Seed "Slow cooker chili" on tomorrow. The owner and a partner (`joinAsPartner`) both see "To do ahead" with "Tomorrow by 10:00 am" / "Start the slow cooker" / "For {weekday}’s Slow cooker chili".
     - Done on the owner shows "Done" with "Undo" there, and within 5 s the row is gone on the partner.
     - Undo brings it back on both. Done again; after 6 s the card is gone from both.
  3. **No card when nothing is due** (both projects). "Chicken tacos" tonight → no "To do ahead" region.
  4. **Turning on, the test, the evening run, Done stops it** (pixel-7 only).
     - `grantPermissions(['notifications'])` + `stubPush`. Household → "Turn on reminders on this phone" → "On for this phone". `fakeSends` has one payload with `"web_push":8030` and "Reminders are on".
     - Set "At" to 8:15 pm and reload: it stays 8:15 pm.
     - Seed tomorrow's slow-cooker dinner. `runReminders` at `localAt(tz, 0, '20:15')` returns `sent: 1`, and `fakeSends` gains "Tomorrow: Slow cooker chili".
     - The same `at` again returns `sent: 0` (claimed once).
     - Seed a slow-cooker dinner on **today** and tap "Done" on its "Start the slow cooker" row. `runReminders` at `localAt(tz, 0, '09:30')` returns `sent: 0`. This stays inside the real today, as S12 requires.
     - "Turn off on this phone" shows the off card again, and it stays off after a reload.
  5. **Quiet hours** (pixel-7). Quiet from 6:00 pm to 11:00 pm, evening at 8:15 pm: the section shows "That’s inside your quiet hours, so it won’t be sent.", and `runReminders` at `localAt(tz, 0, '20:15')` returns `sent: 0`.
  6. **Blocked and Safari states.**
     - pixel-7 with permission denied (init script) shows "Notifications are blocked for Basket on this phone".
     - iphone-17 (WebKit, not standalone) shows "On iPhone, reminders need the Home Screen icon" and no "Turn on" button.
  7. **The door** (pixel-7). POST `/api/cron/reminders` with no header → 401; with a used token → 401. A signed-in member's `rpc('reminders_material', …)` errors.
  8. **Sign-out unlinks** (pixel-7). After turning on, sign out, sign in as the same user → Household shows the off card.
  9. **Sizes** (both projects, plus android-small 360 px through the existing project match). On the card, the Reminders section (off and on) and the "To do ahead" sheet, every `button`, `a`, `select` and `input` is at least 44 × 44, and `document.documentElement.scrollWidth <= 360` at 360 px. Then the same in Cast Iron (`e2e/helpers/look.ts`).
- [ ] **Step 2: Run** the four checks, then `scripts/e2e-local.sh e2e/reminders.spec.ts e2e/week.spec.ts e2e/household.spec.ts e2e/pwa.spec.ts e2e/cook.spec.ts e2e/basket-check.spec.ts`. Expected: green in both browsers. If the local stack cannot run, say so in the commit body and leave the run to CI.
- [ ] **Step 3: Commit** `test(reminders): prep reminders end to end on fakes, both browsers`.

---

### Task 11: Docs, spec copy, version — review tier: **batched** (docs only)

**Files:**
- Create: `docs/superpowers/specs/2026-12-02-family-phase-g-design.md` and `…-questions.md`, copied verbatim from `/home/claude/basket-redesign/family/g/`.
- Modify:
  - `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`: mark the notifications line done, and add "Cook timers by push: not built (phase f question 1)".
  - `docs/superpowers/specs/2026-11-26-basket-design.md`: one dated line saying the second cron route reuses 0023's token, pointing to the phase (g) spec.
  - `README.md`: the three VAPID env names and `PUSH_FAKE`, with no values.
  - `package.json`: version `0.8.0`.

- [ ] **Step 1:** Make the doc edits; no code. Run the four checks.
- [ ] **Step 2: Commit** `docs: prep reminders spec, backlog, setup notes; 0.8.0`.

---

## Release (controller only)

Releases follow the owner's standing approval. **The owner's actions are:** one tap to approve the 0024 migration, giving the contact email, and the phone check. Every other production step is a read, an env write the owner approved, or a deploy by fast-forward. If an MCP write asks for a confirmation that is cancelled or refused, stop, say so, and wait. Never route around it.

0. **Gates.**
   - A whole-branch review by the advisor model against Review Focus.
   - CI is green on `family-g`, including `e2e/reminders.spec.ts` in both browsers.
   - If `origin/main` moved past `12b8364`, `git merge origin/main` (never rebase). If phase (h)'s `0025_*` arrived, check that it does not touch the same tables or functions.
   - Follow the merge rule with (h): `plan(N)` from the file's own count, and `lib/db/types.ts` regenerated from the local stack.
   - Then run the checks, push, and wait for green.
1. **Ask the owner for the contact email** (question 4). Say it is used only by Apple and Google if something is wrong with Basket's messages, and is never shown in the app. Wait for the answer. The subject is `mailto:<address>`.
2. **Keys and env, before the deploy, without showing a secret anywhere.**
   - In a shell, generate the key pair into a `mktemp` file (mode 600) with `npx web-push@4.0.0 generate-vapid-keys --json`.
   - Pipe each value straight into `vercel env add` for **Production**: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (plain), `VAPID_PRIVATE_KEY` (Sensitive), `VAPID_SUBJECT` (Sensitive).
   - Delete the temp file.
   - Never echo, print or paste a value into chat or a file.
   - Check by name only that `PUSH_FAKE` is **not** set in Production.
   - Changing the keys later turns everyone's reminders off until they turn them on again, so generate them once.
3. **Apply 0024, before the deploy, with one tap.**
   - `list_migrations` shows 0023 and not 0024.
   - `apply_migration` (name `prep_reminders`) with the body of `0024_prep_reminders.sql`, plus one line not in the repo file: `insert into supabase_migrations.schema_migrations (version, name) values ('0024', 'prep_reminders') on conflict do nothing;`.
   - **The owner taps the confirmation.** If the 5 s lock timeout fires, nothing was applied, so try again later.
   - Vault already holds `app_url` (from 0023). Add nothing to Vault.
   - Order: step 2's env goes in before this step. The route then answers 503 and claims nothing (M4) until the deploy carries the keys.
   - **Read-only checks:**
     - `relrowsecurity` is true on the three new tables.
     - `select jobname, schedule from cron.job where jobname = 'reminders-tick'` returns `*/15 * * * *`.
     - `select count(*) from public.push_subscriptions` returns 0, so ticks make no call until a phone is linked and a dinner needs something ahead (S8).
     - `select count(*) from pg_proc where proname = 'test_cron_token'` returns **0**.
     - `get_advisors` (security) lists the three `reminders_*` functions as anon-executable definer functions; record that this is expected (token-locked, like 0023's four). Anything else new: stop.
4. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-g && git push origin main`.
5. **Verify the deploy.**
   - READY, and `get_runtime_errors` shows nothing new for 15 minutes.
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://basket-ashy.vercel.app/api/cron/reminders` → `401`.
   - `curl … /api/test/push` → `404`.
   - Signed in, `/week` and `/household` load.
6. **The owner's phones** (about five minutes):
   - **iPhone (iOS 16.4 or later).** Open Basket **from the Home Screen icon** (Safari → Share → Add to Home Screen) → Household → Reminders → "Turn on reminders on this phone" → Allow. "Reminders are on" arrives within a minute, also when the phone is locked.
   - **Android.** The same in Chrome or the installed app.
   - Put a slow-cooker dinner on tomorrow. The card shows on both phones, and the summary arrives at the evening time. Tap Done on one phone and watch it leave the other.
   - Then the controller reads, and only reads:
     - `select status, start_time from cron.job_run_details where command like '%reminders_tick%' order by start_time desc limit 3` shows `succeeded`;
     - `select status_code from net._http_response order by created desc limit 3` shows 200;
     - `get_runtime_logs` shows only `reminders n sent, n gone, n failed` lines.
   - A 401 means the token was not claimed. A 403 or a login page means Deployment Protection covers production: stop and tell the owner.
7. **Tell the owner, in plain words:**
   - what is new;
   - how to turn it off (one tap, per phone);
   - what quiet hours do (a timed reminder that would land in them is not sent, and it was already in the evening summary and on This week);
   - that each parent turns it on on their own phone;
   - that sign-out turns it off on that phone.

   **What departs from the approved design:**
   - A thaw reminder comes only when the recipe says to thaw, defrost or move the food to the fridge (controller ruling). A frozen ingredient alone gives none, so a recipe with no steps gets no thaw; "+ Add something to do ahead" covers it. Foods that cook from frozen (nuggets, fish sticks, frozen pizza, edamame, veggie burgers) never get one.
   - New line in Reminders: "That’s inside your quiet hours, so it won’t be sent." It shows when the evening time is set inside quiet hours.
   - Meals saved before this release get their "Ahead" line the first time they show on This week or in Favorites.
   - There is no "move a dinner" control today. A dinner taken off and put back on another day starts with nothing marked done.

   **Question for the owner after a week of use:** most dinners need nothing ahead, so nearly every dinner's sheet says "Ahead: nothing found". Would a bare "Add something to do ahead" link read better?

**Stop and start.**
- **Stop:** `select cron.unschedule('reminders-tick');`. Nothing is sent, and the card still works.
- **Start:** `select cron.schedule('reminders-tick', '*/15 * * * *', 'select public.reminders_tick()');`.
- Removing `app_url` would also stop 0023's basket check, so don't use it for this.

## Not doing

- AI reading of recipes (owner answer 1A), or any paid call.
- Per-person Done (owner answer 2A), and per-dinner dinner times.
- Moving a timed reminder out of quiet hours or sending it anyway (owner answer 3A).
- A morning summary, snooze, notification action buttons, "how was dinner?" by push, cook timers by push (phase f question 1), and reminders for breakfast or lunch (phase h).
- A long-lived cron secret, Vercel Cron, or a second Vault entry.
- Re-finding a list someone edited by hand.
- A thaw step from a frozen ingredient alone (controller ruling).
- A "move dinner to another day" control.
- `@types/web-push` (3.x types for a CJS build; a local `types/web-push.d.ts` covers the three names used).
- Badging (`app_badge`), images or vibration patterns in notifications.
