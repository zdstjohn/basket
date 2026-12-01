# Family Features Phase (c) Implementation Plan — Plan my week

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap on This week drafts a dinner for every open night from the family's own favorites and verdicts, plus about one new recipe. Each night says in a few words why it is there. The draft shows the week's real cost. Any night can be swapped, and nothing is saved until "Use this week".

**Architecture:**
- **Judgment.** All of it lives in pure functions under `lib/domain`, with table-driven unit tests:
  - `variety.ts` reads a dinner's main protein and kind of cooking.
  - `plan.ts` decides who is in the running and works out the points and the picks.
  - `plan-words.ts` writes every sentence.
- **Glue.** `lib/plan/*` sits between the live week and the scorer:
  - It turns week rows, saved meals and the list's own inputs into the scorer's input.
  - It prices the week with the shopping list's own `buildList`, so every dollar is whole packages.
  - It holds the draft session as a pure state machine (`session.ts`) and keeps it on the phone.
- **Writing.** "Use this week" is one insert that ignores taken nights, so the database's one-dinner-per-night rule keeps it from replacing anything.
- **Data.** One additive migration (0021) adds `meals.is_regular`.
- **New recipes.** One new gated route finds them. Spoonacular is used for discovery only. Ingredients, time and steps come from the recipe's own page, through the path a "Big sites" card takes.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase Postgres/RLS/Realtime (user session only), `zod`, Vitest, Playwright, pgTAP. No new dependencies.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-c-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-c-questions.md`. These are copies of the designers' files. Every recommended answer applies, and Q1 = A.
- The artboards, by absolute path: `/home/claude/basket-redesign/family/c/c-mockups.png` and `/home/claude/basket-redesign/family/c/canvas/project/01-Plan-Entry.dc.html` … `08-Plan-Trouble.dc.html`.
  - Their **layout and copy bind**.
  - Their **colours do not**: see "Design system" below.
  - Names, amounts and prices in them are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md`:
  - "All 28 design questions: use the designers' recommended answer".
  - c Q1 = A: the weekly price collection moves to phase d.
  - Artboard 04's copy uses "It goes on the list too.".
- `docs/superpowers/specs/2026-11-26-family-phases.md`.

The design and the decisions bind. Where this plan and the design disagree, the design wins. The exceptions are cases where the design conflicts with the live code, or where the controller ruled; those are listed under "Changes from the designers' plan" at the end. If an executor finds a disagreement that is not ruled there, stop and tell the controller.

**Base and branch:**
- Work in `/home/claude/basket-fc` on branch `family-c`. It was cut from `family-b2` at `aa01cd3`: phase (b), finished but not released, on top of the premium redesign and phase (a).
- Everything this plan consumes from (a) and (b) is already on the branch, so no task waits on another stream.
- `node_modules` is a symlink: never reinstall.
- Merges from `main` are controller-only and never a rebase.
- `.superpowers/` (review and ledger files) is never committed. Task 1 adds it to `.gitignore`.

**Migration:**
- The file is `supabase/migrations/0021_plan_my_week.sql`; 0016–0020 already exist. The phase overview's "0010" and the design's "0011" both mean 0021.
- It is additive and re-runnable. It is safe under `psql -1` on the live database, and safe for the code on `main`, which never names the column.
- It is applied by hand **before** the deploy (see Release).
- `cuisine`, `main_protein` and `store_basket_prices` are not in this phase.

**Spend guard (S1), as it is gated today:**
- **The new route.** `POST /api/plan/new-recipes` follows `app/api/recipes/search/route.ts`:
  1. Parse the body, then `requireHousehold()` (401 / 404). A bad body gets 400.
  2. A missing Spoonacular key, when not faked, gets 200 `{ options: [] }`. This check comes before the gate, so it spends no gate slot.
  3. `takeGate(ctx, holdCents('search'))` runs the S1 `ai_gate` RPC. Refusals come from `gateResponse`: 402 `cap_reached`, 429 `slow_down` or `busy`.
  4. Count the Spoonacular request on a `newMeter()` and bill it in `finally` with `recordSearchCalls`. A 402 from Spoonacular becomes `SourceLimitError`, which gets 429 `source_limit`.
  5. `export const maxDuration = 30`.
- **The one AI call for a new recipe** is the existing `POST /api/meals/draft` (`mode: 'option'`). It is gated by its own `takeGate(ctx, holdCents('draft'))` and reached through the existing client call `draftFromOption` in `components/add-meal/api.ts`.
- **Draft prices** use the existing `POST /api/kroger/match` through `requestMatches` (`lib/list/matches-client.ts`). That call sends 60 foods per request itself.
  - The route is not AI-gated. It is capped by the household's `DAILY_LOOKUPS = 400`, spent through the `kroger_spend` RPC, and by the `kroger_limited` ceiling (`lib/kroger/matches.ts`).
  - Plan my week asks about at most 120 foods per draft session.
  - With no store chosen, Plan my week uses only the estimates already saved. It never calls `/api/estimates`, which is AI-gated; Plan my week itself never needs AI.

**Env:** none new. `SPOONACULAR_API_KEY` already exists.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Check `node_modules/next/dist/docs/` before writing a route handler or a page.
- No Supabase service-role key. Every database call uses the signed-in user's session and row-level security. No secrets in client code.
  - **Never open `.env*` files.**
  - Never run `supabase db reset`, `supabase stop` or `migration repair`.
- Migrations only add. Nothing existing is dropped, renamed or tightened.
- `lib/domain/*` is pure: no imports from `lib/db`, `lib/kroger`, `lib/recipes`, `lib/ai`, `lib/plan`, `lib/week/note.ts`, React or Next.
  - `lib/week/format.ts` imports only domain types, so domain files may import `dayName`, `dayShort` and `formatMinutes` from it.
  - Cost reaches the scorer as a function argument.
  - Two things are applied by `lib/plan` before the scorer runs: pantry basics (`isBasic`, `lib/recipes/search/overlap.ts`) and the quick rule for saved meals (`mealQuick`, `lib/recipes/search/quick.ts`).
- **Nothing is written before "Use this week".** Opening, drafting, Try another, Leave this night open, changing New recipes, Start over and closing add no database write. These are fine:
  - reads;
  - the cached Fred Meyer lookups (`/api/kroger/match`);
  - the new-recipes route and the AI draft call;
  - the background writes that `useWeekData` and `useWeekList` already make on This week (photo previews, the facts backfill, the list's own queued check-offs). They are not Plan my week's.
- **Never replace a planned dinner.**
  - The only week write this phase adds is `addWeekMeals`, an insert that ignores conflicts on `(week_id, day, slot)`.
  - `setWeekMeal` (an upsert) is never called by Plan my week.
  - A night whose dinner date is before today is never written.
- **One rule for "does this night buy food"** (phase b): only `cookedNights()` / `weekEntries()` decide it.
  - A leftovers night (`isLeftover`) is taken. It adds nothing, never counts as "had", and never sets a protein or cuisine rule for its neighbours.
  - A doubled cooking night keeps its `servings_override` in every cost.
- **Allergies.**
  - A dinner for which `mealFlags(meal, people)` gives any `allergy` flag is never in the running, for saved meals and new recipes alike. That covers the vegetarian swap, foods swapped in for one person, and "often has" matches.
  - New recipes are also dropped on the server, before and after the page read.
  - At "Use this week", every drafted dinner is checked again against people **and meals** read fresh at that moment.
  - Phase (a)'s wording rule holds: no "safe", "nut-free", "allergen-free", "no allergens" or "free of" in this phase's copy. Plan my week says nothing about allergies at all; it simply never offers those dinners.
- Nothing about people (names, ages, won't-eat or allergy lists) is sent to Spoonacular, recipe sites, Kroger, the AI or logs. New recipes are filtered on our server after the results come back.
- **Spoonacular storage (owner rule, stricter than the terms):**
  - From a Spoonacular result, only its title, its image and the final address of the recipe's own page leave the route.
  - Its id, likes, minutes, steps and ingredient strings are never returned to the browser, stored, logged or cached. The ingredient strings may be read in memory, in the same request, only to drop allergen leads early.
  - A lead whose first or final address is a `spoonacular.com` page is dropped.
  - A new recipe's ingredients, time, rating and steps come from its own page, through the path a "Big sites" card takes: read the page, then `extractRecipeJsonLd` → a `source: 'sites'` option → `draftFromOption`.
  - A meal saved from a Spoonacular *search card* already keeps no steps, minutes, likes or rating (`optionFacts`, `lib/ai/recipes.ts`). This phase does not change that.
- **Money.**
  - Whole cents and whole packages, always from `buildList` / `listTotals`. No per-serving arithmetic of our own.
  - The draft total is the same number `/list` shows after "Use this week": same inputs, the same organic wording and the same "is this search due" rule.
- **Design system (live):**
  - Use these and nothing older:
    - `components/ui`: `Button`, `ButtonLink`, `IconButton`, `Segmented`, `Switch`, `Photo`, `ScreenHeader`, `ErrorBanner`, `SkeletonLines` (it needs `size`), `Loading`, `Banner`, `Icon`;
    - `Sheet` and `BudgetSentence`;
    - the `--bk-*` tokens through their utilities;
    - `lib/ui.ts`: `mainAction`, `ghostButton`, `quietLink`, `barBottom`.
  - `tests/unit/design-guard.test.ts` must stay green.
    - Raw hex is not allowed.
    - Write bracket tokens without spaces (`pb-[var(--bk-safe-bottom)]`).
    - No `rem` and no `env()` in component code.
  - Both looks are required. Butter and Cast Iron (`data-look` light, dark, auto) come from tokens only, with no `dark:` overrides.
  - **Accent only where allowed:** the one filled main action per screen ("Use this week" here; "Build shopping list" on This week), the active tab, and the "Tonight" label. Never on links, tags or reason lines.
  - The budget sentence sits on the page, not in a card.
  - Respect reduced motion. Use only the existing motion classes (`bk-press`, `bk-fade-in`, `bk-skeleton`), which `globals.css` already tames under `prefers-reduced-motion`. No new keyframes.
  - Lucide icons only: `CalendarPlus`, `Shuffle`, `Check`, `Minus`, `X`.
- **Artboard colour → token** (every artboard hex, with its nearest token):

| Artboard | Where | Token |
|---|---|---|
| `#17201B` | text | `text-ink` |
| `#5B6560`, `#4A544F` | secondary text, "Busy night", facts line | `text-ink-soft` |
| `#FFF` | night cards | `bg-surface` (inside the sheet: `Sheet`'s own `raised`) |
| `#F7F8F5` | page | `bg-ground` |
| `#1F7A4D` | "Use this week" | `mainAction` via `Button variant="main"` (accent) |
| `#1F7A4D` | the why line, "Open the full recipe", outlined "Plan my week" | `text-ink font-semibold` / `quietLink` / `ghostButton` (never accent) |
| `#134D31` | "Added 4 dinners.", the swap box head | `text-ink font-bold` |
| `#E6F2EB` | "Draft" tag, swap box, "Added" line, "On budget" pill | `bg-sunk` (tag: `rounded-xs bg-sunk text-label text-ink`). The pill is not built, because `BudgetSentence` has none. |
| `#EDF0EC`, `#EAEEE9`, `#EEF0ED` | "Already planned" and "Leftovers" rows, segmented track, placeholder box | `bg-sunk` |
| `#C9D1C9` | grey placeholder bars | `SkeletonLines size="small"` (`bk-skeleton`) |
| `#E3E7E2` | hairlines between rows | `border-line` / `divide-line` |
| `#D5DBD5` | outlined buttons, the dashed "Left open" row | `border-line-strong` (via `ghostButton`; dashed: `border-[1.5px] border-dashed border-line-strong`, as `OpenDay` does) |
| `#E8A13A` | favorite star | not built. No draft row in the artboards has one; This week's tiles use `MealTile`'s `Bookmark` in `text-ink`. |
| `#A6261B` | "That didn’t save. Try again." | `ErrorBanner` (`bg-error-tint text-error`) |

- Touch targets are at least 44 px both ways: `min-h-11`, never a fixed `h-`/`size-` 9–13 on a control.
  - Contrast is at least 4.5:1 in both looks.
  - Use real `button`/`a`/`label` elements.
  - No sideways scroll at 360 px.
  - Colour never carries meaning alone: a busy night always has the words "Busy night", and a draft always has the word "Draft".
- Copy is fixed where quoted, with curly apostrophes as written. No points, scores or counts of "wins" are ever shown. Only dollars and minutes appear as numbers in the reasons.
- Existing tests keep passing. An existing assertion may change only where a task says so; list each changed assertion in the commit body.
- Every task ends with:
  - `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks");
  - **one** commit ending with the two trailer lines below.
  - pgTAP runs as `npx supabase test db` against the shared local stack.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand.
  - If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body.
  - New specs create their own household and never send a cart.
  - They pick a Fred Meyer store only where a test says so, and only under the Kroger fake that the script sets.
- Steps marked **controller** are not the implementer's.
- **Review tier** is on every task. `full` means its own review; `batched` means it is reviewed with the task named beside it.

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **An allergen dinner reaching the week by any door.** Each of these must never be shown and never be written:
   - a saved meal whose vegetarian swap, or a food swapped in for one person, has the allergen;
   - a new recipe whose own page lists the allergen although Spoonacular's strings didn't;
   - a person given an allergy on the other phone while the draft is open;
   - **a drafted meal edited or deleted on the other phone while the draft is open**;
   - a draft restored "Picked earlier today."

   → Tasks 3, 6, 10, 12.
2. **Replacing, duplicating or misreporting a dinner.**
   - The other phone fills a night mid-draft.
   - "Use this week" is tapped twice, or retried after a lost response or a failed `times_planned` bump.
   - Undo runs after the other phone changed one of the added nights or cooked it double.
   - A regular lands twice in one week.
   - Both phones draft the same new recipe, or a retry after a failed save would save it a second time.
   - A night passes midnight while the draft is open.

   Expected: nothing planned is overwritten; nothing is saved twice; the "Added" line and Undo tell the truth. → Tasks 5, 10, 11, 12.
3. **Money that doesn't match the list.** The draft total must equal what `/list` shows after "Use this week", with and without a store, and with "Prefer organic" on.
   - A doubled night keeps its doubled servings.
   - A leftovers night adds nothing.
   - A food not priced yet shows "Not priced yet", never $0.
   - Prices landing never reshuffle a night the person has touched. They may trigger **one** automatic budget pass on untouched nights, which says what it swapped.

   → Tasks 3, 4, 8, 9, 12.
4. **Thin or odd data.** Each of these needs sensible "Left open" reasons, no crash and no past night filled:
   - no favorites, or two favorites for five nights;
   - every favorite is chicken;
   - a busy night with no times saved;
   - a meal with no ingredients;
   - no verdicts at all;
   - a week that starts on Monday, planned on a Thursday, or today after the week's last night;
   - a stored draft from yesterday or last week;
   - a week already past the wiggle room before anything is drafted;
   - meat favorites with no swap for Mom.

   → Tasks 2, 3, 4, 8.
5. **Paid calls and slow phones.** The limits:
   - one Spoonacular request and at most four page reads per new-recipes request;
   - the route is never called when New recipes is None, offline, or the pool is empty;
   - the AI draft runs at most once per new recipe placed, never for the spare;
   - at most 120 Kroger foods per draft session;
   - at most 80 distinct cost sets per draft;
   - the draft appears within 3 s on a phone with the CPU throttled 6×.

   → Tasks 3, 6, 8, 9, 12.

---

## File Structure

```
.gitignore                                    (mod) .superpowers/
supabase/migrations/0021_plan_my_week.sql     NEW  meals.is_regular
supabase/tests/rls_test.sql                   (mod) is_regular across households; plan(N) raised
lib/db/types.ts                               (mod) is_regular on meals Row/Insert/Update
lib/domain/variety.ts                         NEW  Protein, Cuisine, CUISINES, mainProtein, cuisineOf, labels
lib/domain/plan.ts                            NEW  PlanCandidate, Fixed, PlanBase, PlanInput, Night, POINTS, urlKey, noSwapPeople,
                                                   inRunning, scoreNight, total, planWeek, placeNew, budgetPass, tryAnother
lib/domain/plan-words.ts                      NEW  every Plan my week sentence
lib/domain/method.ts                          (mod) export popularity (one word)
lib/fixtures/plan.ts                          NEW  nine small meals for unit tests and e2e seeding
lib/plan/inputs.ts                            NEW  openNights, fixedNights, freshFoods, rowCandidate, draftMeal, newCandidate, planBase
lib/plan/cost.ts                              NEW  weekCost, costFn, organicFor, foodsToPrice
lib/plan/session.ts                           NEW  the draft session: state + events → next state (pure)
lib/plan/draft-store.ts                       NEW  the session kept on this phone for the day; New recipes choice
lib/plan/use.ts                               NEW  addDraftToWeek (Use this week)
lib/plan/added.ts                             NEW  markAdded / readAdded / clearAdded (the hand-off to This week)
lib/db/queries/plan.ts                        NEW  listPlanMeals, addWeekMeals, removeWeekMeals
lib/db/queries/weeks.ts                       (mod) export bumpTimesPlanned (one word)
lib/recipes/import-url.ts                     (mod) fetchGuarded reports its final address; fetchRecipePageAt
lib/recipes/search/spoonacular.ts             (mod) Lead, SPOON_CUISINES, weekOffset, popularMains
lib/recipes/search/discover.ts                NEW  readOwnPage, discoverNew
lib/recipes/search/fake.ts                    (mod) fake leads and pages
lib/recipes/search/provider.ts                (mod) the steps comment (they are now kept in the phone's draft)
lib/ai/schemas.ts                             (mod) NewRecipesBodySchema
app/api/plan/new-recipes/route.ts             NEW
components/add-meal/api.ts                    (mod) newRecipes client call
lib/useWeekList.ts                            (mod) return `raw` (one line)
app/(app)/week/plan/page.tsx                  NEW
components/plan/usePlanDraft.ts               NEW  the hook: thin wiring around session.ts
components/plan/PlanScreen.tsx, PlanNight.tsx, NewRecipesControl.tsx, WhySheet.tsx, PlanEntry.tsx, AddedLine.tsx   NEW
components/BottomNav.tsx                      (mod) hidden on /week/plan
components/WeekScreen.tsx                     (mod) PlanEntry above the pinboard; AddedLine in the status region
components/MealSheet.tsx                      (mod) the "A regular" row
lib/signout.ts                                (mod) clears plan keys too
tests/helpers/sb-stub.ts                      NEW  the Supabase recorder, moved out of weeks-queries.test.ts
e2e/plan-week.spec.ts                         NEW
e2e/helpers/db.ts                             (mod) seedFavorites
e2e/screens/later.ts                          (mod) the draft screen joins the layout audit and proof shots
```

**Live names this plan relies on (checked against `aa01cd3`):**
- `useWeekData(household)` returns `{ sb, data: WeekData | null, error, live, changes, reload }`. `WeekData` is `{ week, weekMeals, meals: Map<string, MealRow>, photos, people, lastWeek, busy: { every, thisWeek } }`. A failed background reload keeps `data` and sets `error`.
- `lib/useWeekList.ts`:
  - `useWeekList(household, weekId)` (no `raw` in its return today);
  - `buildList(raw: ListInputs)` and `ListInputs`, which carries `preferOrganic`, `matches`, `choices` and `locationId`.
- List helpers:
  - `listTotals(items)` (`lib/domain/list.ts`);
  - `ORGANIC_ROLES` (`lib/domain/organic.ts`);
  - `matchDue(row, choice, now, organic)` (`lib/list/match-requests.ts`);
  - `requestMatches(canonicals, organic?)` (`lib/list/matches-client.ts`);
  - `MatchRow`, `Choice` (`lib/list/matches.ts`).
- Weeks and leftovers:
  - `weekEntries(rows, meals)` (`lib/list/entries.ts`);
  - `cookedNights`, `isLeftover`, `cookNightOf` (`lib/domain/leftovers.ts`);
  - `cookDouble` (`lib/db/queries/weeks.ts`).
- Busy nights and quick dinners:
  - `busyDays(every, thisWeek)`, `quickReason` and `QuickReason`, which includes `no_cook` (`lib/domain/busy.ts`);
  - `mealQuick(row)`, `optionQuick(option)` (`lib/recipes/search/quick.ts`);
  - `eatsRole(diet, role)` (`lib/domain/portions.ts`).
- Flags: `mealFlags(meal, people, extra?)`, `findFlags(ingredients, people)`, `personLabel` (`lib/domain/flags.ts`).
- Verdicts:
  - `latestAnswer`, `isRetired`, `lastHad`, `summarize`, `verdictWords`, `Verdict`, `Dinner` (`lib/domain/verdicts.ts`);
  - `listVerdicts(sb, h)` and `listDinnerDates(sb, h, { slot })` (`lib/db/queries/verdicts.ts`). The dinner dates already skip leftovers nights.
- Meals: `toMeal(row)`, `toFacts(row)`, `getMeals(sb, ids)`, `saveMeal(sb, h, draft)`, `updateMeal(sb, id, patch)`, `mealPhotoSrcs(sb, rows)`, `listMealsBySource(sb, h)` (`lib/db/queries/meals.ts`).
- Words and dates:
  - `factsLine(facts, source)` (`lib/domain/method.ts`);
  - `dayNote(meal, people, servingsOverride, sourceUrl, double)`, `swapPeople`, `joinNames` (`lib/week/note.ts`);
  - `leftoverRowNote(mealName, cookDay)` (`lib/week/leftover-copy.ts`);
  - `daysOfWeek`, `dinnerDate`, `todayIn`, `weekStartFor`, `Day` (`lib/domain/weeks.ts`);
  - `dayName`, `addDays` (`lib/week/format.ts`);
  - `formatDollars` (`lib/domain/money-input.ts`).
- Recipe pages and search:
  - `fetchGuarded`, `fetchRecipePage(url, { timeoutMs })` (`lib/recipes/import-url.ts`; only the HTML today);
  - `extractRecipeJsonLd(html, url)` → `ExtractedRecipe` (`lib/recipes/jsonld.ts`);
  - `siteForHost` (`lib/recipes/sites.ts`);
  - `isSpoonacularUrl`, `httpUrl` (`lib/recipes/url.ts`);
  - `clampOption` (`lib/recipes/search/clamp.ts`);
  - `lovedScore` (`lib/recipes/search/loved.ts`);
  - `RecipeOption`, `SearchMeter`, `SourceLimitError` (`lib/recipes/search/provider.ts`);
  - `RecipeDraft` (`lib/ai/schemas.ts`).
- Routes and the spend guard: `requireHousehold`, `takeGate`, `gateResponse`, `isResponse`, `readJson` (`lib/api/household-context.ts`); `holdCents` (`lib/ai/usage.ts`); `newMeter`, `recordSearchCalls` (`lib/ai/billing.ts`).
- Browser helpers: `useOffline()` (`components/verdicts/useDinnerToAsk.ts`); `subscribeHousehold` (`lib/realtime.ts`); the storage helpers in `lib/motion/settle.ts` (the model for `lib/plan/added.ts`).
- e2e helpers:
  - `createHousehold`, `joinAsPartner`, `FAMILY`, `PersonInput` (`e2e/helpers/household.ts`);
  - `clientFor`, `seedPastDinner` (`e2e/helpers/db.ts`);
  - `addFavoriteToDay`, `seedDinnerOnDay` (`e2e/helpers/flows-a.ts`);
  - `chooseStore`, `setBudget`, `openList`, `listTotal` (`e2e/helpers/flows-b.ts`);
  - `pinToday` (`e2e/helpers/clock.ts`);
  - `setLook` (`e2e/helpers/look.ts`);
  - `routeFoodImages` (`e2e/helpers/fixtures.ts`);
  - the realtime `hold` pattern with `page.routeWebSocket` (`e2e/leftovers.spec.ts`).

**Order and parallelism.**
- Tasks 1 and 2 are independent of each other.
- Tasks 3, 5, 6 and 7 come next:
  - 3 needs 2.
  - 5 needs 1.
  - 6 needs 2 and 3's `urlKey`.
  - 7 needs 3's types.
- 4 needs 3.
- Then 8 → 9 → 10 → 11 → 12 → 13.
- Tasks 5, 6 and 7 share no file, so they can run side by side.

---

### Task 1: Migration 0021, access tests, types, gitignore — review tier: **full**

**Files:**
- Create: `supabase/migrations/0021_plan_my_week.sql`
- Modify:
  - `.gitignore`: add `.superpowers/` if it is not there.
  - `supabase/tests/rls_test.sql`: a new block before `select * from finish();`, and raise `plan(N)` by 5. Read N from the file; it is 313 at `aa01cd3`.
  - `lib/db/types.ts`.
  - Every typed `MealRow` literal that `npm run typecheck` names. Expect `tests/unit/leftover-fixtures.ts`, and possibly `tests/unit/meals-save.test.ts`, `tests/unit/facts-*.test.ts` and `tests/unit/meal-sheet-allergy-swap.test.tsx`. Each gets `is_regular: false`.

**Interfaces:**
- Produces (SQL), in this order:
  1. **Header comment**, modelled on 0020's, saying:
     - It only adds and depends on nothing after 0001.
     - The table-level grants from 0001 cover the column (0017 notes the same), and `meals` is already in the realtime publication.
     - Apply it BEFORE the deploy: `psql -1 -v ON_ERROR_STOP=1 -f 0021_plan_my_week.sql`. The file has no `begin`/`commit`.
     - The lock timeout makes it give up after 5 s; when it does, nothing was applied.
     - Afterwards, record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0021', 'plan_my_week') on conflict do nothing;`.
     - Check it with `select is_regular from public.meals limit 1;`.
  2. `set local lock_timeout = '5s';`
  3. `alter table public.meals add column if not exists is_regular boolean not null default false;`
- Produces (TS): `meals.Row.is_regular: boolean`, and `is_regular?: boolean` on `Insert`/`Update`. The domain `Meal` type is **not** changed: the regular flag travels on `PlanCandidate.regular` (Task 3).

- [ ] **Step 0: Check the base.**
  - `git log -1 --format=%h` is `aa01cd3` or later on `family-c`.
  - `ls supabase/migrations | tail -1` prints `0020_family_phase_b.sql`, and no `0021_*` exists.
  - `git status --short` shows no tracked `.superpowers` file.
- [ ] **Step 1: Failing pgTAP tests.** Run as A unless said otherwise. `M_A`/`M_B` are the seeded meals in `t_kv`; use `pg_temp.act_as` and `pg_temp.rows_changed`.
  - `update public.meals set is_regular = true where id = M_A` changes 1 row and reads back `true`.
  - The same update on `M_B` changes 0 rows. As B, `M_B` still reads `false`.
  - As anon (`pg_temp.act_as(null)`): `update public.meals set is_regular = true` → `throws_ok(…, '42501')`.
  - A meal A inserts for HA without the column reads `false`.
- [ ] **Step 2: Migration.**
  - Write the file.
  - Apply it to the **shared local DB** by hand, never with a reset: `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0021_plan_my_week.sql`.
  - Run it a second time; it should be a no-op.
  - Insert the version row from the header.
  - Run `npx supabase test db`. Expected: PASS, 318 tests.
- [ ] **Step 3: Types and checks.**
  - Edit `lib/db/types.ts` by hand and fix the literals.
  - Add the `.gitignore` line.
  - Run the four checks.
- [ ] **Step 4: Commit.** Never `git add .superpowers`.

```bash
git add .gitignore supabase/migrations/0021_plan_my_week.sql supabase/tests/rls_test.sql lib/db/types.ts tests/unit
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
- **The word lists.** Match whole words via `words()`.
  - Meat and fish words:
    - chicken: `chicken`
    - turkey: `turkey`
    - beef: `beef`, `steak`, `brisket`, `meatball`, `burger`
    - pork: `pork`, `sausage`, `bacon`, `ham`, `chorizo`, `carnitas`
    - lamb: `lamb`
    - fish: `salmon`, `cod`, `tuna`, `tilapia`, `fish`
    - shellfish: `shrimp`, `prawn`, `crab`, `scallop`, `clam`, `mussel`
  - Plant and egg words:
    - tofu: `tofu`, `tempeh`
    - lentils: `lentil`, `dal`
    - chickpeas: `chickpea`, `falafel`, `hummus`
    - beans: `bean`
    - eggs: `egg`, `frittata`, `omelet`, `omelette`, `quiche`, `shakshuka`
- **`mainProtein`.** The first rule that matches wins:
  1. **A word in the name.**
     - A plant or egg word in the name always counts.
     - A meat or fish word in the name counts only when the meal has a line with role `meat` or `fish` and is not `everyoneVegetarian`. So "Mushroom burgers", "Halloumi burgers" and "Veggie meatballs" are never beef.
     - The first counting word in the name decides.
  2. **A meat or fish line.** The first ingredient with role `meat` or `fish` that maps through the meat and fish words. Skipped when `everyoneVegetarian`.
  3. **A plant line.** The first ingredient that maps to `tofu`, `lentils`, `chickpeas` or `beans`. `green bean`, `bean sprout` and `vanilla bean` are not beans.
  4. **Eggs**, only when an `egg` ingredient has an amount of 3 or more.
  5. Otherwise null.

  A protein word followed by `broth`, `stock`, `sauce`, `bouillon` or `base` never counts ("chicken broth", "fish sauce").
- **`cuisineOf`.** Name first, then ingredients.
  - **Name words.** The first list that matches, in this order, wins:
    - mexican: `taco`, `burrito`, `enchilada`, `quesadilla`, `fajita`, `tortilla`, `salsa`, `carnitas`
    - italian: `pasta`, `spaghetti`, `lasagna`, `risotto`, `pizza`, `parmesan`, `marinara`, `gnocchi`, `tuscan`, `pesto`, `alfredo`, `carbonara`, `minestrone`
    - mediterranean: `ratatouille`, `falafel`, `hummus`, `shawarma`, `greek`, `tzatziki`, `tabbouleh`
    - east_asian: `stir fry`, `teriyaki`, `ramen`, `lo mein`, `fried rice`, `pad thai`, `kung pao`, `sushi`, `miso`, `bibimbap`
    - indian: `curry`, `masala`, `tikka`, `dal`, `biryani`, `korma`, `saag`
    - cajun: `jambalaya`, `gumbo`, `etouffee`, `cajun`, `creole`
    - american: `burger`, `meatloaf`, `mac and cheese`, `pot pie`, `sloppy joe`, `chili`
  - **Ingredient marks.** A cuisine needs **two different marks**, and strictly more than any other cuisine:
    - mexican: `tortilla`, `salsa`, `cumin`, `cilantro`, `lime`, `jalapeno`, `black bean`, `taco seasoning`, `chipotle`
    - italian: `parmesan`, `mozzarella`, `basil`, `oregano`, `marinara`, `pasta`, `spaghetti`, `penne`, `ricotta`
    - east_asian: `soy sauce`, `ginger`, `sesame oil`, `rice vinegar`, `hoisin`, `miso`, `gochujang`, `fish sauce`
    - indian: `garam masala`, `turmeric`, `curry powder`, `naan`, `cardamom`, `ghee`
    - mediterranean: `feta`, `tahini`, `chickpea`, `olive`, `cucumber`, `pita`, `zaatar`, `sumac`
  - Otherwise null.

- [ ] **Step 1: Failing tests.** One `it.each` per function. The table holds at least these rows.
  - `mainProtein`:
    - "Chicken tacos" with chicken → chicken
    - "Chicken sausage jambalaya" with chicken and sausage → chicken
    - "Veggie burgers" with black beans → beans
    - "Falafel burgers" → chickpeas
    - "Mushroom burgers" with no meat line → null
    - "Veggie meatball subs" with lentils → lentils
    - "Turkey burgers" with ground turkey → turkey
    - "Tuscan white bean soup" with `chicken broth` → beans
    - "Ratatouille with brie" → null
    - "Fried rice" with 4 eggs → eggs, and with 1 egg → null
    - "Green bean casserole" → null
    - a beef meal with `everyoneVegetarian: true` and kidney beans → beans
    - "Pad thai" with `fish sauce` and tofu → tofu
    - a plain name with no ingredients → null
  - `cuisineOf`:
    - "Chicken tacos" → mexican
    - "Broccolini quinoa pilaf" → null
    - a plain-named bowl with cumin, cilantro and lime → mexican; with cumin only → null
    - soy sauce and ginger together with parmesan and basil (a tie) → null
    - "Red kidney bean jambalaya" → cajun
    - "Tuscan white bean soup" → italian
- [ ] **Step 2:** `npx vitest run tests/unit/variety.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Where a rule and the table disagree, the table wins.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then the four checks.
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
- Consumes:
  - `mealFlags` (`flags.ts`);
  - `Verdict`, `Dinner`, `latestAnswer`, `isRetired`, `lastHad`, `summarize` (`verdicts.ts`);
  - `QuickReason` (`busy.ts`);
  - `eatsRole` (`portions.ts`);
  - `mainProtein`, `cuisineOf`, `Protein`, `Cuisine` (Task 2);
  - `Meal`, `Person`, `Day`.
- Produces (all new):
  ```ts
  /** A link compared without its hash, query-free trailing slash or case of the host: also used by discover.ts. */
  export function urlKey(url: string): string;
  /** People who eat none of the dinner's meat or fish (same rule as lib/week/note.ts swapPeople) and have no swap: no vegSwap, no personChanges swap for them. [] for a meatless or everyone-vegetarian dinner. */
  export function noSwapPeople(meal: Meal, people: Person[]): Person[];
  export interface PlanCandidate {
    meal: Meal;                    // a new recipe's id is `new:${urlKey(url)}`
    sourceUrl: string | null;      // a saved meal's source_url, a new recipe's page link
    regular: boolean;              // meals.is_regular
    quick: QuickReason | null;     // phase (b)'s rule, worked out by lib/plan
    minutes: number | null;
    foods: string[];               // fresh foods (singular words joined), pantry basics already removed
    isNew: boolean;
    loved: number;                 // lovedScore 0–5; 0 for saved meals
  }
  export interface Fixed { day: Day; meal: Meal | null /* null: a leftovers night */; sourceUrl: string | null; foods: string[] }
  export type PointKey = 'all_liked' | 'most_liked' | 'favorite' | 'regular' | 'rested' | 'shares' | 'cost' | 'over_budget'
    | 'over_cushion' | 'wont_eat' | 'no_swap' | 'same_protein' | 'same_cuisine' | 'quick' | 'new';
  export interface Point {
    key: PointKey; points: number;
    foods?: string[]; day?: Day; people?: string[]; cents?: number;
    protein?: Protein; cuisine?: Cuisine; side?: 'before' | 'after'; quick?: QuickReason; lastHad?: string | null;
  }
  export const POINTS: {
    allLiked: 30; mostLiked: 20; favorite: 12; regular: 6; restedPerWeek: 1; restedMax: 8; restedNever: 4;
    share: 5; shareMax: 15; centsPerPoint: 300; overBudget: -10; overCushion: -40; wontEat: -8; wontEatMax: -16;
    noSwap: -50; noSwapNights: 1; sameProtein: -100; sameCuisine: -60; newBase: 10;
    costShortlist: 8; budgetTrades: 3; budgetStepCents: 100; restDays: 14;
  };
  /** Everything except what the draft session owns. */
  export interface PlanBase {
    days: Day[]; open: Day[]; fixed: Fixed[]; busy: Day[]; pool: PlanCandidate[];
    people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; today: string;
    budget: { targetCents: number; cushionCents: number };
    /** The week's list total with these dinners added to the fixed ones, and the foods on it with no price. */
    cost(extra: Meal[]): { cents: number; unpriced: ReadonlySet<string> };
  }
  export interface PlanInput extends PlanBase {
    fresh: PlanCandidate[];                     // new recipes ready to place, best first
    newCount: number;                           // 0–3
    rejected: Partial<Record<Day, string[]>>;   // meal ids Try another has passed over, per night
    leftOpen: Day[];
  }
  export type OpenWhy = 'none_quick' | 'none_left' | 'chosen';
  export type Night =
    | { day: Day; kind: 'draft'; mealId: string; isNew: boolean; points: Point[]; addsCents: number | null; exhausted?: true }
    | { day: Day; kind: 'open'; why: OpenWhy };
  export function inRunning(c: PlanCandidate, input: PlanInput): boolean;
  export function scoreNight(c: PlanCandidate, day: Day, chosen: ReadonlyMap<Day, PlanCandidate>, input: PlanInput): Point[];
  export function total(points: Point[]): number;
  /** One entry per `open` day, in week order. Nights in `keep` that are still open, and whose meal is still in the running, stay. */
  export function planWeek(input: PlanInput, keep?: Night[]): Night[];
  /** Places fresh candidates until `newCount` new-recipe nights exist; touches no other night. */
  export function placeNew(input: PlanInput, nights: Night[]): Night[];
  /** At most `budgetTrades` trades on draft nights not in `frozen`, while the week is past target + cushion. */
  export function budgetPass(input: PlanInput, nights: Night[], frozen: Day[]): { nights: Night[]; swapped: Day[] };
  /** Re-picks `day` only, with its current meal added to `rejected[day]`. With nothing else left, keeps the pick and sets `exhausted`. */
  export function tryAnother(input: PlanInput, nights: Night[], day: Day): Night[];
  ```
- **`lib/fixtures/plan.ts`** (new) exports nine `Meal`s. It also exports `PLAN_FACTS: Record<string, { minutes: number | null; method: CookMethod | null }>`.
  - `falafel`: chickpeas, cucumber, pita.
  - `jambalaya`: "Chicken sausage jambalaya". Chicken thighs, andouille sausage, bell pepper, celery. `vegSwap` kidney beans.
  - `pilaf`: "Broccolini quinoa pilaf", 25 min.
  - `soup`: "Tuscan white bean soup". White beans, kale, chicken broth. 40 min.
  - `ratatouille`: "Ratatouille with brie". Eggplant, zucchini, bell pepper, celery, brie.
  - `chili`: "Slow cooker three-bean chili", slow cooker, 360 min.
  - `almondCurry`: "Almond curry", with almonds.
  - `chickenBake`: "Chicken thigh bake". 3 lb boneless chicken thighs, `vegSwap` black beans.
  - `eggScramble`: "Egg scramble". 8 eggs, 1 cup milk.

  Task 12 seeds the same meals. The last two are chosen because the Kroger fake prices chicken thighs, black beans, eggs and milk.
- **Rules:**
  - **In the running** (`inRunning`). Every one of these must hold:
    - `mealFlags(meal, people)` has no `allergy` flag;
    - the meal has at least one ingredient;
    - it is not `isRetired(verdicts, id)`;
    - it is not on a `fixed` night, compared by meal id and, when both have one, by `urlKey(sourceUrl)`. That makes a new recipe the other phone already saved and planned count as planned.
    - A saved meal must also be `isFavorite`, or its `latestAnswer` must have `liked * 2 >= tried`. A tie counts as "most", as phase (a)'s `orderFavorites` counts it.
    - It must be `regular`, or have no dinner dated `>= today − 14 days` (this week's future nights included).

    A new recipe needs only the allergy, ingredient and fixed-night rules.
  - **Busy night:** only candidates with `quick !== null`.
  - **Points.** Each point is present only when non-zero, except `wont_eat` and `no_swap`, which are always listed so the words can name people.
    - **Verdict.** `all_liked` when `liked === tried`. Otherwise `most_liked` when `liked * 2 >= tried`. With no `latestAnswer`: `favorite` if `isFavorite`.
    - **`regular`.**
    - **`rested`.** Whole weeks since `lastHad`, up to `restedMax`. `restedNever` when it was never had. Carries `lastHad`.
    - **`shares`.** The `foods` it has in common with each fixed meal and each other chosen night: `share` per food, up to `shareMax`. `foods` holds up to 3 names. `day` is the earliest night it shares with.
    - **`cost`.** `−round(adds / centsPerPoint)`, with `cents: adds`, where `adds = cost([...chosenMeals, meal]).cents − cost([...chosenMeals]).cents`. Skipped, with `addsCents` null, when any of the meal's own canonicals is in the `unpriced` set of the first call.
    - **`over_budget` / `over_cushion`.** `over_budget` when the total with this dinner passes `targetCents` but not the cushion. `over_cushion` when it passes `targetCents + cushionCents`. Never both.
    - **`wont_eat`.** One point per person with a `dislike` flag on this meal and no `personChanges` entry `{ personId, food: flag.food }`. It carries `people: [id]` and `foods: [flag.found[0]]`. The first two are −8 each; later ones are 0.
    - **`no_swap`.** One point for all of `noSwapPeople(meal, people)`, `people: ids`, `points: noSwap`.
    - **`same_protein` / `same_cuisine`.** Compared with the night before and the night after in `days`, with `side`.
      - That neighbour is a fixed night with a meal, or a chosen night.
      - Never a leftovers night, and never across the week's ends.
    - **`quick`.** 0 points, carries `quick`. Added on a busy night.
    - **`new`.** `newBase + round(loved * 2)` for a new recipe, in place of the verdict points.
  - **At most one no-swap night (controller ruling P10).** A candidate with `no_swap` is not chosen for a night while another drafted night already holds a `no_swap` dinner (`noSwapNights`). The exception: no other candidate is in the running for this night. Then it is allowed. This rule is applied in the fill, in `placeNew`, in `budgetPass` and in `tryAnother`.
  - **`planWeek`.**
    1. Nights in `leftOpen` → `{ kind: 'open', why: 'chosen' }`.
    2. **`keep`.**
       - A kept draft night stays when its day is still in `open` and its meal is still in the running (on a busy night, still quick).
       - A kept `chosen` night stays while its day is in `leftOpen`.
    3. **Fill the rest.** Busy nights first, then the others, each in week order.
       - Each night takes the in-running candidate that is not yet chosen and not in `rejected[day]` with the highest `total`.
       - Ties go by meal name, then id.
    4. **No candidate.** `none_quick` on a busy night when some in-running candidate exists that is not quick. Otherwise `none_left`.
    5. `placeNew`, unless every night was kept.
    6. `budgetPass(input, nights, keptDays)`.
    7. **Final pass.**
       - Recompute every drafted night's points against its final neighbours.
       - Its `addsCents` is `cost(all drafted meals) − cost(all drafted meals but this one)`, which takes n + 1 cost calls.
       - `exhausted` is set only while no alternative exists for that night. Changing another night can clear it.
  - **`placeNew`.** For each unused fresh candidate, until the count of `isNew` nights reaches `newCount`:
    - Look among drafted non-new nights where the candidate is in the running: not busy, or busy and the candidate is quick.
    - Replace the one whose pick has the lowest `total`.
    - A night takes at most one new recipe. A fresh candidate that fits no night is skipped.
  - **`budgetPass`.**
    - While the week is past `targetCents + cushionCents`, at most `budgetTrades` times: take the drafted night not in `frozen` with the largest known `addsCents`.
    - Replace it with its best alternative whose adds is at least `budgetStepCents` lower.
    - Stop when there is none.
    - Return the swapped days.
  - **`tryAnother`.**
    - Re-pick only `day`; the other nights stay as they are and count as chosen.
    - With no alternative, the current pick stays with `exhausted: true`.
    - A new-recipe night may re-pick an unused fresh candidate or a saved meal.
  - **Cost is asked sparingly.**
    - Per night, rank the candidates by every other point first. Call `cost` only for the best `costShortlist` (8). The rest get no `cost`, `over_budget` or `over_cushion` point.
    - A whole seven-night draft with a 40-meal pool makes at most 80 distinct cost sets.
  - The module never reads the clock, never throws on empty input, and is deterministic.

- [ ] **Step 1: Write the failing tests.**

  Helpers:
  - `cand(meal, over?)` makes a `PlanCandidate`. `quick` and `minutes` come from `PLAN_FACTS`; `foods` is the non-pantry canonicals.
  - `input(over)` builds a `PlanInput` with `days` Sun–Sat, `today: '2026-11-29'`, `people: familyOfFive` (Mom vegetarian), and `budget { 20000, 2000 }`.
  - Its `cost` stub charges each meal `prices[meal.id] ?? 1000` on top of 15000. It reports `unpriced` from `over.unpriced ?? []` and counts the distinct id sets it was asked for.

  Every case is its own `it` with exact expected values. None may be left as a comment or an `expect(true)`.
  ```ts
  it('fills every open night and never touches a fixed one', () => {
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed: [{ day: 'sun', meal: ratatouille, sourceUrl: null, foods: [] }], pool: [cand(falafel), cand(pilaf), cand(soup)] }));
    expect(nights.map((n) => [n.day, n.kind])).toEqual([['mon', 'draft'], ['wed', 'draft']]);
  });
  it('never offers a dinner with an allergen, through its swap or a swapped-in food too', () => {
    const people = familyOfFive.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['tree nuts'] } : p));
    const swapNuts = { ...jambalaya, id: 'j2', vegSwap: { canonical: 'cashews', amountPerServing: 1, unit: 'oz', role: 'pantry' as const } };
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(almondCurry), cand(swapNuts)] }))).toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
  });
  ```
  Also write these out:
  - **Two-week rule and regulars.**
    - A dinner had 9 days ago is left out unless `regular`.
    - A regular still lands at most once a week.
  - **Verdicts**, each case named by its numbers:
    - retired (two answers of 1 of 5 liked) is left out;
    - "5 of 5 liked" (+30) beats an unanswered favorite (+12);
    - "3 of 5 liked" (+20) beats an unanswered favorite;
    - an unanswered favorite beats a favorite whose last answer was "1 of 5 liked";
    - "2 of 4 liked" counts as most (+20).
  - **Busy nights.**
    - A busy night gets only something quick, and gives `none_quick` when nothing is.
    - Busy nights are filled first: pilaf goes to Thursday, soup to Monday.
  - **Variety.**
    - No same protein two nights running when there is another choice.
    - The same protein is still used when nothing else is left, and the night carries `same_protein` with `side: 'before'`.
    - A leftovers night beside it sets no protein rule.
  - **Shares.** Shared fresh food scores and pantry basics don't: `shares.foods` is `['bell pepper', 'celery']` for jambalaya beside ratatouille.
  - **Won't-eat.** Counted once per person, and gone once a change is saved.
  - **No swap (P10), as a table:**
    - `noSwapPeople(chickenBake without vegSwap, familyOfFive)` → [Mom];
    - `noSwapPeople(jambalaya)` → [];
    - with a saved `personChanges` swap for Mom → [];
    - for a pescatarian, a fish dinner → [];
    - for `everyoneVegetarian` → [];
    - it matches `swapPeople` when a swap is saved;
    - a no-swap dinner loses to any other in-running dinner;
    - two no-swap favorites for two nights with other choices → at most one is drafted;
    - two no-swap favorites and nothing else for two nights → both are drafted, each carrying `no_swap` with Mom's id.
  - **Money.**
    - "Charges what the dinner adds": `addsCents` 1300 and the point `{ key: 'cost', points: -4, cents: 1300 }`.
    - No amount when the dinner's own food is unpriced.
  - **Budget.**
    - `budgetPass` trades the priciest night for a cheaper one, at most three times.
    - It never touches a frozen day, and reports the swapped days.
    - A week already past the cushion with no drafts: every candidate takes the same −40, so the picks are the same as without the budget, and are deterministic.
  - **New recipes.**
    - One new recipe goes on the weakest free night, never on a busy night unless quick.
    - None when `newCount` is 0 or `fresh` is empty.
    - A new recipe with an allergen is never placed.
    - A new recipe whose link matches a fixed night's `sourceUrl` (other spelling, trailing slash) is not in the running.
  - **Try another and keep.**
    - Try another changes only that night and never brings back a passed-over dinner.
    - Try another with nothing left keeps the pick and sets `exhausted`. After Tuesday changes and frees a dinner, Monday's `exhausted` is cleared.
    - A night left open stays open.
    - `keep`: a kept night stays; a kept night whose day got planned drops out; a kept night whose meal gained an allergen is re-picked.
  - **Cost budget.** A 40-meal pool and seven open nights → the stub saw at most 80 distinct sets.
  - **Edges.**
    - The same input gives the same output.
    - Empty input → `[]`. An open night with an empty pool → `none_left`.
- [ ] **Step 2:** `npx vitest run tests/unit/plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run it. Expected: PASS. Then the four checks.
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
- Consumes:
  - Task 3;
  - `buildList`, `ListInputs`, `listTotals`, `weekEntries`;
  - `cookedNights`, `isLeftover`;
  - `toMeal`, `toFacts`, `mealQuick`, `optionQuick`;
  - `isBasic`, `words`, `lovedScore`;
  - `dinnerDate`;
  - `ORGANIC_ROLES`, `matchDue`, `MatchRow`, `Choice`;
  - `RecipeDraft`, `RecipeOption`, `WeekMeal`, `MealRow`.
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
  export function planBase(o: {
    days: Day[]; weekStart: string; today: string; slot: string; weekMeals: WeekMeal[]; weekMealRows: Map<string, MealRow>;
    pool: MealRow[]; people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; busy: Day[];
    budget: { targetCents: number; cushionCents: number }; cost: PlanBase['cost'];
  }): PlanBase;
  // cost.ts
  /** The list total with these dinners added (servings null), exactly as /list will show it after "Use this week". */
  export function weekCost(raw: ListInputs, extra: Meal[]): { cents: number; unpriced: Set<string> };
  /** The scorer's cost function, memoised by the sorted meal ids. A new `raw` means a new function. `build` is a test seam. */
  export function costFn(raw: ListInputs, build?: typeof buildList): PlanBase['cost'];
  /** The foods "Prefer organic" applies to, built as useWeekList builds them. Empty when the switch is off. */
  export function organicFor(raw: ListInputs, meals: Meal[]): Set<string>;
  /** Fred Meyer foods of these dinners whose search is due (matchDue, with the organic set), in list order; [] with no store. */
  export function foodsToPrice(raw: ListInputs, meals: Meal[], now?: number): { foods: string[]; organic: Set<string> };
  ```
- **Rules:**
  - **`openNights`.** The days of `days` whose `dinnerDate(weekStart, d) >= today` and that have no row in `slot`, cooked or leftovers.
  - **`fixedNights`.** Rows in `slot`, in week order.
    - A cooked row gives `toMeal(row)`, its `source_url` and its `freshFoods`.
    - A leftovers row gives `meal: null, sourceUrl: null, foods: []`.
    - A row whose meal did not load is left out.
  - **`freshFoods`.** `words(canonical).join(' ')` for each line with a role in `FRESH_ROLES` that is not `isBasic`, each food once, in order.
  - **`rowCandidate`.**
    - `meal: toMeal(row)`, `sourceUrl: row.source_url`, `regular: row.is_regular === true`;
    - `quick: mealQuick(row)`, `minutes: toFacts(row).totalMinutes`;
    - `foods: freshFoods(meal)`, `isNew: false`, `loved: 0`.
  - **`draftMeal`.** `{ id, name, baseServings, ingredients, vegSwap, everyoneVegetarian: false, isFavorite: false, personChanges: [] }`.
  - **`newCandidate`.**
    - The id is `new:${urlKey(option.url)}` and `sourceUrl: option.url`.
    - `quick: optionQuick(option)`, `minutes: draft.totalMinutes`, `loved: lovedScore(option)`.
    - `isNew: true`, `regular: false`.
  - **`planBase`.** Assembles `PlanBase` from the above. `pool` is `rowCandidate` for every row, minus any row whose id is on a fixed night.
  - **`weekCost`.**
    - Run `buildList({ ...raw, entries: [...raw.entries, ...extra.map((meal) => ({ meal, servings: null }))] })`.
    - `cents = listTotals(items).totalCents`.
    - `unpriced` holds the canonicals of items that are not `haveIt` and have a null `estimateCents`.
    - `raw.entries` comes from `weekEntries`, which already skips leftovers rows and keeps doubled servings. This function never looks at `leftover_of`.
  - **`organicFor`.** With `raw.preferOrganic === true`: the canonicals of `fred_meyer` items (in `buildList` with these meals added) whose role is in `ORGANIC_ROLES`. This is the same set `useWeekList`'s `organicFoods` builds.
  - **`foodsToPrice`.** With `raw.locationId` set: the canonicals of `fred_meyer` items from these meals that are not `haveIt` and pass `matchDue(row, choice, now, organic)`. `row` is `raw.matches` for that location; `choice` is `raw.choices`. The organic set comes back with the foods, so the caller passes it to `requestMatches`.

- [ ] **Step 1: Failing tests.** Build `raw` in the style of `tests/unit/build-list.test.ts`, with `tacosRow`/`wm` from `tests/unit/leftover-fixtures.ts`.
  - **`openNights`:**
    - a Sunday-start week on Wednesday → Wed–Sat without rows;
    - a Monday-start week on Thursday → Thu–Sun;
    - today after the week → `[]`;
    - a leftovers row counts as taken; a row in another slot does not.
  - **`fixedNights`:** a leftovers row gives `meal: null`; a row with a missing meal is dropped.
  - **`freshFoods(jambalaya)`** keeps bell pepper and celery and drops olive oil and salt.
  - **`rowCandidate`:** `is_regular: true` → `regular: true`; `total_minutes: 25` → `quick: 'minutes'`; no facts → `quick: null`.
  - **`planBase`:** a doubled cooking row's meal is not in `pool`.
  - **`weekCost`:**
    - `weekCost(raw, []).cents` equals `listTotals(buildList(raw).items).totalCents`.
    - In product mode, a dinner that also needs the week's cilantro adds no second bunch. Assert the difference in cents.
    - An unmatched food is in `unpriced`. A have-it food adds nothing.
    - A doubled night costs exactly what `/list` costs for it, with the same `raw`.
  - **`costFn`:** gives the same answer for the same meals in another order, and calls `build` once (counter seam).
  - **`foodsToPrice`:**
    - no store → empty;
    - with a store: foods with no row, a row older than 24 h, or a row made with other words are due; a fresh row is not;
    - with `preferOrganic`, a produce food's row searched without organic words is due, and the food is in `organic`.
  - **Timing.** Time one `weekCost` on a realistic `raw`: seven dinners, staples, product mode. Write the number in the commit body (no assertion).
- [ ] **Step 2:** `npx vitest run tests/unit/plan-inputs.test.ts tests/unit/plan-cost.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run them. Expected: PASS. Then the four checks.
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
- Modify:
  - `lib/db/queries/weeks.ts`: add `export` to `bumpTimesPlanned`, nothing else.
  - `tests/unit/weeks-queries.test.ts`: move its local `stub` into `tests/helpers/sb-stub.ts`, unchanged, and import it from there. No assertion changes.

