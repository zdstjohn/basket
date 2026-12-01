# Family Features Phase (c) Implementation Plan — Plan my week

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap on This week drafts a dinner for every open night from the family's own favorites and verdicts, plus about one new recipe. Each night says in a few words why it was picked, and the draft shows the week's real cost. Any night can be swapped, and nothing is saved until "Use this week".

**Architecture:** All judgment lives in pure functions under `lib/domain`, with table-driven unit tests:
- `variety.ts` reads a dinner's main protein and kind of cooking.
- `plan.ts` decides who is in the running and works out the points and the picks.
- `plan-words.ts` writes every sentence.

`lib/plan/*` is the glue between the live week and the scorer:
- It turns week rows, saved meals and the list's own inputs into the scorer's input.
- It prices the week with the shopping list's own `buildList`, with and without a dinner, so every dollar is whole packages.
- It keeps the draft on the phone.

"Use this week" is one insert that ignores taken nights, so the database's one-dinner-per-night rule keeps it from replacing anything. One additive migration (0021) adds `meals.is_regular`. One new gated route finds new recipes. Spoonacular is used for discovery only. Ingredients, time and steps come from the recipe's own page, the same way a "Big sites" card gets them.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase Postgres/RLS/Realtime (user session only), `zod`, Vitest, Playwright, pgTAP. No new dependencies.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-c-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-c-questions.md` (copies of the designers' files; every recommended answer applies, and Q1 = A).
- The artboards, by absolute path: `/home/claude/basket-redesign/family/c/c-mockups.png` and `/home/claude/basket-redesign/family/c/canvas/project/01-Plan-Entry.dc.html` … `08-Plan-Trouble.dc.html`. Their **layout and copy bind**. Their **colours do not**: see "Design system" below. Names, amounts and prices in them are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md` ("All 28 design questions: use the designers' recommended answer"; c Q1 = A, so the weekly price collection moves to phase d; artboard 04 copy uses "It goes on the list too.").
- `docs/superpowers/specs/2026-11-26-family-phases.md`.

The design and the decisions bind. Where this plan and the design disagree, the design wins, except where the design and the live code conflict: those cases are ruled under "Changes from the designers' plan" at the end. If an executor finds a disagreement that is not ruled there, stop and tell the controller.

**Base and branch:** work in `/home/claude/basket-fc` on branch `family-c`. It was cut from `family-b2` at `aa01cd3`, which is phase (b), finished but not released, on top of the premium redesign and phase (a). Everything this plan consumes from (a) and (b) is already on the branch, so no task waits on another stream. `node_modules` is a symlink: never reinstall. Merges from `main` are controller-only and never a rebase.

**Migration:** `supabase/migrations/0021_plan_my_week.sql` (0016–0020 exist). It is additive, re-runnable, safe under `psql -1` on the live database, and safe for the code on `main` (which never names the column). It is applied by hand **before** the deploy (see Release). The phase overview's "0010" and the design's "0011" both mean 0021. `cuisine`, `main_protein` and `store_basket_prices` are not in this phase.

**Spend guard (S1), as it is gated today:**
- The new route, `POST /api/plan/new-recipes`, does what `app/api/recipes/search/route.ts` does:
  1. Parse the body, then `requireHousehold()` (401 / 404); a bad body is 400.
  2. `takeGate(ctx, holdCents('search'))`: the S1 `ai_gate` RPC. Refusals come from `gateResponse`: 402 `cap_reached`, 429 `slow_down` or `busy`.
  3. Count the Spoonacular request on a `newMeter()`, and in `finally` bill it with `recordSearchCalls`. A 402 from Spoonacular becomes `SourceLimitError`, answered with 429 `source_limit`.
- The one AI call for a new recipe is the existing `POST /api/meals/draft` (`mode: 'option'`), gated by its own `takeGate(ctx, holdCents('draft'))`. It is reached through the existing client call `draftFromOption` in `components/add-meal/api.ts`.
- Draft prices use the existing `POST /api/kroger/match` through `requestMatches` (`lib/list/matches-client.ts`). That route is not AI-gated. It is capped by the household's daily `DAILY_LOOKUPS = 400`, spent through the `kroger_spend` RPC, and the `kroger_limited` ceiling (`lib/kroger/matches.ts`). With no store chosen, Plan my week uses only the estimates already saved and never calls `/api/estimates` (AI-gated): Plan my week itself never needs AI.

