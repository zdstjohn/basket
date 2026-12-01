# Family Features Phase (e) Implementation Plan — Use it up

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent says which foods won't last (typed, or tapped from recent lists). Basket lists the saved dinners that use the most of them, and **+** puts one on the next open night. Those foods count as "I have it" on this week's list only. Search cards and Plan my week favour dinners that use them.

**Architecture:**
- **Data.** One small household table, `week_use_up` (migration 0022). It is read and written with the signed-in user's session under row-level security. It joins the realtime publication.
- **Two matchers, on purpose** (`lib/use-up/match.ts`, pure):
  - a **strict** one (`coversItem`) decides which list rows are not bought. It never covers a pantry, frozen or staple row;
  - the **generous** "Fits this week" matcher (`sharedIn`, extracted from `sharedFoods`) finds dinners, reading every line a dinner buys (`mealLines`).
- **The list.** "I have it" for these foods is worked out inside `buildList`. Nothing is written to `week_item_state`, so taking a food off puts its row straight back with its price.
- **Allergies: warn first (owner Q1).** An allergen dinner is listed with its flag lines. **+** opens the allergy warning that Favorites already uses, now shared as `AllergyWarning`, and writes only after "Add anyway" on the warning the person actually saw. Only Plan my week's drafts leave allergen dinners out.
- **Plan my week.** The scorer gets the use-up matcher as a function argument (`PlanBase.usesUp`), the same way it gets cost. A use-it-up food scores once a week. `lib/domain` stays pure.
- **No AI and no paid call of its own.** "Search recipes with these" only fills the search box. The search itself is the existing gated route, and it runs only when the person taps Search.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase Postgres/RLS/Realtime (user session only), Vitest, Playwright, pgTAP. No new dependencies.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-e-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-e-questions.md`. These are copies of the designers' files. Every recommended answer applies: Q1 = A, Q2 = A, Q3 = A.
- The artboards, by absolute path: `/home/claude/basket-redesign/family/e/e-mockups.png` and `/home/claude/basket-redesign/family/e/canvas/project/01-Week-Use-Up.dc.html` … `06-Use-Up-Elsewhere.dc.html`.
  - Their **layout and copy bind**.
  - Their **colours do not**: see "Artboard colour → token" below.
  - Names, amounts and prices in them are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md` (owner, 2026-11-26):
  - All phase (e) screens are approved, and every designer's recommended answer applies.
  - Q1 (phase a): an allergen recipe can be added after a clear warning, everywhere a recipe is added. "Pick a different dinner" is the main button, with the add button below it.
  - Q4: a disliked dinner is never suggested.
- `docs/superpowers/specs/2026-11-26-family-phases.md`.
- The plan review `.superpowers/sdd/plan-review-e.md` (P1–P18) and the controller's rulings on it. P1: owner Q1 applies. P3: staples are never covered. Tasks 4–7 run one after another.

The design and the decisions bind. Where this plan and the design disagree, the design wins. The exceptions are cases where the design conflicts with the live code, or where the controller ruled. Those are listed under "Changes from the designers' plan" at the end. If an executor finds a disagreement that is not ruled there, stop and tell the controller.

**Base and branch:**
- Work in `/home/claude/basket-fe` on branch `family-e`. It was cut from live `main` at `21b6cc4`. Phases (a), (b) and (c) are live on it.
- `node_modules` is a symlink: never reinstall.
- Merges from `main` are controller-only and never a rebase.
- `.superpowers/` is already git-ignored. Never commit it.

**Migration:**
- The file is `supabase/migrations/0022_use_it_up.sql`. The design's "0012" and the phase overview's "0011" both mean 0022.
- It is additive and re-runnable. It is safe under `psql -1` on the live database, and safe for the code on `main`, which never names the table.
- It is applied by hand **before** the deploy (see Release). The new list code reads the table on every load, so the deploy must not go out first.

**Spend guard (S1):** this phase adds no paid route and no paid call.
- "Search recipes with these" is a link that fills the search box.
- The search runs through the existing `POST /api/recipes/search`, gated as it is today: `requireHousehold` → validate → key check → `takeGate(ctx, holdCents('search'))` → `newMeter`/`recordSearchCalls`. It runs only when the person taps Search.
- The Use it up screen does **not** mount `useWeekList`. That hook starts Fred Meyer lookups and AI price estimates, and the screen needs neither.

**Spoonacular:** this phase stores nothing from Spoonacular: no id, title, image, ingredient or fact. The "Uses up:" line on a search card is worked out in the browser from the card's existing data, the same way "Shares … with this week" is today. Nothing is fetched from spoonacular.com.

**Env:** none new.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Check `node_modules/next/dist/docs/` before writing a page or reading `searchParams`.
- No Supabase service-role key. Every database call uses the signed-in user's session and row-level security.
  - **Never open `.env*` files.**
  - Never run `supabase db reset`, `supabase stop` or `migration repair`.
  - If applying 0022 to the shared local database, or any other step, is refused by a permission check, stop and report to the controller. Do not work around it.
- Migrations only add. Nothing existing is dropped, renamed or tightened.
- `lib/domain/*` is pure: no imports from `lib/db`, `lib/recipes`, `lib/use-up`, `lib/plan`, React or Next.
  - `lib/use-up/match.ts` and `lib/use-up/words.ts` are pure too. They may import `lib/recipes/search/overlap.ts` and `toMeal`, as `lib/plan/inputs.ts` does.
  - `lib/recipes/search/overlap.ts` never imports `lib/use-up`, because `match.ts` imports it.
- **Not a pantry.**
  - At most 12 foods per week, each 1–40 characters, stored lower case and trimmed.
  - Two foods with the same words (`foodKey`) count as one. A food with no letters ("2%", "7", an emoji) does nothing, like an empty box.
  - Nothing carries to another week. No amounts, no dates, no reminders.
- **When in doubt, buy it.** Only `coveringFoods` (strict) may mark a list row "using it up". It never covers:
  - a row whose role is `pantry` or `frozen`;
  - a row with `Staples` among its sources (controller ruling P3);
  - an "always have" row.

  A row it does not match stays on the list.
- **Old shapes keep working.** `ListInputs.useUp` is optional and read as `raw.useUp ?? []`, because a list cached on a phone before this release has none. `PlanBase.usesUp` is optional too.
- **Allergies: warn first (owner Q1; controller ruling P1).**
  - An allergen dinner is listed in "Dinners that use them" with its phase (a) flag lines, and its **+** label carries `cardFlagText`, as on Favorites.
  - **+** re-reads the meal and the people fresh. Any allergy flag opens `AllergyWarning`, whose main button is "Pick a different dinner" and second button "Add anyway". Nothing is written until "Add anyway".
  - `addToNextNight` writes only when the fresh allergy flags have the same `flagsKey` as the warning the person acknowledged. A warning that grew in the meantime is shown again.
  - Search cards show "Uses up:" on allergen cards too, as the design does, but an allergen card gets **no use-up boost** in the order.
  - Plan my week's existing exclusion is untouched: its drafts never hold an allergen dinner.
  - Wording rule: no "safe", "nut-free", "allergen-free", "no allergens" or "free of" in this phase's code, copy or comments. `components/use-up/*` and `lib/use-up/*` join the strict list in `tests/unit/allergy-wording.test.ts` (`components/flags/*` already is). Inside them, never write `--bk-safe-…` inline: use `screenEnd` / `barBottom` from `lib/ui.ts`.
- **Nothing about people goes to a third party.** Use-up foods are household data. They reach a search request only when the person taps Search on a box the link filled. Nothing is logged.
- **Writes.**
  - Every write failure reaches the user, in words (copy below).
  - A write that should change a row and changes none throws `new Error("That didn’t save.")`, as `lib/db/queries/busy.ts` does.
  - Nothing is written optimistically. A chip shows as added once the insert answers; a failed re-read after a good insert is not reported as a failed save.
- **Design system (live):**
  - Use only these:
    - `components/ui`: `Button`, `ButtonLink`, `IconButton`, `Chip`, `TextField`, `ScreenHeader`, `ErrorBanner`, `Loading`, `SkeletonLines` (`size="small"`), `SkeletonTile`, `Toast`, `Icon`;
    - `Sheet`, `AllergyBox` (inside the shared `AllergyWarning`), `MealTile`, `FlagLines`;
    - the `--bk-*` tokens through their utilities;
    - `lib/ui.ts`: `ghostButton`, `quietLink`, `screenEnd`.
  - `tests/unit/design-guard.test.ts` stays green.
    - No raw hex.
    - No `rem` and no `env()`.
    - Bracket tokens have no spaces (`pb-[var(--bk-safe-bottom)]`).
    - Use `min-h-11`, never a fixed `h-`/`size-` 9–13 on a control.
  - Both looks (Butter and Cast Iron, `data-look` light/dark/auto) come from tokens only, with no `dark:` overrides.
  - **Accent only where allowed:** the one filled main action per screen, the active tab, and the "Tonight" label.
    - The Use it up screen has no filled main action, so links, chips, the "Uses N:" line and the Search button are ink.
    - The allergy sheet's "Pick a different dinner" is that sheet's one filled action, as on Favorites.
  - Reduced motion: only the existing `bk-press`, `bk-fade-in` and `bk-skeleton`. No new keyframes.
  - Lucide icons only: `Plus`, `Search`, `X`, `ChevronLeft`.
- **Artboard colour → token** (every artboard hex):

| Artboard | Where | Token |
|---|---|---|
| `#17201B` | text | `text-ink` |
| `#5B6560`, `#4A544F`, `#6B756F`, `#9AA39D` | secondary text, the week line, notes | `text-ink-soft` |
| `#FFF` | rows, chips, the input | `bg-surface` (`Chip`, `TextField`, `MealTile`) |
| `#F7F8F5` | page | `bg-ground` |
| `#1F7A4D` | "Use it up" / "Change" links, `+`, recent-food taps, "Search recipes with these" | `quietLink` / `IconButton` (`bg-sunk`, as Favorites) / `ghostButton` (never accent) |
| `#134D31` | "Uses 3:", chip text, "Added … to Thursday." | `text-ink font-semibold` |
| `#E6F2EB` | chosen-food chips; the "On budget" pill | `Chip` (`bg-surface`); the pill is not built (`BudgetSentence` has none) |
| `#D5DBD5` | outlined buttons, the input | `border-line-strong` (via `ghostButton` / `TextField`) |
| `#E3E7E2`, `#E8EBE7`, `#DDE3DE` | hairlines | `border-line` / `divide-line` |
| `#EEF0ED`, `#F0F2EF`, `#EDF0EC` | "Add a photo" box, the status box | `Photo`'s own placeholder; `bg-sunk` |
| `#C9D1C9` | grey loading rows | `SkeletonLines size="small"` |
| `#E8A13A` | favorite star | not built (`MealTile` uses `Bookmark` in ink) |
| `#A6261B` | "That didn’t save. Try again." | `text-error` |