**Interfaces:**
- Consumes: `MealRow`, `Day`, `bumpTimesPlanned(sb, mealIds)`.
- Produces (new):
  ```ts
  /** Every saved meal that could be planned: favorites and any meal planned before. Named columns, never `steps`. Newest first, at most 500. */
  export async function listPlanMeals(sb: Sb, householdId: string): Promise<MealRow[]>;
  export interface AddResult { added: { id: string; day: Day; mealId: string }[]; skipped: Day[] }
  /** Inserts dinners on nights still empty; never replaces. A night already holding the same meal at the usual amount counts as added. */
  export async function addWeekMeals(sb: Sb, o: { householdId: string; weekId: string; slot: string; rows: { day: Day; mealId: string }[] }): Promise<AddResult>;
  /** Undo: deletes only rows still holding the meal that was added, at the usual amount. `kept` are the days it left alone. */
  export async function removeWeekMeals(sb: Sb, added: AddResult['added']): Promise<{ removed: Day[]; kept: Day[] }>;
  ```
- **Rules:**
  - **`listPlanMeals`.**
    - `.select(PLAN_COLUMNS)`: every `meals` column except `steps`, including `is_regular`.
    - `.eq('household_id', h)` and `.or('is_favorite.eq.true,times_planned.gt.0')`.
    - `.order('created_at', { ascending: false }).limit(500)`.
    - Returns the rows with `steps: null` filled in.
  - **`addWeekMeals`.**
    1. `upsert(rows.map(r => ({ household_id, week_id, day: r.day, slot, meal_id: r.mealId, servings_override: null, leftover_of: null })), { onConflict: 'week_id,day,slot', ignoreDuplicates: true }).select('id, day, meal_id')`. Rows that come back are added.
    2. For the days that did not come back, read those rows back: `.select('id, day, meal_id, servings_override, leftover_of').eq('week_id').eq('slot').in('day', missing)`.
       - A row holding the same meal, with `servings_override` and `leftover_of` null, is reported in `added` with its id. This covers a retry after a lost response.
       - Every other missing day goes to `skipped`.
    3. `bumpTimesPlanned` for the meals inserted in step 1 only. A failure there is caught and logged (`console.error('times_planned bump failed', message)`). It never fails the add.
  - **`removeWeekMeals`.** For each added row: `.delete().eq('id', id).eq('meal_id', mealId).is('servings_override', null).select('id')`.
    - A row that comes back is removed. No row back means the day is `kept`.
    - "Changed since" therefore means another dinner on that night, or a Cook double on it.
    - `times_planned` is not lowered.