**Env:** none new. `SPOONACULAR_API_KEY` already exists. With it missing (and not faked), the route answers `{ options: [] }`.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Check `node_modules/next/dist/docs/` before writing a route handler or a page.
- No Supabase service-role key. Every database call uses the signed-in user's session and row-level security. No secrets in client code. **Never open `.env*` files.** Never run `supabase db reset`, `supabase stop` or `migration repair`.
- Migrations only add. Nothing existing is dropped, renamed or tightened.
- `lib/domain/*` is pure: no imports from `lib/db`, `lib/kroger`, `lib/recipes`, `lib/ai`, `lib/plan`, React or Next. (`lib/week/format.ts` imports only domain types, so domain files may import `dayName`, `dayShort` and `formatMinutes` from it.) Cost reaches the scorer as a function argument. Pantry basics (`isBasic`, `lib/recipes/search/overlap.ts`) and the quick rule for saved meals (`mealQuick`, `lib/recipes/search/quick.ts`) are applied by `lib/plan` before the scorer runs.
- **Nothing is written before "Use this week".** Opening, drafting, Try another, Leave this night open, changing New recipes, Start over and closing add no database write. Reads are fine. So are the cached Fred Meyer lookups (`/api/kroger/match`), the new-recipes route and the AI draft call. So are the background writes the existing `useWeekData`/`useWeekList` hooks already make on This week (photo previews, the facts backfill, the list's own queued check-offs): they are not Plan my week's.
- **Never replace a planned dinner.** The only week write this phase adds is `addWeekMeals`, an insert that ignores conflicts on `(week_id, day, slot)`. `setWeekMeal` (an upsert) is never called by Plan my week.
- **One rule for "does this night buy food"** (phase b): only `cookedNights()` / `weekEntries()` decide it. A leftovers night (`isLeftover`) is taken, adds nothing, never counts as "had", and never sets a protein or cuisine rule for its neighbours. A doubled cooking night keeps its `servings_override` in every cost.
- **Allergies.** A dinner for which `mealFlags(meal, people)` gives any `allergy` flag is never in the running, for saved meals and new recipes alike. That covers the vegetarian swap, foods swapped in for a person, and "often has" matches. New recipes are also dropped on the server, before and after the page read. Every drafted dinner is checked again at "Use this week" against people read fresh at that moment. Phase (a)'s wording rule holds: no "safe", "nut-free", "allergen-free", "no allergens" or "free of" in this phase's copy. Plan my week says nothing about allergies at all; it simply never offers those dinners.
- Nothing about people (names, ages, won't-eat or allergy lists) is sent to Spoonacular, recipe sites, Kroger, the AI or logs. New recipes are filtered on our server after the results come back.
- **Spoonacular storage (owner rule, stricter than the terms):** from a Spoonacular result only its title, its image and the link to the recipe's own page leave the route. Its id, likes, minutes, steps and ingredient strings are never returned to the browser, stored, logged or cached. The ingredient strings may be read in memory, in the same request, only to drop allergen leads early. A new recipe's ingredients, time, rating and steps come from its own page, the same way a "Big sites" card gets them (`fetchRecipePage` → `extractRecipeJsonLd` → a `source: 'sites'` option → `draftFromOption`). A meal saved from a Spoonacular *search card* already keeps no steps, minutes, likes or rating (`optionFacts`, `lib/ai/recipes.ts`); this phase does not change that.
- Money: whole cents and whole packages, always from `buildList` / `listTotals`. No per-serving arithmetic of our own. The draft total is the same number `/list` shows after "Use this week".
- **Design system (live):**
  - Use `components/ui` (`Button`, `ButtonLink`, `IconButton`, `Segmented`, `Switch`, `Photo`, `ScreenHeader`, `EmptyState`, `ErrorBanner`, `SkeletonLines`, `Loading`, `Banner`, `Icon`), `Sheet`, `BudgetSentence`, `--bk-*` tokens through their utilities, and `lib/ui.ts` (`mainAction`, `ghostButton`, `quietLink`, `barBottom`).
  - `tests/unit/design-guard.test.ts` must stay green. Raw hex is not allowed. Bracket tokens are written without spaces (`pb-[var(--bk-safe-bottom)]`). No `rem` and no `env()` in component code.
  - Both looks are required: Butter and Cast Iron (`data-look` light, dark, auto) come from tokens only, with no `dark:` overrides needed.
  - **Accent only where allowed:** the one filled main action per screen ("Use this week"; "Build shopping list" on This week), the active tab, and the "Tonight" label. Never on links, tags or reason lines.
  - Respect reduced motion: use only existing motion classes (`bk-press`, `bk-fade-in`, `bk-skeleton`), which `globals.css` already tames under `prefers-reduced-motion`. No new keyframes.
  - Icons are Lucide only: `CalendarPlus`, `Shuffle`, `Check`, `Minus`, `Search`, `X`.
- **Artboard colour → token** (every artboard hex, mapped to the nearest token):

| Artboard | Where | Token |
|---|---|---|
| `#17201B` | text | `text-ink` |
| `#5B6560`, `#4A544F` | secondary text, "Busy night", the facts line | `text-ink-soft` |
| `#FFF` | night cards, meter card | `bg-surface` (the sheet: `Sheet`'s own `raised`) |
| `#F7F8F5` | page | `bg-ground` |
| `#1F7A4D` | "Use this week" | `mainAction` via `Button variant="main"` (accent) |
| `#1F7A4D` | the "why" line, "Open the full recipe", outlined "Plan my week" | `text-ink font-semibold` / `quietLink` / `ghostButton` (never accent) |
| `#134D31` | "Added 4 dinners.", swap box head | `text-ink font-bold` |
| `#E6F2EB` | "Draft" tag, swap box, "Added" line, "On budget" pill | `bg-sunk` (tag: `rounded-xs bg-sunk text-label text-ink`). The pill is not built: `BudgetSentence` has none. |
| `#EDF0EC`, `#EAEEE9`, `#EEF0ED` | "Already planned" and "Leftovers" rows, segmented track, placeholder box | `bg-sunk` |
| `#C9D1C9` | grey placeholder bars | `SkeletonLines` (`bk-skeleton`) |
| `#E3E7E2` | hairlines between rows | `border-line` / `divide-line` |
| `#D5DBD5` | outlined buttons, the dashed "Left open" row | `border-line-strong` (via `ghostButton`; dashed: `border-[1.5px] border-dashed border-line-strong`, as `OpenDay` does) |
| `#E8A13A` | favorite star | not built: Plan my week shows no star (a favorite on This week is `MealTile`'s `Bookmark` in `text-ink`) |
| `#A6261B` | "That didn’t save. Try again." | `ErrorBanner` (`bg-error-tint text-error`) |

- Touch targets ≥ 44 px both ways (`min-h-11`, never a fixed `h-`/`size-` 9–13 on a control). Contrast ≥ 4.5:1 in both looks. Use real `button`/`a`/`label` elements. No sideways scroll at 360 px. Colour never carries meaning alone: a busy night always has the words "Busy night", and a draft always has the word "Draft".
- Copy is fixed where quoted (curly apostrophes as written). No points, scores or counts of "wins" are ever shown. Only dollars and minutes appear as numbers in the reasons.
- Existing tests keep passing. An existing assertion may change only where a task says so; list each changed assertion in the commit body.
- Every task ends with `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks") and **one** commit ending with the two trailer lines below. pgTAP: `npx supabase test db` against the shared local stack.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand. If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body. New specs create their own household, never pick a Fred Meyer store and never send a cart.
- Steps marked **controller** are not the implementer's. **Review tier** is on every task: `full` gets its own review; `batched` is reviewed with the task named beside it.

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **An allergen dinner reaching the draft by any door:**
   - a saved meal whose vegetarian swap, or a food swapped in for one person, has the allergen;
   - a new recipe whose own page lists it although Spoonacular's strings didn't;
   - a person given an allergy on the other phone while the draft is open, or overnight before a draft restored "Picked earlier today."

   Expected: it is never shown, and "Use this week" never writes it. → Tasks 3, 6, 9.
2. **Replacing or duplicating a dinner:**
   - the other phone fills a night mid-draft;
   - "Use this week" is tapped twice, or retried after a lost response;
   - Undo after the other phone changed or cooked double one of the added nights;
   - a regular lands twice in one week;
   - a retry after a failed save saves a second copy of the new recipe.

   Expected: nothing planned is ever overwritten, nothing is saved twice, and Undo removes only untouched rows. → Tasks 5, 9, 10, 11.
3. **Money that doesn't match the list.** The draft total must equal what `/list` shows after "Use this week": same inputs, same `buildList`. A doubled night keeps its doubled servings. A leftovers night adds nothing. A food not priced yet shows "Not priced yet", never $0. Prices landing never reshuffle the picks. → Tasks 3, 4, 8, 11.
4. **Thin or odd data:** no favorites; two favorites for five nights; every favorite is chicken; a busy night with no times saved; a meal with no ingredients; no verdicts at all; a week that starts on Monday, planned on a Thursday; today after the week's last night; a draft from yesterday or from last week in storage. Expected: sensible "Left open" reasons, no crash, no past night filled. → Tasks 3, 4, 8.
5. **Paid calls stay bounded:**
   - one Spoonacular request and at most four page reads per new-recipes request;
   - the route is never called when New recipes is None, offline, or the pool is empty;
   - the AI draft is called at most once per new recipe placed (never for the spare);
   - Kroger lookups at most two chunks of 60 per draft session.

   → Tasks 6, 8, 11.

---

## File Structure

```
supabase/migrations/0021_plan_my_week.sql     NEW  meals.is_regular
supabase/tests/rls_test.sql                   (mod) is_regular across households; plan(N) raised
lib/db/types.ts                               (mod) is_regular on meals Row/Insert/Update
lib/domain/variety.ts                         NEW  Protein, Cuisine, mainProtein, cuisineOf, labels
lib/domain/plan.ts                            NEW  PlanCandidate, Fixed, PlanInput, Night, POINTS, inRunning, scoreNight, total, planWeek, placeNew, tryAnother
lib/domain/plan-words.ts                      NEW  every Plan my week sentence
lib/domain/method.ts                          (mod) export popularity (one word)
lib/fixtures/plan.ts                          NEW  seven small meals for unit tests and e2e seeding
lib/plan/inputs.ts                            NEW  openNights, fixedNights, freshFoods, rowCandidate, draftMeal, newCandidate, planInput
lib/plan/cost.ts                              NEW  weekCost, costFn, foodsToPrice
lib/plan/draft-store.ts                       NEW  the draft kept on this phone for the day; New recipes choice
lib/plan/use.ts                               NEW  addDraftToWeek (Use this week)
lib/plan/added.ts                             NEW  markAdded / takeAdded (the hand-off to This week)
lib/db/queries/plan.ts                        NEW  listPlanMeals, addWeekMeals, removeWeekMeals
lib/db/queries/weeks.ts                       (mod) export bumpTimesPlanned (one word)
lib/recipes/search/spoonacular.ts             (mod) Lead, SPOON_CUISINES, popularMains
lib/recipes/search/discover.ts                NEW  readOwnPage, discoverNew
lib/recipes/search/fake.ts                    (mod) fake leads and pages
lib/ai/schemas.ts                             (mod) NewRecipesBodySchema
app/api/plan/new-recipes/route.ts             NEW
components/add-meal/api.ts                    (mod) newRecipes client call
lib/useWeekList.ts                            (mod) return `raw` (one line)
app/(app)/week/plan/page.tsx                  NEW
components/plan/usePlanDraft.ts               NEW  the hook
components/plan/PlanScreen.tsx, PlanNight.tsx, NewRecipesControl.tsx, WhySheet.tsx, PlanEntry.tsx, AddedLine.tsx   NEW
components/BottomNav.tsx                      (mod) hidden on /week/plan
components/WeekScreen.tsx                     (mod) PlanEntry above the pinboard; AddedLine in the status region
components/MealSheet.tsx                      (mod) the "A regular" row
lib/signout.ts                                (mod) clears plan keys too
tests/helpers/sb-stub.ts                      NEW  the Supabase recorder moved out of weeks-queries.test.ts
e2e/plan-week.spec.ts                         NEW
e2e/helpers/db.ts                             (mod) seedFavorites
e2e/screens/later.ts                          (mod) the draft screen joins the layout audit and proof shots
```

**Live names this plan relies on (checked against `aa01cd3`):**
- `useWeekData(household)` → `{ sb, data: WeekData | null, error, live, changes, reload }`, where `WeekData = { week, weekMeals, meals: Map<string, MealRow>, photos, people, lastWeek, busy: { every, thisWeek } }`.
- `useWeekList(household, weekId)` (no `raw` in its return today).
- `buildList(raw: ListInputs)` and `ListInputs` (`lib/useWeekList.ts`); `listTotals(items)` (`lib/domain/list.ts`).
- `weekEntries(rows, meals)` (`lib/list/entries.ts`); `cookedNights`, `isLeftover`, `cookNightOf` (`lib/domain/leftovers.ts`); `cookDouble` (`lib/db/queries/weeks.ts`).
- `busyDays(every, thisWeek)`, `quickReason`, `QuickReason` (`lib/domain/busy.ts`); `mealQuick(row)`, `optionQuick(option)` (`lib/recipes/search/quick.ts`).
- `mealFlags(meal, people, extra?)`, `findFlags(ingredients, people)`, `personLabel` (`lib/domain/flags.ts`).
- `latestAnswer`, `isRetired`, `lastHad`, `summarize`, `verdictWords`, `Verdict`, `Dinner` (`lib/domain/verdicts.ts`); `listVerdicts(sb, h)`, `listDinnerDates(sb, h, { slot })` (`lib/db/queries/verdicts.ts`; dinner dates already skip leftovers nights).
- `toMeal(row)`, `toFacts(row)`, `saveMeal(sb, h, draft)`, `updateMeal(sb, id, patch)`, `mealPhotoSrcs(sb, rows)`, `listMealsBySource(sb, h)` (`lib/db/queries/meals.ts`).
- `factsLine(facts, source)` (`lib/domain/method.ts`); `dayNote(meal, people, servingsOverride, sourceUrl, double)`, `swapPeople`, `joinNames` (`lib/week/note.ts`); `leftoverRowNote(mealName, cookDay)` (`lib/week/leftover-copy.ts`).
- `daysOfWeek`, `dinnerDate`, `todayIn`, `weekStartFor`, `Day` (`lib/domain/weeks.ts`); `dayName`, `addDays` (`lib/week/format.ts`); `formatDollars` (`lib/domain/money-input.ts`).
- `requestMatches(canonicals, organic?)` (`lib/list/matches-client.ts`); `MatchRow` (`lib/list/matches.ts`).
- `fetchRecipePage(url, { timeoutMs })` (`lib/recipes/import-url.ts`); `extractRecipeJsonLd(html, url)` → `ExtractedRecipe` (`lib/recipes/jsonld.ts`); `siteForHost` (`lib/recipes/sites.ts`); `clampOption` (`lib/recipes/search/clamp.ts`); `lovedScore` (`lib/recipes/search/loved.ts`); `RecipeOption`, `SearchMeter`, `SourceLimitError` (`lib/recipes/search/provider.ts`); `RecipeDraft` (`lib/ai/schemas.ts`).
- `requireHousehold`, `takeGate`, `gateResponse`, `isResponse`, `readJson` (`lib/api/household-context.ts`); `holdCents` (`lib/ai/usage.ts`); `newMeter`, `recordSearchCalls` (`lib/ai/billing.ts`).
- `useOffline()` (`components/verdicts/useDinnerToAsk.ts`); `subscribeHousehold` (`lib/realtime.ts`); `markSettle` / `takeSettle`-style storage helpers (`lib/motion/settle.ts`, the model for `lib/plan/added.ts`).
- e2e: `createHousehold`, `joinAsPartner`, `FAMILY`, `PersonInput` (`e2e/helpers/household.ts`); `clientFor`, `seedPastDinner` (`e2e/helpers/db.ts`); `addFavoriteToDay`, `seedDinnerOnDay` (`e2e/helpers/flows-a.ts`); `pinToday` (`e2e/helpers/clock.ts`); `setLook` (`e2e/helpers/look.ts`); `routeFoodImages` (`e2e/helpers/fixtures.ts`).

**Order and parallelism.** Tasks 1 and 2 are independent. 3, 5, 6 and 7 follow once 1 and 2 are in (3 needs 2; 5 needs 1; 6 needs 2; 7 needs 3's types). 4 needs 3. Then 8 → 9 → 10 → 11 → 12. Tasks 5, 6 and 7 touch no common file and can run side by side.

---

### Task 1: Migration 0021, access tests, types — review tier: **full**

**Files:**
- Create: `supabase/migrations/0021_plan_my_week.sql`
- Modify: `supabase/tests/rls_test.sql` (new block at the end, before `select * from finish();`; raise `plan(N)` by 5, reading N from the file: it is 313 at `aa01cd3`); `lib/db/types.ts`; every typed `MealRow` literal `npm run typecheck` names (expected: `tests/unit/leftover-fixtures.ts`, and maybe `tests/unit/meals-save.test.ts`, `tests/unit/facts-*.test.ts`, `tests/unit/meal-sheet-allergy-swap.test.tsx`), each with `is_regular: false`.

**Interfaces:**
- Produces (SQL), in this order:
  1. A header comment, modelled on 0020's: what it adds; that it depends on nothing after 0001; that the table-level grants from 0001 cover the column (as 0017 notes for its columns), and `meals` is already in the realtime publication.
  2. The header also says: apply BEFORE the deploy with `psql -1 -v ON_ERROR_STOP=1 -f 0021_plan_my_week.sql`; the file has no `begin`/`commit`; the lock timeout makes it give up after 5 s, and then nothing was applied. Afterwards record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0021', 'plan_my_week') on conflict do nothing;`. Check it with `select is_regular from public.meals limit 1;`.
  3. `set local lock_timeout = '5s';` as the first statement.
  4. `alter table public.meals add column if not exists is_regular boolean not null default false;` On PG 11+ a constant default is a catalog change with no table rewrite. Old code on `main` selects `*` (one more field it ignores) and inserts without the column (default false).
- Produces (TS): `meals.Row.is_regular: boolean`; `Insert`/`Update` `is_regular?: boolean`. `MealRow` picks it up. The domain `Meal` type is **not** changed; the regular flag travels on `PlanCandidate.regular` (Task 3).

- [ ] **Step 0: Check the base.** `git log -1 --format=%h` is `aa01cd3` or later on `family-c`. `ls supabase/migrations | tail -1` prints `0020_family_phase_b.sql`, and no `0021_*` exists.
- [ ] **Step 1: Failing pgTAP tests** (as A unless said; `M_A`/`M_B` are the seeded meals in `t_kv`; use `pg_temp.act_as`, `pg_temp.rows_changed`):
  - `update public.meals set is_regular = true where id = M_A` changes 1 row, and it reads back `true`.
  - The same update on `M_B` changes 0 rows; then as B, `M_B` still reads `false`.
  - As anon (`pg_temp.act_as(null)`): `update public.meals set is_regular = true` → `throws_ok(…, '42501')`.
  - As A: a meal inserted for HA without the column reads `is_regular = false`.
- [ ] **Step 2: Write the migration.** Apply it to the **shared local DB** by hand, never with a reset: `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0021_plan_my_week.sql`. Run it a second time (expected: a no-op), then insert the version row as in the header. Run `npx supabase test db`. Expected: PASS, 318 tests.
- [ ] **Step 3: Types** by hand, plus the literal fixes. Then the four checks.
- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0021_plan_my_week.sql supabase/tests/rls_test.sql lib/db/types.ts tests/unit
git commit -m "feat(db): mark a dinner as a regular (0021)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 2: Main protein and kind of cooking (pure) — review tier: **batched** (with Task 7)

**Files:**
- Create: `lib/domain/variety.ts`, `tests/unit/variety.test.ts`

**Interfaces:**
- Consumes: `words` (`lib/domain/words.ts`), `IngredientLine`.
- Produces (all new):
  ```ts
  export type Protein = 'chicken' | 'turkey' | 'beef' | 'pork' | 'lamb' | 'fish' | 'shellfish' | 'eggs' | 'tofu' | 'beans' | 'lentils' | 'chickpeas';
  export type Cuisine = 'mexican' | 'italian' | 'east_asian' | 'indian' | 'mediterranean' | 'cajun' | 'american';
  export const CUISINES: readonly Cuisine[];                   // in the order above
  export const PROTEIN_LABEL: Record<Protein, string>;         // lower case: 'chicken', 'beans', 'eggs'…
  export const CUISINE_LABEL: Record<Cuisine, string>;         // 'Mexican', 'Italian', 'East Asian', 'Indian', 'Mediterranean', 'Cajun', 'American'
  export function mainProtein(m: { name: string; ingredients: IngredientLine[]; everyoneVegetarian?: boolean }): Protein | null;
  export function cuisineOf(m: { name: string; ingredients: IngredientLine[] }): Cuisine | null;
  ```
- **`mainProtein` rules.** Whole words via `words()`. The first rule that matches wins:
  1. A protein word in the **name**:
     - `chicken`; `turkey`;
     - `beef`, `steak`, `brisket`, `meatball`, `burger` (unless the name also has `veggie`, `bean` or `falafel`);
     - `pork`, `sausage`, `bacon`, `ham`, `chorizo`, `carnitas`; `lamb`;
     - `salmon`, `cod`, `tuna`, `tilapia`, `fish`; `shrimp`, `prawn`, `crab`, `scallop`, `clam`, `mussel`;
     - `tofu`, `tempeh`; `lentil`, `dal`; `chickpea`, `falafel`, `hummus`; `bean`;
     - `egg`, `frittata`, `omelet`, `omelette`, `quiche`, `shakshuka`.

     The first such word in the name decides.
  2. Else the first ingredient with role `meat` or `fish` that maps through the same words (skipped when `everyoneVegetarian`).
  3. Else the first ingredient that maps to `tofu`, `lentils`, `chickpeas` or `beans`. `green bean`, `bean sprout` and `vanilla bean` are not beans.
  4. Else `eggs`, only when an `egg` ingredient has amount ≥ 3.
  5. Else null.

  A protein word followed by `broth`, `stock`, `sauce`, `bouillon` or `base` never counts ("chicken broth", "fish sauce", "oyster sauce").
- **`cuisineOf` rules.** Name first, then ingredients.
  - Name words. The first list that matches, in this order, wins:
    - mexican: `taco`, `burrito`, `enchilada`, `quesadilla`, `fajita`, `tortilla`, `salsa`, `carnitas`;
    - italian: `pasta`, `spaghetti`, `lasagna`, `risotto`, `pizza`, `parmesan`, `marinara`, `gnocchi`, `tuscan`, `pesto`, `alfredo`, `carbonara`, `minestrone`;
    - mediterranean: `ratatouille`, `falafel`, `hummus`, `shawarma`, `greek`, `tzatziki`, `tabbouleh`;
    - east_asian: `stir fry` (two words), `teriyaki`, `ramen`, `lo mein`, `fried rice`, `pad thai`, `kung pao`, `sushi`, `miso`, `bibimbap`;
    - indian: `curry`, `masala`, `tikka`, `dal`, `biryani`, `korma`, `saag`;
    - cajun: `jambalaya`, `gumbo`, `etouffee`, `cajun`, `creole`;
    - american: `burger`, `meatloaf`, `mac and cheese`, `pot pie`, `sloppy joe`, `chili`.
  - Else ingredient marks. A cuisine needs **two different marks**, and strictly more than any other cuisine:
    - mexican: `tortilla`, `salsa`, `cumin`, `cilantro`, `lime`, `jalapeno`, `black bean`, `taco seasoning`, `chipotle`;
    - italian: `parmesan`, `mozzarella`, `basil`, `oregano`, `marinara`, `pasta`, `spaghetti`, `penne`, `ricotta`;
    - east_asian: `soy sauce`, `ginger`, `sesame oil`, `rice vinegar`, `hoisin`, `miso`, `gochujang`, `fish sauce`;
    - indian: `garam masala`, `turmeric`, `curry powder`, `naan`, `cardamom`, `ghee`;
    - mediterranean: `feta`, `tahini`, `chickpea`, `olive`, `cucumber`, `pita`, `zaatar`, `sumac`.
  - Else null.

- [ ] **Step 1: Failing tests** (one `it.each` per function). The table must hold at least these rows:
  - `mainProtein`:
    - "Chicken tacos" → chicken; "Chicken sausage jambalaya" → chicken;
    - "Veggie burgers" with black beans → beans; "Falafel burgers" → chickpeas;
    - "Tuscan white bean soup" with `chicken broth` → beans; "Ratatouille with brie" → null;
    - "Fried rice" with 4 eggs → eggs, and with 1 egg → null; "Green bean casserole" → null;
    - a beef meal with `everyoneVegetarian: true` and kidney beans → beans;
    - "Pad thai" with `fish sauce` and tofu → tofu;
    - a plain name with no ingredients → null.
  - `cuisineOf`:
    - "Chicken tacos" → mexican; "Broccolini quinoa pilaf" → null;
    - a plain-named bowl with cumin + cilantro + lime → mexican, and with cumin only → null;
    - soy sauce + ginger with parmesan + basil (a tie) → null;
    - "Red kidney bean jambalaya" → cajun; "Tuscan white bean soup" → italian.
- [ ] **Step 2:** `npx vitest run tests/unit/variety.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Where a rule and the table disagree, the table wins.
- [ ] **Step 4:** run it. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/variety.ts tests/unit/variety.test.ts
git commit -m "feat: read a dinner's main protein and kind of cooking from its words" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 3: The scorer (pure) — review tier: **full**

**Files:**
- Create: `lib/domain/plan.ts`, `lib/fixtures/plan.ts`, `tests/unit/plan.test.ts`

**Interfaces:**
- Consumes: `mealFlags` (`flags.ts`); `Verdict`, `Dinner`, `latestAnswer`, `isRetired`, `lastHad`, `summarize` (`verdicts.ts`); `QuickReason` (`busy.ts`); `mainProtein`, `cuisineOf`, `Protein`, `Cuisine` (Task 2); `Meal`, `Person`; `Day`.
- Produces (all new):
  ```ts
  /** A dinner that could be drafted. lib/plan builds these: `quick` by phase (b)'s rule, `foods` already free of pantry basics. */
  export interface PlanCandidate {
    meal: Meal;                    // a new recipe's id is `new:${url}`
    regular: boolean;              // meals.is_regular
    quick: QuickReason | null;
    minutes: number | null;
    foods: string[];               // fresh foods (canonical, singular words joined), for "shares"
    isNew: boolean;
    loved: number;                 // lovedScore 0–5; 0 for saved meals
  }
  export interface Fixed { day: Day; meal: Meal | null /* null: a leftovers night */; foods: string[] }
  export type PointKey = 'all_liked' | 'most_liked' | 'favorite' | 'regular' | 'rested' | 'shares' | 'cost' | 'over_budget'
    | 'over_cushion' | 'wont_eat' | 'same_protein' | 'same_cuisine' | 'quick' | 'new';
  export interface Point {
    key: PointKey; points: number;
    foods?: string[]; day?: Day; people?: string[]; cents?: number;
    protein?: Protein; cuisine?: Cuisine; side?: 'before' | 'after'; quick?: QuickReason; lastHad?: string | null;
  }
  export const POINTS: {
    allLiked: 30; mostLiked: 20; favorite: 12; regular: 6; restedPerWeek: 1; restedMax: 8; restedNever: 4;
    share: 5; shareMax: 15; centsPerPoint: 300; overBudget: -10; overCushion: -40; wontEat: -8; wontEatMax: -16;
    sameProtein: -100; sameCuisine: -60; newBase: 10; costShortlist: 8; budgetTrades: 3; budgetStepCents: 100; restDays: 14;
  };
  export interface PlanInput {
    days: Day[];                   // the week in order
    open: Day[];                   // nights to fill: from today on, with no row in the slot
    fixed: Fixed[];                // planned and leftovers nights
    busy: Day[];
    pool: PlanCandidate[];         // saved meals
    fresh: PlanCandidate[];        // new recipes ready to place (isNew), best first; may be empty
    newCount: number;              // 0–3
    people: Person[];
    verdicts: Verdict[];
    dinners: Dinner[];             // dinner dates on record (leftovers nights already excluded by listDinnerDates)
    today: string;                 // YYYY-MM-DD
    budget: { targetCents: number; cushionCents: number };
    /** The week's list total with these dinners added to the fixed ones, and the foods on it with no price. */
    cost(extra: Meal[]): { cents: number; unpriced: ReadonlySet<string> };
    rejected: Partial<Record<Day, string[]>>;   // meal ids Try another has passed over, per night
    leftOpen: Day[];               // nights the person chose to leave open
  }
  export type OpenWhy = 'none_quick' | 'none_left' | 'chosen';
  export type Night =
    | { day: Day; kind: 'draft'; mealId: string; isNew: boolean; points: Point[]; addsCents: number | null; exhausted?: true }
    | { day: Day; kind: 'open'; why: OpenWhy };
  export function inRunning(c: PlanCandidate, input: PlanInput): boolean;
  export function scoreNight(c: PlanCandidate, day: Day, chosen: ReadonlyMap<Day, PlanCandidate>, input: PlanInput): Point[];
  export function total(points: Point[]): number;
  /** One entry per `open` day, in week order. Nights in `keep` that are still open, and whose meal is still in the running, stay as they are. */
  export function planWeek(input: PlanInput, keep?: Night[]): Night[];
  /** Places fresh candidates until `newCount` new-recipe nights exist; touches no other night. */
  export function placeNew(input: PlanInput, nights: Night[]): Night[];
  /** Re-picks `day` only, with its current meal added to `rejected[day]`. With nothing else left it keeps the current pick and sets `exhausted`. */
  export function tryAnother(input: PlanInput, nights: Night[], day: Day): Night[];
  ```
- `lib/fixtures/plan.ts` (new) exports seven `Meal`s plus `PLAN_FACTS: Record<string, { minutes: number | null; method: CookMethod | null }>`:
  - `falafel` (chickpeas, cucumber, pita);
  - `jambalaya` ("Chicken sausage jambalaya": chicken thighs, andouille sausage, bell pepper, celery; `vegSwap` kidney beans);
  - `pilaf` ("Broccolini quinoa pilaf", 25 min);
  - `soup` ("Tuscan white bean soup": white beans, kale, chicken broth, 40 min);
  - `ratatouille` ("Ratatouille with brie": eggplant, zucchini, bell pepper, celery, brie);
  - `chili` ("Slow cooker three-bean chili": slow cooker, 360 min);
  - `almondCurry` ("Almond curry", with almonds).

  Task 11 seeds the same seven meals.
- **Rules:**
  - **In the running** (`inRunning`). All must hold:
    - `mealFlags(meal, people)` has no `allergy` flag;
    - the meal has at least one ingredient;
    - it is not `isRetired(verdicts, id)`;
    - it is not on a `fixed` night;
    - a saved meal is `isFavorite`, or its `latestAnswer` has `liked * 2 >= tried`;
    - `regular` is true, or no dinner of it has a date `>= today − 14 days` (this week's future nights included).

    A new recipe needs only the first two.
  - **Busy night:** only candidates with `quick !== null`.
  - **Points.** Each point is present only when non-zero, except `wont_eat` (below):
    - Verdict: `all_liked` when `liked === tried`, else `most_liked` when `liked * 2 >= tried`. With no `latestAnswer`, `favorite` if `isFavorite`.
    - `regular`.
    - `rested`: whole weeks since `lastHad`, capped at `restedMax`; `restedNever` when never had; carries `lastHad`.
    - `shares`: `foods` in common with every fixed meal and every other chosen night, `share` each up to `shareMax`. `foods` holds up to 3 names, and `day` is the earliest night sharing.
    - `cost`: `−round(adds / centsPerPoint)` with `cents: adds`, where `adds = cost([...chosenMeals, meal]).cents − cost([...chosenMeals]).cents`. It is skipped (and `addsCents` is null) when any of the meal's own canonicals is in the `unpriced` of the first call.
    - `over_budget` when the total with it passes `targetCents` but not the cushion; `over_cushion` past `targetCents + cushionCents`. Never both.
    - `wont_eat`: one point per person with a `dislike` flag on this meal and no `personChanges` entry `{ personId, food: flag.food }`. It carries `people: [id]` and `foods: [flag.found[0]]`. The first two are −8 each; later ones are 0 but still present, so the words can name them.
    - `same_protein` / `same_cuisine` against the night before and the night after in `days`, with `side`. That night is a fixed night with a meal, or a chosen night. Never a leftovers night, and never across the week's ends.
    - `quick` (0 points, carries `quick`) on a busy night.
    - `new`: `newBase + round(loved * 2)` for a new recipe, in place of the verdict points.
  - **`planWeek`:**
    1. `leftOpen` nights → `{ kind: 'open', why: 'chosen' }`.
    2. `keep`: a kept draft night stays when its day is still in `open` and its meal is still in the running (and, on a busy night, quick). A kept `chosen` night stays as long as the day is in `leftOpen`.
    3. Fill the rest, busy nights first and then the others, each in week order. Take the in-running candidate not yet chosen, not in `rejected[day]`, with the highest `total`. Ties go by meal name, then id.
    4. With no candidate: `none_quick` on a busy night when some in-running candidate exists that is not quick; else `none_left`.
    5. `placeNew`, unless every night was kept.
    6. **Budget pass**, over nights not kept: while the week is past `targetCents + cushionCents`, at most `budgetTrades` times, swap the drafted night with the largest known `addsCents` for its best alternative whose adds is at least `budgetStepCents` lower. Stop when there is none.
    7. Recompute every drafted night's points against the final neighbours, so the words match the screen.
  - **`placeNew`:** for each unused fresh candidate, until the count of `isNew` nights reaches `newCount`: among drafted non-new nights where it is in the running (not busy, or busy and quick), take the one whose pick has the lowest `total` and replace it. A night takes at most one. A fresh candidate that fits no night is skipped.
  - **`tryAnother`:** re-pick only `day`, with the others fixed as chosen. No alternative → the current pick stays, with `exhausted: true`. A new-recipe night may re-pick an unused fresh candidate or a saved meal.
  - **Cost is asked sparingly.** Per night, rank candidates by every other point first, and call `cost` for the best `costShortlist` (8) only. The rest get no `cost`, `over_budget` or `over_cushion` point.
  - The module never reads the clock, never throws on empty inputs, and is deterministic.

- [ ] **Step 1: Write the failing tests.**

  Helpers:
  - `cand(meal, over?)` makes a `PlanCandidate`, with `quick`/`minutes` from `PLAN_FACTS` and `foods` = the non-pantry canonicals.
  - `input(over)` builds a `PlanInput`: `days` Sun–Sat, `today: '2026-11-29'`, `people: familyOfFive`, `budget { 20000, 2000 }`.
  - Its `cost` stub charges each meal `prices[meal.id] ?? 1000` cents on top of 15000, and reports `unpriced` from `over.unpriced ?? []`.

  Each case is its own `it`, with exact expected values. None may stay a comment or an `expect(true)`.
  ```ts
  it('fills every open night and never touches a fixed one', () => {
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed: [{ day: 'sun', meal: ratatouille, foods: [] }], pool: [cand(falafel), cand(pilaf), cand(soup)] }));
    expect(nights.map((n) => [n.day, n.kind])).toEqual([['mon', 'draft'], ['wed', 'draft']]);
  });
  it('never offers a dinner with an allergen, through its swap or a swapped-in food too', () => {
    const people = familyOfFive.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['tree nuts'] } : p));
    const swapNuts = { ...jambalaya, id: 'j2', vegSwap: { canonical: 'cashews', amountPerServing: 1, unit: 'oz', role: 'pantry' as const } };
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(almondCurry), cand(swapNuts)] }))).toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
  });
  ```
  Also, each written out the same way:
  - a dinner had 9 days ago is left out unless `regular`;
  - a regular still lands at most once a week;
  - retired (two answers mostly disliked) is left out;
  - everyone-liked beats an unanswered favorite, which beats a mixed one;
  - a busy night gets only something quick, and says `none_quick` when nothing is;
  - busy nights are filled first ("pilaf goes to Thursday, soup to Monday");
  - no same protein two nights running when there is another choice;
  - the same protein is still used when nothing else is left, and carries `same_protein` with `side: 'before'`;
  - a leftovers night beside it sets no protein rule;
  - shared fresh food scores, pantry basics don't (`shares.foods` is `['bell pepper', 'celery']` for jambalaya beside ratatouille);
  - won't-eat once per person, and none once a change is saved;
  - "charges what the dinner adds" (`addsCents` 1300, the `cost` point `{ key: 'cost', points: -4, cents: 1300 }`);
  - no amount when its own food is unpriced;
  - the budget trade picks the cheaper dinner, at most three times;
  - one new recipe on the weakest free night, never on a busy night unless quick; none when `newCount` is 0 or `fresh` is empty;
  - a new recipe with an allergen is never placed;
  - Try another changes only that night and never brings back a passed-over dinner;
  - Try another with nothing left keeps the pick and sets `exhausted`;
  - a night left open stays open;
  - `keep`: a kept night stays; a kept night whose day got planned drops out; a kept night whose meal gained an allergen is re-picked;
  - the same input gives the same output;
  - empty input gives `[]`, and an open night with an empty pool gives `none_left`.
- [ ] **Step 2:** `npx vitest run tests/unit/plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** run it. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/plan.ts lib/fixtures/plan.ts tests/unit/plan.test.ts
git commit -m "feat: pick dinners for the open nights with plain points" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 4: From the live week to the scorer, and what it costs — review tier: **full**