- Touch targets are at least 44 px both ways. Inputs use 16 px text (`TextField` does). Contrast is at least 4.5:1 in both looks. No sideways scroll at 360 px. Use real `button`/`a`/`label` elements.
- **Copy is fixed where quoted**, with curly apostrophes and quotes as written. All of this phase's sentences live in `USE_UP_COPY` and the line functions in `lib/use-up/words.ts` (Task 2), except the Plan my week words (Task 7).
- Existing tests keep passing. An existing assertion may change only where a task says so; list each changed assertion in the commit body.
- Every task ends with:
  - `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks");
  - **one** commit ending with the two trailer lines below.
  - pgTAP runs as `npx supabase test db` against the shared local stack.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand.
  - If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body.
  - **Shard-safe:** CI is moving to three e2e shards. Every test makes its own household with `createHousehold`. No test depends on another test, on order, or on shared rows.
  - Never pick a Fred Meyer store, and never send a cart. A delete in any household wakes every open page, so never assert that no reload happened.
- Steps marked **controller** are not the implementer's.
- **Review tier** is on every task. `full` means its own review; `batched` means it is reviewed with the task named beside it.

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **A food wrongly hidden from the list.**
   - "cheese" must not hide feta; "chicken" must not hide chicken thighs or a whole chicken; "cream" must not hide sour cream or cream cheese; "onion" must not hide green onions; "peppers" must not hide bell peppers, and the reverse.
   - "tomatoes" must not hide canned diced tomatoes; "spinach" must not hide frozen spinach; "milk" must not hide this week's staple milk.
   - "spinach" does hide "baby spinach".
   - A covered row adds nothing to the budget, a store tab's total or the Fred Meyer review and cart.
   - A list cached before this release opens unchanged.

   → Tasks 2 and 3.
2. **"I need it" that doesn't stick.**
   - The row is covered by two spellings ("pepper" and "peppers", added on two phones at once).
   - The row also has the stored "I have it" flag.
   - The other phone already took the food off.
   - The phone is offline in the shop.

   Expected: one tap puts the row back to buy, or the user is told why not. → Task 3.
3. **An allergen dinner added without its warning.**
   - **+** never writes one without the sheet. That includes an allergy added on the other phone while the screen or the sheet is open: the warning is shown again.
   - Plan my week never drafts one and never gives one use-up points.

   → Tasks 4, 5, 7 and 8.
4. **Two phones, and the edges of the week.** Each of these must hold:
   - The 12th and 13th foods added at the same moment on two phones → one is refused, by the database.
   - The same food from both phones → one row.
   - **+** when the other phone just filled that night → nothing replaced, and it says so.
   - **+** after midnight passes with the screen open → never last night.
   - A new week starts empty.
   - One zucchini going soft never makes three zucchini dinners score, or leaves all three unbought.

   → Tasks 1, 4 and 7.
5. **A paid call nobody asked for.** Opening Use it up, adding foods and following "Search recipes with these" make no `/api/recipes/search`, `/api/estimates`, `/api/kroger/match`, `/api/meals/draft` or `/api/plan/new-recipes` request until Search is tapped. → Tasks 5, 6 and 8.

---

## File Structure

```
supabase/migrations/0022_use_it_up.sql        NEW  week_use_up, its 12-food rule, RLS, realtime
supabase/tests/rls_test.sql                   (mod) the 0022 block; plan(N) raised
lib/db/types.ts, lib/db/rows.ts               (mod) week_use_up; UseUpRow
lib/recipes/search/overlap.ts                 (mod) sharedIn (Task 2); sortByOverlap gains use-up (Task 6)
lib/use-up/match.ts                           NEW  cleanUseUp, foodKey, coversItem, coveringFoods, mealLines, usesFoods, recentFresh, rankByUse, checkAdd, searchHref
lib/use-up/words.ts                           NEW  USE_UP_COPY and the line functions
lib/use-up/put-back.ts                        NEW  putBack, OfflineError ("I need it")
lib/use-up/add.ts                             NEW  nextOpen, flagsKey, addToNextNight (+, with the fresh allergy check)
lib/use-up/actions.ts                         NEW  addFood, removeFood, planDinner (the screen's three actions)
lib/use-up/cache.ts                           NEW  cachedUseUp (offline chips from the list's cache)
lib/db/queries/use-up.ts                      NEW  listUseUp, addUseUp, removeUseUp
lib/domain/list.ts                            (mod) ListItem.usingUp?
lib/useWeekList.ts                            (mod) ListInputs.useUp?, buildList covers rows, loads + subscribes, needIt
components/ListRow.tsx, ListSheet.tsx, ListScreen.tsx   (mod) " · using it up", "I need it" on such a row, the toasts
components/flags/AllergyWarning.tsx           NEW  the warning sheet, lifted out of FavoritesBrowser and shared
components/FavoritesBrowser.tsx               (mod) uses AllergyWarning; exports MadeLine
components/ui/Chip.tsx                        (mod) optional disabled and className
components/use-up/UseUpLine.tsx               NEW  (Task 4)
components/use-up/useUseUp.ts, UseUpScreen.tsx, UseUpDinners.tsx   NEW  (Task 5)
app/(app)/week/use-up/page.tsx                NEW
components/WeekScreen.tsx                     (mod) UseUpLine after BusyLine
components/BottomNav.tsx                      (mod) hidden on /week/use-up
components/flags/FlagLines.tsx                (mod) cardLines knows "usesUp"
components/add-meal/SearchTab.tsx, AddMealScreen.tsx, app/(app)/week/add/page.tsx   (mod) "Uses up:" line; q prefill; use-up read
lib/add-meal-saved.ts                         (mod) startQuery
lib/domain/plan.ts, lib/domain/plan-words.ts  (mod) the use_up point and its words
lib/plan/inputs.ts, components/plan/usePlanDraft.ts   (mod) planBase builds usesUp from raw.useUp
tests/unit/allergy-wording.test.ts            (mod) lib/use-up and components/use-up are strict
e2e/use-it-up.spec.ts                         NEW
e2e/screens/later.ts                          (mod) the Use it up screen joins the layout audit
docs/…, package.json                          (mod) Task 9
```

**Live names this plan relies on (checked against `21b6cc4`):**
- The list:
  - `buildList(raw: ListInputs)` and `ListInputs` live in `lib/useWeekList.ts`. `buildList` calls `buildShoppingList` (`lib/domain/list.ts`), then works out Fred Meyer products for every Fred Meyer row, have-it rows included.
  - `buildShoppingList` merges staples into the same rows. A staple's row has `'Staples'` in `sources`.
  - `listTotals`, `reviewLines` (`lib/list/review.ts`), `keysToCheck` and the Fred Meyer lookup effect all skip `haveIt` rows. The cart review and send read `reviewLines`.
  - `useWeekList(household, weekId)` returns `update`, `updateMany`, `reload`, `offline`, `raw` and more. Its one subscription is `subscribeHousehold(household.id, [11 tables], …)`. `trimForCache(raw, foods)` keeps every other field of `raw`. `updateMany` writes flags from `raw.itemState` (`mergeFlags`, `writeFlags` in `lib/list/state.ts`), never from the built row.
  - `foldItemState(itemState)` is in `lib/list/state.ts`.
- List components:
  - `ListRow` has its "always have" tail at `components/ListRow.tsx:123` and exports `displayName(canonical)`.
  - `ListSheet` shows "I need it" / "I have it" through `onHave(!item.haveIt)` (`components/ListSheet.tsx:118-124`). It is the only door to "I need it".
  - `ListScreen` has `run(fn, change?)`, the "Skipped, you have them · N" `<details data-testid="skipped">`, and `Toast` (`tone: "ok" | "bad"`).
- Allergy warning: `FavoritesBrowser` holds `warning: { meal, flags }`. Its `Sheet label="Allergy" title={meal.name}` has `AllergyBox flags people`, a main `Button` "Pick a different dinner", then a ghost `Button` `{anywayLabel}` (`components/FavoritesBrowser.tsx:338-357`). `AddMealScreen` passes `` anywayLabel={`Add to ${label} anyway`} ``. `cardFlagText(meal, people)` and `flagsOf` are in `components/flags/FlagLines.tsx`. `Flag` is `{ kind, food, found, often, people }` (`lib/domain/flags.ts`).
- Weeks and meals:
  - `useWeekData(household)` (`components/useWeekData.ts`) → `{ sb, data: WeekData | null, error, live, changes, reload }`. `WeekData` has `week`, `weekMeals`, `meals`, `photos`, `people`, `lastWeek: { id, count } | null` and `busy`. It has no offline cache.
  - `openNights({ days, weekStart, today, weekMeals, slot })` (`lib/plan/inputs.ts`).
  - `addWeekMeals(sb, { householdId, weekId, slot, rows })` → `AddResult { added, skipped, alreadyPlanned }`. It throws `AddUnfinishedError` with `.result`. Both are in `lib/db/queries/plan.ts`.
  - `listPlanMeals(sb, householdId)` returns favorites and any meal planned before, with no `steps`.
  - `getMeals(sb, ids)`, `toMeal(row)`, `mealPhotoSrcs(sb, rows)` (`lib/db/queries/meals.ts`); `listWeekMeals(sb, weekId)` (`weeks.ts`); `listPeople(sb, householdId)` (`household.ts`); `listVerdicts(sb, h)`, `listDinnerDates(sb, h, { slot })` (`verdicts.ts`).
- Domain helpers:
  - `mealFlags(meal, people)` and `ingredientNames(meal)` (the lines, the vegetarian swap, and foods swapped in for one person) (`lib/domain/flags.ts`);
  - `orderFavorites(rows, verdicts)`, `isRetired`, `latestAnswer`, `lastHad`, `mealLine` (`lib/domain/verdicts.ts`);
  - `cleanFood(typed)` (`lib/domain/families.ts`: trim, collapse spaces, lower case, null when empty or over 40);
  - `words`, `singular` (`lib/domain/words.ts`); `normFood` (`lib/domain/list.ts`);
  - `daysOfWeek`, `todayIn`, `dinnerDate`, `weekStartFor`, `Day` (`lib/domain/weeks.ts`); `dayName`, `isDay` (`lib/week/format.ts`).
- Search:
  - `isBasic`, `sharedFoods(option, foods)`, `sortByOverlap(options, foods)` → `Ranked { option, shared }`, and `weekFoods` (`lib/recipes/search/overlap.ts`).
  - `cardLines(have)` and `MOST_LINES = 3` (`components/flags/FlagLines.tsx`).
- Add a meal: `AddMealScreen({ household, day, slot })`. It restores a saved draft with `setQuery((q) => q || saved.query)` and `setTab(saved.tab)`, and reads the week row in an effect (`findWeek`, then `readBusy`). `SearchTab` searches only on submit. It has `router` (`useRouter`).
- The `/week/add` page reads `day` and `slot` from `await props.searchParams` (`PageProps<"/week/add">`).
- Plan my week:
  - `PlanBase`, `PlanCandidate`, `PointKey`, `Point`, `POINTS` and the internal `pointsFor(ctx, c, day, others, withCost)` with its `Ctx` memo (`lib/domain/plan.ts`).
  - `planWeek`'s final pass recomputes every drafted night's points against its final neighbours.
  - `reasonLine(points, ctx)` keeps the first two parts. `whyLists(points, ctx)` (`lib/domain/plan-words.ts`).
  - `planBase(o)` (`lib/plan/inputs.ts`). `usePlanDraft` builds `base` from `list.raw` (`components/plan/usePlanDraft.ts:153-178`).
- The week: `WeekScreen` renders `<BusyLine …/>` last inside `<section aria-label="Dinners">` (`components/WeekScreen.tsx:497`). `BottomNav` returns null for `/week/add` and `/week/plan` (`components/BottomNav.tsx:18`).
- `Chip({ children, onRemove, removeLabel })` (`components/ui/Chip.tsx`) has no `disabled` and no `className`.
- Browser helpers: `useOffline()` (`components/verdicts/useDinnerToAsk.ts`); `subscribeHousehold` (`lib/realtime.ts`); `loadDraft` (`lib/drafts.ts`); `loadListCache` (`lib/list/offline.ts`). The remembered week is `loadDraft<{ householdId; weekStart; id }>("list-week")`, as `useWeekId` reads it.
- Tests:
  - `tests/helpers/sb-stub.ts` provides `stub(answer)` → `{ sb, ops }`.
  - `tests/unit/build-list.test.ts` has `base(over)`.
  - `lib/fixtures/plan.ts` has `ratatouille` (eggplant, zucchini, bell pepper, celery, brie, olive oil), `jambalaya` (chicken thighs, andouille sausage, bell pepper, celery, rice; swap kidney beans), `pilaf`, `soup` and `PLAN_FACTS`.
- e2e helpers:
  - `createHousehold`, `joinAsPartner`, `FAMILY`, `PersonInput` (`e2e/helpers/household.ts`);
  - `clientFor`, `seedFavorites` (`e2e/helpers/db.ts`);
  - `addFavoriteToDay`, `seedDinnerOnDay` (`e2e/helpers/flows-a.ts`);
  - `openList`, `listTotal`, `openItemSheet` (`e2e/helpers/flows-b.ts`);
  - `pinToday` (`e2e/helpers/clock.ts`); `setLook` (`e2e/helpers/look.ts`); `routeFoodImages` (`e2e/helpers/fixtures.ts`);
  - the realtime `hold` pattern (`e2e/leftovers.spec.ts:238-246`);
  - `SCREENS_LATER` (`e2e/screens/later.ts`).
- `rls_test.sql`:
  - It is at `plan(319)`.
  - It has `pg_temp.act_as`, `pg_temp.rows_changed` and `t_kv`, with `HA`, `HB`, `W_A`, `W_B`, and `W_A2` (HA's week of 2026-12-06).
  - C (`cccccccc-…`) is a member of HA.
  - It already asserts "every table in public has row-level security".
- `weeks` has the `weeks_update` policy (`is_member`) and the table-level `update` grant to `authenticated` from 0001.

**Order.**
- Tasks 1 and 2 are independent of each other.
- Task 3 needs both.
- **Tasks 4, 5, 6 and 7 run one after another** (controller ruling). Each runs the four checks over one `.next`, and 5 builds on 4.
- Then Task 8, then Task 9.

---

### Task 1: Migration 0022, access tests, types — review tier: **full**

**Files:**
- Create: `supabase/migrations/0022_use_it_up.sql`
- Modify:
  - `supabase/tests/rls_test.sql`: a new block before `select * from finish();`, and raise `plan(319)` by the number of assertions in it (19 as listed below → `plan(338)`).
  - `lib/db/types.ts`: `week_use_up` with `Row`, `Insert`, `Update` and `Relationships`, in the generated style.
  - `lib/db/rows.ts`: `export type UseUpRow = Row<"week_use_up">;`

**Interfaces (SQL), in this order:**
1. **Header comment**, modelled on 0021's. It says:
   - The file only adds. It depends on nothing after 0020 (`weeks (id, household_id)` from 0001).
   - It is re-runnable.
   - Since 0009, new tables get no default grants, so the grants below are the only access.
   - The 12-food trigger locks the week row as the signed-in member. That relies on members holding `update` on `weeks` (grant and `weeks_update` policy, 0001). pgTAP asserts the lock can be taken.
   - Apply it BEFORE the deploy: `psql -1 -v ON_ERROR_STOP=1 -f 0022_use_it_up.sql`. The file has no `begin`/`commit`.
   - The lock timeout makes it give up after 5 s, and then nothing was applied. The foreign keys briefly lock `households`, `weeks` and `auth.users`.
   - After applying by hand, record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0022', 'use_it_up') on conflict do nothing;`.
   - Check it with `select count(*) from public.week_use_up;`.
2. `set local lock_timeout = '5s';`
3. The table:

   ```sql
   create table if not exists public.week_use_up (
     id uuid primary key default gen_random_uuid(),
     created_at timestamptz not null default now(),
     household_id uuid not null references public.households (id) on delete cascade,
     week_id uuid not null,
     food text not null check (char_length(food) between 1 and 40 and food = lower(btrim(food))),
     added_by uuid references auth.users (id) on delete set null default auth.uid(),
     unique (week_id, food),
     foreign key (week_id, household_id) references public.weeks (id, household_id) on delete cascade
   );
   ```

   Then two indexes, each `create index if not exists`: `week_use_up_household_id_idx` on `(household_id)` and `week_use_up_added_by_idx` on `(added_by)`. The second keeps the advisors from listing an unindexed foreign key.
4. **`public.week_use_up_limit()`.** `returns trigger language plpgsql security invoker set search_path = ''`. Its body:
   1. `new.added_by := auth.uid();` (who added it is whoever is signed in, never a value the client sent).
   2. `perform 1 from public.weeks w where w.id = new.week_id for no key update;` (two phones adding the 12th and 13th at once queue up on the week row; a dinner being added does not wait behind it).
   3. If `(select count(*) from public.week_use_up u where u.week_id = new.week_id) >= 12`, then `raise exception 'use_up_full' using errcode = '23514'`.
   4. `return new`.

   `create or replace`, then `revoke all on function public.week_use_up_limit() from public, anon, authenticated;`. Then `drop trigger if exists week_use_up_limit on public.week_use_up;` and `create trigger week_use_up_limit before insert on public.week_use_up for each row execute function public.week_use_up_limit();`.
5. **Access.**
   - `alter table public.week_use_up enable row level security;`
   - `revoke all on public.week_use_up from anon, authenticated;`
   - `grant select, insert, delete on public.week_use_up to authenticated;` There is no update: a food is added or taken off.
   - Three policies, each `drop policy if exists` then `create policy`:
     - `week_use_up_select` for select using `public.is_member(household_id)`;
     - `week_use_up_insert` for insert with check `public.is_member(household_id)`;
     - `week_use_up_delete` for delete using `public.is_member(household_id)`.
6. **Realtime.** A `do $$ … $$` block that runs `alter publication supabase_realtime add table public.week_use_up;` only when `pg_publication_tables` doesn't have it (as in 0020).

**Interfaces (TS):** `week_use_up.Row` is `{ id: string; created_at: string; household_id: string; week_id: string; food: string; added_by: string | null }`. `Insert` makes `id`, `created_at` and `added_by` optional. Relationships go to `households` and `weeks`.

- [ ] **Step 0: Check the base.**
  - `git log -1 --format=%h` is `21b6cc4` or a descendant on `family-e`.
  - `ls supabase/migrations | tail -1` prints `0021_plan_my_week.sql`, and no `0022_*` exists.
  - `grep -n "select plan(" supabase/tests/rls_test.sql` prints `plan(319)`.
- [ ] **Step 1: Failing pgTAP tests.**
  - As the superuser first, seed HB's row: `insert into public.week_use_up (household_id, week_id, food) values (HB, W_B, 'zucchini')`.
  - Then run as A unless said otherwise. Use `pg_temp.act_as`, `pg_temp.rows_changed` and `reset role` between identities. Each line is one assertion; descriptions start with `0022`.
    1. `lives_ok` A inserts `(HA, W_A, 'zucchini')`.
    2. A sees exactly 1 row (its own): `count(*)` over the table = 1.
    3. A inserting `(HB, W_B, 'brie')` → `throws_ok(…, '42501')`.
    4. A inserting `(HA, W_B, 'brie')` (another household's week) → `throws_ok(…, '23503')`.
    5. A's `delete … where week_id = W_B` → `rows_changed` = 0.
    6. As B: HB's `zucchini` is still there (count 1).
    7. A inserting `(HA, W_A, 'zucchini')` again → `throws_ok(…, '23505')`.
    8. `'Zucchini'` → `throws_ok(…, '23514')`.
    9. A 41-character food → `throws_ok(…, '23514')`.
    10. `''` → `throws_ok(…, '23514')`.
    11. A inserting `'brie'` with `added_by` = C's id reads back `added_by` = A's id.
    12. As C (HA member): `delete … where food = 'brie' and week_id = W_A` → `rows_changed` = 1.
    13. A `update public.week_use_up set food = 'kale'` → `throws_ok(…, '42501')`.
    14. With W_A at 12 foods (insert foods `f01`…`f11` beside `zucchini`), a 13th → `throws_ok(…, '23514', 'use_up_full', …)`.
    15. `lives_ok` A inserts `(HA, W_A2, 'zucchini')`. A new week has its own list.
    16. As A: `is((select count(*)::int from (select 1 from public.weeks where id = W_A for no key update) s), 1, …)`. The trigger's lock can be taken by a member.
    17. As anon: `select * from public.week_use_up` → `throws_ok(…, '42501')`.
    18. `ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'week_use_up'))`.
    19. `ok(…)` that `week_use_up_limit` has `search_path=""` in `proconfig` and that anon, authenticated and public cannot execute it (the 0019 form).
- [ ] **Step 2: Migration.**
  - Write the file.
  - Apply it to the **shared local DB** by hand, never with a reset: `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0022_use_it_up.sql`.
  - Run it a second time; it must be a no-op with no error.
  - Insert the version row from the header.
  - Run `npx supabase test db`. Expected: PASS, 338 tests. If the local stack is down or the apply is refused, stop and tell the controller.
- [ ] **Step 3: Types and checks.** Edit `lib/db/types.ts` and `lib/db/rows.ts` by hand, then run the four checks.
- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0022_use_it_up.sql supabase/tests/rls_test.sql lib/db/types.ts lib/db/rows.ts
git commit -m "feat(db): this week's use-it-up foods (0022)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 2: The two matchers and the words (pure) — review tier: **full** (it decides what is not bought)

**Files:**
- Create: `lib/use-up/match.ts`, `lib/use-up/words.ts`, `tests/unit/use-up-match.test.ts`, `tests/unit/use-up-words.test.ts`
- Modify:
  - `lib/recipes/search/overlap.ts`: extract `sharedFoods`'s body into `sharedIn`. `sharedFoods` calls it. There is no behaviour change.
  - `tests/unit/allergy-wording.test.ts`: add `'lib/use-up/match.ts'` and `'lib/use-up/words.ts'` to `strict`.
- Test: `tests/unit/overlap.test.ts` runs unchanged.

**Interfaces:**
- Consumes: `words` (`lib/domain/words.ts`), `cleanFood` (`lib/domain/families.ts`), `normFood` (`lib/domain/list.ts`), `isBasic`, `ingredientNames`, `orderFavorites`, `isRetired`, `toMeal`, `Meal`, `MealRow`, `Role`, `Verdict`, `Day`, `dayName`.
- Produces:
  ```ts
  // lib/recipes/search/overlap.ts
  /** The `foods` these ingredient lines use, in `foods` order; basics are skipped unless keepBasics. sharedFoods(o, f) === sharedIn(linesOf(o), f). */
  export function sharedIn(lines: string[], foods: string[], o?: { keepBasics?: boolean }): string[];

  // lib/use-up/match.ts
  export const MAX_USE_UP = 12;
  export const RECENT_MAX = 8;
  /** cleanFood(typed.normalize('NFC')): trimmed, spaces collapsed, lower case; null when empty or over 40 characters. */
  export function cleanUseUp(typed: string): string | null;
  /** The food's singular words joined: "Bell Peppers" and "bell pepper" share one key; "2%" has key "". */
  export function foodKey(food: string): string;
  /** STRICT. False for a pantry or frozen row. Otherwise true when both sides have the same words, in order, once DESCRIBERS are set aside (and "whole" too, except on a meat or fish row); never for an empty side. */
  export function coversItem(food: string, item: { canonical: string; role: Role }): boolean;
  /** Every one of `foods` that covers this list row, in `foods` order ([] usually). */
  export function coveringFoods(foods: string[], item: { canonical: string; role: Role }): string[];
  /** Every food name a dinner buys: ingredientNames(meal) (its lines, its vegetarian swap, foods swapped in for one person). */
  export function mealLines(meal: Meal): string[];
  /** GENEROUS. Which of `foods` these lines use: sharedIn(lines, foods, { keepBasics: true }). */
  export function usesFoods(lines: string[], foods: string[]): string[];
  /** Fresh foods from these dinners' lines and vegetarian swaps, in the order given, each once by foodKey, none a chosen food covers, at most 8. */
  export function recentFresh(meals: Meal[], chosen: string[]): string[];
  export interface UseUpDinner { row: MealRow; used: string[] }
  /** Saved dinners that use ≥ 1 food (usesFoods(mealLines(toMeal(row)), foods)), most used first, ties in orderFavorites order. Drops: no ingredients, retired. Allergen dinners stay (owner Q1). `used` is in `foods` order. */
  export function rankByUse(rows: MealRow[], foods: string[], verdicts: Verdict[]): UseUpDinner[];
  /** What tapping Add does with `typed`: null (empty, or no letters: nothing happens), { say } (a repeat, or the list is full), or { food } to save. */
  export function checkAdd(foods: string[], typed: string): { food: string } | { say: string } | null;
  /** /week/add?day=…&slot=…&q=… with the first foods joined by spaces, as many as fit in 80 characters (at most 3). */
  export function searchHref(o: { day: Day; slot: string; foods: string[] }): string;

  // lib/use-up/words.ts
  export const USE_UP_COPY: {
    title: 'Use it up'; entryAsk: 'Something about to go bad?'; entryLink: 'Use it up'; change: 'Change';
    heading: 'What’s about to go bad?'; addLabel: 'Add a food'; add: 'Add'; recent: 'From your recent lists';
    haveNote: 'For this week these count as “I have it” on your list, so you won’t buy them again.';
    empty: 'Add what won’t last, and we’ll find dinners that use it.';
    dinners: 'Dinners that use them'; search: 'Search recipes with these';
    fullWeek: 'Every night this week has a dinner. Take one off to make room.';
    noNightsLeft: 'No nights are left this week.';
    full: 'That’s 12. Take one off to add another.'; repeat: 'That’s already here.';
    offline: 'You’re offline. Connect to change this.'; failed: 'That didn’t save. Try again.';
    offlineNeedIt: 'You’re offline. Connect to put this back on the list.';
    loadFailed: 'Couldn’t load this week.'; gone: 'That dinner isn’t saved any more.';
    pick: 'Pick a different dinner'; anyway: 'Add anyway';
  };
  /** "Using up: zucchini, bell peppers, brie"; more than three → "Using up: zucchini, bell peppers and 3 more". */
  export function usingLine(foods: string[]): string;
  /** { strong: "Uses 3:", rest: "zucchini, bell peppers, brie" } */
  export function usesLine(used: string[]): { strong: string; rest: string };
  /** "None of your saved dinners use zucchini." / "… use zucchini or brie." / "… use a, b or c." */
  export function noneLine(foods: string[]): string;
  /** The search card line: { strong: "Uses up:", rest: "zucchini, brie" } (three names, then "…"); null for none. */
  export function usesUpLine(used: string[]): { strong: string; rest: string } | null;
  /** "Opens Thursday’s search with these typed in. Nothing is searched until you tap Search." */
  export function searchNote(day: Day): string;
  /** No open night left: fullWeek when every night of the week has a dinner, else noNightsLeft (the empty ones are behind us). */
  export function noOpenLine(everyNightPlanned: boolean): string;
  export type PlanOutcome = 'added' | 'taken' | 'already' | 'gone' | 'passed';
  /** added: "Added Ratatouille with brie to Thursday." · taken: "Thursday was just taken. Try again." · already: "Ratatouille with brie is already on Thursday." · gone: USE_UP_COPY.gone · passed: "Thursday has passed. Try again." */
  export function outcomeLine(outcome: PlanOutcome, name: string, day: Day): string;
  /** "Zucchini is back on the list and off Use it up." (the row's name, first letter upper case) */
  export function backOnLine(itemCanonical: string): string;
  ```
- **The `coversItem` rule.**
  - A row whose role is `pantry` or `frozen` is never covered. Shelf and freezer foods are not what goes bad, and a miss costs one tap on "I have it".
  - Take `words()` of each side.
  - Remove from both every word in `DESCRIBERS`: fresh, baby, large, small, medium, ripe, organic, raw, chopped, sliced, diced, shredded, grated, minced, boneless, skinless. Also remove `whole`, unless the row's role is `meat` or `fish`. (`frozen` is not a describer.)
  - The two remaining lists must be equal, in order, and not empty.
  - Singular and plural agree because `words()` is singular. But "bell pepper" ≠ "pepper", "feta cheese" ≠ "cheese", "chicken thigh" ≠ "chicken", "green onion" ≠ "onion", "sour cream" ≠ "cream".
  - There is no pantry-basic rule beyond the role rule. Staple and "always have" rows are skipped by `buildList` (Task 3).
- **`checkAdd`.**
  - `cleanUseUp(typed)` null, or its `foodKey` empty → null.
  - A food whose `foodKey` equals a chip's → `{ say: USE_UP_COPY.repeat }`.
  - `foods.length >= MAX_USE_UP` → `{ say: USE_UP_COPY.full }`.
  - Otherwise `{ food }`.
- **`recentFresh`.** Read each meal's ingredient lines, then its `vegSwap` line. Keep roles `produce | dairy | meat | fish | bakery | veg_protein`, minus `isBasic`, in the `normFood(canonical)` spelling. Skip a food that any chosen food covers (`coversItem(chosen, { canonical, role })`) or that has the same `foodKey` as a chosen food.

- [ ] **Step 1: Failing tests.**

```ts
it.each([
  ['spinach', 'baby spinach', 'produce', true], ['spinach', 'fresh spinach', 'produce', true],
  ['baby spinach', 'spinach', 'produce', true], ['zucchini', 'zucchini', 'produce', true],
  ['bell peppers', 'bell pepper', 'produce', true], ['peppers', 'bell peppers', 'produce', false],
  ['bell peppers', 'peppers', 'produce', false], ['cheese', 'feta cheese', 'dairy', false],
  ['feta', 'feta cheese', 'dairy', false], ['chicken', 'chicken thighs', 'meat', false],
  ['chicken thighs', 'boneless skinless chicken thighs', 'meat', true], ['cream', 'sour cream', 'dairy', false],
  ['cream', 'cream cheese', 'dairy', false], ['onion', 'green onions', 'produce', false],
  ['onions', 'yellow onion', 'produce', false], ['zucchini', 'zucchini noodles', 'produce', false],
  ['butter', 'butter', 'dairy', true], ['olive oil', 'extra virgin olive oil', 'pantry', false],
  ['fresh', 'fresh spinach', 'produce', false], ['', 'spinach', 'produce', false],
  ['tomatoes', 'diced tomatoes', 'pantry', false], ['tomatoes', 'tomatoes', 'produce', true],
  ['chicken', 'whole chicken', 'meat', false], ['spinach', 'frozen spinach', 'frozen', false],
  ['milk', 'whole milk', 'dairy', true], ['cheese', 'shredded cheese', 'dairy', true],
  ['garlic', 'minced garlic', 'produce', true], ['eggs', 'large eggs', 'dairy', true],
  ['milk', 'coconut milk', 'pantry', false], ['egg', 'egg noodles', 'pantry', false],
])('%s covers %s (%s) → %s', (food, canonical, role, yes) => expect(coversItem(food, { canonical, role: role as Role })).toBe(yes));

it('finds every spelling that covers a row', () => {
  expect(coveringFoods(['pepper', 'bell peppers', 'bell pepper'], { canonical: 'bell pepper', role: 'produce' })).toEqual(['bell peppers', 'bell pepper']);
});
it('cleans what is typed', () => {
  expect(cleanUseUp('  Bell   Peppers ')).toBe('bell peppers');
  expect(cleanUseUp('   ')).toBeNull();
  expect(cleanUseUp('x'.repeat(41))).toBeNull();
  expect(cleanUseUp('jalapeño')).toBe('jalapeño');
});
it('says no to a repeat by words, to a 13th food, and nothing to a food with no letters', () => {
  expect(checkAdd(['bell peppers'], 'Bell pepper')).toEqual({ say: 'That’s already here.' });
  expect(checkAdd(Array.from({ length: 12 }, (_, i) => `f${i}`), 'kale')).toEqual({ say: 'That’s 12. Take one off to add another.' });
  expect(checkAdd([], '  ')).toBeNull();
  expect(checkAdd(['7'], '2%')).toBeNull();
  expect(checkAdd([], '🥒')).toBeNull();
  expect(checkAdd([], '7')).toBeNull();
  expect(checkAdd([], 'Kale')).toEqual({ food: 'kale' });
});
it('finds dinners generously, basics included', () => {
  expect(usesFoods(['1 lb boneless chicken thighs', '2 tbsp butter'], ['chicken', 'butter', 'brie'])).toEqual(['chicken', 'butter']);
  expect(usesFoods(['2 bell peppers'], ['peppers'])).toEqual(['peppers']);
});
it('reads the vegetarian swap too', () => {
  const tacosTofu = { ...jambalaya, vegSwap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' as const } };
  expect(usesFoods(mealLines(tacosTofu), ['tofu'])).toEqual(['tofu']);
});
it('sharedIn is what sharedFoods always did', () => {
  expect(sharedIn(['2 limes', '1 bunch cilantro', 'salt'], ['cilantro', 'lime', 'salt'])).toEqual(['cilantro', 'lime']);
});
```

  Also write out these cases:
  - **`recentFresh([ratatouille, jambalaya], ['zucchini'])`** → `['eggplant', 'bell pepper', 'celery', 'brie', 'chicken thighs', 'andouille sausage', 'kidney beans']`. Olive oil and rice are dropped, zucchini is chosen, bell pepper and celery appear once, and the swap's kidney beans come last.
  - **Eight at most.** Ten one-food meals → length 8.
  - **`rankByUse`**, over `MealRow` literals made from the plan fixtures, with foods `['zucchini', 'bell peppers']`:
    - ratatouille `{ used: ['zucchini', 'bell peppers'] }` comes before jambalaya `{ used: ['bell peppers'] }`;
    - pilaf is dropped;
    - a retired ratatouille (two answers of 1 of 5 liked) is dropped;
    - two one-food dinners tie in `orderFavorites` order (liked before unanswered);
    - a row with no ingredients is dropped;
    - a jambalaya whose only tofu is its vegetarian swap is listed for `['tofu']`.
  - **`searchHref`.**
    - `{ day: 'thu', slot: 'dinner', foods: ['zucchini', 'bell peppers', 'brie'] }` → `/week/add?day=thu&slot=dinner&q=zucchini%20bell%20peppers%20brie`.
    - Five foods → only the first three.
    - Foods of 40 characters each → only as many as fit in 80.
  - **Words** (`use-up-words.test.ts`):
    - `usingLine(['zucchini'])` → `'Using up: zucchini'`;
    - `usingLine(['a','b','c'])` → `'Using up: a, b, c'`;
    - `usingLine(['a','b','c','d','e'])` → `'Using up: a, b and 3 more'`;
    - `usesLine(['zucchini','bell peppers','brie'])` → `{ strong: 'Uses 3:', rest: 'zucchini, bell peppers, brie' }`;
    - `noneLine` for one, two and three foods, exactly as in the interface comment;
    - `usesUpLine([])` → null, and four foods → rest `'a, b, c…'`;
    - `noOpenLine(true)` and `noOpenLine(false)`;
    - `searchNote('thu')` and every `outcomeLine` case exactly as in the interface comment;
    - `backOnLine('zucchini')` → `'Zucchini is back on the list and off Use it up.'`;
    - no `USE_UP_COPY` value matches `/\bsafe\b|nut-free|allergen-free|free of|no allergens/i`.
- [ ] **Step 2:** `npx vitest run tests/unit/use-up-match.test.ts tests/unit/use-up-words.test.ts tests/unit/overlap.test.ts`. Expected: the new files FAIL, and `overlap.test.ts` still passes.
- [ ] **Step 3: Implement.** Where a rule and a table row disagree, the table wins.
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/use-up/match.ts lib/use-up/words.ts lib/recipes/search/overlap.ts tests/unit/use-up-match.test.ts tests/unit/use-up-words.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: match use-it-up foods strictly for the list and generously for dinners" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 3: Queries, and the list that doesn't buy them — review tier: **full**

**Files:**
- Create: `lib/db/queries/use-up.ts`, `lib/use-up/put-back.ts`, `tests/unit/use-up-queries.test.ts`, `tests/unit/use-up-put-back.test.ts`
- Modify: `lib/domain/list.ts`, `lib/useWeekList.ts`, `components/ListRow.tsx`, `components/ListSheet.tsx`, `components/ListScreen.tsx`
- Test: `tests/unit/build-list.test.ts` (new `describe` only), `tests/unit/list-row.test.tsx` (new cases only)

**Interfaces:**
- Consumes: Task 1's types; Task 2's `coveringFoods`, `backOnLine`, `USE_UP_COPY`; `stub` (`tests/helpers/sb-stub.ts`).
- Produces:
  ```ts
  // lib/db/queries/use-up.ts
  /** This week's foods, oldest first (created_at, then id). */
  export async function listUseUp(sb: Sb, weekId: string): Promise<string[]>;
  /** 23505 → 'there'; 23514 whose message has 'use_up_full' → 'full'; any other error throws; no row back throws "That didn’t save.". */
  export async function addUseUp(sb: Sb, o: { householdId: string; weekId: string; food: string }): Promise<'added' | 'there' | 'full'>;
  /** Deletes these foods. A food not deleted is read back: still there → throws "That didn’t save."; gone (the other phone took it off) → fine. */
  export async function removeUseUp(sb: Sb, weekId: string, foods: string[]): Promise<void>;

  // lib/use-up/put-back.ts
  export class OfflineError extends Error {}
  /** "I need it" on a covered row: offline → throws OfflineError and sends nothing; else removes every covering food, then (only if the stored flag is on) calls clearFlag. */
  export async function putBack(sb: Sb, o: { weekId: string; foods: string[]; storedFlag: boolean; offline: boolean }, clearFlag: () => Promise<void>): Promise<void>;

  // lib/domain/list.ts — ListItem gains
  /** The use-it-up foods that cover this row this week (Task 2's coveringFoods); absent when none. */
  usingUp?: string[];

  // lib/useWeekList.ts
  export interface ListInputs { /* … */ /** This week's use-it-up foods; an older cache has none. */ useUp?: string[] }
  // useWeekList additionally returns:
  needIt(item: ListItem): Promise<void>;   // may throw OfflineError

  // components/ListSheet.tsx — new optional prop
  onNeed?: () => void;   // "I need it" on a row with usingUp calls this instead of onHave(false)
  ```
- **Rules:**
  - **`buildList`.** Right after `buildShoppingList` and **before** the products and prices are worked out:
    - with `raw.useUp ?? []` non-empty, map every item that is not `alwaysHave` and has no `'Staples'` in `sources` (controller ruling P3);
    - when `coveringFoods(useUp, item)` is non-empty, the item becomes `{ ...item, haveIt: true, usingUp: thoseFoods }`.

    A row with the stored "I have it" flag can be covered too. That way one "I need it" tap clears both. Totals, store tabs, `reviewLines` and the cart already skip `haveIt`, so nothing else changes. Products are still worked out for covered rows, as for any have-it row today.
  - **`useWeekList`.**
    - `loadOnce` adds `listUseUp(sb, weekId)` to its `Promise.all` and puts the result in `raw.useUp`.
    - The existing `subscribeHousehold` table list gains `"week_use_up"`. This is the one subscription; there is no second one.
    - `trimForCache` is unchanged and keeps `useUp`.
  - **`needIt(item)`.**
    - Without `item.usingUp`: `update(item.key, { have_it: false })`, as today.
    - With it, a thin call:

      ```ts
      putBack(
        sb,
        { weekId, foods: item.usingUp, storedFlag: !!foldItemState(raw.itemState)[item.key]?.have_it, offline: navigator.onLine === false || offline },
        () => update(item.key, { have_it: false }),
      )
      ```

      Then bump `latest.current`, set `raw.useUp` without those foods, and `void load()`.
    - It is **not** queued offline, because the offline queue only knows `week_item_state` patches.
  - **`ListRow`.** After `" · always have"`, add `{item.usingUp ? " · using it up" : ""}`.
  - **`ListSheet`.** When `item.usingUp && onNeed`, the "I need it" button calls `onNeed`. Every other row behaves as today.
  - **`ListScreen`.**
    - It passes `onNeed`, which calls `list.needIt(open)` inside `run` (without `change`). On success it sets the toast to `backOnLine(open.canonical)`, tone `ok`.
    - On `OfflineError`, it sets the toast to `USE_UP_COPY.offlineNeedIt`, tone `bad`, and shows **no** Retry banner. Catch it before `run`'s own catch.
    - Any other failure shows the existing "Couldn’t save. Try again." with Retry.
    - The toast is one `Toast` with `testId="use-up-back"`, and `onDone` clears it.

- [ ] **Step 1: Failing tests.**
  - **Queries** (stub client):
    - `addUseUp` sends `{ household_id, week_id, food }` to `week_use_up` with `.select('id')`.
    - It maps `{ code: '23505' }` to `'there'`, and `{ code: '23514', message: 'use_up_full' }` to `'full'`.
    - It rethrows `{ code: '23514', message: 'new row violates check constraint' }`.
    - It throws "That didn’t save." on `data: []`.
    - `removeUseUp` filters on `week_id` and `in('food', foods)`. With nothing deleted and the read-back empty, it resolves. With nothing deleted and the read-back holding the food, it throws "That didn’t save.".
    - `listUseUp` orders by `created_at` then `id`.
  - **`putBack`** (stub client and a counting `clearFlag`):
    - both spellings are in one delete;
    - with `storedFlag: true`, `clearFlag` runs once, after the delete;
    - with `storedFlag: false`, it never runs;
    - nothing left to delete (other phone) resolves;
    - `offline: true` throws `OfflineError` and the stub saw no op;
    - a failed delete rethrows, and `clearFlag` never runs.
  - **`buildList`** (with `base(...)`), each its own `it` with exact values:
    - With `useUp: ['zucchini']` and a week needing "zucchini" and "zucchini noodles":
      - the first row is `haveIt` with `usingUp: ['zucchini']`;
      - the second is to buy;
      - `listTotals(items).totalCents` drops by exactly the first row's `estimateCents`, once in guess mode and once in product mode;
      - `reviewLines(items, products).lines` has no zucchini line.
    - With `useUp` absent, the result deep-equals the result for `useUp: []`, and it equals today's output for the same `base()`.
    - An `alwaysHave` row matched by a food has no `usingUp`.
    - **Staples:** a staple "milk" plus a recipe's milk in one row, with `useUp: ['milk']` → the row is to buy, with no `usingUp`.
    - **Pantry:** a recipe's "diced tomatoes" (role `pantry`) with `useUp: ['tomatoes']` → to buy.
    - A row with the stored `have_it` flag and a covering food has `usingUp`.
    - `useUp: ['pepper', 'bell peppers']` on a "bell pepper" row → `usingUp: ['bell peppers']`.
    - **No flag is written for a covered row:** for a covered row with no stored flag, `writeFlags(mergeFlags(raw.itemState, [key], { outside_budget: true })[key], { outside_budget: true })` has `have_it: false`.
  - **`ListRow`:** a row with `usingUp: ['zucchini']` shows "· using it up"; a plain have-it row does not.
- [ ] **Step 2:** `npx vitest run tests/unit/use-up-queries.test.ts tests/unit/use-up-put-back.test.ts tests/unit/build-list.test.ts tests/unit/list-row.test.tsx`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/db/queries/use-up.ts lib/use-up/put-back.ts lib/domain/list.ts lib/useWeekList.ts components/ListRow.tsx components/ListSheet.tsx components/ListScreen.tsx tests/unit/use-up-queries.test.ts tests/unit/use-up-put-back.test.ts tests/unit/build-list.test.ts tests/unit/list-row.test.tsx
git commit -m "feat: foods you're using up aren't bought again this week" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 4: The actions, the shared allergy warning and the line on This week — review tier: **full**

**Files:**
- Create:
  - `lib/use-up/add.ts`, `lib/use-up/actions.ts`, `lib/use-up/cache.ts`
  - `components/flags/AllergyWarning.tsx`, `components/use-up/UseUpLine.tsx`
  - Tests: `tests/unit/use-up-add.test.ts`, `tests/unit/use-up-actions.test.ts`, `tests/unit/use-up-cache.test.ts`, `tests/unit/use-up-line.test.tsx`, `tests/unit/allergy-warning.test.tsx`
- Modify:
  - `components/FavoritesBrowser.tsx`: its warning sheet becomes `<AllergyWarning …/>`, with no change in behaviour. `MadeLine` is exported.
  - `components/ui/Chip.tsx`: optional `disabled` (passed to its `IconButton`) and optional `className` (added to the span). Existing callers are unchanged.
  - `components/WeekScreen.tsx`: `<UseUpLine foods={list.raw ? (list.raw.useUp ?? []) : null} />` right after `<BusyLine …/>`.
  - `components/BottomNav.tsx`: also return null for `/week/use-up`.
  - `tests/unit/app-shell.test.tsx`: one case, "is hidden on Use it up".
  - `tests/unit/allergy-wording.test.ts`: `...sourceFiles('components/use-up')` and `'lib/use-up/add.ts'`, `'lib/use-up/actions.ts'`, `'lib/use-up/put-back.ts'` in `strict`.

**Interfaces:**
- Consumes:
  - Tasks 1–3: `listUseUp`, `addUseUp`, `removeUseUp`, every `lib/use-up/match.ts` and `words.ts` export.
  - `openNights`, `addWeekMeals`, `AddUnfinishedError`, `getMeals`, `listPeople`, `toMeal`, `mealFlags`, `Flag`, `dinnerDate`, `todayIn`;
  - `Sheet`, `AllergyBox`, `Button`, `loadDraft`, `loadListCache`, `ListInputs`.
- Produces:
  ```ts
  // lib/use-up/add.ts
  /** The first night from `today` on with nothing in `slot`, or null. */
  export function nextOpen(o: { days: Day[]; weekStart: string; today: string; weekMeals: WeekMeal[]; slot: string }): Day | null;
  /** A stable signature of the allergy flags: person ids, allergy and foods found, sorted. "" for none. */
  export function flagsKey(flags: Flag[]): string;
  export type NightResult =
    | { outcome: PlanOutcome }
    | { outcome: 'warn'; flags: Flag[]; people: Person[]; key: string };
  /** "+": re-reads the meal and the people fresh. With allergy flags whose key is not `acknowledged` → 'warn' and nothing written. Never writes a night before `today`. Throws only on a failed read or write. */
  export async function addToNextNight(sb: Sb, o: {
    householdId: string; weekId: string; weekStart: string; today: string; slot: string; day: Day; mealId: string; acknowledged?: string;
  }): Promise<NightResult>;

  // lib/use-up/actions.ts — the screen's three actions, each returns what to show
  export async function addFood(sb: Sb, o: { householdId: string; weekId: string; foods: string[]; typed: string; offline: boolean }): Promise<{ say: string | null; foods: string[] }>;
  export async function removeFood(sb: Sb, o: { weekId: string; foods: string[]; food: string; offline: boolean }): Promise<{ say: string | null; foods: string[] }>;
  export type PlanShow = { say: string } | { warn: { name: string; flags: Flag[]; people: Person[]; key: string } };
  export async function planDinner(sb: Sb, o: {
    householdId: string; week: { id: string; week_start: string }; weekMeals: WeekMeal[]; days: Day[]; slot: string;
    timeZone: string; row: MealRow; offline: boolean; acknowledged?: string; now?: Date;
  }): Promise<PlanShow>;

  // lib/use-up/cache.ts
  /** This week's foods as the list last cached them on this phone, or null (no remembered week for this household and week start, or no cache). */
  export function cachedUseUp(householdId: string, weekStart: string): string[] | null;

  // components/flags/AllergyWarning.tsx
  export function AllergyWarning(p: { name: string; flags: Flag[]; people: Person[]; anywayLabel: string; onPick: () => void; onAnyway: () => void }): React.ReactElement;
    // Sheet label="Allergy" title={name} onClose={onPick}; AllergyBox; Button main "Pick a different dinner" → onPick; Button ghost {anywayLabel} → onAnyway

  // components/use-up/UseUpLine.tsx
  export function UseUpLine({ foods }: { foods: string[] | null }): React.ReactElement | null;  // null foods: renders nothing
  ```
- **`addToNextNight`:**
  1. `dinnerDate(weekStart, day) < today` → `{ outcome: 'passed' }`. Nothing is read or written.
  2. `Promise.all([getMeals(sb, [mealId]), listPeople(sb, householdId)])`.
  3. No row → `'gone'`.
  4. `flags` = the `allergy` flags of `mealFlags(toMeal(row), people)`. If `flags` is non-empty and `flagsKey(flags) !== acknowledged` → `{ outcome: 'warn', flags, people, key }`. Nothing is written.
  5. `addWeekMeals(sb, { householdId, weekId, slot, rows: [{ day, mealId }] })`. Then:
     - `added` non-empty → `'added'`;
     - `alreadyPlanned` holds `day` → `'already'`;
     - `skipped` holds `day` → `'taken'`.
  6. `AddUnfinishedError` whose `.result.added` holds the row → `'added'`. Any other error rethrows.
- **`addFood`:**
  - `checkAdd(foods, typed)`: null → `{ say: null, foods }`; `{ say }` → that.
  - `offline` → `USE_UP_COPY.offline`.
  - `addUseUp`:
    - `'added'` → `{ say: null, foods: [...foods, food] }`. The saved food shows from the insert's own answer; the caller's later re-read may fail without changing that.
    - `'there'` → `repeat`; `'full'` → `full`.
    - A throw → `failed`, foods unchanged.
- **`removeFood`.** Offline → `offline`. Otherwise `removeUseUp(sb, weekId, [food])` → `{ say: null, foods: foods.filter(…) }`; a throw → `failed`, foods unchanged.
- **`planDinner`:**
  - offline → `offline`.
  - `day = nextOpen({ days, weekStart: week.week_start, today: todayIn(timeZone, now), weekMeals, slot })`, worked out **at the tap**. A screen left open past midnight never writes last night.
  - `day` null → `noOpenLine(…)`, nothing written.
  - Then `addToNextNight(…, acknowledged)`:
    - `'warn'` → `{ warn: { name: row.name, flags, people, key } }`;
    - an outcome → `outcomeLine(outcome, row.name, day)`;
    - a throw → `failed`.
  - "Add anyway" calls `planDinner` again with `acknowledged = key`. The night is chosen again then, because the sheet can sit open.
- **`UseUpLine`** (artboard 01), styled like `BusyLine`:
  - `data-testid="use-up-line"`, `mt-2 flex min-h-11 items-center gap-2`.
  - The text is `text-small text-ink-soft`: `USE_UP_COPY.entryAsk`, or `usingLine(foods)` when there are foods.
  - Then a `Link href="/week/use-up"` with the `BusyLine` button's classes. Its text is "Use it up", or "Change" with `aria-label="Change what you’re using up"`.
  - It adds no request: it reads `list.raw`, which the week already loads.

- [ ] **Step 1: Failing tests.**
  - **`nextOpen`:**
    - today Sunday with Sunday planned → Monday;
    - `today` moved one day on (Monday) with Sunday open → Monday, never Sunday;
    - the last night of the week passed → null.
  - **`flagsKey`:** the same flags in another order give the same key; a second allergy gives a different key; none → `""`.
  - **`addToNextNight`** (stub), one case each:
    - added;
    - `skipped: ['thu']` → `'taken'`;
    - `alreadyPlanned` → `'already'`;
    - a past `day` → `'passed'` and the stub saw no op;
    - no meal row → `'gone'`;
    - the fresh meal lists `brie` and Daughter's allergy is `brie`, no `acknowledged` → `'warn'` with that key, and no `week_meals` op;
    - the same with `acknowledged` equal to that key → `'added'`;
    - `acknowledged` for an older, smaller warning (one allergy; now two) → `'warn'` again, no write;
    - `AddUnfinishedError` holding the row → `'added'`;
    - a read error rethrows.
  - **`addFood`** (stub):
    - repeat;
    - full;
    - offline → `offline`, no op;
    - insert fails → `failed`, foods unchanged;
    - insert works → foods gain the food.
  - **`removeFood`:** works; a delete that fails → `failed`; offline → `offline`, no op.
  - **`planDinner`:**
    - a full week → `fullWeek`;
    - every open night behind us → `noNightsLeft`;
    - a warning → `{ warn }`;
    - `now` past midnight → the next night's name in the sentence.
  - **`cachedUseUp`** (jsdom `localStorage`):
    - a remembered week for this household and week start, with a cache holding `useUp: ['zucchini']` → `['zucchini']`;
    - another household's remembered week → null;
    - a cache without `useUp` → `[]`.
  - **`AllergyWarning`** (jsdom): the title is the name; the first button is "Pick a different dinner" and calls `onPick`; the second is the label passed and calls `onAnyway`; nothing matches `/\bsafe\b|free of/i`.
  - **`UseUpLine`:**
    - null → nothing rendered;
    - `[]` → "Something about to go bad?" and a link "Use it up" to `/week/use-up`;
    - five foods → "Using up: a, b and 3 more" and a link named "Change what you’re using up".
  - **App shell:** `pathname = "/week/use-up"` → no `nav`.
- [ ] **Step 2:** `npx vitest run tests/unit/use-up-add.test.ts tests/unit/use-up-actions.test.ts tests/unit/use-up-cache.test.ts tests/unit/use-up-line.test.tsx tests/unit/allergy-warning.test.tsx tests/unit/app-shell.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command, plus `tests/unit/favorites-*.test.*`. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/use-up/add.ts lib/use-up/actions.ts lib/use-up/cache.ts components/flags/AllergyWarning.tsx components/use-up/UseUpLine.tsx components/FavoritesBrowser.tsx components/ui/Chip.tsx components/WeekScreen.tsx components/BottomNav.tsx tests/unit/use-up-add.test.ts tests/unit/use-up-actions.test.ts tests/unit/use-up-cache.test.ts tests/unit/use-up-line.test.tsx tests/unit/allergy-warning.test.tsx tests/unit/app-shell.test.tsx tests/unit/allergy-wording.test.ts
git commit -m "feat: Use it up actions, the shared allergy warning, and the line on This week" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 5: The Use it up screen — review tier: **batched** (with Task 8)

**Files:**
- Create: `app/(app)/week/use-up/page.tsx`, `components/use-up/useUseUp.ts`, `components/use-up/UseUpScreen.tsx`, `components/use-up/UseUpDinners.tsx`

**Interfaces:**
- Consumes:
  - Task 4: `addFood`, `removeFood`, `planDinner`, `PlanShow`, `cachedUseUp`, `AllergyWarning`, `nextOpen`.
  - Task 2: `rankByUse`, `recentFresh`, `usesLine`, `noneLine`, `noOpenLine`, `searchHref`, `searchNote`, `USE_UP_COPY`.
  - Live: `useWeekData`, `useOffline`, `subscribeHousehold`, `listUseUp`, `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `listWeekMeals`, `getMeals`, `mealPhotoSrcs`, `toMeal`, `mealLine`, `latestAnswer`, `lastHad`, `MealTile`, `FlagLines`, `flagsOf`, `cardFlagText`, `MadeLine`, `Chip`.
- Produces:
  ```ts
  export function useUseUp(household: Household): {
    state: 'loading' | 'ready' | 'offline-cached' | 'failed';
    foods: string[]; recent: string[]; dinners: UseUpDinner[]; photos: Record<string, string | null>;
    people: Person[]; verdicts: Verdict[]; dinnerDates: Dinner[]; today: string;
    nextNight: Day | null; everyNightPlanned: boolean; slot: string; offline: boolean; live: boolean;
    add(typed: string): Promise<string | null>;
    remove(food: string): Promise<string | null>;
    plan(row: MealRow, acknowledged?: string): Promise<PlanShow>;
    retry(): void;
  };
  ```
- **`useUseUp` is thin wiring:**
  - **Week.** It uses `useWeekData(household)` for the week, its rows, this week's meals, the people and `lastWeek`. It never mounts `useWeekList`.
  - **Foods.**
    - Read with `listUseUp(sb, data.week.id)`.
    - Re-read through **one** `subscribeHousehold(household.id, ["week_use_up"], …)` owned by this hook, which also sets `live`.
    - After `add` or `remove`, it takes `foods` from the action's answer, then re-reads. A failed re-read keeps what is held and says nothing.
  - **Pool.** `listPlanMeals`, `listVerdicts` and `listDinnerDates(sb, h, { slot })`, plus `mealPhotoSrcs` for the rows. Read on open and again on each `changes` tick from `useWeekData`. A failed re-read keeps what is held.
    - `dinners = rankByUse(rows, foods, verdicts)`.
  - **Recent.**
    - `recentFresh([...this week's cooked meals in week order, ...last week's], foods)`.
    - Last week's meals come from `listWeekMeals(sb, data.lastWeek.id)`, then `getMeals` for the ids not already held. That is one read per `lastWeek` id.
  - **`nextNight`** is `nextOpen(…)` for display: the `+` labels and the Search link. `plan` works out the night again at the tap (Task 4).
  - **`everyNightPlanned`:** every day of the week has a row in `slot`.
  - **Opened with no signal.** `data` is null and `offline` is true.
    - `state: 'offline-cached'`.
    - `foods = cachedUseUp(household.id, weekStartFor(new Date(), …)) ?? []`.
    - No dinners and no recent taps.
    - A signal lost after loading keeps `state: 'ready'` with `offline: true`.
  - **Load failed while online** → `'failed'`.
- **Screen (artboards 02, 03, 05):**
  - **Page.** Server component like `/week/plan`'s: `getMyHouseholdOnce()`, or `redirect("/onboarding")`. `metadata = { title: "Use it up" }`.
  - **Header.** `ScreenHeader title="Use it up" back={{ href: "/week", label: "Back" }}`, with the chevron.
  - **Section.** The root is `<section data-live={live ? "on" : undefined}>`. It ends with `screenEnd`. There is no bottom nav.
  - **"What’s about to go bad?"** (`h2 text-heading`):
    - The chips: `Chip` with `removeLabel={`Remove ${food}`}` and `className="max-w-full break-words"`, wrapping in `flex flex-wrap`. A 40-character chip wraps inside the row.
    - A `<form>` holds `TextField label="Add a food" hideLabel placeholder="Add a food" maxLength={40} enterKeyHint="done"` and `Button variant="ghost" type="submit"` "Add".
    - Under the form, a `role="status"` line (`text-small`, `text-error` for `failed`, otherwise `text-ink-soft`) holds:
      - the last sentence from `add`/`remove`;
      - `USE_UP_COPY.full` while 12 foods are held;
      - `USE_UP_COPY.offline` while offline.
    - **At 12 foods:** the input, Add and the recent taps are `disabled`, and **every × stays on**, so one can be taken off.
    - **Offline:** the input, Add, every × (`Chip disabled`), the recent taps and every `+` are `disabled`.
  - **"From your recent lists"** (`text-small font-semibold text-ink-soft`). Only when `recent.length > 0` and not `offline-cached`. Each food is a `ghostButton` with `Icon Plus` and the food's name, `aria-label={`Add ${food}`}`. A tap calls `add(food)`.
  - **No foods.** Show `USE_UP_COPY.empty` (`text-body text-ink`) and no dinners section.
  - **With foods.** Show `USE_UP_COPY.haveNote` (`text-small text-ink-soft`), then the dinners section:
    - "Dinners that use them" (`h2 text-heading`).
    - A `role="status"` line for the last `plan` sentence (`text-small font-semibold text-ink`; `failed` in `text-error`).
    - `UseUpDinners`: the Favorites grid (`grid grid-cols-2 items-start gap-2`).
      - Each tile is a `MealTile` with `lines` = `<span data-testid="use-up-uses" className="block text-label"><strong className="font-semibold text-ink">{strong}</strong> <span className="text-ink-soft">{rest}</span></span>`, then `MadeLine` from `mealLine(…)`, then `FlagLines flags={flagsOf(toMeal(row), people)}`. That covers allergy and won't-eat lines, as Favorites shows them.
      - `trailing` is an `IconButton icon={Plus} size={18} className="bg-sunk"`:
        - `label` is `` `Add ${row.name} to ${dayName(nextNight)}${cardFlagText(toMeal(row), people)}` `` (with no open night: `` `Add ${row.name}` ``);
        - it is `disabled` while `nextNight` is null, offline, or a `plan` is in flight.
      - `data-testid="use-up-dinner"` on each `li`.
    - **`+`** calls `plan(row)`:
      - a `{ say }` goes to the status line;
      - a `{ warn }` opens `AllergyWarning` with `name`, `flags`, `people` and `anywayLabel={USE_UP_COPY.anyway}`. "Pick a different dinner" closes it and writes nothing. "Add anyway" closes it and calls `plan(row, warn.key)`. Its answer may be a new `{ warn }`, which opens the sheet again.
    - No dinner → `noneLine(foods)`.
    - `nextNight` null → `noOpenLine(everyNightPlanned)`, and **no Search button** (there is no night to search for).
    - `nextNight` set → `ButtonLink variant="ghost" href={searchHref({ day: nextNight, slot, foods })}` with `Icon Search` and "Search recipes with these", then `searchNote(nextNight)` (`text-small text-ink-soft`).
  - **Loading.** `Loading label="Loading Use it up"`, with `SkeletonLines lines={3} size="small"` under each heading.
  - **`failed`.** `ErrorBanner message={USE_UP_COPY.loadFailed} actionLabel="Try again" onAction={retry}`.

- [ ] **Step 1:** Write the hook, the two components and the page.
- [ ] **Step 2: Check by reading.**
  - `components/use-up` imports nothing from `lib/useWeekList` except the `ListInputs` type, and nothing from `lib/kroger`, `lib/list/estimates-client` or `lib/list/matches-client`.
  - Every write goes through `addFood`, `removeFood` or `planDinner`.
- [ ] **Step 3:** The four checks. The screen's behaviour is proved by Task 8's e2e.
- [ ] **Step 4: Commit**

```bash
git add "app/(app)/week/use-up/page.tsx" components/use-up
git commit -m "feat: Use it up: say what won't last and see dinners that use it" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 6: Search cards and the search box — review tier: **batched** (with Task 7)

**Files:**
- Modify:
  - `lib/recipes/search/overlap.ts`, `components/flags/FlagLines.tsx`, `components/add-meal/SearchTab.tsx`, `components/add-meal/AddMealScreen.tsx`
  - `app/(app)/week/add/page.tsx`, `lib/add-meal-saved.ts`
- Test: `tests/unit/overlap.test.ts`, `tests/unit/flag-lines.test.ts`, `tests/unit/add-meal-saved.test.ts` (new cases only)

**Interfaces:**
- Consumes: Task 2's `sharedIn` and `usesUpLine`; Task 3's `listUseUp`. `overlap.ts` must not import `lib/use-up/match.ts`, which imports `overlap.ts`.
- Produces:
  ```ts
  // overlap.ts
  export interface Ranked { option: RecipeOption; shared: string[]; usesUp: string[] }
  /** usesUp for every option; the order counts usesUp only where boost(o) is true: most use-it-up foods first, then most shared, then most loved, then the order given. */
  export function sortByOverlap(options: RecipeOption[], foods: string[], useUp?: string[], boost?: (o: RecipeOption) => boolean): Ranked[];
  // FlagLines.tsx
  export type CardLine = 'quick' | 'usesUp' | 'shares' | 'made' | 'allergy' | 'dislike';
  export function cardLines(have: Record<Exclude<CardLine, 'usesUp'>, boolean> & { usesUp?: boolean }): CardLine[];
  // lib/add-meal-saved.ts
  /** The `q` a link may carry: a string of 1–80 characters after trimming, else undefined. */
  export function startQuery(q: unknown): string | undefined;
  // SearchTab new prop
  useUp: string[];
  // AddMealScreen new prop
  initialQuery?: string;
  ```
- **Rules:**
  - **`sortByOverlap`.**
    - `usesUp = sharedIn(linesOf(o), useUp, { keepBasics: true })` (the same rule as `usesFoods`), where `linesOf` is the existing lines rule in `sharedFoods`.
    - The sort key is `boost(o) ? usesUp.length : 0` desc, then `shared.length` desc, then loved, then index. `boost` defaults to "always".
    - With `useUp` empty, the order and `shared` are exactly today's.
  - **`cardLines`.**
    - The order is `quick, usesUp, shares, made, allergy, dislike`.
    - With more than `MOST_LINES`, drop `shares`, then `made`, then `quick`, then `usesUp`. The allergy line never drops.
    - Calls without `usesUp` behave exactly as today.
  - **`SearchTab`:**
    - `boost = (o) => people !== null && !(flagsByOption.get(o) ?? []).some((f) => f.kind === 'allergy')`. An allergen card shows its "Uses up:" line but is not moved up for it (controller ruling P1).
    - `ranked = sortByOverlap(found, foods, useUp, boost)`. The "Most loved" order keeps `found` order but carries `usesUp` from `ranked`, as it carries `shared` today.
    - A card whose lines include `usesUp` shows, first in `MetaLine` after the quick line, `<span data-testid="result-uses-up" className="mt-0.5 block break-words text-label"><strong className="font-semibold text-ink">Uses up:</strong> <span className="text-ink">{rest}</span></span>`.
    - Its `aria-label` gains `, Uses up: {rest}` after the quick part.
  - **`AddMealScreen`:**
    - In the existing effect that runs `findWeek` and `readBusy`, also `listUseUp(sb, week.id)` → `setUseUp`. A failure leaves `[]`. Pass `useUp` to `SearchTab`.
    - `initialQuery` seeds `useState(initialQuery ?? "")`. The restore's `q || saved.query` then keeps it. With `initialQuery`, the restore does not change the tab (it stays Search). A restored open recipe still opens, as today.
    - After seeding, `router.replace(`/week/add?day=${day}&slot=${slot}`)` drops `q` from the address. A reload after the person edits the box then restores their own words from the saved draft.
    - Nothing searches until Search is tapped (`SearchTab.run` only runs on submit).
  - **Page:** `const { day, slot, q } = await props.searchParams;` → `<AddMealScreen … initialQuery={startQuery(q)} />`.

- [ ] **Step 1: Failing tests.**
  - `overlap.test.ts`:
    - Two options; the second uses `zucchini` from `useUp` and shares fewer week foods → it sorts first, with `usesUp: ['zucchini']`.
    - The same with `boost` false for it → today's order, and it still has `usesUp: ['zucchini']`.
    - `useUp` omitted → exactly the `{ option, shared }` values and order of an existing fixture's expectation, plus `usesUp: []`.
    - `useUp: ['chicken']` on "1 lb boneless chicken thighs" → `['chicken']`.
  - `flag-lines.test.ts`:
    - `cardLines({ quick: true, usesUp: true, shares: true, made: true, allergy: false, dislike: false })` → `['quick', 'usesUp', 'made']`.
    - `{ quick: true, usesUp: true, shares: true, made: true, allergy: true, dislike: true }` → `['usesUp', 'allergy', 'dislike']`.
    - The three existing assertions are unchanged.
  - `add-meal-saved.test.ts`: `startQuery('zucchini brie')` → `'zucchini brie'`; `startQuery(['a'])`, `startQuery('')`, `startQuery('   ')` and `startQuery('x'.repeat(81))` → undefined.
- [ ] **Step 2:** `npx vitest run tests/unit/overlap.test.ts tests/unit/flag-lines.test.ts tests/unit/add-meal-saved.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/recipes/search/overlap.ts components/flags/FlagLines.tsx components/add-meal "app/(app)/week/add/page.tsx" lib/add-meal-saved.ts tests/unit/overlap.test.ts tests/unit/flag-lines.test.ts tests/unit/add-meal-saved.test.ts
git commit -m "feat: search cards say when a recipe uses up what won't last; the search box can start filled" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: Plan my week favours them, once — review tier: **full** (it edits the scorer)

**Files:**
- Modify: `lib/domain/plan.ts`, `lib/domain/plan-words.ts`, `lib/plan/inputs.ts`, `components/plan/usePlanDraft.ts`
- Test: `tests/unit/plan.test.ts`, `tests/unit/plan-words.test.ts`, `tests/unit/plan-inputs.test.ts` (new cases only)

**Interfaces:**
- Consumes: Task 2's `usesFoods`, `mealLines`; Task 3's `raw.useUp`.
- Produces:
  ```ts
  // lib/domain/plan.ts
  export type PointKey = /* existing keys */ | 'use_up';
  export const POINTS = { /* existing */ useUp: 8, useUpMax: 16 } as const;
  export interface PlanBase { /* existing */ /** The use-it-up foods this dinner uses (lib/plan supplies it); absent: none. */ usesUp?(meal: Meal): string[] }
  // lib/plan/inputs.ts — planBase's argument gains
  useUp?: string[];   // planBase sets usesUp = (meal) => usesFoods(mealLines(meal), useUp) when non-empty
  ```
- **Rules:**
  - **A use-it-up food scores once a week.** In `pointsFor`:
    - `taken` = the foods `ctx.usesUp` finds in every fixed night's meal, plus in every `others` night whose day comes **before** `day` in `input.days`;
    - `used = ctx.usesUp(c.meal).filter((f) => !taken.has(f))`;
    - when `used` is non-empty, add `{ key: 'use_up', points: Math.min(used.length * POINTS.useUp, POINTS.useUpMax), foods: used }` after `shares`.

    `ctx.usesUp` is memoised per meal, like `protein`. The final pass recomputes against final neighbours, so the earliest drafted night that uses a food keeps its points, and a fixed night (one placed with **+**) always takes them.
  - `inRunning` is untouched, so an allergen dinner is never drafted and never scores.
  - New recipes get the point too, through the same function.
  - **Cost** needs no change: `weekCost` runs `buildList`, which already skips covered rows (Task 3).
  - **`reasonLine`.** The use-up part goes after `noSwap`, `new` and `quick`, and before `regular`: `Uses up the ${joinAnd(foods.slice(0, 2))}` → "Uses up the zucchini" or "Uses up the zucchini and brie". `reasonLine` still keeps two parts.
  - **`whyLists`.** First in `forIt`: `Uses up the ${joinAnd(foods.slice(0, 2))} you said won’t last`.
  - **`usePlanDraft`** passes `useUp: raw?.useUp ?? []` to `planBase`. `base` already re-memos when `raw` changes, so a food added on the other phone reaches an open draft. Nights the person touched stay, by phase (c)'s `keep` rules.

- [ ] **Step 1: Failing tests.**
  - **`plan.test.ts`:**
    - `input({ open: ['mon'], pool: [cand(ratatouille), cand(pilaf)], usesUp: (m) => (m.id === 'ratatouille' ? ['zucchini'] : []) })` → Monday gets ratatouille. Without `usesUp` it gets pilaf (equal points; the tie goes by name).
    - The point reads `{ key: 'use_up', points: 8, foods: ['zucchini'] }`.
    - Three foods → `points: 16`.
    - **Once a week:**
      - two zucchini dinners drafted on Monday and Wednesday → only Monday's carries `use_up`;
      - ratatouille fixed on Sunday → no drafted dinner gets points for zucchini, and the reason line names no zucchini.
    - With Daughter allergic to `brie`, ratatouille using every food is never drafted (`none_left` when it is the only candidate).
    - Every existing expectation passes unchanged: `usesUp` absent.
  - **`plan-words.test.ts`:**
    - `reasonLine([{ key: 'use_up', points: 16, foods: ['zucchini', 'brie', 'kale'] }, allLiked], ctx)` starts with `'Uses up the zucchini and brie'`.
    - The one-food form is `'Uses up the zucchini'`.
    - `whyLists(...).forIt[0]` is `'Uses up the zucchini and brie you said won’t last'`.
    - The existing "holds every sentence exactly" table gains these two lines.
  - **`plan-inputs.test.ts`:**
    - `planBase({ …, useUp: ['peppers'] }).usesUp!(jambalaya)` → `['peppers']`;
    - a jambalaya with a tofu swap and `useUp: ['tofu']` → `['tofu']`;
    - with `useUp: []`, `usesUp` is undefined.
- [ ] **Step 2:** `npx vitest run tests/unit/plan.test.ts tests/unit/plan-words.test.ts tests/unit/plan-inputs.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/plan.ts lib/domain/plan-words.ts lib/plan/inputs.ts components/plan/usePlanDraft.ts tests/unit/plan.test.ts tests/unit/plan-words.test.ts tests/unit/plan-inputs.test.ts
git commit -m "feat: Plan my week favours a dinner that uses up what won't last, once a week" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: End to end — review tier: **full**

**Files:**
- Create: `e2e/use-it-up.spec.ts`
- Modify: `e2e/screens/later.ts`. Add `{ name: "use-it-up", path: "/week/use-up", setup: (page) => expect(page.getByRole("heading", { name: "Use it up" })).toBeVisible() }`.

**Header:**
- `test.use({ serviceWorkers: "block" })`.
- `beforeEach`: `routeFoodImages(page)`, then `pinToday(page, "sun")`. Tonight is then Sunday, so the next open night is Sunday unless a test plans it.
- `android-small` runs only the 360 px test (the `test.skip` line from `plan-week.spec.ts`).
- Every test makes its own household with `createHousehold`. Nothing is shared between tests (shard-safe).
- Foods are seeded through `clientFor(email)`. The client reads the household and week with `getMyHousehold` and `getOrCreateWeek`, then inserts into `week_use_up`.
- `useUpCount(email)` counts `week_use_up` rows through the client.
- `paid` records every request whose URL contains `/api/recipes/search`, `/api/estimates`, `/api/kroger/match`, `/api/meals/draft` or `/api/plan/new-recipes`, through `page.on("request")`.

**Tests:**
1. **Add, see dinners, add one.**
   - Seed `ratatouille`, `jambalaya` and `pilaf` with `seedFavorites`.
   - On `/week`, `use-up-line` reads "Something about to go bad?". Tap **Use it up**.
   - Type "zucchini", tap **Add**. Type "Bell peppers", tap **Add**. Both chips show.
   - The first `use-up-dinner` is "Ratatouille with brie", with `use-up-uses` "Uses 2: zucchini, bell peppers". The second is "Chicken sausage jambalaya", with "Uses 1: bell peppers". "Broccolini quinoa pilaf" is not listed.
   - `paid` is empty.
   - Tap "Add Ratatouille with brie to Sunday" → "Added Ratatouille with brie to Sunday.".
   - Back on `/week`: `day-row-sun` shows the ratatouille, and `use-up-line` reads "Using up: zucchini, bell peppers" with "Change".
2. **The list.**
   - Seed `ratatouille` and put it on Sunday with `addFavoriteToDay`.
   - `openList(page)`. Read the "Zucchini" row's price and `listTotal`. Then seed `zucchini` through the client.
   - Within 5 s, `listTotal` has dropped by exactly that row's price.
   - Open the "Skipped, you have them" summary: a "Zucchini" row shows "· using it up". "Eggplant" is still to buy.
   - Open the Zucchini row with `openItemSheet` and tap **I need it**:
     - `use-up-back` reads "Zucchini is back on the list and off Use it up.";
     - the row is to buy again;
     - `useUpCount` is 0.
   - **A stored flag as well.** Tap "I have it" on the Eggplant row, then seed `eggplant` through the client. Open Eggplant and tap **I need it** once → the row is to buy.
   - **Offline.** Seed `celery`, then `context.setOffline(true)`. Open Celery and tap **I need it** → `use-up-back` reads "You’re offline. Connect to put this back on the list.", no "Couldn’t save" banner shows, and the row stays under Skipped.
3. **Two phones.**
   - Seed and plan `ratatouille` on Sunday. The partner (`joinAsPartner`) opens `/list`.
   - The owner adds "brie" on `/week/use-up`.
   - Within 5 s, the partner's "Brie" row is in "Skipped, you have them" with "· using it up".
   - The partner taps **I need it** on Brie → within 5 s the owner's brie chip is gone.
4. **Repeats, the limit and the race.**
   - Add "zucchini", then type "Zucchini" again → "That’s already here." `useUpCount` stays 1.
   - Seed 10 more foods (11 in all). Then send the 12th and 13th inserts together (`Promise.all`, the owner's client and the partner's client) → exactly one succeeds, one fails with code `23514`, and `useUpCount` is 12.
   - Reload → the input and **Add** are disabled, and "That’s 12. Take one off to add another." shows.
   - Tap × on one chip → 11 chips, and the input is live again.
5. **Search waits for a tap.**
   - With a chip ("chicken") and an open Sunday, tap **Search recipes with these** → the box "What’s for dinner?" holds "chicken", and the address no longer carries `q`.
   - After 2 s, `paid` is still empty.
   - Clear the box, type "tacos" and tap **Search**. Exactly one `/api/recipes/search` request goes out.
   - The "Chicken tacos" card shows `result-uses-up` "Uses up: chicken" (the generous match: the card says "boneless chicken thighs").
6. **Allergies (owner Q1).**
   - `createHousehold` with `FAMILY` where Daughter (4) has `allergies: ["brie"]`. Seed `ratatouille` and `jambalaya`. Add "zucchini" and "bell peppers".
   - Ratatouille is listed first, with its allergy line.
   - Tap its **+** → the sheet opens with `allergy-box`, and the week has no Sunday row.
   - "Pick a different dinner" closes it; still no row.
   - **+** again, then **Add anyway** → "Added Ratatouille with brie to Sunday."; on `/week`, Sunday's tile carries its allergy line.
   - **Stale phone.** Plan Sunday first (above), then hold realtime (the `hold` pattern) and, through the client, give Son the allergy "chicken thighs". Tap **+** on the jambalaya, whose tile shows no flag → the warning opens naming Son, and the week has no Monday row.
   - No text on the screen or in the sheet matches `/safe|nut-free|free of|no allergens/i`.
7. **A full week.**
   - Plan all seven nights with `seedDinnerOnDay` (no-ingredient meals). Seed `ratatouille` and add "zucchini".
   - Every **+** is disabled, "Every night this week has a dinner. Take one off to make room." shows, and **Search recipes with these** is not there.
8. **Offline.**
   - With the screen loaded and one chip, `context.setOffline(true)`.
   - The input, **Add**, the chip's ×, the recent taps and every **+** are disabled, and "You’re offline. Connect to change this." shows.
9. **Both looks, 360 px.** For `light` and `dark` (`setLook`), at 360×780, with a 40-character chip and one dinner:
   - `document.documentElement.scrollWidth <= 360`;
   - the chip's box stays inside the viewport;
   - **Add**, the chip's ×, a recent tap and **+** are at least 44 px both ways;
   - screenshots go to `e2e/screenshots/{project}/use-up-{look}.png` (full page), and `use-up-warning-{look}.png` with the allergy sheet open.

- [ ] **Step 1:** Write the spec and the `later.ts` entry.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/use-it-up.spec.ts`. Expected: PASS on every project.
- [ ] **Step 3:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/list.spec.ts e2e/week.spec.ts e2e/fits-this-week.spec.ts e2e/plan-week.spec.ts e2e/layout.spec.ts e2e/fred-meyer-cart.spec.ts e2e/family-flags.spec.ts` (the shared screens, and Favorites' allergy warning). Expected: PASS.
- [ ] **Step 4: Commit.** The commit body says that product-mode totals are covered by Task 3's unit tests only, because no spec picks a store.

```bash
git add e2e/use-it-up.spec.ts e2e/screens/later.ts
git commit -m "test: Use it up end to end: the list, two phones, the allergy warning, no unasked search, both looks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 9: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1: Doc edits.**
  - **`premium-pass.md`.** After the "Phase (c) rollout list", add "**Phase (e) rollout list** (added by family phase (e) Task 9)". Each item is shot and checked in Butter and in Cast Iron:
    - the Use it up line on This week, in both forms;
    - the Use it up screen, with chips, recent-list taps, the dinners with their "Uses N:" line, the Search button, and every state on artboard 05;
    - the allergy warning opened from Use it up;
    - " · using it up" on list rows, and the "back on the list" toast;
    - "Uses up:" on search cards;
    - the use-up reason in the Plan my week draft.
  - **`basket-design.md`.** Under "Non-goals (v1)", after the Plan my week line, add: "2026-12: Use it up (family phase e) holds up to 12 foods for one week only; it is not a pantry. See docs/superpowers/specs/2026-11-26-family-phase-e-design.md."
  - **`post-launch-backlog.md`.** Add one line under "Deferred minors to do later": "Use it up (phase e): carry a food into next week on request; an amount per food ("half a zucchini"); send the foods to search as ingredients, not as a title query."
  - **`package.json`.** `"version": "0.4.0"`, the next minor after main's 0.3.0. If `main` is ahead of that at release, use the next minor after `main`.
- [ ] **Step 2:** Run the four checks, then commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Use it up in the redesign rollout list; version 0.4.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller): whole-branch review** on the advisor model, against the Review Focus list, with the `coversItem` table read line by line. The gates:
  - **By reading:**
    - `components/use-up` writes only through `addFood`, `removeFood` and `planDinner`;
    - the list writes use-up rows only through `putBack`;
    - nothing writes `week_item_state` for a covered row except `putBack`'s clearing of a stored flag;
    - `FavoritesBrowser`'s warning behaves as before.
  - `git diff 21b6cc4 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|[0-9.]rem\b|env\('` finds nothing outside tests.
  - `git ls-files .superpowers` is empty.
  - The full suite runs once: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
  - `family-e` is pushed and CI is green. Note the e2e time against the 45-minute limit; if the three-shard CI has landed on `main`, merge it first.
  - Then tag `e-ready`.

---

## Release (controller only)

The owner has standing approval for this release. No question is asked before each step; tell the owner afterwards.

0. **Note:** while `family-e` is pushed and 0022 is not yet on production, a preview build pointed at production data shows a list that fails to load. That is expected, not a bug.
1. **Bring main in.**
   - If `origin/main` moved past `21b6cc4`, run `git merge origin/main` into `family-e`. **Never rebase**; this rule wins over any older ledger line that says to.
   - If the merge brings in a new migration, 0022 keeps its number only if no other `0022_*` arrived. Otherwise renumber to the next free number, in the file and its header, before anything is applied.
   - Run the four checks and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`, push, and wait for CI to go green.
2. **Apply 0022 by hand, BEFORE the deploy.**
   - Read the production migration history with the Supabase MCP `list_migrations`. Confirm 0021 is there and 0022 is not.
   - Run the file in **one transaction**. Use either of these:
     - `psql "<production connection string from the Supabase dashboard; never from a .env file>" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0022_use_it_up.sql`;
     - the MCP `execute_sql` with `begin;` + the file's body + `commit;`. `set local` needs the transaction.
   - If the 5 s lock timeout fires, nothing was applied. Run it again a little later.
   - Record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0022', 'use_it_up') on conflict do nothing;`.
   - Check it three ways:
     - in SQL: `select count(*) from public.week_use_up;` → 0; `select relrowsecurity from pg_class where oid = 'public.week_use_up'::regclass;` → true; and the table is in `pg_publication_tables` for `supabase_realtime`;
     - **through the API** as a signed-in user (`select=food` on `week_use_up` with a user's session) → `[]`, not an unknown-table error. If the API does not know the table, run `notify pgrst, 'reload schema';` and check again;
     - the security advisors (`get_advisors`) show no new security findings.
3. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-e && git push origin main`. If `--ff-only` refuses, go back to step 1.
4. **Verify the deploy.**
   - The Vercel production deployment for the pushed commit reaches READY (`list_deployments` / `get_deployment`).
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - `/week/use-up` answers 307 to `/login` when signed out, which shows the route exists.
   - Signed in on production, `/list` loads (it now reads `week_use_up` on every load).
5. **Tell the owner,** in plain words:
   - What to tap: This week → scroll under the dinners → **Use it up** → type or tap a food → **+** on a dinner → open the List and look under "Skipped, you have them" → open the row → **I need it**.
   - The two-phone check: add a food on one phone with the List open on the other.
   - What departs from the approved design:
     - The dinners show as the Favorites tiles in two columns, as the live Favorites screen does, not as single rows.
     - A weekly staple (milk, bananas, bread) is never taken off the list by Use it up: going bad means it needs replacing. Canned, shelf and frozen foods are never taken off either. One tap on "I have it" skips any of them.
     - "From your recent lists" also offers vegetarian proteins such as tofu.
     - An allergen search card shows "Uses up:" but is not moved up for it.
     - Opened with no signal, the screen shows the foods the phone last saw and no dinners.
     - "I need it" with no signal says "You’re offline. Connect to put this back on the list."
     - With the week's empty nights all behind us, the screen says "No nights are left this week." and hides **Search recipes with these**.
   - The first thing to watch for: a dinner that needs six zucchini when one is going soft. The whole row is skipped, and the amount still shows under "Skipped, you have them". "I need it" is the one tap.

---

## Changes from the designers' plan

1. **Base, branch and order.** Built on `family-e`, cut from live `main` at `21b6cc4`, which already has (a), (b) and (c). The old "Stream 1 after (c)'s Task 12", "wait for (b)" and cart-merge guards are gone. Tasks 4–7 run one after another (controller ruling). *Why:* those phases are live, and parallel builds would share one `.next`.
2. **Migration 0012 → 0022.**
   - It is additive and re-runnable (`if not exists`, `create or replace`, `drop … if exists`, a guarded publication add). It opens with `set local lock_timeout = '5s'`. Its header has the `psql -1` command, the `schema_migrations` record, and the dependence on members' `update` on `weeks`.
   - It is applied by hand before the deploy, then checked through the API.
   - `added_by` is set by the trigger to `auth.uid()`, never the client's value, as `meal_verdicts` does, and it is indexed.
   - The trigger locks with `for no key update`.
   - pgTAP adds 19 assertions: no update, the lock a member can take, the realtime publication, the trigger function's search path and grants, and a new week starting empty.

   *Why:* 0016–0021 exist, and 0020/0021 set this standard.
3. **Design system.** The old plan's inline-hex allowance and "No dark styles" are removed. Everything uses live tokens and `components/ui`, in both looks, and every artboard colour is mapped to a token. The screen has no filled main action, so its green links, `+`, chips, "Uses N:" line and Search button are ink. The allergy sheet keeps its own filled "Pick a different dinner". *Why:* the redesign shipped, and raw hex fails `design-guard.test.ts`.
4. **`FoodChips` → `Chip` + `TextField` + `Button`.** `Chip` gains optional `disabled` and `className`, so × can be turned off offline and a 40-character chip wraps. *Why:* the live `FoodChips` is a synchronous editor for a person's lists. It has a 30-food limit and its own copy.
5. **`FavoritesBrowser` props → `UseUpDinners`.** The old plan added `order`, `extraLine` and `addDisabled` to `FavoritesBrowser`. Instead, a small list reuses the live `MealTile`, `FlagLines` and `MadeLine` (now exported) in the Favorites grid. *Why:*
   - The live browser brings its own search box, chips and favorites-only load.
   - Favorites rows are tiles in the live app, so "each row is a Favorites row" becomes a Favorites tile.
6. **Allergies: as designed (owner Q1, controller ruling P1).**
   - Allergen dinners are listed with their flag lines.
   - **+** opens the allergy warning, now `components/flags/AllergyWarning.tsx`. It was lifted out of `FavoritesBrowser`, shared rather than copied, and works on Favorites exactly as before.
   - The check is repeated at the tap with a fresh read. "Add anyway" writes only for the warning the person saw (`flagsKey`); a warning that grew is shown again.
   - Search cards show "Uses up:" on allergen cards too. The one addition: an allergen card is not moved up for it.
   - Plan my week still never drafts an allergen dinner.
7. **"Saved dinners" = `listPlanMeals`, minus retired dinners.** That is favorites plus any dinner planned before. The old plan ruled favorites only. *Why:* that matches the design's "your saved dinners", and owner Q4 says a disliked dinner is never suggested.
8. **Where the matchers live.** `lib/use-up/match.ts`, not `lib/domain/use-up.ts`. *Why:* `isBasic` and the overlap matcher live in `lib/recipes/search/overlap.ts`, and phase (c) ruled not to move them (its change 10). `cleanUseUp` reuses the live `cleanFood`, with NFC.
9. **The strict matcher works by role, not by a basics list.**
   - It never covers a `pantry` or `frozen` row; `frozen` is not a describer, and "whole" is not set aside on meat or fish.
   - Finding dinners keeps basics (`sharedIn(…, { keepBasics: true })`) and reads every line a dinner buys, its vegetarian swap and swapped-in foods included (`mealLines`), in both the screen and Plan my week.

   *Why:* otherwise "tomatoes" hid canned diced tomatoes, "chicken" hid a whole chicken, a typed "butter" found no dinners, and Mom's tofu in a swap was never found.
10. **Staples are never covered (controller ruling P3).** A row with `Staples` among its sources stays to buy. *Why:* for a staple, going bad means it needs replacing. This narrows the design's "a matching food moves to Skipped", and the owner is told.
11. **Two spellings, one food.** A food with the same words as a chip is "That’s already here.", and a food with no letters does nothing. Each list row carries every covering food (`usingUp: string[]`), and "I need it" (`putBack`) removes them all and clears a stored "I have it" flag. *Why:* two phones can add "pepper" and "peppers" at once, and one tap must put the row back.
12. **Covered rows and products.** The old plan said a covered row "gets no product". The live `buildList` works out products for every Fred Meyer row, have-it rows included. Totals, store tabs, `reviewLines` and the cart skip `haveIt`, which is what keeps money right, and the tests assert that. *Why:* live code.
13. **The list's sentences are toasts.** "Zucchini is back on the list and off Use it up." shows as the live list's `Toast`, where artboard 04 draws a box at the foot of the list. Offline, "I need it" is not queued and says "You’re offline. Connect to put this back on the list.", with no Retry. *Why:* the live list has no status box for this, and its offline queue only carries `week_item_state` patches.
14. **Opened offline.** `useWeekData` has no offline cache (phase (c) ruling P15). The screen shows the foods from the list's offline cache, read-only, with "You’re offline. Connect to change this." and no dinners. A signal lost after loading keeps everything on screen with every control off. *Why:* this is as close to "from what the phone has" as the live data allows.
15. **The Use it up screen never mounts `useWeekList`.** *Why:* that hook starts Fred Meyer lookups and AI price estimates. The line on This week reads `list.raw`, which the week already loads.
16. **"+" outcomes.**
    - "{Day} was just taken. Try again." (the other phone filled it);
    - "{Name} is already on {Day}.";
    - "{Day} has passed. Try again.";
    - "That dinner isn’t saved any more.";
    - "Couldn’t load this week." for a failed load;
    - "No nights are left this week." when the week's empty nights are all behind us.

    These sentences are new. The night is chosen at the tap (`nextOpen`), never at render, so a screen left open past midnight never writes last night. Writes go through `addWeekMeals`, which never replaces. At 12 foods every × stays on. **Search recipes with these** hides when no night is open. *Why:* the design names none of these cases.
17. **The actions are plain functions** (`lib/use-up/actions.ts`, `add.ts`, `put-back.ts`), unit-tested with the Supabase stub. The hook is thin wiring. The screen task is split in two (Tasks 4 and 5). *Why:* the orderings live there, and a hook is hard to test.
18. **`q` prefill.** `startQuery` accepts 1–80 characters. `q` wins over a restored query for that day and keeps the Search tab; a restored open recipe still opens. `q` is then dropped from the address, so a reload keeps the person's own words. The link carries at most three foods. *Why:* the person just asked for those words, and a long title query often finds nothing.
19. **Search card line.** `cardLines` gains `usesUp`, placed after `quick` and dropped last of the optional lines. `sortByOverlap` takes `useUp` and `boost`; with no use-up foods, the order is exactly today's. The add-meal screen reads the week's foods when it opens. *Why:* the live card has a three-line budget.
20. **Plan my week.** The scorer gets `PlanBase.usesUp(meal)` from `lib/plan`, like `cost`, instead of a `useUp` list. It applies to saved and new recipes alike. A use-it-up food scores once a week: for the earliest drafted night that uses it, and for none when a planned night already does. The reason sits after "new" and "quick". *Why:* `lib/domain` cannot import the overlap matcher, and one zucchini should not lift three dinners while the list buys zucchini for none.
21. **"From your recent lists"** also offers vegetarian proteins (`veg_protein`) and reads the vegetarian swap. *Why:* tofu is what goes off on Mom's side of the fridge. The owner is told.
22. **The week line** is `UseUpLine`, right after the live `BusyLine` inside "Dinners", styled like it. The bottom nav hides on `/week/use-up`. *Why:* live names.
23. **Spoonacular.** Nothing from Spoonacular is stored or fetched by this phase. *Why:* the owner's rule, stricter than "id, title and image".
24. **e2e.**
    - It uses the live helpers and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
    - It is shard-safe: one household per test.
    - It seeds from `lib/fixtures/plan.ts`.
    - It asserts no paid request before Search is tapped, the warning flow, the 12/13 race from two clients, and "I need it" with a stored flag and offline.
    - The screen joins the layout audit.
25. **Size and release.** Nine tasks, each ending with the four checks and one commit. Release is a controller-only section: 0022 by hand before the deploy, then a fast-forward of `main`, under the owner's standing approval.