- [ ] **Step 1: Failing tests.** The recorder records `[table, verb, payload, filters]`.
  - **`addWeekMeals`:**
    - It sends exactly the payload above, with `onConflict: 'week_id,day,slot'` and `ignoreDuplicates: true`.
    - The stub answers 2 of 3 rows. The read-back shows a different meal on the third day → that day is `skipped`, and `times_planned` is bumped for the two.
    - The insert answers no rows, and the read-back shows the same meals at the usual amount → all three are `added` with the read-back ids, and no bump.
    - A failing bump still resolves with the result.
  - **`removeWeekMeals`:** filters on `id`, `meal_id` and `servings_override is null`. A row the stub answers empty is `kept`.
  - **`listPlanMeals`:** the select string contains `is_regular` and not `steps`; the filters are as above; the rows have `steps: null`.
  - `weeks-queries.test.ts` is unchanged except for its import.
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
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
- Modify: `lib/recipes/import-url.ts`, `lib/recipes/search/spoonacular.ts`, `lib/recipes/search/fake.ts`, `lib/ai/schemas.ts`, `components/add-meal/api.ts`, `tests/unit/spoonacular.test.ts`, `tests/unit/import-url.test.ts`

**Interfaces:**
- Consumes:
  - `fetchGuarded`, `extractRecipeJsonLd`, `ExtractedRecipe`, `siteForHost`, `clampOption`, `httpUrl`, `isSpoonacularUrl`;
  - `findFlags`, `urlKey` (Task 3);
  - `listPeople`, `listMealsBySource`;
  - `requireHousehold`, `takeGate`, `holdCents('search')`, `newMeter`, `recordSearchCalls`;
  - `SourceLimitError`, `SearchMeter`, `fakeOn`;
  - `Cuisine`, `CUISINES` (Task 2);
  - `weekStartFor`.