**Files:**
- Create: `lib/plan/inputs.ts`, `lib/plan/cost.ts`, `tests/unit/plan-inputs.test.ts`, `tests/unit/plan-cost.test.ts`

**Interfaces:**
- Consumes: Task 3; `buildList`, `ListInputs` (`lib/useWeekList.ts`); `listTotals`; `weekEntries`; `cookedNights`, `isLeftover`; `toMeal`, `toFacts`; `mealQuick`, `optionQuick`; `isBasic` (`lib/recipes/search/overlap.ts`); `words`; `lovedScore`; `dinnerDate`; `RecipeDraft`, `RecipeOption`, `WeekMeal`, `MealRow`, `Week`.
- Produces (all new):
  ```ts
  // inputs.ts
  export const FRESH_ROLES: ReadonlySet<Role>;   // produce, dairy, meat, fish, bakery, frozen, veg_protein
  export function openNights(o: { days: Day[]; weekStart: string; today: string; weekMeals: WeekMeal[]; slot: string }): Day[];
  export function fixedNights(weekMeals: WeekMeal[], meals: Map<string, MealRow>, slot: string): Fixed[];
  export function freshFoods(meal: Meal): string[];
  export function rowCandidate(row: MealRow): PlanCandidate;
  export function draftMeal(draft: RecipeDraft, id: string): Meal;
  export function newCandidate(option: RecipeOption, draft: RecipeDraft): PlanCandidate;
  export function planInput(o: {
    days: Day[]; weekStart: string; today: string; slot: string; weekMeals: WeekMeal[]; weekMealRows: Map<string, MealRow>;
    pool: MealRow[]; fresh: PlanCandidate[]; people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; busy: Day[];
    budget: { targetCents: number; cushionCents: number }; cost: PlanInput['cost'];
    newCount: number; rejected: PlanInput['rejected']; leftOpen: Day[];
  }): PlanInput;
  // cost.ts
  /** The list total with these dinners added (servings null), exactly as /list will show it after "Use this week". */
  export function weekCost(raw: ListInputs, extra: Meal[]): { cents: number; unpriced: Set<string> };
  /** The scorer's cost function, memoised by the sorted meal ids. `build` is a test seam. */
  export function costFn(raw: ListInputs, build?: typeof buildList): PlanInput['cost'];
  /** Fred Meyer foods of these dinners with no saved search for the chosen store; [] with no store; at most 120. */
  export function foodsToPrice(raw: ListInputs, meals: Meal[]): string[];
  ```