- Produces:
  ```ts
  // import-url.ts (additive; existing callers unchanged)
  //   fetchGuarded gains an optional `onFinalUrl?: (url: string) => void`, called with the address it finally read.
  export async function fetchRecipePageAt(url: string, opts?: { timeoutMs?: number; maxBytes?: number }): Promise<{ html: string; finalUrl: string }>;
  // spoonacular.ts (new exports)
  export interface Lead { title: string; image: string; url: string; ingredients: string[] /* this request only */ }
  export const SPOON_CUISINES: Record<Cuisine, string>;
    // mexican 'Mexican', italian 'Italian', east_asian 'Chinese,Japanese,Korean,Thai,Vietnamese', indian 'Indian',
    // mediterranean 'Mediterranean,Greek,Middle Eastern', cajun 'Cajun', american 'American'
  /** 0, 20, 40, 60 or 80: (whole weeks between 2026-01-04 and weekStart) mod 5 × 20. */
  export function weekOffset(weekStart: string): number;
  export async function popularMains(opts: { cuisines: Cuisine[]; offset: number; meter?: SearchMeter }): Promise<Lead[]>;
  // discover.ts (new)
  export interface OwnPage { recipe: ExtractedRecipe; finalUrl: string }
  export async function readOwnPage(url: string): Promise<OwnPage | null>;
  export async function discoverNew(opts: { leads: Lead[]; people: Person[]; savedUrls: Set<string> /* urlKey'd */; want: number;
    read?: (url: string) => Promise<OwnPage | null> }): Promise<RecipeOption[]>;
  // schemas.ts (new)
  export const NewRecipesBodySchema;   // { cuisines: Cuisine[] (≤ 3, from CUISINES); want: 1 | 2 | 3 }
  // components/add-meal/api.ts (new)
  export const newRecipes: (cuisines: Cuisine[], want: 1 | 2 | 3) => Promise<{ options: RecipeOption[] }>;
  // route: POST /api/plan/new-recipes, maxDuration 30
  //   200 { options: RecipeOption[] } (source 'sites'; may be empty) · 400 bad_request · 401 · 402 cap_reached
  //   429 slow_down | busy | source_limit · 502 search_failed
  ```
- **`popularMains`.**
  - The request:
    - `GET https://api.spoonacular.com/recipes/complexSearch` with `type=main course`, `sort=popularity`, `number=20`, `offset`, `addRecipeInformation=true` and `fillIngredients=true`;
    - `cuisine=` joined from `SPOON_CUISINES`, only when `cuisines` is not empty;
    - the key goes in the `x-api-key` header, with a 6 s timeout and `cache: 'no-store'`, as `searchSpoonacular` does.
  - Never `excludeIngredients`, `intolerances` or `diet`.
  - Count `meter.spoonacularCalls++` when the request is sent. A 402 throws `SourceLimitError`; any other non-OK answer throws.
  - Each `Lead` holds:
    - `title`;
    - `image` (through `bestPhotoUrl`);
    - `url`: `sourceUrl` only. A lead with none, or one passing `isSpoonacularUrl`, is dropped;
    - `ingredients`: the `extendedIngredients[].original` strings.
  - Under `RECIPE_SEARCH_FAKE=1` it returns `fakeLeads()`.
- **`readOwnPage`.**
  - `fetchRecipePageAt(url, { timeoutMs: 5000 })`, then `extractRecipeJsonLd(html, finalUrl)` → `{ recipe, finalUrl }`.
  - A thrown fetch or no recipe → null.
  - Under `RECIPE_SEARCH_FAKE=1` it returns `fakeOwnPage(url)`.
- **`discoverNew`.**
  1. Drop leads whose `urlKey(url)` is in `savedUrls`, or that are not http(s).
  2. Drop leads where `findFlags(lead.ingredients, people)` has an `allergy` flag. These are Spoonacular's strings, held in memory only.
  3. Read pages in order, two at a time, at most **4 reads** per call.
     - Skip a page with no recipe, or with fewer than 3 ingredient strings.
     - Skip a page whose `finalUrl` passes `isSpoonacularUrl`.
     - Skip a page whose `urlKey(finalUrl)` is in `savedUrls`.
  4. Run `findFlags` **again** on the page's own ingredient strings. Drop on any `allergy` flag.
  5. Build the option from the page through `clampOption`:
     - `source: 'sites'`, `url: finalUrl`;
     - `site`: `siteForHost(host)?.name`, or the host without `www.`;
     - `title: lead.title`; `image: lead.image`, or the page's image when the lead has none;
     - `ingredients`, `steps`, `totalMinutes`, `rating`, `ratingCount` and `servings` from the page;
     - `likes: null`, `structured: null`.
  6. Stop at `want + 1` options. The extra one is a spare for Try another.
- **The route,** in order:
  1. `NewRecipesBodySchema.safeParse(await readJson(req))`, then `requireHousehold()`. A bad body gets 400.
  2. No `SPOONACULAR_API_KEY` and not faked → 200 `{ options: [] }`.
  3. `takeGate(ctx, holdCents('search'))`.
  4. `listPeople`.
  5. `savedUrls` = `urlKey` of every link from `listMealsBySource`.
  6. `popularMains({ cuisines, offset: weekOffset(weekStartFor(new Date(), household.week_start, household.time_zone)), meter })`, then `discoverNew`.
  7. In `finally`: `recordSearchCalls(sb, household.id, meter)`.
  8. Errors: `SourceLimitError` → 429 `{ error: 'source_limit' }`. Anything else → 502 `{ error: 'search_failed' }`.

  Logs carry only `e.message`: never titles, ingredients or people.
- **Fake** (`lib/recipes/search/fake.ts`):
  - `fakeLeads()` gives three leads:
    - 'Lemon orzo with peas' (budgetbytes.com);
    - 'Almond crusted cod' (simplyrecipes.com, with `'1 cup sliced almonds'` among its strings);
    - 'Sheet pan gnocchi' (pinchofyum.com).
  - `fakeOwnPage(url)` returns their pages with `finalUrl = url`. Each page has 4 or more ingredient strings and a rating. The orzo page is 25 min with ★ 4.8 from 2,140 ratings. The cod page also lists almonds.
  - Existing fixtures, and their order, are unchanged.
- **Client.** `newRecipes` uses the file's private `post`, so 402 and 429 map to the existing `Failure` kinds.

- [ ] **Step 1: Failing tests.**
  - **`import-url`:** a redirect chain reports the last address through `onFinalUrl`. Use the seam the existing redirect tests use. `fetchRecipePage` is unchanged.
  - **`discover`:**
    - a saved URL (other case, a trailing slash, a hash) is dropped;
    - a lead with an allergen in its strings is dropped with no page read (the reader is a spy);
    - an allergen only on the page is dropped after the read;
    - a page that redirects to `spoonacular.com` is dropped;
    - the option's `url` is the final address;
    - a page with no recipe is skipped and the next is read;
    - never more than 4 reads; at most `want + 1` results;
    - `structured` and `likes` are null, and `source` is `'sites'`;
    - a string only Spoonacular had is absent from `JSON.stringify(result)`.
  - **`spoonacular`:**
    - the URL carries `sort=popularity`, `type=main course`, `number=20` and the offset;
    - `cuisine` only when given, and `east_asian` expands to five names;
    - no `excludeIngredients`, `intolerances` or `diet`;
    - a 402 → `SourceLimitError`; the meter counts one;
    - `spoonacular.com` leads are dropped;
    - `weekOffset` differs for two different weeks, is stable for one week, and is always one of the five values.
  - **The route.** Mock as `tests/unit/draft-route.test.ts` does.
    - 401 without a user.
    - A bad body → 400, and `aiGate` is not called.
    - No key → 200 `{ options: [] }`, and `aiGate` is not called.
    - `cap` → 402, and Spoonacular is not called. `slow` → 429 `slow_down`.
    - `SourceLimitError` → 429 `source_limit`. A thrown search → 502.
    - `recordSearchCalls` runs in every path that reached Spoonacular.
    - The happy path returns the options.
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/recipes/import-url.ts lib/recipes/search/discover.ts lib/recipes/search/spoonacular.ts lib/recipes/search/fake.ts lib/ai/schemas.ts app/api/plan/new-recipes/route.ts components/add-meal/api.ts tests/unit/import-url.test.ts tests/unit/discover.test.ts tests/unit/new-recipes-route.test.ts tests/unit/spoonacular.test.ts
git commit -m "feat: find a new recipe through Spoonacular and read it from its own page" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: The words (pure) — review tier: **batched** (with Task 2)

**Files:**
- Create: `lib/domain/plan-words.ts`, `tests/unit/plan-words.test.ts`
- Modify:
  - `lib/domain/method.ts`: add `export` to `popularity`, nothing else.
  - `tests/unit/allergy-wording.test.ts`: add `lib/domain/plan-words.ts` to `strict`. Task 9 adds `components/plan`.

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
  export function budgetSwapLine(days: Day[]): string | null;
  export function addedLine(r: { added: Day[]; skipped: Day[]; dropped: Day[] }): { strong: string; rest: string | null };
  export function undoneLine(kept: Day[]): string | null;
  export const PLAN_COPY: { draftSub; restored; startOver; newRecipes; noNew; finding; nothingHead; nothingBody; findDinner;
    offlineUse; offlineOpen; loadFailed; saveFailed; nothingToAdd; undoFailed; busyNight; draftTag; alreadyPlanned;
    nothingToBuy; leftOpen; swapTail };
  ```
- **Copy (pinned by the tests):**
  - **`reasonLine`.** Keep the first two parts that apply, in this order, joined with " · ". It is never empty; the fallback is "A favorite".
    1. No swap: "{Mom} has no swap saved" ("{Mom and Son} have no swap saved").
    2. New: "New to you", then `loved` when there is one. Together they count as two parts.
    3. Quick on a busy night: "25 min, for a busy night" · "Slow cooker, for a busy night" · "Made ahead, for a busy night" · "No cooking, for a busy night".
    4. Regular: "A regular".
    5. Verdict: `verdictWords` without its " · N didn’t try" tail.
    6. Shares: "Uses Sunday’s peppers and celery", or with one food, "Uses Sunday’s cilantro".
    7. Rested: "Not had since Nov 8", or "Not made yet" when it was never had.
    8. Favorite: "A favorite".
  - **`whyLists.forIt`:**
    - "A regular in your house"
    - "{verdict words} · last had Nov 11"
    - "A favorite nobody has answered about yet"
    - "Uses the {a} and {b} you’re buying for {Sunday}"
    - "Quick enough for a busy night: {25 min | slow cooker | made ahead | no cooking}"
    - "New to you · {loved}"
    - "Not had since Nov 8"
  - **`whyLists.against`:**
    - "Adds about $19". When `priciest` and `drafted >= 2`, add ", the most of the four", with two to seven in words.
    - "Takes the week past your budget" / "Takes the week past your wiggle room"
    - "{Daughter (4)} won’t eat the {sausage}, and no swap is saved", one line per person
    - "{Mom} has no swap saved for this one"
    - "Chicken again, like the night before" / "… like the night after"
    - "Mexican again, like the night before"
  - **`openWhy`:** "Nothing quick enough in your favorites." / "Nothing else fits without repeating." / "You left this night open."
  - **`exhaustedLine('thu')`:** "That’s everything that fits Thursday."
  - **`addsLine`:** "Adds about $13", rounded to the dollar. With null: "Not priced yet".
  - **`entryLine`:** "Fills the 4 open nights. Nothing is saved until you say so." / "Fills the 1 open night. Nothing is saved until you say so."
  - **`meterNote`:**
    - In product mode: "With these 4 dinners. Fred Meyer prices today, whole packages." / "With this 1 dinner. Fred Meyer prices today, whole packages."
    - With no store: "With these 4 dinners." (`BudgetSentence` adds its own "Estimated total…").
    - With nothing drafted: no "With" line.
    - While pricing: "Getting Fred Meyer prices…" in place of the unpriced line.
    - When foods are unpriced and pricing is done: "3 foods aren’t priced yet, so this is a little low." / "1 food isn’t priced yet, so this is a little low."
  - **`useLine`:** "Adds 4 dinners. You can change any of them after." / "Adds 1 dinner. You can change it after." With 0: "Nothing to add yet."
  - **`budgetSwapLine`** (controller ruling P4):
    - no days → null;
    - one day: "Swapped Wednesday for a cheaper dinner to stay on budget.";
    - more: "Swapped Wednesday and Friday for cheaper dinners to stay on budget."
  - **`addedLine`:**
    - `strong`: "Added 4 dinners." / "Added 1 dinner.". With nothing added: "Nothing was added."
    - `rest`, first part: "Wednesday already had one, so we left it." / "Wednesday and Friday already had one, so we left them."
    - `rest`, then: " {Thursday} was left open." / " {Thursday and Friday} were left open." for `dropped`.
    - With nothing added, skipped or dropped: "Every night already had a dinner."
  - **`undoneLine`:** null / "Wednesday changed since, so we left it." / "Wednesday and Friday changed since, so we left them."
  - **`PLAN_COPY`:**
    - `draftSub`: "A draft. Nothing is saved until you tap Use this week."
    - `restored`: "Picked earlier today."
    - `startOver`: "Start over"
    - `newRecipes`: "New recipes"
    - `noNew`: "No new recipe this time. These are all from your own list."
    - `finding`: "Finding something new…"
    - `nothingHead`: "Nothing to plan from yet."
    - `nothingBody`: "Plan my week picks from your favorites. Add a few dinners you like and it will have something to work with."
    - `findDinner`: "Find a dinner"
    - `offlineUse`: "You’re offline. Your draft will keep until you’re back."
    - `offlineOpen`: "You’re offline. Plan my week needs a connection."
    - `loadFailed`: "Couldn’t load this week."
    - `saveFailed`: "That didn’t save. Try again."
    - `nothingToAdd`: "Nothing to add yet."
    - `undoFailed`: "We couldn’t undo that. Try again."
    - `busyNight`: "Busy night"
    - `draftTag`: "Draft"
    - `alreadyPlanned`: "Already planned"
    - `nothingToBuy`: "nothing to buy"
    - `leftOpen`: "Left open"
    - `swapTail`: " It goes on the list too."

- [ ] **Step 1: Failing tests.** One `it.each` per function, covering every string above, including:
  - at most two parts;
  - no "didn’t try" tail;
  - the singulars;
  - the `priciest` wording only with two or more drafted;
  - a third won't-eat person is still named;
  - "has no swap saved" comes first in the reason line.

  Then one loop over every output the table produced, asserting none matches `/\bsafe\b|nut-free|allergen|free of/i`.
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/plan-words.ts lib/domain/method.ts tests/unit/plan-words.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: say in a few words why each dinner was picked" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: The draft session and its storage (pure) — review tier: **full**

**Files:**
- Create: `lib/plan/session.ts`, `lib/plan/draft-store.ts`, `tests/unit/plan-session.test.ts`, `tests/unit/plan-draft-store.test.ts`
- Modify:
  - `lib/recipes/search/provider.ts`: the `steps` comment now says the phone's draft keeps them for the day, as Add a meal's draft does. Comment only.
  - `lib/signout.ts`: `OWN_KEYS` gains `/^plan:/` and `/^basket:plan-/`.
  - `tests/unit/signout.test.ts`: one case.

**Interfaces:**
- Consumes: Task 3 (`PlanBase`, `PlanInput`, `planWeek`, `placeNew`, `budgetPass`, `tryAnother`, `Night`); Task 4 (`newCandidate`); `loadDraft`, `saveDraft`, `clearDraft`; `RecipeOption`, `RecipeDraft`.
- Produces (all new):
  ```ts
  // session.ts — no React, no I/O, no clock (time comes in as `now`)
  export interface FreshEntry { option: RecipeOption; draft: RecipeDraft }
  export interface Session {
    epoch: number;                       // bumped by startOver; late answers from an older epoch are dropped
    nights: Night[]; rejected: PlanInput['rejected']; leftOpen: Day[];
    touched: Day[];                      // nights the person changed (Try another, Leave this night open)
    fresh: FreshEntry[]; newCount: 0 | 1 | 2 | 3;
    newState: 'off' | 'finding' | 'placed' | 'none'; findingDays: Day[]; findingUntil: number | null;
    priced: boolean; budgetPassDone: boolean; budgetSwapped: Day[];
    restored: boolean; savedByUrl: Record<string, string>;
  }
  export type SessionEvent =
    | { type: 'loaded'; base: PlanBase; stored: StoredDraft | null; newCount: 0 | 1 | 2 | 3; now: number }
    | { type: 'reloaded'; base: PlanBase }
    | { type: 'pricesLanded'; base: PlanBase }
    | { type: 'newAsked'; epoch: number; now: number }
    | { type: 'newArrived'; base: PlanBase; epoch: number; entries: FreshEntry[]; now: number }
    | { type: 'newFailed'; epoch: number }
    | { type: 'tick'; now: number }
    | { type: 'tryAnother'; base: PlanBase; day: Day }
    | { type: 'leaveOpen'; base: PlanBase; day: Day }
    | { type: 'setCount'; base: PlanBase; n: 0 | 1 | 2 | 3 }
    | { type: 'startOver'; base: PlanBase }
    | { type: 'saved'; url: string; mealId: string };
  export const FINDING_MS = 12_000;
  export function inputOf(base: PlanBase, s: Session): PlanInput;   // fresh → newCandidate, plus newCount, rejected, leftOpen
  export function step(s: Session | null, e: SessionEvent): Session | null;
  export function toStored(s: Session, weekStart: string, madeOn: string): StoredDraft;
  // draft-store.ts
  export interface StoredDraft { v: 1; weekStart: string; madeOn: string; newCount: number; nights: Night[];
    rejected: PlanInput['rejected']; leftOpen: Day[]; touched: Day[]; fresh: FreshEntry[]; savedByUrl: Record<string, string>;
    budgetPassDone: boolean }
  export const draftKey: (householdId: string, weekStart: string) => string;   // `plan:${householdId}:${weekStart}`
  /** zod. A rejected value (other version, week, day, broken shape) is removed from storage and gives null. */
  export function loadStored(householdId: string, weekStart: string, today: string, storage?: Storage | null): StoredDraft | null;
  export function saveStored(householdId: string, d: StoredDraft): void;
  export function clearStored(householdId: string, weekStart: string): void;
  export const NEW_COUNT_KEY = 'basket:plan-new-count';                         // '0'…'3', default 1
  export function readNewCount(storage?: Storage | null): 0 | 1 | 2 | 3;
  export function writeNewCount(n: 0 | 1 | 2 | 3, storage?: Storage | null): void;
  ```
- **`step` rules:**
  - **`loaded`.**
    - With a stored draft: `planWeek(inputOf(base, restoredSession), stored.nights)`, with `restored: true`. Restore `touched`, `fresh`, `savedByUrl` and `budgetPassDone` too.
    - Without one: `planWeek(input)`.
    - `newState`: `off` when `newCount` is 0; `placed` when the restored `fresh` already fills it; `none` otherwise, until `newAsked`.
  - **`reloaded`** (realtime, or the pool re-read): `planWeek(input, s.nights)`. Kept nights stay, nights no longer open drop out, and a meal that left the running is re-picked. Nothing else moves.
  - **`pricesLanded`:**
    1. `nights = planWeek(input, s.nights)` with every night kept: amounts and points change, the picks don't.
    2. Then, if `!budgetPassDone` and the week is past target + cushion (`base.cost` of the drafted meals): run `budgetPass(input, nights, s.touched)` once. Store `budgetSwapped`, and set `budgetPassDone = true` whether or not anything swapped.
    3. Never a second pass on its own. A later `pricesLanded` only re-scores.

    This is controller ruling P4.
  - **`newAsked`:** `newState = 'finding'`, `findingUntil = now + FINDING_MS`. `findingDays` are the nights `placeNew` would take: the lowest-total non-busy draft nights, one per wanted recipe.
  - **`newArrived`:**
    - Dropped when its `epoch` is not `s.epoch` or `newState` is not `finding`; that covers a late answer after the deadline or after Start over.
    - Otherwise add the entries, `placeNew`, and set `newState`: `placed` if any were placed, else `none`. `findingDays` becomes `[]`.
  - **`newFailed`** (same epoch): `none`, and `findingDays` becomes `[]`.
  - **`tick`:** while `finding` and `now >= findingUntil` → `none`. The saved picks under the placeholders show.
  - **`tryAnother` / `leaveOpen`:** add the day to `touched`, then apply `tryAnother(...)` or `planWeek(input with leftOpen + day, s.nights)`.
  - **`setCount`:**
    - Raising it keeps `fresh`, and the hook sends `newAsked` if more are needed.
    - Lowering it turns the surplus new-recipe nights (latest days first) back into saved picks: `planWeek(input with fewer fresh, keep minus those nights)`.
    - 0 → `off`.
  - **`startOver`:** `epoch + 1`, and `rejected`, `leftOpen`, `touched`, `budgetSwapped` and `restored` are cleared. `fresh` and `savedByUrl` are kept. Then a fresh `planWeek`, with `budgetPassDone` kept as it was.
  - **`saved`:** `savedByUrl[url] = mealId`.
  - While `s` is null, every event except `loaded` is ignored: `step` returns null. So the signature is `step(s: Session | null, e): Session | null`.

- [ ] **Step 1: Failing tests** (`plan-session.test.ts`, with a tiny `base` built from `lib/fixtures/plan.ts`):
  - `loaded` with no store drafts every open night. With a store from today it keeps those nights and sets `restored`.
  - `reloaded` after Wednesday got planned elsewhere drops Wednesday and leaves the others identical.
  - `pricesLanded`:
    - The first landing with the week past the cushion swaps the priciest **untouched** night and reports it in `budgetSwapped`.
    - The same, after `tryAnother` on that night, leaves it alone.
    - A second `pricesLanded`, still over, swaps nothing more.
    - A landing that is under budget sets nothing.
  - Out of order:
    - `newArrived` after `tick` past the deadline is dropped;
    - `newArrived` from an old epoch after `startOver` is dropped;
    - `pricesLanded` before `loaded` is ignored.
  - `setCount` 2 → 1 keeps one new-recipe night. `setCount` 0 → `off` and none.
  - `tryAnother` and `leaveOpen` mark the day touched.
  - `saved` fills `savedByUrl`, and `toStored` carries it.
  - **`draft-store`:**
    - a draft from yesterday, another week, `v: 2` or a broken shape → null, and the key is removed;
    - a good draft round-trips;
    - `draftKey` has the shape above;
    - `readNewCount` defaults to 1 and ignores junk; `writeNewCount` stores `'2'`.
  - **`signout`:** `plan:h1:2026-11-29` and `basket:plan-new-count` are removed.
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/plan/session.ts lib/plan/draft-store.ts lib/recipes/search/provider.ts lib/signout.ts tests/unit/plan-session.test.ts tests/unit/plan-draft-store.test.ts tests/unit/signout.test.ts
git commit -m "feat: the Plan my week draft session as a pure state machine, kept on the phone for the day" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 9: The draft screen — review tier: **batched** (with Task 11)

**Files:**
- Create: `app/(app)/week/plan/page.tsx`, `components/plan/usePlanDraft.ts`, `components/plan/PlanScreen.tsx`, `components/plan/PlanNight.tsx`, `components/plan/NewRecipesControl.tsx`
- Modify:
  - `lib/useWeekList.ts`: add `raw` to the returned object, nothing else.
  - `components/BottomNav.tsx`: return null for `/week/plan` too.
  - `e2e/screens/later.ts`: one screen.
  - `tests/unit/allergy-wording.test.ts`: `...sourceFiles('components/plan')` joins `strict`.

**Interfaces:**
- Consumes:
  - Tasks 3–8;
  - `useWeekData`, `useWeekList` (`raw`);
  - `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `mealPhotoSrcs`;
  - `requestMatches`, `draftFromOption` (client), `newRecipes`;
  - `cuisineOf`, `busyDays`, `useOffline`;
  - `BudgetSentence`, `Segmented`, `Photo`, `ScreenHeader`, `SkeletonLines`, `Loading`, `ErrorBanner`;
  - `dayNote`, `leftoverRowNote`, `cookNightOf`, `factsLine`, `siteName`.