- **Rules:**
  - `openNights`: the days of `days` whose `dinnerDate(weekStart, d) >= today` and that have no row in `slot` (cooked or leftovers).
  - `fixedNights`: rows in `slot`, in week order. A cooked row gives `toMeal(row)` and its `freshFoods`. A leftovers row (`isLeftover`) gives `meal: null, foods: []`. A row whose meal did not load is left out.
  - `freshFoods`: `words(canonical).join(' ')` for lines with a role in `FRESH_ROLES` and not `isBasic`, each once, in order.
  - `rowCandidate`: `meal: toMeal(row)`, `regular: row.is_regular === true`, `quick: mealQuick(row)`, `minutes: toFacts(row).totalMinutes`, `foods: freshFoods`, `isNew: false`, `loved: 0`.
  - `draftMeal`: `{ id, name, baseServings, ingredients, vegSwap, everyoneVegetarian: false, isFavorite: false, personChanges: [] }`.
  - `newCandidate`: the id is `new:${option.url}`, `quick: optionQuick(option)`, `minutes: draft.totalMinutes`, `loved: lovedScore(option)`, `isNew: true`, `regular: false`.
  - `planInput` assembles `PlanInput` with these. `pool` gets `rowCandidate` for every row, minus any row whose id is on a fixed night (so nothing is double-counted).
  - `weekCost`:
    1. `buildList({ ...raw, entries: [...raw.entries, ...extra.map((meal) => ({ meal, servings: null }))] })`.
    2. `cents = listTotals(items).totalCents`.
    3. `unpriced` = canonicals of items with `!haveIt && estimateCents === null`.

    `raw.entries` comes from `weekEntries`, which already skips leftovers rows and keeps doubled servings. This function never looks at `leftover_of`.
  - `foodsToPrice`: with `raw.locationId` set, the canonicals of `fred_meyer` items in `buildList` with these meals added that come from these meals, are not `haveIt`, and have no `raw.matches` row for that location. Order of the list, at most 120.

- [ ] **Step 1: Failing tests.** Build `raw` in the style of `tests/unit/build-list.test.ts`, using `tacosRow`/`wm` from `tests/unit/leftover-fixtures.ts`.
  - `openNights`: a Sunday-start week on Wednesday → Wed–Sat without rows; a Monday-start week on Thursday → Thu–Sun; today after the week → `[]`; a leftovers row counts as taken; a row in another slot does not.
  - `fixedNights`: a leftovers row gives `meal: null`; a row with a missing meal is dropped.
  - `freshFoods(jambalaya)` keeps bell pepper and celery and drops olive oil and salt.
  - `rowCandidate`: `is_regular: true` → `regular: true`; `total_minutes: 25` → `quick: 'minutes'`; no facts → `quick: null`.
  - `planInput`: a doubled cooking row's meal is not in `pool`.
  - `weekCost(raw, []).cents` equals `listTotals(buildList(raw).items).totalCents`.
  - In product mode, adding a dinner that also needs the week's cilantro adds no second bunch (assert the difference in cents).
  - An unmatched food → it is in `unpriced`. A have-it food adds nothing.
  - A doubled night costs exactly what `/list` costs for it (the same `raw`).
  - `costFn` gives the same answer for the same meals in another order, and calls `build` once (counter seam).
  - `foodsToPrice` → `[]` with no store; only the unsearched foods with one.