- Produces (new):
  ```ts
  export interface PlanMeal { meal: Meal; row: MealRow | null; option: RecipeOption | null; photo: string | null;
    facts: MealFacts; sourceUrl: string | null; site: string | null }
  export function usePlanDraft(household: Household): {
    state: 'loading' | 'ready' | 'empty' | 'error' | 'offline';
    days: Day[]; busy: Day[]; slot: string; fixed: Fixed[]; weekMeals: WeekMeal[]; session: Session | null;
    meals: ReadonlyMap<string, PlanMeal>; people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; today: string;
    cost: { cents: number; unpriced: number; pricing: boolean; exact: boolean };
    offline: boolean;
    tryAnother(day: Day): void; leaveOpen(day: Day): void; setNewCount(n: 0 | 1 | 2 | 3): void; startOver(): void; retry(): void;
  };
  ```
- **The hook: thin wiring around `step`.** It holds the session in a `useReducer`.
  - **Load.**
    - `useWeekData(household)` gives the week, rows, the week's meals, people and busy lists.
    - `useWeekList(household, data?.week.id ?? null).raw` gives the list inputs.
    - Read the pool with `listPlanMeals`, plus `listVerdicts(sb, h)`, `listDinnerDates(sb, h, { slot })`, and `mealPhotoSrcs` for the pool.
    - Values: `slot = household.slots[0] ?? 'dinner'`, `busy = busyDays(data.busy.every, data.busy.thisWeek)`, `today = todayIn(household.time_zone)`.
    - Build `planBase(...)` with `costFn(raw)`. Memoise it on `raw` identity and the pool.
    - Dispatch `loaded` **after the skeleton has painted**: in an effect, behind `setTimeout(0)`. `planWeek` never runs in a render body.
  - **Re-read on change.** When `useWeekData`'s `changes` increments (any household change, `meals` and `people` included), re-read the pool (single-flight), then dispatch `reloaded`.
  - **Screen state.**
    - `empty` when the pool has no favorite and no liked meal.
    - `error` or `offline` **only while there is no week data at all**: `offline` when `useOffline()` says so, otherwise `error`.
    - A failed background reload keeps the draft on screen (`useWeekData` keeps `data` and sets `error`).
  - **Save.** After every change: `saveStored(toStored(session))`, on this phone only.
  - **Prices** (product mode only).
    - After `loaded` and after each change: `foodsToPrice(raw, draftedMeals)`.
    - Call `requestMatches(foods, organic)` for foods not yet asked this session, at most 120 foods per session.
    - Merge the returned rows into the `raw` the hook holds; the newer `fetchedAt` wins, keyed by `locationId|canonical`.
    - Then dispatch `pricesLanded`.
    - `cost.pricing` is true while a request is out. A `limited` or failed answer stops asking for this session.
    - With no store, no request is made.
  - **New recipes.**
    - Ask only when `newCount > 0`, online, the pool is not empty, and the session wants more than `fresh` has. At most once a minute.
    1. Dispatch `newAsked`.
    2. Call `newRecipes(top 3 cuisines of the pool by cuisineOf count, newCount)`.
    3. For the options in order, until `newCount` are drafted: `draftFromOption(option)`. That is the existing gated AI call, never made for the spare. Skip a draft whose `mealFlags` has an allergy.
    4. Dispatch `newArrived` with the entries, or `newFailed` on 402, 429, an empty answer, or offline.
    - A one-second interval dispatches `tick` while `finding`.
  - **Tapping nights.** `tryAnother`, `leaveOpen`, `setNewCount` (also `writeNewCount`) and `startOver` dispatch their events.
- **The screen** (artboards 02, 03, 05, 08; colours by the token table):
  - **Page.** `app/(app)/week/plan/page.tsx` is a server component like `/week/add`:
    - `metadata = { title: "Plan my week" }`;
    - `getMyHouseholdOnce()`, and `redirect('/onboarding')` without one;
    - render `<PlanScreen household />`.
  - **Header.** `ScreenHeader title="Plan my week" back={{ href: "/week", label: "Close", icon: "close" }}`.
    - Under it: `PLAN_COPY.draftSub` (`text-small text-ink-soft`).
    - When `restored`: "Picked earlier today." and a ghost **Start over**.
  - **Meter**, on the page with no card:
    - `<BudgetSentence totalCents={cost.cents} targetCents={budget} cushionCents={cushion} exact={cost.exact} totalTestId="plan-total" />`;
    - then the `meterNote` lines (`text-small text-ink-soft`);
    - then `budgetSwapLine(session.budgetSwapped)` in a `role="status"` region that stays mounted (`data-testid="plan-budget-swap"`).
  - **New recipes row** (`NewRecipesControl`): the label "New recipes" and `<Segmented label="New recipes" options={None,1,2,3} …/>`. While `newState === 'none'` and the count is not 0, `PLAN_COPY.noNew` sits under it.
  - **The seven days.** An `ol` in `days` order of `PlanNight` items (`li`, `data-testid="plan-night-{day}"`), `gap-2`. The kinds:
    - **draft** (`bg-surface rounded-md p-3`):
      - Top row: the day (`text-label bk-caps text-ink-soft`), then "Busy night" on a busy night, then the "Draft" tag on the right.
      - A full-width `button` with `aria-label="{Day}: {name}. Why this dinner"`. It holds `Photo crop="thumb" className="w-14 shrink-0 rounded-sm"`, then the name (`line-clamp-2 break-words text-small font-semibold`).
      - Under the name: `reasonLine` (`text-label font-semibold text-ink`), then the note (`text-label text-ink-soft`): `[dayNote(meal, people, null, sourceUrl), minutes, site for a new recipe].join(" · ")`.
      - Foot: `Button variant="ghost"` "Try another" with `Shuffle` (`shrink-0`), then `addsLine` (`bk-price text-small text-ink-soft`). The amount is hidden while pricing and null.
      - When `exhausted`: Try another is `aria-disabled`, and `exhaustedLine` plus a `quietLink` **Search** sit under it.
    - **fixed** (`bg-sunk rounded-md`): the day, the thumb, the name, and "Already planned · {dayNote with the row's servings_override and double}".
    - **leftovers** (`bg-sunk`): "Leftovers", then "`leftoverRowNote(meal.name, cookDay)` · nothing to buy".
    - **open** (dashed, as `OpenDay`): "Left open · {openWhy}", with a `quietLink` **Search** to `/week/add?day={day}&slot={slot}`.
    - **finding**, for each day in `findingDays`: a `bg-sunk` 56 px square, `PLAN_COPY.finding` and `<SkeletonLines lines={1} size="small" />`.
  - **Loading:** seven `<SkeletonLines lines={2} size="small" />` rows and `<Loading label="Working out your week" />`.
  - **Empty:** `nothingHead` (`text-heading`), then `nothingBody`, then a ghost `ButtonLink` **Find a dinner** to `/week/add?day={first open night}&slot={slot}` (to `/week` when no night is open).
  - **Error:** `ErrorBanner message={PLAN_COPY.loadFailed} actionLabel="Try again"`.
  - **Offline:** `ErrorBanner message={PLAN_COPY.offlineOpen} actionLabel="Try again"`.
  - The bottom bar and the Why sheet come in Task 10.
- **`e2e/screens/later.ts`:** add `{ name: "plan-week", path: "/week/plan", setup: (page) => expect(page.getByTestId("plan-night-sun").or(page.getByText("Nothing to plan from yet."))).toBeVisible() }`. The layout audit and the proof shots then cover the screen in both looks.

- [ ] **Step 1: Implement.** Write the hook, then the components and the page.
- [ ] **Step 2:** Run `npx vitest run tests/unit/design-guard.test.ts tests/unit/allergy-wording.test.ts`. Expected: PASS.
- [ ] **Step 3:** Run the four checks. Screen behaviour is driven in Task 12.
- [ ] **Step 4: Commit**

```bash
git add "app/(app)/week/plan/page.tsx" components/plan lib/useWeekList.ts components/BottomNav.tsx e2e/screens/later.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: the Plan my week draft screen" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 10: Why this dinner, and Use this week — review tier: **full**

**Files:**
- Create: `components/plan/WhySheet.tsx`, `lib/plan/use.ts`, `lib/plan/added.ts`, `tests/unit/plan-use.test.ts`, `tests/unit/plan-added.test.ts`
- Modify: `components/plan/usePlanDraft.ts`, `components/plan/PlanScreen.tsx`, `components/plan/PlanNight.tsx`

**Interfaces:**
- Consumes:
  - `addWeekMeals`, `AddResult` (Task 5);
  - `listPeople`, `getMeals`, `toMeal`, `listMealsBySource`, `saveMeal`, `mealFlags`;
  - `urlKey`, `draftMeal`;
  - `dinnerDate`, `todayIn`;
  - `whyLists`, `addedLine`, `useLine`, `PLAN_COPY` (Task 7);
  - `swapPeople`, `joinNames`, `factsLine`, `Sheet`.
- Produces (all new):
  ```ts
  // lib/plan/use.ts — named add…, not use…, so the hooks lint rule never mistakes it for a hook
  export interface AddDraftResult extends AddResult { dropped: Day[] }
  export async function addDraftToWeek(sb: Sb, o: { householdId: string; weekId: string; weekStart: string; today: string; slot: string;
    nights: Night[]; fresh: ReadonlyMap<string, RecipeDraft> /* by new-recipe id */; savedByUrl: Record<string, string> /* mutated */;
    onSaved?: (url: string, mealId: string) => void }): Promise<AddDraftResult>;
  // lib/plan/added.ts
  export const ADDED_KEY = 'basket:plan-added';
  export const ADDED_MS = 60_000;
  export interface AddedNote { added: AddResult['added']; skipped: Day[]; dropped: Day[]; at: number }
  export function markAdded(n: Omit<AddedNote, 'at'>, storage?: Storage | null, now?: number): void;  // sessionStorage
  export function readAdded(storage?: Storage | null, now?: number): AddedNote | null;            // kept until ADDED_MS old, then removed
  export function clearAdded(storage?: Storage | null): void;
  // usePlanDraft gains
  use(): Promise<void>; saving: boolean; saveError: boolean;
  // WhySheet
  export function WhySheet(props: { day: Day; night: Extract<Night, { kind: 'draft' }>; meal: PlanMeal; people: Person[];
    ctx: WordsCtx; onTryAnother: () => void; onLeaveOpen: () => void; onClose: () => void }): JSX.Element;
  ```
- **`addDraftToWeek`,** in order:
  1. **Past nights.** Leave out any night whose `dinnerDate(weekStart, day) < today`; those days go to `dropped`.
  2. **Fresh reads.** Read `listPeople(sb, householdId)` and the drafted saved meals with `getMeals(sb, ids)` (at most seven rows), in parallel.
     - A saved meal that no longer exists goes to `dropped`.
     - So does any meal where `mealFlags(toMeal(freshRow), freshPeople)` has an allergy flag.
     - A new recipe is checked the same way, on `draftMeal(draft)`.
  3. **New recipes.** For each new-recipe night, in order:
     - Reuse `savedByUrl[url]`.
     - Otherwise reuse a saved meal whose `urlKey(source_url)` matches, from one `listMealsBySource` read. That covers the other phone, or an earlier try that saved it.
     - Otherwise `saveMeal(sb, householdId, { ...draft, isFavorite: false })`, which saves the photo link and credit from `draft.photo`. Record the id with `onSaved`.
     - A failed save drops that night into `dropped`.
  4. **Insert.** Call `addWeekMeals` **once** with every remaining night. Its error propagates.
- **The hook's `use()`.**
  - It is guarded by a `useRef` flag set synchronously on entry, not only by state, so a fast double tap runs once.
  - It is disabled while saving, while offline, while `newState === 'finding'`, and with no draft night.
  - On success: `clearStored`, `markAdded(result)`, then `router.replace('/week')`.
  - On error: `saveError = true`. The session is kept. `savedByUrl` was updated through `onSaved` (dispatched as `saved` and stored), so a retry never saves a second copy.
- **Bottom bar** (artboards 02, 08), in `barBottom`:
  - `Button variant="main" busy={saving} busyLabel="Adding…"` reading "Use this week", with `disabled:opacity-45`.
  - Under it, `useLine(drafted)` (`text-small text-ink-soft`, centred).
  - While finding, `PLAN_COPY.finding` replaces the use line and the button is disabled.
  - Offline, `PLAN_COPY.offlineUse` replaces it and the button is disabled.
  - With `saveError`, `<ErrorBanner message={PLAN_COPY.saveFailed} />` sits above the button.
- **Why sheet** (artboard 04). It opens from a draft night's top button.
  - `Sheet label="Why this dinner" title="Why this dinner"`, then "{Wednesday} · draft".
  - The thumb, the name, and `factsLine(meal.facts, site)`.
  - "For it" (`text-label bk-caps text-ink-soft`) with a `Check` icon on each line. "Against it" with a `Minus` icon on each line. An empty list hides its heading.
  - When `swapPeople(meal, people).length > 0 && meal.vegSwap`: a `bg-sunk rounded-md p-3` box with "**{joinNames}: {swap} instead.**" plus `PLAN_COPY.swapTail`.
  - Ghost **Try another** and **Leave this night open**. Both close the sheet.
  - `quietLink` "Open the full recipe" with `target="_blank" rel="noopener noreferrer"`, when there is a `sourceUrl`.

- [ ] **Step 1: Failing tests.**
  - `addDraftToWeek`, with the stand-in client from `tests/helpers/sb-stub.ts` and `listPeople`, `getMeals`, `listMealsBySource` and `saveMeal` mocked:
    - a person gains a tree-nut allergy between draft and tap → that night is not written and is in `dropped`;
    - a drafted meal gains almonds in its ingredients → dropped;
    - a drafted meal gains a swap with an allergen, saved for one person → dropped;
    - a drafted meal was deleted → dropped, and the others are still added;
    - a night before today → dropped;
    - a new-recipe save failure → the others are still added;
    - a second call with the same `savedByUrl` makes no `saveMeal` call;
    - a saved meal with the same link (other spelling) is reused, with no `saveMeal`;
    - `addWeekMeals` is called once;
    - `saveMeal` gets `isFavorite: false`.
  - `added`:
    - a round-trip works;
    - a note read twice within 60 s is still there;
    - after 60 s it is null and removed;
    - `clearAdded` removes it;
    - no storage → no throw.
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/plan lib/plan/use.ts lib/plan/added.ts tests/unit/plan-use.test.ts tests/unit/plan-added.test.ts
git commit -m "feat: why this dinner, and Use this week without replacing anything" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 11: On This week — the button, the "Added" line with Undo, "A regular" — review tier: **batched** (with Task 9)

**Files:**
- Create: `components/plan/PlanEntry.tsx`, `components/plan/AddedLine.tsx`, `tests/unit/added-line.test.tsx`, `tests/unit/meal-sheet-regular.test.tsx`
- Modify: `components/WeekScreen.tsx`, `components/MealSheet.tsx`

**Interfaces:**
- Consumes: `openNights` (Task 4); `entryLine`, `addedLine`, `undoneLine`, `PLAN_COPY` (Task 7); `readAdded`, `clearAdded`, `ADDED_MS` (Task 10); `removeWeekMeals` (Task 5); `updateMeal`; `Switch`.
- Produces (new):
  ```ts
  export function PlanEntry(props: { open: number }): JSX.Element;      // the parent renders it only when open > 0
  export function AddedLine(props: { sb: Sb; note: AddedNote; onUndone: (kept: Day[]) => void; onChanged: () => Promise<void> }): JSX.Element;
  ```
- **`WeekScreen`:**
  - **PlanEntry.** It sits inside `section[aria-label="Dinners"]`, above the pinboard grid. Render it when `data` is loaded and `openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot }).length > 0`.
    - `ButtonLink variant="ghost" href="/week/plan" className="w-full"` with `CalendarPlus` and "Plan my week", `data-testid="plan-week"`.
    - Then `entryLine(n)` (`text-small text-ink-soft`, centred).
    - "Build shopping list" stays the one main action.
  - **AddedLine.**
    - On mount, `readAdded()` → state. Render it **inside the existing `role="status"` `week-status` region**, above the verdict card.
    - A `bg-sunk rounded-md` row: the strong part (`font-bold`), the rest, and a ghost **Undo** (44 px). `data-testid="plan-added"`.
    - It leaves when the note is 60 s old (a timeout for the time remaining) or after Undo. Leaving This week and coming back within that time shows it again.
    - **Undo:** `removeWeekMeals(sb, note.added)`, then `clearAdded()`, then `reload()`. Kept days → `setNotice(undoneLine(kept))` through the week's existing notice. A failure keeps the line, with `PLAN_COPY.undoFailed` in it.
- **`MealSheet`:** the "A regular" row goes right after the "Open the full recipe" link and before Ingredients, artboard 07's order.
  - `<div className="flex items-center justify-between gap-3" data-testid="regular-row">`: "A regular" (`text-small font-semibold`) over "Fine to plan every week." (`text-small text-ink-soft`, with an `id` for `describedBy`), and `<Switch checked={regular} label="A regular" describedBy=… onChange=…>`.
  - A tap flips the local state at once, then runs `run(() => updateMeal(sb, meal.id, { is_regular: on }).then(() => undefined), "That didn’t save. Try again.")`. On failure the switch snaps back to `meal.is_regular`.
  - The leftovers sheet (`LeftoverSheet`) does not get the row.

- [ ] **Step 1: Failing tests** (jsdom, in the style of `tests/unit/meal-sheet-allergy-swap.test.tsx`):
  - `added-line.test.tsx`:
    - it renders "Added 3 dinners." and "Wednesday already had one, so we left it.";
    - Undo calls `removeWeekMeals` with the added rows, then `onChanged`;
    - kept days reach `onUndone`;
    - a rejected removal shows "We couldn’t undo that. Try again.";
    - it is gone 60 s after `at` (fake timers).
  - `meal-sheet-regular.test.tsx`:
    - the switch is named "A regular" and reflects `is_regular`;
    - a tap calls `updateMeal(…, { is_regular: true })`;
    - a rejection snaps it back and shows "That didn’t save. Try again.".
- [ ] **Step 2–4:** Watch the tests fail, implement, see them pass, then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/plan/PlanEntry.tsx components/plan/AddedLine.tsx components/WeekScreen.tsx components/MealSheet.tsx tests/unit/added-line.test.tsx tests/unit/meal-sheet-regular.test.tsx
git commit -m "feat: Plan my week on This week, the Added line with Undo, and A regular" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 12: End to end — review tier: **full**

**Files:**
- Create: `e2e/plan-week.spec.ts`
- Modify: `e2e/helpers/db.ts`
  ```ts
  /** Saves these meals as favorites for the test user's household (the user's own session), with facts. Returns ids by name. */
  export async function seedFavorites(email: string, meals: { meal: Meal; minutes?: number | null; method?: CookMethod | null; regular?: boolean }[]): Promise<Record<string, string>>;
  ```
  It seeds from `lib/fixtures/plan.ts`, with `PLAN_FACTS` for minutes and method.

**Header:**
- `test.use({ serviceWorkers: "block" })`.
- `beforeEach`: `routeFoodImages(page)`, then `pinToday(page, "sun")`. Every night of the week is then from today on, and tonight is Sunday.
- Each test makes its own household with `createHousehold`.
- Week rows are counted through `clientFor(email)`.
- `newCountOff(page)` is a helper: `page.addInitScript` writes `basket:plan-new-count` = `'0'`.

**Tests:**
1. **Draft and use.**
   - Setup:
     - seed all nine fixtures (`FAMILY` has no allergies);
     - `newCountOff`;
     - `addFavoriteToDay(page, { day: "sun", name: "Ratatouille with brie" })`. That leaves eight candidates for six nights.
   - On `/week`, `plan-week` reads "Fills the 6 open nights. Nothing is saved until you say so." Tap it.
   - Expect "Plan my week", `plan-total`, a "Draft" row for Mon–Sat, and "Already planned" on Sunday.
   - The `week_meals` count stays 1 through all of these:
     - opening the draft;
     - **Try another** on Monday: its name changes, Tuesday's does not;
     - closing with ×;
     - reopening: "Picked earlier today." shows, with the same nights.
   - Keep tapping Try another on Monday until "That’s everything that fits Monday." shows. That takes at most three taps, and Try another is then disabled.
   - Tap **Use this week** → back on `/week`. `plan-added` reads "Added 6 dinners.", six tiles are filled, and Sunday is still the ratatouille.
2. **Undo.** Continuing test 1, tap **Undo**: the six go and Sunday stays.
3. **Undo after a change.**
   - Add the draft. The partner (`joinAsPartner`) cooks one added night double through the database (`cookDouble`).
   - **Undo** on the owner's phone leaves that night alone, and the notice reads "{Day} changed since, so we left it."
4. **Two phones, live.** The owner opens the draft. The partner runs `addFavoriteToDay(partner, { day: "wed", name: "Tuscan white bean soup" })`. Within 5 s, the owner's Wednesday reads "Already planned".
5. **Two phones, stale.**
   - Hold the owner's realtime with `page.routeWebSocket(/\/realtime\/v1\/websocket/, …)`, using the `hold` pattern from `e2e/leftovers.spec.ts`. The partner fills Wednesday.
   - The owner taps **Use this week** → `plan-added` reads "Wednesday already had one, so we left it."
   - Wednesday's tile is the partner's soup, and there are 7 week rows.
6. **Allergy at the door.**
   - `createHousehold` with `FAMILY` where Daughter (4) has `allergies: ["tree nuts"]`. Seed falafel, pilaf and almondCurry.
   - The draft never contains "Almond curry".
   - No text on the screen matches `/safe|allergen|nut-free|free of/i`.
7. **Allergy mid-draft.**
   - Open the draft, then hold realtime.
   - Through the database, give Son an allergy that matches one drafted dinner (chickpeas, for falafel).
   - Tap **Use** → that night is not written, and `plan-added` says "{Day} was left open."
8. **New recipe, placed and used.**
   - With New recipes on 1 (the default), one row reads "New to you" within 10 s, and "Almond crusted cod" never shows.
   - Make the week insert fail once: `page.route` on the first POST to `/rest/v1/week_meals` answers 500.
   - **Use this week** → "That didn’t save. Try again." Tap again → success.
   - Exactly one new `meals` row has the lemon orzo link, with `is_favorite` false, `total_minutes` 25 and a `rating` from the page.
9. **New recipes off and refused.**
   - Choose **None** → no row reads "New to you".
   - With None set before opening, no request goes to `/api/plan/new-recipes` (`page.on("request")`).
   - With the route stubbed to answer 402, and once more stubbed to 429: "No new recipe this time. These are all from your own list." shows and every open night is drafted.
10. **Busy night.** Mark Thursday busy through the database (`setBusyChoice`, as `busy-nights.spec.ts` does). The draft's Thursday reads "Busy night" and is pilaf or chili, "… for a busy night".
11. **Leftovers.** Cook Sunday's ratatouille double to Tuesday through the database (`cookDouble`). Tuesday reads "Leftovers" and "… · nothing to buy", and it is not drafted.
12. **Money matches the list, with estimates (no store).**
    - Read `plan-total` just before **Use this week**.
    - After the tap, `openList(page)` → `listTotal(page)` shows the same amount.
13. **Money matches the list with a store, and the budget pass** (controller ruling P4).
    - Setup:
      - `chooseStore(page)` under the Kroger fake;
      - `setBudget(page, { target: 5, wiggle: 0 })`;
      - seed only `chickenBake` and `eggScramble`;
      - plan every night but Monday by hand with `seedDinnerOnDay` (no-ingredient meals).
    - Before prices land, Monday shows "Chicken thigh bake" (it wins the tie by name). Hold `/api/kroger/match` with `page.route` until that has been seen.
    - Release the hold. Within 10 s, `plan-budget-swap` reads "Swapped Monday for a cheaper dinner to stay on budget." and Monday shows "Egg scramble".
    - Trigger a second price landing: the partner's phone changes a staple, so realtime reloads the list. 5 s later the swap line still names only Monday, and no other night has changed.
    - **Use this week**, then the `/list` total equals the `plan-total` read before the tap.
    - Variant: tap Try another on Monday while the match is held, then release → `plan-budget-swap` stays empty.
14. **A regular.** Open Sunday's dinner and flip the "A regular" switch. Reload: it is still on, and `meals.is_regular` is true.
15. **Empty.** A household with no favorites shows "Nothing to plan from yet." **Find a dinner** goes to `/week/add?day=sun&slot=dinner`.
16. **Offline after opening.** With the draft open, `context.setOffline(true)` → **Use this week** is disabled, and "You’re offline. Your draft will keep until you’re back." shows.
17. **Opened offline.** Load `/week` first, then `context.setOffline(true)`, then go to `/week/plan` → "You’re offline. Plan my week needs a connection." with **Try again**.
18. **Slow phone.** Chromium projects only (skip the others with `test.skip`): `cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 })`. With nine favorites, the first `plan-night-mon` draft row is visible within 3 s of navigation. If this fails, lower `POINTS.costShortlist` to 5 before trying anything cleverer, and say so in the commit body.
19. **Both looks, 360 px.** For `light` and `dark` (`setLook`):
    - at 360×780, Try another, each New recipes radio and Use this week are at least 44 px both ways;
    - `document.documentElement.scrollWidth <= 360`;
    - screenshots go to `e2e/screenshots/{project}/plan-draft-{look}.png` (full page) and `plan-why-{look}.png` (Why sheet open).

- [ ] **Step 1:** Write the helper and the spec.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/plan-week.spec.ts`. Expected: PASS on every project.
- [ ] **Step 3:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/layout.spec.ts e2e/week.spec.ts e2e/busy-nights.spec.ts e2e/leftovers.spec.ts` (the shared screens). Expected: PASS.
- [ ] **Step 4: Commit**

```bash
git add e2e/plan-week.spec.ts e2e/helpers/db.ts
git commit -m "test: Plan my week end to end: money, two phones, allergies, new recipes, both looks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 13: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1: Doc edits.**
  - `premium-pass.md`: after the phase (b) list, add "**Phase (c) rollout list**". Each item is shot in Butter and in Cast Iron:
    - the "Plan my week" button on This week;
    - the draft screen, with its drafted, already-planned, leftovers, left-open, finding and exhausted rows;
    - the budget swap line;
    - the New recipes control;
    - the Why this dinner sheet;
    - the "Added" line with Undo;
    - the "A regular" row on the dinner sheet.
  - `basket-design.md`: under "Non-goals (v1)", add one dated line after "Meal suggestions…": "2026-12: Plan my week (family phase c) drafts from the household's own favorites with plain rules; see docs/superpowers/specs/2026-11-26-family-phase-c-design.md."
  - `post-launch-backlog.md`: add these items:
    - "Plan next week from Saturday (needs a next-week view)"
    - "Share a draft between phones"
    - "Saved cuisine and protein tags if the word lists prove weak"
    - "Cook double as a Plan my week reason"
    - "Variety for the vegetarian swap (Mom can get black beans three nights running: the rule reads only the main protein)"
  - `package.json`: `"version": "0.3.0"`. That is the next minor after phase (b)'s 0.2.0. If `main` is ahead of that when this is released, use the next minor after `main`.