- [ ] **Step 2:** `npx vitest run tests/unit/plan-inputs.test.ts tests/unit/plan-cost.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** run them. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/plan/inputs.ts lib/plan/cost.ts tests/unit/plan-inputs.test.ts tests/unit/plan-cost.test.ts
git commit -m "feat: turn the live week into the planner's input and cost it with the list's own math" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 5: Reading the pool, adding without replacing, Undo — review tier: **full**

**Files:**
- Create: `lib/db/queries/plan.ts`, `tests/helpers/sb-stub.ts`, `tests/unit/plan-queries.test.ts`
- Modify: `lib/db/queries/weeks.ts` (`export` on `bumpTimesPlanned`, nothing else), `tests/unit/weeks-queries.test.ts`. Move its local `stub` into `tests/helpers/sb-stub.ts`, unchanged, and import it; no assertion changes.

**Interfaces:**
- Consumes: `MealRow`, `Day`; `bumpTimesPlanned(sb, mealIds)` (now exported).
- Produces (new):
  ```ts
  /** Every saved meal that could be planned: favorites and any meal planned before. Named columns, never `steps`. Newest first, at most 500. */
  export async function listPlanMeals(sb: Sb, householdId: string): Promise<MealRow[]>;
  export interface AddResult { added: { id: string; day: Day; mealId: string }[]; skipped: Day[] }
  /** Inserts dinners on nights still empty. A night that already has a row is left exactly as it is and reported in `skipped`. */
  export async function addWeekMeals(sb: Sb, o: { householdId: string; weekId: string; slot: string; rows: { day: Day; mealId: string }[] }): Promise<AddResult>;
  /** Undo: deletes only rows still holding the meal that was added, at the usual amount. `kept` are the days it left alone. */
  export async function removeWeekMeals(sb: Sb, added: AddResult['added']): Promise<{ removed: Day[]; kept: Day[] }>;
  ```
- **Rules:**
  - `listPlanMeals`:
    - `.select(PLAN_COLUMNS)`: every `meals` column except `steps`, `is_regular` included;
    - `.eq('household_id', h)`, `.or('is_favorite.eq.true,times_planned.gt.0')`;
    - `.order('created_at', { ascending: false }).limit(500)`;
    - returns rows with `steps: null` filled in, so `toMeal`/`toFacts`/`mealQuick` callers need no change.
  - `addWeekMeals`:
    1. `upsert(rows.map(r => ({ household_id, week_id, day: r.day, slot, meal_id: r.mealId, servings_override: null, leftover_of: null })), { onConflict: 'week_id,day,slot', ignoreDuplicates: true }).select('id, day, meal_id')`.
    2. Rows that come back are `added`; days that don't are `skipped`.
    3. Then `bumpTimesPlanned(sb, added.map(a => a.mealId))`. With nothing added, no meals read.

    A repeat after a lost response adds nothing twice.
  - `removeWeekMeals`: for each row, `.delete().eq('id', id).eq('meal_id', mealId).is('servings_override', null).select('id')`. No row back → `kept`. "Changed since" therefore means another dinner put on that night, or a Cook double on it (its leftovers row would go with it, by cascade, so a doubled night is never touched). `times_planned` is not lowered (it is documented as approximate).

- [ ] **Step 1: Failing tests** (the recorder records `[table, verb, payload, filters]`):
  - `addWeekMeals` sends exactly the payload above, with `onConflict: 'week_id,day,slot'` and `ignoreDuplicates: true`.
  - With the stub answering 2 of 3 rows, `skipped` is the third day, and `times_planned` is bumped for the two only. With none back, no `meals` call is made.
  - `removeWeekMeals` filters on `id`, `meal_id` and `servings_override is null`. A row the stub answers empty is `kept`.
  - `listPlanMeals`' select string contains `is_regular` and not `steps`; it filters as above; its rows have `steps: null`.
  - `weeks-queries.test.ts` is unchanged except for the import.
- [ ] **Step 2–4:** fail, implement, pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/db/queries/plan.ts lib/db/queries/weeks.ts tests/helpers/sb-stub.ts tests/unit/plan-queries.test.ts tests/unit/weeks-queries.test.ts
git commit -m "feat: add drafted dinners without replacing planned ones, and undo them" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 6: New recipes — Spoonacular finds, the recipe's own page supplies — review tier: **full**

**Files:**
- Create: `lib/recipes/search/discover.ts`, `app/api/plan/new-recipes/route.ts`, `tests/unit/discover.test.ts`, `tests/unit/new-recipes-route.test.ts`
- Modify: `lib/recipes/search/spoonacular.ts`, `lib/recipes/search/fake.ts`, `lib/ai/schemas.ts`, `components/add-meal/api.ts`, `tests/unit/spoonacular.test.ts`

**Interfaces:**
- Consumes: `fetchRecipePage`, `extractRecipeJsonLd`, `ExtractedRecipe`, `siteForHost`, `clampOption`, `httpUrl`, `findFlags`, `listPeople`, `listMealsBySource`, `requireHousehold`, `takeGate`, `holdCents('search')`, `newMeter`, `recordSearchCalls`, `SourceLimitError`, `SearchMeter`, `fakeOn`, `Cuisine`/`CUISINES` (Task 2).
- Produces:
  ```ts
  // spoonacular.ts (new exports)
  /** A Spoonacular hit as the route holds it, in memory, for one request. */
  export interface Lead { title: string; image: string; url: string; ingredients: string[] }
  export const SPOON_CUISINES: Record<Cuisine, string>;
    // mexican 'Mexican', italian 'Italian', east_asian 'Chinese,Japanese,Korean,Thai,Vietnamese', indian 'Indian',
    // mediterranean 'Mediterranean,Greek,Middle Eastern', cajun 'Cajun', american 'American'
  export async function popularMains(opts: { cuisines: Cuisine[]; meter?: SearchMeter }): Promise<Lead[]>;
  // discover.ts (new)
  export async function readOwnPage(url: string): Promise<ExtractedRecipe | null>;
  export async function discoverNew(opts: { leads: Lead[]; people: Person[]; savedUrls: Set<string>; want: number;
    read?: (url: string) => Promise<ExtractedRecipe | null> }): Promise<RecipeOption[]>;
  // schemas.ts (new)
  export const NewRecipesBodySchema: z.ZodType<{ cuisines: Cuisine[] /* ≤ 3, from CUISINES */; want: 1 | 2 | 3 }>;
  // components/add-meal/api.ts (new)
  export const newRecipes: (cuisines: Cuisine[], want: 1 | 2 | 3) => Promise<{ options: RecipeOption[] }>;
  // route: POST /api/plan/new-recipes
  //   200 { options: RecipeOption[] } (source 'sites', may be empty) · 400 bad_request · 401 · 402 cap_reached
  //   429 slow_down | busy | source_limit · 502 search_failed
  ```
- **`popularMains`:**
  - Request: `GET https://api.spoonacular.com/recipes/complexSearch` with `type=main course`, `sort=popularity`, `number=20`, `addRecipeInformation=true`, `fillIngredients=true`, and `cuisine=` joined from `SPOON_CUISINES` only when `cuisines` is non-empty. The key goes in the `x-api-key` header, with a 6 s timeout and `cache: 'no-store'`, as `searchSpoonacular` does.
  - It never sends `excludeIngredients`, `intolerances` or `diet`.
  - It counts `meter.spoonacularCalls++` when sent. A 402 throws `SourceLimitError`; any other non-OK response throws.
  - Each `Lead` holds `title`, `image` (`bestPhotoUrl`), `url` (`sourceUrl` only; a lead with none, or a `spoonacular.com` one, is dropped) and `ingredients` (`extendedIngredients[].original`).
  - `RECIPE_SEARCH_FAKE=1` returns `fakeLeads()`.