- [ ] **Step 2:** Run the four checks, then commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Plan my week in the redesign rollout list; version 0.3.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller): whole-branch review** on the advisor model, against the Review Focus list. The gates:
  - By reading: no code path in `components/plan` or `lib/plan` writes to the database except `addDraftToWeek` and Undo's `removeWeekMeals`.
  - `git diff aa01cd3 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|[0-9.]rem\b|env\('` finds nothing outside tests.
  - `git ls-files .superpowers` is empty.
  - The full suite runs once: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
  - `family-c` is pushed and CI is green.
  - Then tag `c-ready`.

---

## Release (controller only)

1. **Order.** `main` must already contain phase (b): `git merge-base --is-ancestor aa01cd3 origin/main`. If it does not, either release phase (b) first by its own plan (0020 applied by hand, deploy, verify), or ship both in this window with **0020 applied before 0021**, both before the deploy.
2. **Bring main in.** If `origin/main` moved, `git merge origin/main` into `family-c`; never rebase. Then run the four checks and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`, push, and wait for CI to go green.
3. **Ask the owner first:** "Phase (c) is ready. It adds one column (`meals.is_regular`) to the live database before the new code goes out. The live app ignores it. OK to apply it now?" Wait for a yes.
4. **Apply 0021 by hand, before the deploy.**
   - Read the production migration history with the Supabase MCP `list_migrations`. Confirm 0020 is there and 0021 is not.
   - Run the file in one transaction: `psql "<production connection string from the Supabase dashboard; never from a .env file>" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0021_plan_my_week.sql`. The MCP `execute_sql` with the file's body also works.
   - If the 5 s lock timeout fires, nothing was applied. Run it again a little later.
   - Record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0021', 'plan_my_week') on conflict do nothing;`.
   - Check it two ways:
     - `select is_regular from public.meals limit 1;` in SQL;
     - **through the API** as a signed-in user (`select=is_regular` on `meals` with a user's session), so a stale API schema cache is caught before the deploy. If the API says the column is unknown, run `notify pgrst, 'reload schema';` and check again.
   - Run the security advisors (`get_advisors`). Expect no new findings.
5. **Fast-forward main:** `git checkout main && git pull --ff-only && git merge --ff-only family-c && git push origin main`. If `--ff-only` refuses, go back to step 2.
6. **Verify the deploy.**
   - The Vercel production deployment for the pushed commit reaches READY (`list_deployments` / `get_deployment`).
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - `/week/plan` answers 307 to `/login` when signed out, which shows the route exists.
7. **Tell the owner,** in plain words:
   - What to tap: This week → **Plan my week** → **Try another** on a night → tap a night to see why → **Use this week** → **Undo** if wanted. Also the **A regular** switch on a dinner.
   - What departs from the approved design:
     - Plan my week now keeps Mom covered: at most one dinner a week without her swap, and it says so.
     - It may swap one untouched night once to stay on budget when prices arrive, and says which.
     - Opened with no signal, it now says "You’re offline. Plan my week needs a connection." instead of opening from what the phone has.
   - The two-phone check: make a draft on one phone, add a dinner on the other, then tap **Use this week** on the first and check nothing was replaced.

---

## Changes from the designers' plan

1. **Base, branch and order.** Built on `family-c`, which includes phase (b), after the premium redesign. The old "Stream 1 / stream 2" text, its guards on 0009/0010 and the "wait for b" step are gone; everything is on the branch. `.superpowers/` is git-ignored. *Why:* phases (a) and (b) are finished.
2. **Migration 0011 → 0021.** It is additive and re-runnable. It opens with `set local lock_timeout = '5s'`. Its header has the `psql -1` command and the `schema_migrations` record. It is applied by hand before the deploy, with the owner's OK, and checked through the API too. *Why:* 0016–0020 exist, and 0020 set this standard.
3. **Design system.**
   - The old plan's inline-hex allowance and "No dark styles" are removed.
   - Everything uses live tokens and `components/ui`, in both looks, with accent only on the main action and design-guard green.
   - Every artboard colour is mapped to a named token. The green why line, the links and the outlined button become ink. The star is not built.
   - The budget sentence sits on the page, not in a card.

   *Why:* the redesign shipped, and raw hex fails `design-guard.test.ts`.
4. **`BudgetMeter` → `BudgetSentence`.** No bar, and no "On budget" pill. *Why:* the live budget is a sentence ("No bar, pill, meter or red").
5. **Live UI names.**
   - DayRow, `MealThumb`, `pillButton` and `primaryButton` are gone. The week is `MealTile`/`OpenDay`/`TonightHero`.
   - The entry sits at the top of the Dinners section, because the live week has no visible "Dinners" heading.
   - The "Added" line lives in the week's existing `role="status"` region.
   - The bottom nav hides on `/week/plan`, as it does on `/week/add`.
6. **Spend guard names.**
   - The old `requireHouseholdWithinCap` (gate first) becomes the live `requireHousehold` → validate → key check → `takeGate(ctx, holdCents('search'))`.
   - Refusals use the `gateResponse` codes `cap_reached`/`slow_down`/`busy`.
   - Spoonacular is billed with `newMeter`/`recordSearchCalls`.
   - `/api/kroger/match` is capped by `kroger_spend` (400 a day), not `ai_gate`.

   *Why:* that is how `/api/recipes/search` is gated today.
7. **Pricing.**
   - With no store, the draft never calls `/api/estimates`. *Why:* it is AI-gated, and "Plan my week itself never needs AI".
   - With a store, the draft asks with the list's own organic set and the list's own "is this search due" rule, at most 120 foods per session. *Why:* otherwise the draft total and the list could differ.
8. **Spoonacular storage.**
   - Only the title, the image and the recipe page's **final** address leave the route. No id is stored. A lead that is, or redirects to, a `spoonacular.com` page is dropped.
   - The likes are never shown, so the design's "♥ 2,340 likes" variant is dropped. A new recipe shows the page's own rating, or "New to you" alone.
   - The link is kept because the live `draftFromOption` keeps `sourceUrl` for every option, and here it is the page we read ourselves.

   *Why:* the owner's stricter rule, and the draft lives on the phone for a day, past Spoonacular's 1-hour cache limit.
9. **`Meal.isRegular` → `PlanCandidate.regular`.** *Why:* it keeps `toMeal` and every `Meal` fixture and test unchanged. The switch writes with the existing `updateMeal`, so there is no `setRegular`.
10. **No `isBasic` move.** `lib/plan` works out each candidate's fresh foods, and its quick rule through b's `mealQuick`, before the scorer runs. *Why:* `lib/domain` stays pure without moving code.
11. **Sales left to phase (d).** There is no `sales` input and no `sale` point yet. *Why:* YAGNI. Phase (d) adds both, with its data.
12. **Try another with nothing left keeps the dinner** and shows "That’s everything that fits {Day}." with Search. "Exhausted" clears when another night frees a dinner. *Why:* that is what artboard 05 shows, and it never loses a dinner.
13. **`planWeek(input, keep)` and a pure session (`lib/plan/session.ts`).** They replace "prune" and serve restore, realtime and price landings, so a night the person touched never reshuffles. A failed background reload keeps the draft on screen.
14. **Automatic budget pass when prices land (controller ruling P4).**
    - When prices arrive and the week is past the budget plus the wiggle room, one budget-trade pass runs.
    - It changes only nights the person hasn't touched with Try another or Leave this night open.
    - It says what it did: "Swapped Wednesday for a cheaper dinner to stay on budget."
    - It never runs a second time on its own.

    *Why:* the spec's budget trade was otherwise inert on a first draft, whose prices land late.
15. **Vegetarian cover (controller ruling P10).**
    - A dinner with meat or fish that gives a vegetarian member no swap, and has no meatless version, takes a strong penalty (−50).
    - The draft holds at most one such night a week, unless a night has no other candidate.
    - Its reason says so plainly: "Mom has no swap saved".

    *Why:* nothing in the approved points table stopped a week of "Mom: no swap yet". This adds a row to the approved table, so the owner is told at release.
16. **Opened offline (controller ruling P15).**
    - Opening the screen with no signal shows "You’re offline. Plan my week needs a connection." with Try again.
    - A draft already on screen stays when the signal drops, with Use this week off.

    *Why:* the live `useWeekData` has no offline cache, so there is nothing on the phone to draft from. This departs from the approved "opens from what the phone has", so the owner is told at release.
17. **A different new recipe each week.** Spoonacular is asked with an offset that turns over weekly (0–80). *Why:* otherwise the same "new" recipe comes back every Sunday.
18. **"Finding something new…" has a 12 s deadline on the phone.**
    - Use this week waits while it shows.
    - A late answer is dropped.
    - With New recipes on 2 or 3, every night that may change shows the placeholder.
    - The route's `maxDuration` is 30.

    *Why:* the design left a tap during finding undefined.
19. **Use this week, hardened.**
    - Meals and people are re-read fresh for the allergy check, and a deleted or changed meal is dropped.
    - A night that passed midnight is dropped.
    - A new recipe is matched by link to a meal already saved (by either phone) before saving.
    - A double tap is blocked by a ref.
    - A retry after a lost response reports the dinners as added, not skipped.
    - A failed `times_planned` bump never fails the add.
20. **Name rules.** A meat word in a dinner's name counts only when the dinner has a meat or fish line, so "Mushroom burgers" are not beef. A verdict tie ("2 of 4 liked") counts as most, as phase (a)'s Favorites order counts it.
21. **"Find a dinner"** goes to `/week/add?day={first open night}`. *Why:* `/week/add` needs a day.
22. **Undo's "changed since"** means another meal on that night, or a Cook double on it. The "Added" line stays for its full minute, even across a trip away from This week.
23. **The switch** is the live `Switch`: a native checkbox with `role="switch"` in a 48 px label, not a `button`. *Why:* the shared component already passes the audits.
24. **e2e.**
    - It uses the live helpers: `createHousehold`, `joinAsPartner`, `pinToday`, `setLook`, `addFavoriteToDay`, `clientFor`, `chooseStore`, `setBudget`, `openList`.
    - It runs as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
    - It checks the draft total against `/list`, with and without a store; this is the one spec that picks a store, under the Kroger fake.
    - The screen joins `e2e/screens/later.ts`, so the layout audit and proof shots cover it in both looks.
25. **New recipe credit.** The new recipe's row names its site, as artboard 03 shows ("… · 40 min · Budget Bytes").
26. **Size.** 13 tasks. The old draft-screen task is split into the pure session (Task 8, full review) and the screen (Task 9). Each task ends with the four checks and one commit. Release is a controller-only section.