- **`readOwnPage`:** `fetchRecipePage(url, { timeoutMs: 5000 })`, then `extractRecipeJsonLd(html, url)`. A thrown fetch → null. `RECIPE_SEARCH_FAKE=1` → `fakeOwnPage(url)`.
- **`discoverNew`:**
  1. Drop leads whose `url` (hash and trailing slash removed) is in `savedUrls`, or is not http(s).
  2. Drop leads where `findFlags(lead.ingredients, people)` has an `allergy` flag. These are Spoonacular's strings, held in memory only.
  3. In order, read pages two at a time, at most **4 reads** per call. Skip a page with no recipe or fewer than 3 ingredient strings.
  4. Run `findFlags` **again** on the page's own ingredient strings, and drop on any `allergy` flag.
  5. Build the option from the page through `clampOption`:
     - `source: 'sites'`, `url: lead.url`;
     - `site`: `siteForHost(host)?.name` or the host without `www.`;
     - `title: lead.title`, `image: lead.image` (or the page's image when the lead has none);
     - `ingredients`, `steps`, `totalMinutes`, `rating`, `ratingCount` and `servings` from the page;
     - `likes: null`, `structured: null`.
  6. Stop at `want + 1` options (one spare for Try another).
- **Route,** in order:
  1. `NewRecipesBodySchema.safeParse(await readJson(req))`; `requireHousehold()`; 400 when the body is bad.
  2. `takeGate(ctx, holdCents('search'))`.
  3. No `SPOONACULAR_API_KEY` and not faked → 200 `{ options: [] }`.
  4. `listPeople`; `savedUrls` from `listMealsBySource` (every saved meal with a link, favorite or not); `popularMains({ cuisines, meter })`; `discoverNew`.
  5. `finally`: `recordSearchCalls(sb, household.id, meter)`. `SourceLimitError` → 429 `{ error: 'source_limit' }`; anything else → 502 `{ error: 'search_failed' }`.

  Logs carry only `e.message`, never titles, ingredients or people.
- **Fake** (`lib/recipes/search/fake.ts`):
  - `fakeLeads()`: three leads. 'Lemon orzo with peas' (budgetbytes.com); 'Almond crusted cod' (simplyrecipes.com, with `'1 cup sliced almonds'` in its strings); 'Sheet pan gnocchi' (pinchofyum.com).
  - `fakeOwnPage(url)`: their pages, with 4 or more ingredient strings and a rating. Orzo is 25 min with ★ 4.8 from 2,140 ratings. The cod page also lists almonds.
  - Existing fixtures and their order are unchanged.
- **Client:** `newRecipes` uses the file's private `post`, so 402/429 map to the existing `Failure` kinds.

- [ ] **Step 1: Failing tests.**
  - `discover`:
    - a saved URL is dropped; a lead with an allergen in its strings is dropped with no page read (the reader is a spy);
    - an allergen only on the page is dropped after the read; a page with no recipe is skipped and the next is read;
    - never more than 4 reads; at most `want + 1` results;
    - `structured` is null, `source` is `'sites'` and `likes` is null;
    - a string only Spoonacular had is absent from `JSON.stringify(result)`.
  - `spoonacular`: the URL has `sort=popularity`, `type=main course` and `number=20`; `cuisine` only when given (`east_asian` expands to five names); no `excludeIngredients`/`intolerances`/`diet`; a 402 → `SourceLimitError`; the meter counts one; leads drop `spoonacular.com` links.
  - Route (mock as `tests/unit/draft-route.test.ts` does):
    - 401 without a user; a bad body → 400 and `aiGate` not called;
    - `cap` → 402 and Spoonacular not called; `slow` → 429 `slow_down`;
    - `SourceLimitError` → 429 `source_limit`; a thrown search → 502;
    - `recordSearchCalls` is called in every path that reached Spoonacular;
    - no key → 200 `{ options: [] }`; the happy path returns the options.
- [ ] **Step 2–4:** fail, implement, pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/recipes/search/discover.ts lib/recipes/search/spoonacular.ts lib/recipes/search/fake.ts lib/ai/schemas.ts app/api/plan/new-recipes/route.ts components/add-meal/api.ts tests/unit/discover.test.ts tests/unit/new-recipes-route.test.ts tests/unit/spoonacular.test.ts
git commit -m "feat: find a new recipe through Spoonacular and read it from its own page" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: The words (pure) — review tier: **batched** (with Task 2)

**Files:**
- Create: `lib/domain/plan-words.ts`, `tests/unit/plan-words.test.ts`
- Modify: `lib/domain/method.ts` (`export` on `popularity`, nothing else), `tests/unit/allergy-wording.test.ts` (add `lib/domain/plan-words.ts` to `strict`; Task 8 adds `components/plan`, which does not exist yet)

**Interfaces:**
- Consumes: `Point`, `Night`, `OpenWhy` (Task 3); `verdictWords`, `Verdict`; `personLabel`; `dayName`; `formatMinutes`; `formatDollars`; `PROTEIN_LABEL`, `CUISINE_LABEL`; `QuickReason`.
- Produces (all new):
  ```ts
  export interface WordsCtx { day: Day; people: Person[]; verdict: Verdict | null; lastHad: string | null; minutes: number | null;
    loved: string | null /* popularity(facts) of a new recipe */; drafted: number; priciest: boolean }
  export function reasonLine(points: Point[], ctx: WordsCtx): string;
  export function whyLists(points: Point[], ctx: WordsCtx): { forIt: string[]; against: string[] };
  export function openWhy(why: OpenWhy): string;
  export function exhaustedLine(day: Day): string;
  export function addsLine(cents: number | null): string;
  export function entryLine(open: number): string;
  export function meterNote(o: { drafted: number; exact: boolean; pricing: boolean; unpriced: number }): string[];
  export function useLine(drafted: number): string;
  export function addedLine(r: { added: Day[]; skipped: Day[]; dropped: Day[] }): { strong: string; rest: string | null };
  export function undoneLine(kept: Day[]): string | null;
  export const PLAN_COPY: { draftSub; restored; startOver; newRecipes; noNew; finding; nothingHead; nothingBody; findDinner;
    offlineUse; saveFailed; nothingToAdd; undoFailed; busyNight; draftTag; alreadyPlanned; nothingToBuy; leftOpen; swapTail };
  ```
- **Copy (pinned by tests):**
  - **`reasonLine`** keeps the first two parts that apply, in this order, joined with " · ":
    1. New: "New to you", then `loved` when there is one (the two count as the two parts).
    2. Quick on a busy night: "25 min, for a busy night", "Slow cooker, for a busy night", "Made ahead, for a busy night", or "No cooking, for a busy night".
    3. Regular: "A regular".
    4. Verdict: `verdictWords` without its " · N didn’t try" tail.
    5. Shares: "Uses Sunday’s peppers and celery", or for one food "Uses Sunday’s cilantro".
    6. Rested: "Not had since Nov 8", or "Not made yet" when never had.
    7. Favorite: "A favorite".

    It is never empty; the fallback is "A favorite".
  - **`whyLists.forIt`:**
    - "A regular in your house";
    - "{verdict words} · last had Nov 11";
    - "A favorite nobody has answered about yet";
    - "Uses the {a} and {b} you’re buying for {Sunday}";
    - "Quick enough for a busy night: {25 min | slow cooker | made ahead | no cooking}";
    - "New to you · {loved}";
    - "Not had since Nov 8".
  - **`whyLists.against`:**
    - "Adds about $19", plus ", the most of the four" when `priciest` and `drafted >= 2` (two to seven in words);
    - "Takes the week past your budget" / "Takes the week past your wiggle room";
    - "{Daughter (4)} won’t eat the {sausage}, and no swap is saved", one line per person;
    - "Chicken again, like the night before" / "… the night after";
    - "Mexican again, like the night before".
  - `openWhy`: "Nothing quick enough in your favorites." / "Nothing else fits without repeating." / "You left this night open." `exhaustedLine('thu')` → "That’s everything that fits Thursday."
  - `addsLine`: "Adds about $13" (rounded to the dollar), "Not priced yet" for null.
  - `entryLine`: "Fills the 4 open nights. Nothing is saved until you say so." / "Fills the 1 open night. Nothing is saved until you say so."
  - **`meterNote`:**
    - Product mode: "With these 4 dinners. Fred Meyer prices today, whole packages." ("With this 1 dinner. …").
    - No store: "With these 4 dinners." (`BudgetSentence` adds its own "Estimated total…" caveat).
    - Nothing drafted: no "With" line.
    - While pricing: "Getting Fred Meyer prices…" in place of the unpriced line.
    - Otherwise, with unpriced: "3 foods aren’t priced yet, so this is a little low." / "1 food isn’t priced yet, so this is a little low."
  - `useLine`: "Adds 4 dinners. You can change any of them after." / "Adds 1 dinner. You can change it after." / 0 → "Nothing to add yet."
  - **`addedLine`:**
    - strong: "Added 4 dinners." / "Added 1 dinner." With nothing added: "Nothing was added."
    - rest: "Wednesday already had one, so we left it." or "Wednesday and Friday already had one, so we left them.", then " {Thursday} was left open." / " {Thursday and Friday} were left open." for `dropped`.
    - With nothing added and nothing dropped, rest is "Every night already had a dinner."
  - `undoneLine`: null; "Wednesday changed since, so we left it."; "Wednesday and Friday changed since, so we left them."
  - **`PLAN_COPY`:**
    - `draftSub`: "A draft. Nothing is saved until you tap Use this week."
    - `restored`: "Picked earlier today."; `startOver`: "Start over"; `newRecipes`: "New recipes"
    - `noNew`: "No new recipe this time. These are all from your own list."; `finding`: "Finding something new…"
    - `nothingHead`: "Nothing to plan from yet."; `nothingBody`: "Plan my week picks from your favorites. Add a few dinners you like and it will have something to work with."; `findDinner`: "Find a dinner"
    - `offlineUse`: "You’re offline. Your draft will keep until you’re back."; `saveFailed`: "That didn’t save. Try again."; `nothingToAdd`: "Nothing to add yet."; `undoFailed`: "We couldn’t undo that. Try again."
    - `busyNight`: "Busy night"; `draftTag`: "Draft"; `alreadyPlanned`: "Already planned"; `nothingToBuy`: "nothing to buy"; `leftOpen`: "Left open"
    - `swapTail`: " It goes on the list too."

- [ ] **Step 1: Failing tests:** one `it.each` per function, covering every string above, including: two parts at most; no "didn’t try" tail; the singulars; `priciest` wording only with two or more drafted; a third won't-eat person still named. Then one loop over every output the table produced, asserting none matches `/\bsafe\b|nut-free|allergen|free of/i`.
- [ ] **Step 2–4:** fail, implement, pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/plan-words.ts lib/domain/method.ts tests/unit/plan-words.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: say in a few words why each dinner was picked" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: The draft screen — review tier: **batched** (with Task 10)

**Files:**
- Create: `app/(app)/week/plan/page.tsx`, `components/plan/usePlanDraft.ts`, `components/plan/PlanScreen.tsx`, `components/plan/PlanNight.tsx`, `components/plan/NewRecipesControl.tsx`, `lib/plan/draft-store.ts`, `tests/unit/plan-draft-store.test.ts`
- Modify: `lib/useWeekList.ts` (add `raw` to the returned object, nothing else), `components/BottomNav.tsx` (return null for `/week/plan` too), `lib/signout.ts` (`OWN_KEYS` gains `/^plan:/` and `/^basket:plan-/`), `tests/unit/signout.test.ts` (one case), `e2e/screens/later.ts` (one screen), `tests/unit/allergy-wording.test.ts` (`...sourceFiles('components/plan')` joins `strict`)

**Interfaces:**
- Consumes: Tasks 3–7; `useWeekData`, `useWeekList` (`raw`), `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `mealPhotoSrcs`, `requestMatches`, `draftFromOption` (client), `newRecipes`, `cuisineOf`, `busyDays`, `useOffline`, `loadDraft`/`saveDraft`/`clearDraft`, `BudgetSentence`, `Segmented`, `Photo`, `ScreenHeader`, `EmptyState`-style layout, `SkeletonLines`, `Loading`, `ErrorBanner`, `dayNote`, `leftoverRowNote`, `cookNightOf`.
- Produces:
  ```ts
  // lib/plan/draft-store.ts (new)
  export interface StoredDraft { v: 1; weekStart: string; madeOn: string; newCount: number; nights: Night[];
    rejected: PlanInput['rejected']; leftOpen: Day[]; fresh: { option: RecipeOption; draft: RecipeDraft }[];
    savedByUrl: Record<string, string> /* new recipe url → saved meal id, filled by Task 9 */ }
  export const draftKey: (householdId: string, weekStart: string) => string;   // `plan:${householdId}:${weekStart}`
  export function parseStored(v: unknown, weekStart: string, today: string): StoredDraft | null;  // zod; null unless v 1, same week, madeOn today
  export const NEW_COUNT_KEY = 'basket:plan-new-count';                         // '0'…'3', default 1
  export function readNewCount(storage?: Storage | null): 0 | 1 | 2 | 3;
  export function writeNewCount(n: 0 | 1 | 2 | 3, storage?: Storage | null): void;
  // components/plan/usePlanDraft.ts (new)
  export interface PlanMeal { meal: Meal; row: MealRow | null; option: RecipeOption | null; photo: string | null;
    facts: MealFacts; sourceUrl: string | null }
  export function usePlanDraft(household: Household): {
    state: 'loading' | 'ready' | 'empty' | 'error';
    days: Day[]; busy: Day[]; slot: string; fixed: Fixed[]; nights: Night[]; weekMeals: WeekMeal[];
    meals: ReadonlyMap<string, PlanMeal>; people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; today: string;
    cost: { cents: number; unpriced: number; pricing: boolean; exact: boolean };
    newCount: 0 | 1 | 2 | 3; newState: 'off' | 'finding' | 'placed' | 'none'; findingDay: Day | null;
    restored: boolean; offline: boolean;
    tryAnother(day: Day): void; leaveOpen(day: Day): void; setNewCount(n: 0 | 1 | 2 | 3): void; startOver(): void; reload(): void;
  };
  ```
- **Hook behaviour:**
  - **Load.**
    - Data: `useWeekData(household)` (week, rows, the week's meals, people, busy lists); `useWeekList(household, data?.week.id ?? null).raw`; once per mount, `listPlanMeals`, `listVerdicts(sb, h)`, `listDinnerDates(sb, h, { slot })`, and `mealPhotoSrcs` for the pool.
    - Values: `slot = household.slots[0] ?? 'dinner'`; `busy = busyDays(data.busy.every, data.busy.thisWeek)`; `today = todayIn(household.time_zone)`.
    - Build `planInput(...)` with `costFn(raw)` and `budget { household.budget_cents, household.cushion_cents }`.
    - State: `empty` when the pool has no favorite and no liked meal; `error` when the week or the pool fails to load (offline included).
  - **Restore.** Read `loadDraft(draftKey(...))` through `parseStored`. If valid: `nights = planWeek(input, stored.nights)` (kept nights still open and in the running stay; the rest are re-picked), `restored = true`. Else `planWeek(input)`. **Start over** clears the stored draft, `rejected` and `leftOpen`, then re-plans.
  - **Realtime.** When `useWeekData` reloads (the other phone filled or emptied a night, or a person changed), re-run `planWeek(input, nights)`. Nights no longer open drop out; nothing kept is reshuffled.
  - **Save.** `saveDraft(draftKey, stored)` after every change. That is this phone's `localStorage` only.
  - **Prices** (product mode only):
    - After the first pick and after each change, `foodsToPrice(raw, draftedMeals)` → `requestMatches` in chunks of 60, at most 2 chunks per draft session.
    - Merge the returned rows into the `raw` the hook holds: a newer `fetchedAt` wins, by `locationId|canonical`.
    - When prices land, re-run `planWeek(input, nights)` with every night kept, so only amounts and points change, **never the picks**.
    - `cost.pricing` is true while a request is out. A `limited` or failed answer stops asking for this session.
    - With no store, no request is made and the meter uses saved estimates.
  - **New recipes**, when `newCount > 0`, online, and the pool is not empty:
    1. Once per session (and once more only when `newCount` is raised, at most once a minute), call `newRecipes(top 3 cuisines of the pool by cuisineOf count, newCount)`.
    2. For options in order, until `newCount` are placed: `draftFromOption(option)` (the existing gated AI call; never for the spare), then `newCandidate(option, draft)`, then `placeNew`.
    3. `newState` is `finding` while in flight. `findingDay` is the night `placeNew` would take: the lowest-total non-busy draft night, which shows the "finding" row.
    4. Any failure (402, 429, empty, offline, every option drafted with an allergen) → `none`. Restored `fresh` entries are reused without calling again.
  - **`setNewCount`:** `writeNewCount`. Lowering it turns surplus new-recipe nights back into saved picks (`planWeek(input with fewer fresh, keep minus those nights)`). 0 means `off`, and the route is never called.
  - `tryAnother(day)` → `tryAnother(input, nights, day)` and stores `rejected`. `leaveOpen(day)` adds it to `leftOpen` and re-plans with keep.
  - `offline` is `useOffline()`. A draft already on screen stays when the phone goes offline. Opened offline, the week cannot load: `error`.
- **Screen** (artboards 02, 03, 05, 08; colours by the token table):
  - **Page.** `app/(app)/week/plan/page.tsx`, a server component like `/week/add`: `metadata = { title: "Plan my week" }`; `getMyHouseholdOnce()`; `redirect('/onboarding')` without one; renders `<PlanScreen household />`.
  - **Header.** `ScreenHeader title="Plan my week" back={{ href: "/week", label: "Close", icon: "close" }}`. Below it: `PLAN_COPY.draftSub` (`text-small text-ink-soft`). When `restored`: "Picked earlier today." and a ghost **Start over**.
  - **Meter card** (`rounded-md bg-surface p-3`): `<BudgetSentence totalCents={cost.cents} targetCents={budget} cushionCents={cushion} exact={cost.exact} totalTestId="plan-total" />`, then the `meterNote` lines in `text-small text-ink-soft`.
  - **New recipes row** (`NewRecipesControl`): "New recipes" label and `<Segmented label="New recipes" options={None,1,2,3} …/>`. While `newState === 'none'`, `PLAN_COPY.noNew` sits under it.
  - **The seven days.** An `ol` in `days` order of `PlanNight` (`li`, `data-testid="plan-night-{day}"`, `gap-2`). Each kind:
    - **draft** (`bg-surface rounded-md p-3`):
      - Top row: the day (`text-label bk-caps text-ink-soft`), "Busy night" beside it on a busy night, and the "Draft" tag on the right.
      - A full-width `button`, `aria-label="{Day}: {name}. Why this dinner"`, holding a `Photo crop="thumb" className="w-14 shrink-0 rounded-sm"`, the name (`line-clamp-2 break-words text-small font-semibold`), `reasonLine` (`text-label font-semibold text-ink`), and the note `[dayNote(meal, people, null, sourceUrl), minutes].join(" · ")` (`text-label text-ink-soft`).
      - Foot: `Button variant="ghost"` "Try another" with `Shuffle` (`shrink-0`), and `addsLine` (`bk-price text-small text-ink-soft`). The amount is hidden while `pricing` and null.
      - `exhausted`: Try another is `aria-disabled`, and `exhaustedLine` plus a `quietLink` **Search** sits under it.
    - **fixed** (`bg-sunk rounded-md`): day, thumb, name, "Already planned · {dayNote with the row's servings_override and double}".
    - **leftovers** (`bg-sunk`): "Leftovers", and "`leftoverRowNote(meal.name, cookDay)` · nothing to buy".
    - **open** (dashed, as `OpenDay`): "Left open · {openWhy}", and a `quietLink` **Search** to `/week/add?day={day}&slot={slot}`.
    - **finding**: a `bg-sunk` 56 px square, `PLAN_COPY.finding` and `SkeletonLines lines={1}`.
  - **Loading.** Seven `SkeletonLines` rows and `<Loading label="Working out your week" />`.
  - **Empty.** `nothingHead` (`text-heading`), `nothingBody`, and a ghost `ButtonLink` **Find a dinner** to `/week/add?day={first open night}&slot={slot}`. With no open night, it goes to `/week`.
  - **Error.** `ErrorBanner message="Couldn’t load this week." actionLabel="Try again"`.
  - The bottom bar and the Why sheet are Task 9.
- **`e2e/screens/later.ts`:** add `{ name: "plan-week", path: "/week/plan", setup: (page) => expect(page.getByTestId("plan-night-sun").or(page.getByText("Nothing to plan from yet."))).toBeVisible() }`. The layout audit then checks it in both looks, at three widths, with insets, and proof shots pick it up.

- [ ] **Step 1: Failing tests:**
  - `draft-store`: a draft from yesterday, another week, `v: 2`, or a broken shape → null; a good one round-trips; `draftKey` shape; `readNewCount` defaults to 1 and ignores junk; `writeNewCount` stores `'2'`.
  - `signout`: a `plan:h1:2026-11-29` key and `basket:plan-new-count` are removed.
- [ ] **Step 2–3:** implement the store, then the hook, then the components. Run `npx vitest run tests/unit/plan-draft-store.test.ts tests/unit/signout.test.ts tests/unit/design-guard.test.ts tests/unit/allergy-wording.test.ts`. Expected: PASS.
- [ ] **Step 4:** the four checks. (Screen behaviour is driven in Task 11.)
- [ ] **Step 5: Commit**

```bash
git add "app/(app)/week/plan/page.tsx" components/plan lib/plan/draft-store.ts lib/useWeekList.ts components/BottomNav.tsx lib/signout.ts e2e/screens/later.ts tests/unit
git commit -m "feat: the Plan my week draft screen" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 9: Why this dinner, and Use this week — review tier: **full**

**Files:**
- Create: `components/plan/WhySheet.tsx`, `lib/plan/use.ts`, `lib/plan/added.ts`, `tests/unit/plan-use.test.ts`, `tests/unit/plan-added.test.ts`
- Modify: `components/plan/usePlanDraft.ts`, `components/plan/PlanScreen.tsx`, `components/plan/PlanNight.tsx`

**Interfaces:**
- Consumes: `addWeekMeals`, `AddResult` (Task 5); `listPeople`; `mealFlags`; `saveMeal`; `whyLists`, `addedLine`, `useLine`, `PLAN_COPY` (Task 7); `swapPeople`, `joinNames`; `factsLine`; `Sheet`; `markSettle`'s storage pattern.
- Produces (all new):
  ```ts
  // lib/plan/use.ts — named add…, not use…, so the hooks lint rule never mistakes it for a hook
  export interface AddDraftResult extends AddResult { dropped: Day[] }
  export async function addDraftToWeek(sb: Sb, o: { householdId: string; weekId: string; slot: string; nights: Night[];
    meals: ReadonlyMap<string, Meal>; fresh: ReadonlyMap<string, RecipeDraft> /* by new:url id */;
    savedByUrl: Record<string, string> /* mutated: url → saved id */ }): Promise<AddDraftResult>;
  // lib/plan/added.ts
  export const ADDED_KEY = 'basket:plan-added';
  export interface AddedNote { added: AddResult['added']; skipped: Day[]; dropped: Day[]; at: number }
  export function markAdded(n: Omit<AddedNote, 'at'>, storage?: Storage | null, now?: number): void;  // sessionStorage
  export function takeAdded(storage?: Storage | null, now?: number): AddedNote | null;            // under 10 s old; always clears
  // usePlanDraft gains
  use(): Promise<void>; saving: boolean; saveError: boolean;
  // WhySheet
  export function WhySheet(props: { day: Day; night: Extract<Night, { kind: 'draft' }>; meal: PlanMeal; people: Person[];
    ctx: WordsCtx; onTryAnother: () => void; onLeaveOpen: () => void; onClose: () => void }): JSX.Element;
  ```
- **`addDraftToWeek`,** in order:
  1. `listPeople(sb, householdId)` fresh. Every drafted meal with a `mealFlags` allergy flag now is left out, and its day goes to `dropped`.
  2. For each new-recipe night: reuse `savedByUrl[url]` if present. Else `saveMeal(sb, householdId, { ...draft, isFavorite: false })` (it saves the photo link and credit from `draft.photo`) and record the id in `savedByUrl`. A failed save drops that night (into `dropped`).
  3. `addWeekMeals` **once** with every remaining night. Its error propagates.
- **Hook `use()`:**
  - Disabled while `saving`, offline, or with no draft night.
  - On success: `clearDraft(draftKey)`, `markAdded(result)`, `router.replace('/week')`.
  - On error: `saveError = true`. The draft is kept, and so is `savedByUrl` (it is written into the stored draft), so a retry never saves a second copy.
  - New meals saved before the error stay saved. That is harmless: they are not favorites.
- **Bottom bar** (artboards 02, 08), `barBottom`:
  - `Button variant="main" busy={saving} busyLabel="Adding…"` with the text "Use this week", plus `disabled:opacity-45`.
  - Under it, `useLine(drafted)` (`text-small text-ink-soft`, centred).
  - Offline: disabled, with `PLAN_COPY.offlineUse` in place of the use line.
  - `saveError`: `<ErrorBanner message={PLAN_COPY.saveFailed} />` above the button.
- **Why sheet** (artboard 04), opened by a draft night's top button:
  - `Sheet label="Why this dinner" title="Why this dinner"`; then "{Wednesday} · draft".
  - The thumb, the name, and `factsLine(meal.facts, site)`.
  - "For it" (`text-label bk-caps text-ink-soft`) with a `Check` per line; "Against it" with a `Minus` per line. An empty list hides its heading.
  - When `swapPeople(meal, people).length > 0 && meal.vegSwap`: a `bg-sunk rounded-md p-3` box, "**{joinNames}: {swap} instead.**" + `PLAN_COPY.swapTail`.
  - Ghost **Try another** and **Leave this night open** (both close the sheet).
  - When there is a `sourceUrl`: `quietLink` "Open the full recipe" with `target="_blank" rel="noopener noreferrer"`.

- [ ] **Step 1: Failing tests:**
  - `addDraftToWeek` (stand-in client from `tests/helpers/sb-stub.ts`, with `listPeople`/`saveMeal` mocked):
    - a person gains a tree-nut allergy between draft and tap → that night is not written and is in `dropped`;
    - a new-recipe save failure → the others are still added;
    - a second call with the same `savedByUrl` makes no `saveMeal` call;
    - `addWeekMeals` is called once;
    - `saveMeal` gets `isFavorite: false`.
  - `added`: round-trip; older than 10 s → null; always clears; no storage → no throw.
- [ ] **Step 2–4:** fail, implement, pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/plan lib/plan/use.ts lib/plan/added.ts tests/unit/plan-use.test.ts tests/unit/plan-added.test.ts
git commit -m "feat: why this dinner, and Use this week without replacing anything" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 10: On This week — the button, the "Added" line with Undo, "A regular" — review tier: **batched** (with Task 8)

**Files:**
- Create: `components/plan/PlanEntry.tsx`, `components/plan/AddedLine.tsx`, `tests/unit/added-line.test.tsx`, `tests/unit/meal-sheet-regular.test.tsx`
- Modify: `components/WeekScreen.tsx`, `components/MealSheet.tsx`

**Interfaces:**
- Consumes: `openNights` (Task 4); `entryLine`, `addedLine`, `undoneLine`, `PLAN_COPY` (Task 7); `takeAdded` (Task 9); `removeWeekMeals` (Task 5); `updateMeal`; `Switch`.
- Produces (new):
  ```ts
  export function PlanEntry(props: { open: number }): JSX.Element;      // the parent renders it only when open > 0
  export function AddedLine(props: { sb: Sb; note: AddedNote; onUndone: (kept: Day[]) => void; onChanged: () => Promise<void> }): JSX.Element;
  ```
- **`WeekScreen`:**
  - **PlanEntry.** Inside `section[aria-label="Dinners"]`, above the pinboard grid. It renders when `data` is loaded and `openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot }).length > 0`.
    - `ButtonLink variant="ghost" href="/week/plan" className="w-full"` with `CalendarPlus` and "Plan my week", `data-testid="plan-week"`.
    - Then `entryLine(n)` (`text-small text-ink-soft`, centred).
    - "Build shopping list" stays the one main action.
  - **AddedLine.** On mount, `takeAdded()` → state. It is rendered **inside the existing `role="status"` `week-status` region** (above the verdict card), so it is announced.
    - A `bg-sunk rounded-md` row: strong (`font-bold`) + rest, and a ghost **Undo** (44 px), `data-testid="plan-added"`.
    - It leaves after 60 s (`setTimeout`, cleared on unmount) or after Undo.
    - **Undo** → `removeWeekMeals(sb, note.added)`, then `reload()`. Kept days → `setNotice(undoneLine(kept))` through the week's existing notice. A failure keeps the line with `PLAN_COPY.undoFailed` in it.
- **`MealSheet`:** the "A regular" row sits directly after the "Open the full recipe" link and before Ingredients (artboard 07's order).
  - `<div className="flex items-center justify-between gap-3" data-testid="regular-row">`: "A regular" (`text-small font-semibold`) over "Fine to plan every week." (`text-small text-ink-soft`, `id` for `describedBy`), and `<Switch checked={regular} label="A regular" describedBy=… onChange=…>`.
  - A tap flips the local state at once, then `run(() => updateMeal(sb, meal.id, { is_regular: on }).then(() => undefined), "That didn’t save. Try again.")`. On failure the switch snaps back to `meal.is_regular`.
  - The leftovers sheet (`LeftoverSheet`) does not get the row.

- [ ] **Step 1: Failing tests** (jsdom, in the style of `tests/unit/meal-sheet-allergy-swap.test.tsx`):
  - `added-line.test.tsx`:
    - renders "Added 3 dinners." and "Wednesday already had one, so we left it.";
    - Undo calls `removeWeekMeals` with the added rows, then `onChanged`;
    - kept days reach `onUndone`; a rejected removal shows "We couldn’t undo that. Try again.";
    - gone after 60 s (fake timers).
  - `meal-sheet-regular.test.tsx`:
    - the switch is named "A regular" and reflects `is_regular`;
    - tapping calls `updateMeal(…, { is_regular: true })`;
    - a rejection snaps it back and shows "That didn’t save. Try again.".
- [ ] **Step 2–4:** fail, implement, pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/plan/PlanEntry.tsx components/plan/AddedLine.tsx components/WeekScreen.tsx components/MealSheet.tsx tests/unit/added-line.test.tsx tests/unit/meal-sheet-regular.test.tsx
git commit -m "feat: Plan my week on This week, the Added line with Undo, and A regular" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 11: End to end — review tier: **full**

**Files:**
- Create: `e2e/plan-week.spec.ts`
- Modify: `e2e/helpers/db.ts`:
  ```ts
  /** Saves these meals as favorites for the test user's household (the user's own session), with facts. Returns ids by name. */
  export async function seedFavorites(email: string, meals: { meal: Meal; minutes?: number | null; method?: CookMethod | null; regular?: boolean }[]): Promise<Record<string, string>>;
  ```
  It seeds from `lib/fixtures/plan.ts` (`PLAN_FACTS` gives the minutes and method).

**Header:**
- `test.use({ serviceWorkers: "block" })`.
- `beforeEach`: `routeFoodImages(page)`, then `pinToday(page, "sun")`, so every night of the week is from today on and tonight is Sunday.
- Each test makes its own household with `createHousehold`.
- Count week rows through `clientFor(email)`.

**Tests:**
1. **Draft and use.**
   - Seed all seven fixtures as favorites; `FAMILY` has no allergies, so almond curry is fine here. That gives six candidates for six nights.
   - Set New recipes to None before load: `page.addInitScript` writes `basket:plan-new-count` = `'0'`.
   - `addFavoriteToDay(page, { day: "sun", name: "Ratatouille with brie" })`.
   - On `/week`, `plan-week` reads "Fills the 6 open nights. Nothing is saved until you say so."
   - Tap it. Expect "Plan my week", `plan-total`, a "Draft" row for Mon–Sat, and "Already planned" on Sunday.
   - The `week_meals` count is still 1 after opening, after **Try another** on Monday (its name changes; Tuesday's does not), after closing with ×, and after reopening ("Picked earlier today." shows, with the same nights).
   - **Use this week** → `/week`. `plan-added` reads "Added 6 dinners."; six tiles are filled; Sunday is still the ratatouille.
2. **Undo.** Continue: **Undo** → the six go and Sunday stays.
3. **Two phones.** Two runs:
   - **Live.** The owner opens the draft. The partner (`joinAsPartner`) runs `addFavoriteToDay(partner, { day: "wed", name: "Tuscan white bean soup" })`. Within 5 s, the owner's Wednesday reads "Already planned".
   - **Stale.** Hold the owner's realtime with `page.routeWebSocket(/\/realtime\/v1\/websocket/, …)`, the `hold` pattern in `e2e/leftovers.spec.ts`, so the owner's draft still offers Wednesday. The partner fills Wednesday. The owner taps **Use this week** → `plan-added` reads "Wednesday already had one, so we left it." Wednesday's tile is the partner's soup, and there are 7 week rows.
4. **Allergy.**
   - `createHousehold(page, "owner", FAMILY with Daughter 4 allergies ["tree nuts"])`; seed falafel, pilaf and almondCurry.
   - The draft never contains "Almond curry", and no text on the screen matches `/safe|allergen|nut-free|free of/i`.
5. **New recipe.**
   - With New recipes on 1 (the default), one row reads "New to you" within 10 s, and "Almond crusted cod" never shows.
   - Choose **None** → no row reads "New to you".
   - With None set before opening, no request goes to `/api/plan/new-recipes` (`page.on("request")`).
6. **Busy night.** Mark Thursday busy through the database (`setBusyChoice`, as `busy-nights.spec.ts` does). The draft's Thursday reads "Busy night" and is pilaf or chili, with "for a busy night".
7. **Leftovers.** Cook Sunday's ratatouille double to Tuesday through the database (`cookDouble`). Tuesday reads "Leftovers" and "… · nothing to buy", and it is not drafted.
8. **A regular.** Open Sunday's dinner and flip the "A regular" switch. Reload; it is still on. `meals.is_regular` is true.
9. **Empty.** A household with no favorites shows "Nothing to plan from yet." **Find a dinner** goes to `/week/add?day=sun&slot=dinner`.
10. **Offline.** With the draft open, `context.setOffline(true)` → **Use this week** is disabled and "You’re offline. Your draft will keep until you’re back." shows.
11. **Both looks, 360 px.** For `light` and `dark` (`setLook`):
    - at 360×780, Try another, each New recipes radio and Use this week are at least 44 px both ways;
    - `document.documentElement.scrollWidth <= 360`;
    - screenshots `e2e/screenshots/{project}/plan-draft-{look}.png` (full page) and `plan-why-{look}.png` (the Why sheet open).

- [ ] **Step 1:** write the helper and the spec.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/plan-week.spec.ts`. Expected: PASS on every project. Then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/layout.spec.ts e2e/week.spec.ts e2e/busy-nights.spec.ts e2e/leftovers.spec.ts` (the shared screens). Expected: PASS.
- [ ] **Step 3: Commit**

```bash
git add e2e/plan-week.spec.ts e2e/helpers/db.ts
git commit -m "test: Plan my week end to end, two phones, an allergy, both looks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 12: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1:** Doc edits:
  - `premium-pass.md`: after the phase (b) list, add "**Phase (c) rollout list**", each item shot in Butter and Cast Iron:
    - the "Plan my week" button on This week;
    - the draft screen with its drafted, already-planned, leftovers, left-open, finding and exhausted rows;
    - the New recipes control;
    - the Why this dinner sheet;
    - the "Added" line with Undo;
    - the "A regular" row on the dinner sheet.
  - `basket-design.md`: under "Non-goals (v1)", one dated line after "Meal suggestions…": "2026-12: Plan my week (family phase c) drafts from the household's own favorites with plain rules; see docs/superpowers/specs/2026-11-26-family-phase-c-design.md."
  - `post-launch-backlog.md`: add "Plan next week from Saturday (needs a next-week view)", "Share a draft between phones", "Saved cuisine and protein tags if the word lists prove weak", "Cook double as a Plan my week reason".
  - `package.json`: `"version": "0.3.0"` (the next minor after phase (b)'s 0.2.0; if `main` is ahead of that when released, the next minor after `main`).
- [ ] **Step 2:** the four checks. Commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Plan my week in the redesign rollout list; version 0.3.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller):** whole-branch review on the advisor model against the Review Focus list. Gates:
  - by reading: no code path in `components/plan` or `lib/plan` writes to the database except `addDraftToWeek` and Undo's `removeWeekMeals`;
  - `git diff aa01cd3 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|rem\b|env\('` finds nothing outside tests;
  - the full suite once: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`;
  - push `family-c` and see CI green.

  Tag `c-ready`.

---

## Release (controller only)

1. **Order.** `main` must already contain phase (b) (`git merge-base --is-ancestor aa01cd3 origin/main`). If it does not, release phase (b) first by its own plan: 0020 applied by hand, deploy, verify. Or ship both in this window, with **0020 applied before 0021** and both before the deploy.
2. **Bring main in.** If `origin/main` moved, `git merge origin/main` into `family-c` (never a rebase). Then the four checks, `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`, push, and CI green.
3. **Ask the owner first:** "Phase (c) is ready. It adds one column (`meals.is_regular`) to the live database before the new code goes out. The live app ignores it. OK to apply it now?" Wait for a yes.
4. **Apply 0021 by hand, BEFORE the deploy:**
   - Read the production migration history (Supabase MCP `list_migrations`) and confirm 0020 is there and 0021 is not.
   - Run the file in one transaction: `psql "<production connection string from the Supabase dashboard; never from a .env file>" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0021_plan_my_week.sql`, or the MCP `execute_sql` with the file's body.
   - If the 5 s lock timeout fires, nothing was applied: run it again a little later.
   - Record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0021', 'plan_my_week') on conflict do nothing;`.
   - Check `select is_regular from public.meals limit 1;` and run the security advisors (`get_advisors`). Expect no new findings.
5. **Fast-forward main:** `git checkout main && git pull --ff-only && git merge --ff-only family-c && git push origin main`. If `--ff-only` refuses, go back to step 2.
6. **Verify the deploy.**
   - The Vercel production deployment for the pushed commit reaches READY (`list_deployments` / `get_deployment`).
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - `/week/plan` answers 307 to `/login` when signed out (route exists).
7. **Tell the owner,** in plain words: This week → **Plan my week** → **Try another** on a night → tap a night to see why → **Use this week** → **Undo** if wanted; and the **A regular** switch on a dinner. Ask them to make a draft on one phone, add a dinner on the other, then tap **Use this week** on the first and check nothing was replaced.

---

## Changes from the designers' plan

1. **Base, branch and order.** The plan is built on `family-c` (phase b included, after the premium redesign). The old "Stream 1 / stream 2" text, its guards on 0009/0010 and the "wait for b" step are gone: everything is on the branch. *Why:* phases (a) and (b) are finished.
2. **Migration 0011 → 0021.** It is additive and re-runnable, opens with `set local lock_timeout = '5s'`, has a header with the `psql -1` command and the `schema_migrations` record, and is applied by hand before the deploy with the owner's OK. *Why:* 0016–0020 exist, and 0020 set this standard.
3. **Design system.** The old plan's inline-hex allowance and "No dark styles" are removed. Everything is in live tokens and `components/ui`, both looks, accent only on the main action, and design-guard green. Every artboard colour is mapped to a named token. The green why-line, links and outlined button become ink. The star is not built. *Why:* the redesign shipped, and raw hex fails `design-guard.test.ts`.
4. **`BudgetMeter` → `BudgetSentence`.** The bar and the "On budget" pill are gone. *Why:* the live budget is a sentence ("No bar, pill, meter or red").
5. **Live UI names.** DayRow, `MealThumb`, `pillButton` and `primaryButton` are gone. The week uses `MealTile`/`OpenDay`/`TonightHero`. The entry sits at the top of the Dinners section, because the live week has no visible "Dinners" heading. The "Added" line lives in the week's existing `role="status"` region. The bottom nav hides on `/week/plan`, as it does on `/week/add`.
6. **Spend guard names.** The old `requireHouseholdWithinCap` (gate first) becomes the live `requireHousehold` → validate → `takeGate(ctx, holdCents('search'))`, with `gateResponse` codes `cap_reached`/`slow_down`/`busy`, and Spoonacular billed with `newMeter`/`recordSearchCalls`. *Why:* that is how `/api/recipes/search` is gated today. `/api/kroger/match` is capped by `kroger_spend` (400 a day), not `ai_gate`.
7. **No-store pricing never calls `/api/estimates`.** *Why:* that route is AI-gated, and "Plan my week itself never needs AI".
8. **Spoonacular storage.** Only title, image and the recipe's own page link leave the route. No id is stored. The likes are never shown, so the design's "♥ 2,340 likes" variant is dropped: a new recipe shows the page's own rating, or "New to you" alone. *Why:* the owner's stricter rule, and the draft lives on the phone for a day, past Spoonacular's 1-hour cache limit. The link is kept because the live `draftFromOption` keeps `sourceUrl` for every option, and here it is the page we read ourselves.
9. **`Meal.isRegular` → `PlanCandidate.regular`.** *Why:* it keeps `toMeal` and every `Meal` fixture and test unchanged. The switch writes with the existing `updateMeal`, so no `setRegular`.
10. **No `isBasic` move.** `lib/plan` computes each candidate's fresh foods with `isBasic` before the scorer runs, so `lib/domain` stays pure without moving code. The quick rule likewise comes from b's `mealQuick` in `lib/plan`.
11. **Sales left to phase (d).** There is no `sales` input or `sale` point now. *Why:* YAGNI; d adds both with its data.
12. **Try another with nothing left keeps the dinner** and shows "That’s everything that fits {Day}." with Search. *Why:* that is what artboard 05 shows, and it does not lose a dinner.
13. **`planWeek(input, keep)`** replaces "prune" and serves restore, realtime and price landings, so picks never reshuffle under the person.
14. **Offline.** A draft already on screen stays, with Use this week off. Opening the screen offline shows the load error. *Why:* the live `useWeekData` has no offline cache, so there is nothing on the phone to draft from.
15. **"Find a dinner"** goes to `/week/add?day={first open night}`. *Why:* `/week/add` needs a day.
16. **Undo's "changed since"** means another meal on that night or a Cook double on it (`servings_override` set). *Why:* that makes the rule checkable in one delete.
17. **The switch** is the live `Switch` (a native checkbox with `role="switch"` in a 48 px label), not a `button`. *Why:* the shared component already passes the audits.
18. **e2e.** It uses the live helpers (`createHousehold`, `joinAsPartner`, `pinToday`, `setLook`, `addFavoriteToDay`, `clientFor`) and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`. The screen joins `e2e/screens/later.ts`, so the layout audit and proof shots cover it in both looks.
19. **Size.** There are 12 tasks, each ending with the four checks and one commit. Release is a controller-only section.
